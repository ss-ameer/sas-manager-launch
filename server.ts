import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";
import dotenv from "dotenv";
import firebaseConfig from "./firebase-applet-config.json";
import {
  createFirebaseAuthMiddleware,
  createGeminiRateLimitMiddleware,
  shouldAllowFaultSimulation,
} from "./src/utils/serverAuth";
import {
  getExtractionSystemPrompt,
  getCatalogExtractionSystemPrompt,
  DEFAULT_MODEL_CASCADE,
  DEEP_MODEL_CASCADE,
  buildCompatibleGenerationConfig,
} from "./src/utils/aiExtractionPrompt";
import { normalizeExtractedLineItems } from "./src/utils/aiExtractionNormalizer";

dotenv.config();

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json({ limit: "15mb" }));

  const firebaseProjectId = (
    process.env.FIREBASE_PROJECT_ID ||
    process.env.GOOGLE_CLOUD_PROJECT ||
    process.env.GCLOUD_PROJECT ||
    (firebaseConfig as { projectId?: string })?.projectId ||
    ""
  ).trim();

  const geminiAuthMiddleware = createFirebaseAuthMiddleware(firebaseProjectId);
  const geminiRateLimitMiddleware = createGeminiRateLimitMiddleware({
    maxRequests: 20,
    windowMs: 60_000,
  });

  // Require verified Firebase Auth ID token + per-user sliding-window rate limit on all /api/gemini/* routes
  app.use("/api/gemini", geminiAuthMiddleware, geminiRateLimitMiddleware);

  // Helper to lazily get or initialize GoogleGenAI client with custom user key or process.env.GEMINI_API_KEY
  const getGeminiClient = (customKey?: string) => {
    const rawKey = (customKey?.trim() || process.env.GEMINI_API_KEY?.trim() || "");
    if (!rawKey || rawKey === "MY_GEMINI_API_KEY" || rawKey === "YOUR_GEMINI_API_KEY" || rawKey === "placeholder") {
      return null;
    }
    return new GoogleGenAI({
      apiKey: rawKey,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
  };

  // Helper for exponential backoff retries on transient errors with model rotation pool support
  async function retryWithBackoffAndFallback<T>(
    fn: (modelName: string) => Promise<T>,
    modelsPool = [...DEFAULT_MODEL_CASCADE, "gemini-3-flash-preview"],
    retries = modelsPool.length,
    delayMs = 400
  ): Promise<T> {
    let attempt = 0;
    while (true) {
      const currentModel = modelsPool[attempt % modelsPool.length];
      try {
        return await fn(currentModel);
      } catch (error: any) {
        attempt++;
        const errMsg = String(error?.message || "");
        const errStatus = error?.status || error?.code;
        const isAuthError =
          errStatus === 401 ||
          errStatus === 403 ||
          errMsg.includes("401") ||
          errMsg.includes("UNAUTHENTICATED") ||
          errMsg.includes("invalid authentication credentials") ||
          errMsg.includes("ACCESS_TOKEN_TYPE_UNSUPPORTED");

        const isQuotaExhausted =
          errMsg.includes("prepayment credits") ||
          errMsg.includes("RESOURCE_EXHAUSTED") ||
          errMsg.includes("billing") ||
          errMsg.includes("depleted") ||
          errMsg.includes("Quota");

        // Immediately abort retry on authentication or quota/credit depletion
        if (isAuthError || isQuotaExhausted) {
          throw error;
        }

        const isNotFound =
          errStatus === 404 ||
          errMsg.includes("404") ||
          errMsg.includes("NOT_FOUND") ||
          errMsg.toLowerCase().includes("not found");

        const isTransient =
          isNotFound ||
          errMsg.includes("503") ||
          errMsg.includes("429") ||
          errMsg.includes("UNAVAILABLE") ||
          errMsg.includes("high demand") ||
          errStatus === 503 ||
          errStatus === 429;

        if (attempt >= retries || !isTransient) {
          throw error;
        }

        const nextModel = modelsPool[attempt % modelsPool.length];
        console.warn(`[retryWithBackoff] Recoverable error on "${currentModel}" (attempt ${attempt}/${retries}). Switching to fallback model "${nextModel}" and retrying in ${delayMs}ms... Error: ${errMsg}`);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        delayMs *= 2; // exponential scaling
      }
    }
  }

  // API Routes
  app.post("/api/gemini/extract-enquiry", async (req, res) => {
    const requestStartTime = Date.now();
    let filePrepareTime = 0;
    let geminiApiTime = 0;
    let resultParseTime = 0;

    try {
      // Fault-injection simulation headers are strictly gated to non-production environments
      if (shouldAllowFaultSimulation(process.env.NODE_ENV)) {
        const simGeminiError = req.headers["x-simulate-gemini-error"] === "true";
        const rawSimLatencyMs = parseInt((req.headers["x-simulate-latency"] as string) || "0", 10);
        const simLatencyMs =
          Number.isFinite(rawSimLatencyMs) && rawSimLatencyMs > 0
            ? Math.min(rawSimLatencyMs, 30_000)
            : 0;

        if (simLatencyMs > 0) {
          console.log(`[SIMULATION] Injecting ${simLatencyMs}ms artificial latency...`);
          await new Promise((r) => setTimeout(r, simLatencyMs));
        }

        if (simGeminiError) {
          console.warn(`[SIMULATION] Gemini API Quota Exceeded error intercepted.`);
          return res.status(429).json({
            error: "429 Quota Exceeded: Gemini API is out of tokens or rate limited. Please check your AI quota or try again later.",
            __performance: {
              filePrepareTimeMs: 0,
              geminiApiTimeMs: 0,
              totalServerTimeMs: Date.now() - requestStartTime,
              error: true
            }
          });
        }
      }

      const customUserKey = req.headers["x-user-gemini-api-key"] as string | undefined;
      const ai = getGeminiClient(customUserKey);
      if (!ai) {
        console.warn(`[server.ts] Gemini API key is missing or set to placeholder value.`);
        return res.status(401).json({
          error: "No active Gemini API Key found. Please enter your personal API key in Settings or AI Studio.",
          isApiKeyMissing: true,
          __performance: {
            filePrepareTimeMs: 0,
            geminiApiTimeMs: 0,
            totalServerTimeMs: Date.now() - requestStartTime,
            error: true
          }
        });
      }

      console.log(`\n=== [AI EXTRACTION DIAGNOSTIC START] ===`);
      console.log(`[1/5] Incoming payload received. Timestamp: ${new Date().toISOString()}`);

      const {
        fileName,
        mimeType,
        content,
        isBase64,
        salespersons,
        preferredModel = "auto",
        scanMode = "fast",
      } = req.body;

      if (!content) {
        console.error(`[ERROR] Missing file content to analyze.`);
        return res.status(400).json({ error: "Missing file content to analyze" });
      }

      const normalizedScanMode: "fast" | "deep" = scanMode === "deep" ? "deep" : "fast";
      const contentSizeKb = (content.length / 1024).toFixed(2);
      console.log(`[2/5] File metadata: Name="${fileName}", MimeType="${mimeType}", Size=${contentSizeKb} KB, isBase64=${isBase64}, scanMode=${normalizedScanMode}`);

      const prepareStart = Date.now();
      const base64Payload =
        isBase64 && typeof content === "string" && content.includes(",")
          ? content.split(",")[1]
          : content;
      const filePart = isBase64
        ? {
            inlineData: {
              mimeType: mimeType || "image/png",
              data: base64Payload,
            },
          }
        : {
            text: `Document Name: ${fileName}\n\nDocument Plain Text:\n${content}`,
          };
      filePrepareTime = Date.now() - prepareStart;
      console.log(`[3/5] File payload prepared in ${filePrepareTime}ms.`);

      const systemInstruction = getExtractionSystemPrompt(
        Array.isArray(salespersons) ? salespersons : []
      );

      const defaultCascade =
        normalizedScanMode === "deep"
          ? [...DEEP_MODEL_CASCADE, "gemini-2.5-flash"]
          : [...DEFAULT_MODEL_CASCADE, "gemini-3-flash-preview"];
      const modelsPool = Array.from(
        new Set(
          preferredModel && preferredModel !== "auto"
            ? [preferredModel, ...defaultCascade.filter((m) => m !== preferredModel)]
            : defaultCascade
        )
      );

      console.log(`[4/5] Initiating Track S2 extraction request to Gemini API (primary: ${modelsPool[0]})...`);
      const apiCallStart = Date.now();
      let usedModel = modelsPool[0];

      const response = await retryWithBackoffAndFallback((modelName) => {
        usedModel = modelName;
        const generationConfig = buildCompatibleGenerationConfig(modelName, normalizedScanMode);
        return ai.models.generateContent({
          model: modelName,
          contents: [
            filePart,
            {
              text: "Analyze the attached document or raw Excel copy-pasted text and extract the enquiry details (including any sub_components for packages/sets) into the requested JSON format.",
            },
          ],
          config: {
            systemInstruction,
            ...generationConfig,
          },
        });
      }, modelsPool);

      geminiApiTime = Date.now() - apiCallStart;
      console.log(`[5/5] Gemini API call completed successfully in ${geminiApiTime}ms (model: ${usedModel}).`);

      const parseStart = Date.now();
      const rawText = (response.text || "{}").trim();
      let parsedData: any = {};
      try {
        parsedData = JSON.parse(rawText);
      } catch {
        const stripped = rawText.replace(/^```json\n?/i, "").replace(/\n?```$/i, "").trim();
        parsedData = JSON.parse(stripped);
      }

      if (parsedData && typeof parsedData === "object" && Array.isArray(parsedData.line_items)) {
        parsedData.line_items = normalizeExtractedLineItems(parsedData.line_items, {
          globalDeliveryPeriod: parsedData.delivery_period,
        });
      }
      resultParseTime = Date.now() - parseStart;

      const totalElapsedTime = Date.now() - requestStartTime;

      console.log(`\n=== EXTRACTION PERFORMANCE BREAKDOWN ===`);
      console.log(`- Request Overhead / File Preparation: ${filePrepareTime}ms (${((filePrepareTime / Math.max(1, totalElapsedTime)) * 100).toFixed(1)}%)`);
      console.log(`- Gemini API Endpoint Round-trip: ${geminiApiTime}ms (${((geminiApiTime / Math.max(1, totalElapsedTime)) * 100).toFixed(1)}%)`);
      console.log(`- Local JSON Parsing & Track S2 Normalization: ${resultParseTime}ms (${((resultParseTime / Math.max(1, totalElapsedTime)) * 100).toFixed(1)}%)`);
      console.log(`- Total Server Elapsed Duration: ${totalElapsedTime}ms`);
      console.log(`=========================================\n`);

      // Inject server-side performance diagnostics for frontend visibility
      res.json({
        ...parsedData,
        _ai_model_used: usedModel,
        __performance: {
          filePrepareTimeMs: filePrepareTime,
          geminiApiTimeMs: geminiApiTime,
          resultParseTimeMs: resultParseTime,
          totalServerTimeMs: totalElapsedTime,
        }
      });
    } catch (error: any) {
      const totalElapsedTime = Date.now() - requestStartTime;
      const errMsg = String(error?.message || "");
      const errStatus = error?.status || error?.code;
      const isAuthError =
        errStatus === 401 ||
        errStatus === 403 ||
        errMsg.includes("401") ||
        errMsg.includes("UNAUTHENTICATED") ||
        errMsg.includes("invalid authentication credentials") ||
        errMsg.includes("ACCESS_TOKEN_TYPE_UNSUPPORTED");

      const isQuotaError =
        errStatus === 429 ||
        errMsg.includes("429") ||
        errMsg.includes("Quota") ||
        errMsg.includes("RESOURCE_EXHAUSTED") ||
        errMsg.includes("prepayment credits") ||
        errMsg.includes("billing") ||
        errMsg.includes("depleted");

      let statusCode = 500;
      let userFriendlyMessage = "Failed to extract enquiry details.";

      if (isAuthError) {
        statusCode = 401;
        userFriendlyMessage = "Invalid Gemini API Key or authentication credentials (401 Unauthenticated). Please check your GEMINI_API_KEY in AI Studio Settings or enter a personal API key.";
        console.warn(`[server.ts] Gemini API request unauthenticated (401). Key missing or invalid.`);
      } else if (isQuotaError) {
        statusCode = 429;
        userFriendlyMessage = "Gemini API quota or prepayment credits depleted (429 Rate Limit/Quota). Please enter your personal Gemini API key in Settings, or use Smart Paste (100% free & offline).";
        console.warn(`[server.ts] Gemini API quota / credits depleted (429/RESOURCE_EXHAUSTED).`);
      } else if (errMsg.includes("503") || errMsg.includes("high demand") || errMsg.includes("UNAVAILABLE")) {
        userFriendlyMessage = "The Gemini AI model is currently experiencing high demand. Please wait a moment and try clicking Autofill again.";
      } else {
        userFriendlyMessage = error?.message || userFriendlyMessage;
        console.error(`\n=== [AI EXTRACTION DIAGNOSTIC ERROR] ===`);
        console.error(`- Error occurred after: ${totalElapsedTime}ms`);
        console.error(`- Error stack/message:`, error);
        console.error(`=========================================\n`);
      }

      res.status(statusCode).json({ 
        error: userFriendlyMessage,
        isAuthError,
        isQuotaError,
        __performance: {
          filePrepareTimeMs: filePrepareTime,
          geminiApiTimeMs: geminiApiTime,
          totalServerTimeMs: totalElapsedTime,
          error: true,
        }
      });
    }
  });

  // AI Quick Assist Route for Activity Notes Summarization & WhatsApp Drafting
  app.post("/api/gemini/quick-assist", async (req, res) => {
    try {
      const customUserKey = req.headers["x-user-gemini-api-key"] as string | undefined;
      const ai = getGeminiClient(customUserKey);
      if (!ai) {
        return res.status(401).json({
          error: "No active Gemini API Key found. Please enter your personal API key in Settings or AI Studio.",
          isApiKeyMissing: true,
        });
      }

      const {
        action,
        notes,
        companyName,
        contactName,
        channel,
        outcome,
        purpose,
        salespersonName,
        followupDate,
      } = req.body;

      if (!notes || !String(notes).trim()) {
        return res.status(400).json({ error: "Please enter or dictate some notes first before using AI Assist." });
      }

      let prompt = "";
      if (action === "summarize_notes") {
        prompt = `You are an executive assistant for a commercial sales and engineering team.
Analyze and clean up the following raw activity/discussion notes. Format them into clean, concise, structured bullet points using clear sections:
• Key Points
• Key Decisions Made
• Action Items / Next Steps
${companyName ? `\nCompany: ${companyName}` : ""}${contactName ? `\nContact: ${contactName}` : ""}${channel ? `\nChannel: ${channel}` : ""}${purpose ? `\nPurpose: ${purpose}` : ""}${outcome ? `\nOutcome: ${outcome}` : ""}

Raw Notes:
"""
${String(notes).trim()}
"""

Provide ONLY the formatted clean bullet text without any meta-commentary, markdown headers (e.g., do not use '#' symbols or triple backticks), or intro phrases. Keep it direct and professional.`;
      } else if (action === "draft_whatsapp") {
        prompt = `You are a professional B2B client relation manager.
Generate a friendly, concise, and professional 2-sentence WhatsApp follow-up message to send to the client.
Context details:
- Client / Company: ${companyName || "valued partner"}
${contactName ? `- Contact Person: ${contactName}\n` : ""}${purpose ? `- Purpose: ${purpose}\n` : ""}${outcome ? `- Outcome: ${outcome}\n` : ""}- Key Discussion Notes: ${String(notes).trim()}
${followupDate ? `- Scheduled Follow-Up Date: ${followupDate}\n` : ""}${salespersonName ? `- Sender: ${salespersonName}\n` : ""}
Rules for the message:
1. Exactly 1 to 2 sentences.
2. Friendly, polite, professional, and clear.
3. Express appreciation for the discussion and confirm the agreed next step or follow-up date if available.
4. Do NOT include email subject lines, hashtags, bracketed placeholders like [Name], or formal letter salutations.
5. Provide ONLY the final message text to be sent directly on WhatsApp.`;
      } else {
        return res.status(400).json({ error: "Invalid action specified." });
      }

      const response = await retryWithBackoffAndFallback((modelName) =>
        ai.models.generateContent({
          model: modelName,
          contents: prompt,
          config: {
            maxOutputTokens: 1024,
          },
        })
      );

      const resultText = response.text ? response.text.trim() : "";
      return res.json({ result: resultText });
    } catch (error: any) {
      console.error("[quick-assist error]", error);
      const errMsg = error?.message || "AI Assist processing failed.";
      const isAuthError =
        error?.status === 401 ||
        error?.status === 403 ||
        errMsg.includes("401") ||
        errMsg.includes("UNAUTHENTICATED");
      const isQuotaError =
        error?.status === 429 ||
        errMsg.includes("429") ||
        errMsg.includes("Quota") ||
        errMsg.includes("RESOURCE_EXHAUSTED");

      res.status(isAuthError ? 401 : isQuotaError ? 429 : 500).json({
        error: isAuthError
          ? "Gemini API key is invalid or missing."
          : isQuotaError
          ? "Gemini API quota exceeded. Please configure a personal API key."
          : errMsg,
        isAuthError,
        isQuotaError,
      });
    }
  });

  // AI Catalog & Product Extractor Route (Datasheets, Price Lists, Excel & Raw Specs)
  app.post("/api/gemini/extract-catalog-products", async (req, res) => {
    try {
      const customUserKey = req.headers["x-user-gemini-api-key"] as string | undefined;
      const ai = getGeminiClient(customUserKey);
      if (!ai) {
        return res.status(401).json({
          error: "No active Gemini API Key found. Please enter your personal API key in Settings or AI Studio.",
          isApiKeyMissing: true,
        });
      }

      const {
        fileName,
        mimeType,
        content,
        isBase64,
        existingCategories = [],
        existingParentFamilies = [],
        workspaceCatalogGuidelines = "",
        preferredModel = "auto",
        scanMode = "fast",
      } = req.body;

      if (!content) {
        return res.status(400).json({ error: "Missing file or text content to analyze." });
      }

      const normalizedScanMode: "fast" | "deep" = scanMode === "deep" ? "deep" : "fast";
      const base64Payload =
        isBase64 && typeof content === "string" && content.includes(",")
          ? content.split(",")[1]
          : content;
      const filePart = isBase64
        ? {
            inlineData: {
              mimeType: mimeType || "image/jpeg",
              data: base64Payload,
            },
          }
        : {
            text: `Source File: ${fileName || "Pasted_Catalog_Data.txt"}\n\nRaw Content / Specification Table:\n${content}`,
          };

      const systemInstruction = getCatalogExtractionSystemPrompt({
        existingCategories: Array.isArray(existingCategories) ? existingCategories : [],
        existingParentFamilies: Array.isArray(existingParentFamilies) ? existingParentFamilies : [],
        workspaceCatalogGuidelines: String(workspaceCatalogGuidelines || ""),
      });

      const defaultCascade =
        normalizedScanMode === "deep"
          ? [...DEEP_MODEL_CASCADE, "gemini-2.5-flash"]
          : [...DEFAULT_MODEL_CASCADE, "gemini-3-flash-preview"];

      const modelsPool = Array.from(
        new Set(
          preferredModel && preferredModel !== "auto"
            ? [preferredModel, ...defaultCascade.filter((m) => m !== preferredModel)]
            : defaultCascade
        )
      );

      let usedModel = modelsPool[0];
      const response = await retryWithBackoffAndFallback(async (modelName) => {
        usedModel = modelName;
        const generationConfig = buildCompatibleGenerationConfig(modelName, normalizedScanMode);
        return ai.models.generateContent({
          model: modelName,
          contents: [
            filePart,
            {
              text: "Extract all products, variant families, technical specification attributes, pricing, and BOM sub-components into the required JSON format.",
            },
          ],
          config: {
            systemInstruction,
            ...generationConfig,
          },
        });
      }, modelsPool);

      const rawText = (response.text || "{}").trim();
      let parsedData: any = {};
      try {
        parsedData = JSON.parse(rawText);
      } catch {
        const stripped = rawText.replace(/^```json\n?/i, "").replace(/\n?```$/i, "").trim();
        parsedData = JSON.parse(stripped);
      }

      return res.json({
        ...parsedData,
        _ai_model_used: usedModel,
      });
    } catch (error: any) {
      console.error("[extract-catalog-products error]", error);
      const errMsg = String(error?.message || "Failed to extract catalog products.");
      const isAuthError =
        error?.status === 401 ||
        error?.status === 403 ||
        errMsg.includes("401") ||
        errMsg.includes("UNAUTHENTICATED");
      const isQuotaError =
        error?.status === 429 ||
        errMsg.includes("429") ||
        errMsg.includes("Quota") ||
        errMsg.includes("RESOURCE_EXHAUSTED");

      return res.status(isAuthError ? 401 : isQuotaError ? 429 : 500).json({
        error: errMsg,
        isAuthError,
        isQuotaError,
      });
    }
  });

  // Server-side Gemini API Health & Ping Diagnostics Route
  app.post("/api/gemini/health-check", async (req, res) => {
    const startTime = Date.now();
    try {
      const customUserKey = req.headers["x-user-gemini-api-key"] as string | undefined;
      const ai = getGeminiClient(customUserKey);
      if (!ai) {
        return res.status(401).json({
          ok: false,
          error: "No active Gemini API key is configured on the server. Set GEMINI_API_KEY in Settings > Secrets or add a personal key.",
          isApiKeyMissing: true,
          latencyMs: Date.now() - startTime,
        });
      }

      const healthModelsPool = Array.from(
        new Set([
          ...DEFAULT_MODEL_CASCADE,
          "gemini-3-flash-preview",
          "gemini-3.1-flash-lite-preview",
          "gemini-2.5-flash",
        ])
      );

      let connectedModel = healthModelsPool[0];
      const response = await retryWithBackoffAndFallback((modelName) => {
        connectedModel = modelName;
        return ai.models.generateContent({
          model: modelName,
          contents: "PING_API_KEY_HEALTH_TEST. Just reply 'OK'.",
          config: {
            maxOutputTokens: 16,
          },
        });
      }, healthModelsPool);

      const reply = (response.text || "").trim();
      const latencyMs = Date.now() - startTime;
      if (!reply) {
        return res.status(502).json({
          ok: false,
          error: "Empty response from Gemini.",
          latencyMs,
        });
      }

      return res.json({
        ok: true,
        model: connectedModel,
        latencyMs,
        keySource: customUserKey?.trim() ? "personal" : "server",
      });
    } catch (error: any) {
      const latencyMs = Date.now() - startTime;
      const errMsg = String(error?.message || "Connection error while communicating with Gemini API.");
      const isAuthError =
        error?.status === 401 ||
        error?.status === 403 ||
        errMsg.includes("401") ||
        errMsg.includes("UNAUTHENTICATED");
      const isQuotaError =
        error?.status === 429 ||
        errMsg.includes("429") ||
        errMsg.includes("Quota") ||
        errMsg.includes("RESOURCE_EXHAUSTED");

      return res.status(isAuthError ? 401 : isQuotaError ? 429 : 500).json({
        ok: false,
        error: errMsg,
        isAuthError,
        isQuotaError,
        latencyMs,
      });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
