/**
 * Shared server-side Gemini API handlers used by both:
 *  - Express (`server.ts` for AI Studio / Cloud Run / local Node)
 *  - Vercel Serverless Functions (`api/gemini/*.ts`)
 *
 * Single source of truth for Firebase Auth verification, sliding-window rate limiting,
 * BYOK (`x-user-gemini-api-key`) + `process.env.GEMINI_API_KEY` client resolution,
 * Auto-Cascade model fallback, client-abort awareness, and JSON error formatting.
 */
import fs from "node:fs";
import path from "node:path";
import { GoogleGenAI } from "@google/genai";
import {
  createFirebaseAuthMiddleware,
  createGeminiRateLimitMiddleware,
  shouldAllowFaultSimulation,
  verifyFirebaseIdToken,
  type AuthenticatedRequest,
  type VerifiedFirebaseUser,
} from "../../src/utils/serverAuth.js";
import {
  getExtractionSystemPrompt,
  getCatalogExtractionSystemPrompt,
  getCompanyScanSystemPrompt,
  DEFAULT_MODEL_CASCADE,
  DEEP_MODEL_CASCADE,
  buildCompatibleGenerationConfig,
} from "../../src/utils/aiExtractionPrompt.js";
import { normalizeExtractedLineItems } from "../../src/utils/aiExtractionNormalizer.js";
import { parseAndRepairGeminiJson } from "../../src/utils/aiJsonRepair.js";

export interface GeminiApiRequest {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: any;
  ip?: string;
  socket?: { remoteAddress?: string };
  aborted?: boolean;
  on?: (event: string, listener: (...args: any[]) => void) => any;
  off?: (event: string, listener: (...args: any[]) => void) => any;
  removeListener?: (event: string, listener: (...args: any[]) => void) => any;
  authUser?: {
    uid: string;
    email?: string;
  };
}

export interface GeminiApiResponse {
  statusCode?: number;
  writableEnded?: boolean;
  headersSent?: boolean;
  setHeader: (name: string, value: string | string[]) => any;
  status: (code: number) => GeminiApiResponse;
  json: (payload: any) => any;
  on?: (event: string, listener: (...args: any[]) => void) => any;
  off?: (event: string, listener: (...args: any[]) => void) => any;
  removeListener?: (event: string, listener: (...args: any[]) => void) => any;
}

export type GeminiRouteHandler = (
  req: GeminiApiRequest,
  res: GeminiApiResponse
) => Promise<any> | any;

export const PLACEHOLDER_API_KEYS = new Set([
  "MY_GEMINI_API_KEY",
  "YOUR_GEMINI_API_KEY",
  "placeholder",
]);

let cachedConfigProjectId: string | null = null;

function loadFirebaseProjectIdFromConfig(): string {
  if (cachedConfigProjectId !== null) {
    return cachedConfigProjectId;
  }

  const candidatePaths: string[] = [
    path.resolve(process.cwd(), "firebase-applet-config.json"),
  ];
  if (process.env.LAMBDA_TASK_ROOT) {
    candidatePaths.push(
      path.resolve(process.env.LAMBDA_TASK_ROOT, "firebase-applet-config.json")
    );
  }
  if (typeof __dirname === "string") {
    candidatePaths.push(
      path.resolve(__dirname, "../firebase-applet-config.json"),
      path.resolve(__dirname, "../../firebase-applet-config.json")
    );
  }

  for (const configPath of candidatePaths) {
    try {
      if (!fs.existsSync(configPath)) continue;
      const raw = fs.readFileSync(configPath, "utf8");
      const parsed = JSON.parse(raw) as { projectId?: unknown };
      if (typeof parsed?.projectId === "string" && parsed.projectId.trim()) {
        cachedConfigProjectId = parsed.projectId.trim();
        return cachedConfigProjectId;
      }
    } catch {
      // Try next candidate path silently
    }
  }

  cachedConfigProjectId = "";
  return cachedConfigProjectId;
}

const DEPRECATED_GEMINI_MODELS = new Set([
  "gemini-4-argon",
  "gemini-2.5-flash",
  "gemini-3.8-flash",
  "gemini-3.6-flash",
  "gemini-3-flash-preview",
  "gemini-3.1-flash-lite-preview",
  "gemini-2.0-flash",
  "gemini-1.5-flash",
  "gemini-1.5-pro",
]);

function sanitizePreferredModel(preferredModel: unknown): string {
  const normalized = typeof preferredModel === "string" ? preferredModel.trim() : "";
  if (!normalized || normalized === "auto" || DEPRECATED_GEMINI_MODELS.has(normalized)) {
    return "auto";
  }
  return normalized;
}

export function resolveFirebaseProjectId(env: Record<string, string | undefined> = process.env): string {
  return (
    env.FIREBASE_PROJECT_ID ||
    env.GOOGLE_CLOUD_PROJECT ||
    env.GCLOUD_PROJECT ||
    loadFirebaseProjectIdFromConfig() ||
    ""
  ).trim();
}

export function getSingleHeader(
  headers: Record<string, string | string[] | undefined> | undefined,
  name: string
): string | undefined {
  if (!headers) return undefined;
  const target = name.toLowerCase();
  const direct = headers[target] ?? headers[name];
  if (Array.isArray(direct)) return direct[0];
  if (typeof direct === "string") return direct;
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === target) {
      return Array.isArray(value) ? value[0] : value;
    }
  }
  return undefined;
}

/**
 * Resolves the effective Gemini API key:
 *  1. Optional BYOK user key (`x-user-gemini-api-key` header)
 *  2. Server environment key (`process.env.GEMINI_API_KEY`)
 * Rejects empty strings and default placeholder tokens.
 */
export function resolveGeminiApiKey(
  customKey?: string,
  envKey: string | undefined = process.env.GEMINI_API_KEY
): string | null {
  const candidate = (customKey?.trim() || envKey?.trim() || "").trim();
  if (!candidate || PLACEHOLDER_API_KEYS.has(candidate)) {
    return null;
  }
  return candidate;
}

/**
 * Lazily initializes a GoogleGenAI client with custom BYOK key or `process.env.GEMINI_API_KEY`.
 */
export function getGeminiClient(customKey?: string): GoogleGenAI | null {
  const rawKey = resolveGeminiApiKey(customKey);
  if (!rawKey) {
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
}

/**
 * Parses request JSON body consistently across Express (pre-parsed object) and
 * Vercel Serverless / Node IncomingMessage (object, JSON string, Buffer, or stream).
 */
export async function parseJsonBody(req: GeminiApiRequest): Promise<Record<string, any>> {
  const existing = req.body;
  if (existing !== undefined && existing !== null) {
    if (typeof existing === "object" && !Buffer.isBuffer(existing)) {
      return existing;
    }
    const rawStr = Buffer.isBuffer(existing) ? existing.toString("utf8") : String(existing);
    if (!rawStr.trim()) return {};
    return JSON.parse(rawStr);
  }

  // Fallback for raw readable streams if bodyParser did not populate req.body
  if (typeof req.on === "function") {
    const chunks: Buffer[] = [];
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const onData = (chunk: Buffer | string) => {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, "utf8"));
      };
      const onEnd = () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      };
      const onError = (err: any) => {
        if (!settled) {
          settled = true;
          reject(err);
        }
      };
      req.on?.("data", onData);
      req.on?.("end", onEnd);
      req.on?.("error", onError);
    });
    const rawStr = Buffer.concat(chunks).toString("utf8").trim();
    if (!rawStr) return {};
    return JSON.parse(rawStr);
  }

  return {};
}

/**
 * Tracks client disconnect cleanly without false positives from Node 18+ `req.on('close')`
 * firing after the POST body finishes reading.
 */
function createClientAbortTracker(req: GeminiApiRequest, res: GeminiApiResponse) {
  let aborted = Boolean(req.aborted);

  const onReqAborted = () => {
    aborted = true;
  };
  const onResClose = () => {
    if (!res.writableEnded) {
      aborted = true;
    }
  };

  req.on?.("aborted", onReqAborted);
  res.on?.("close", onResClose);

  return {
    isAborted: () => aborted || Boolean(req.aborted),
    cleanup: () => {
      req.off?.("aborted", onReqAborted);
      req.removeListener?.("aborted", onReqAborted);
      res.off?.("close", onResClose);
      res.removeListener?.("close", onResClose);
    },
  };
}

class RequestAbortedError extends Error {
  constructor() {
    super("Client aborted request");
    this.name = "AbortError";
  }
}

/**
 * Exponential backoff retries on transient/unavailable errors with model rotation pool support
 * and client-abort short-circuiting.
 */
export async function retryWithBackoffAndFallback<T>(
  fn: (modelName: string) => Promise<T>,
  modelsPool: string[] = [...DEFAULT_MODEL_CASCADE],
  retries = modelsPool.length,
  delayMs = 400,
  isAborted?: () => boolean
): Promise<T> {
  let attempt = 0;
  while (true) {
    if (isAborted?.()) {
      throw new RequestAbortedError();
    }
    const currentModel = modelsPool[attempt % modelsPool.length];
    try {
      return await fn(currentModel);
    } catch (error: any) {
      if (isAborted?.()) {
        throw new RequestAbortedError();
      }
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

      const isMalformedJson =
        error instanceof SyntaxError || error?.name === "SyntaxError";

      const isTransient =
        isNotFound ||
        isMalformedJson ||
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
      const waitMs = isNotFound || isMalformedJson ? Math.min(delayMs, 100) : delayMs;
      console.warn(
        `[retryWithBackoff] Recoverable error on "${currentModel}" (attempt ${attempt}/${retries}). Switching to fallback model "${nextModel}" and retrying in ${waitMs}ms... Error: ${errMsg}`
      );
      await new Promise((resolve) => setTimeout(resolve, waitMs));
      if (isAborted?.()) {
        throw new RequestAbortedError();
      }
      if (!isNotFound && !isMalformedJson) {
        delayMs *= 2;
      }
    }
  }
}

export function createGeminiAuthMiddleware(
  expectedProjectId: string = resolveFirebaseProjectId(),
  verifyFn: (token: string, projectId: string) => Promise<VerifiedFirebaseUser> = verifyFirebaseIdToken
) {
  return createFirebaseAuthMiddleware(expectedProjectId, verifyFn);
}

export function createGeminiRateLimiter(options?: { maxRequests?: number; windowMs?: number }) {
  return createGeminiRateLimitMiddleware({
    maxRequests: options?.maxRequests ?? 20,
    windowMs: options?.windowMs ?? 60_000,
  });
}

// Default module-scoped middlewares shared across Vercel warm invocations
const defaultAuthMiddleware = createGeminiAuthMiddleware();
const defaultRateLimitMiddleware = createGeminiRateLimiter();

function runMiddleware(
  middleware: (req: any, res: any, next: () => void) => any,
  req: GeminiApiRequest,
  res: GeminiApiResponse
): Promise<boolean> {
  return new Promise((resolve, reject) => {
    let nextCalled = false;
    const next = () => {
      nextCalled = true;
      resolve(true);
    };
    Promise.resolve(middleware(req, res, next))
      .then(() => {
        if (!nextCalled) {
          resolve(false);
        }
      })
      .catch(reject);
  });
}

/**
 * Wraps a Gemini route handler for Vercel Serverless Functions (or standalone invocation) with:
 *  1. Strict POST-only method guard (405 JSON with Allow: POST)
 *  2. Verified Firebase Auth ID token enforcement (401 JSON)
 *  3. Per-user sliding-window rate limiting (429 JSON with Retry-After)
 *  4. Top-level JSON error guard (never returns HTML)
 */
export function createProtectedGeminiHandler(
  handler: GeminiRouteHandler,
  options?: {
    expectedProjectId?: string;
    verifyFn?: (token: string, projectId: string) => Promise<VerifiedFirebaseUser>;
    rateLimit?: { maxRequests?: number; windowMs?: number };
  }
): GeminiRouteHandler {
  const authMiddleware =
    options?.expectedProjectId || options?.verifyFn
      ? createGeminiAuthMiddleware(
          options.expectedProjectId ?? resolveFirebaseProjectId(),
          options.verifyFn ?? verifyFirebaseIdToken
        )
      : defaultAuthMiddleware;

  const rateLimitMiddleware = options?.rateLimit
    ? createGeminiRateLimiter(options.rateLimit)
    : defaultRateLimitMiddleware;

  return async (req: GeminiApiRequest, res: GeminiApiResponse) => {
    try {
      const method = String(req.method || "GET").toUpperCase();
      if (method !== "POST") {
        res.setHeader("Allow", "POST");
        return res.status(405).json({
          error: `Method ${method} Not Allowed. Use POST.`,
        });
      }

      // Normalize IP header fallback for serverless proxies when req.ip is absent
      if (!req.ip) {
        const forwarded = getSingleHeader(req.headers, "x-forwarded-for");
        if (forwarded) {
          req.ip = forwarded.split(",")[0].trim();
        }
      }

      const authPassed = await runMiddleware(authMiddleware, req, res);
      if (!authPassed) return;

      const ratePassed = await runMiddleware(rateLimitMiddleware, req, res);
      if (!ratePassed) return;

      return await handler(req, res);
    } catch (err: any) {
      if (res.writableEnded || res.headersSent) return;
      console.error("[geminiHandlers] Unhandled route error:", err);
      return res.status(500).json({
        error: err?.message || "Internal server error processing AI request.",
      });
    }
  };
}

// ============================================================================
// 1. POST /api/gemini/extract-enquiry
// ============================================================================
export const handleExtractEnquiry: GeminiRouteHandler = async (req, res) => {
  const requestStartTime = Date.now();
  let filePrepareTime = 0;
  let geminiApiTime = 0;
  let resultParseTime = 0;
  const abortTracker = createClientAbortTracker(req, res);

  try {
    // Fault-injection simulation headers are strictly gated to non-production environments
    if (shouldAllowFaultSimulation(process.env.NODE_ENV)) {
      const simGeminiError = getSingleHeader(req.headers, "x-simulate-gemini-error") === "true";
      const rawSimLatencyMs = parseInt(
        getSingleHeader(req.headers, "x-simulate-latency") || "0",
        10
      );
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
          error:
            "429 Quota Exceeded: Gemini API is out of tokens or rate limited. Please check your AI quota or try again later.",
          __performance: {
            filePrepareTimeMs: 0,
            geminiApiTimeMs: 0,
            totalServerTimeMs: Date.now() - requestStartTime,
            error: true,
          },
        });
      }
    }

    const customUserKey = getSingleHeader(req.headers, "x-user-gemini-api-key");
    const ai = getGeminiClient(customUserKey);
    if (!ai) {
      console.warn(`[geminiHandlers] Gemini API key is missing or set to placeholder value.`);
      return res.status(401).json({
        error:
          "No active Gemini API Key found. Please enter your personal API key in Settings or AI Studio.",
        isApiKeyMissing: true,
        __performance: {
          filePrepareTimeMs: 0,
          geminiApiTimeMs: 0,
          totalServerTimeMs: Date.now() - requestStartTime,
          error: true,
        },
      });
    }

    let body: Record<string, any>;
    try {
      body = await parseJsonBody(req);
    } catch {
      return res.status(400).json({ error: "Invalid JSON request body." });
    }

    console.log(`\n=== [AI EXTRACTION DIAGNOSTIC START] ===`);
    console.log(`[1/5] Incoming payload received. Timestamp: ${new Date().toISOString()}`);

    const {
      mode = "enquiry",
      fileName,
      mimeType,
      content,
      isBase64,
      attachments,
      salespersons,
      industryOptions,
      preferredModel = "auto",
      scanMode = "fast",
    } = body;

    const isCompanyScanMode = mode === "company_scan";
    const normalizedScanMode: "fast" | "deep" = scanMode === "deep" ? "deep" : "fast";

    const prepareStart = Date.now();
    let contentParts: Array<Record<string, any>> = [];

    if (isCompanyScanMode) {
      const rawAttachments: Array<{
        fileName?: string;
        mimeType?: string;
        content?: string;
        isBase64?: boolean;
      }> =
        Array.isArray(attachments) && attachments.length > 0
          ? attachments
          : content
          ? [{ fileName, mimeType, content, isBase64 }]
          : [];

      // Cap at max 3 parts (e.g. front + back of business card + optional text note)
      const validAttachments = rawAttachments
        .filter(
          (att) =>
            att &&
            typeof att === "object" &&
            typeof att.content === "string" &&
            att.content.trim().length > 0
        )
        .slice(0, 3);

      if (validAttachments.length === 0) {
        console.error(`[ERROR] Missing company scan attachment or text content to analyze.`);
        return res
          .status(400)
          .json({ error: "Missing company scan attachment or text content to analyze" });
      }

      const totalPayloadKb = (
        validAttachments.reduce((sum, att) => sum + String(att.content || "").length, 0) / 1024
      ).toFixed(2);
      console.log(
        `[2/5] Company scan payload: parts=${validAttachments.length}, totalSize=${totalPayloadKb} KB, scanMode=${normalizedScanMode}`
      );

      contentParts = validAttachments.map((att, idx) => {
        const attName = att.fileName || `Attachment_${idx + 1}`;
        const attContent = String(att.content || "");
        if (att.isBase64) {
          const base64Payload = attContent.includes(",")
            ? attContent.split(",")[1]
            : attContent;
          return {
            inlineData: {
              mimeType: att.mimeType || "image/jpeg",
              data: base64Payload,
            },
          };
        }
        return {
          text: `Document Name: ${attName}\n\nDocument Plain Text:\n${attContent}`,
        };
      });
    } else {
      if (!content) {
        console.error(`[ERROR] Missing file content to analyze.`);
        return res.status(400).json({ error: "Missing file content to analyze" });
      }

      const contentSizeKb = (String(content).length / 1024).toFixed(2);
      console.log(
        `[2/5] File metadata: Name="${fileName}", MimeType="${mimeType}", Size=${contentSizeKb} KB, isBase64=${isBase64}, scanMode=${normalizedScanMode}`
      );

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
      contentParts = [filePart];
    }

    filePrepareTime = Date.now() - prepareStart;
    console.log(`[3/5] File payload prepared in ${filePrepareTime}ms.`);

    const systemInstruction = isCompanyScanMode
      ? getCompanyScanSystemPrompt(Array.isArray(industryOptions) ? industryOptions : undefined)
      : getExtractionSystemPrompt(Array.isArray(salespersons) ? salespersons : []);

    const userPromptText = isCompanyScanMode
      ? "Analyze the attached business card(s), UAE trade license, VAT/TRN certificate, letterhead, or pasted email signature and extract the company and contact details into the exact requested JSON format."
      : "Analyze the attached document or raw Excel copy-pasted text and extract the enquiry details (including any sub_components for packages/sets) into the requested JSON format.";

    const safePreferredModel = sanitizePreferredModel(preferredModel);
    const defaultCascade =
      normalizedScanMode === "deep"
        ? [...DEEP_MODEL_CASCADE]
        : [...DEFAULT_MODEL_CASCADE];
    const modelsPool = Array.from(
      new Set(
        safePreferredModel !== "auto"
          ? [safePreferredModel, ...defaultCascade.filter((m) => m !== safePreferredModel)]
          : defaultCascade
      )
    );

    console.log(
      `[4/5] Initiating ${isCompanyScanMode ? "Track U17 company scan" : "Track S2 extraction"} request to Gemini API (primary: ${modelsPool[0]})...`
    );
    const apiCallStart = Date.now();
    let usedModel = modelsPool[0];
    let jsonRepaired = false;

    const parsedData = await retryWithBackoffAndFallback(
      async (modelName) => {
        usedModel = modelName;
        const generationConfig = buildCompatibleGenerationConfig(modelName, normalizedScanMode);
        const response = await ai.models.generateContent({
          model: modelName,
          contents: [
            ...contentParts,
            {
              text: userPromptText,
            },
          ],
          config: {
            systemInstruction,
            ...generationConfig,
          },
        });
        const rawText = (response.text || "").trim();
        const parsed = parseAndRepairGeminiJson<Record<string, any>>(rawText);
        jsonRepaired = parsed.repaired;
        return parsed.data;
      },
      modelsPool,
      modelsPool.length,
      400,
      abortTracker.isAborted
    );

    if (abortTracker.isAborted()) {
      return;
    }

    geminiApiTime = Date.now() - apiCallStart;
    if (jsonRepaired) {
      console.warn(
        `[5/5] Repaired truncated/malformed JSON returned by "${usedModel}" so extracted fields were preserved.`
      );
    }
    console.log(
      `[5/5] Gemini API call completed successfully in ${geminiApiTime}ms (model: ${usedModel}).`
    );

    const parseStart = Date.now();
    if (
      !isCompanyScanMode &&
      parsedData &&
      typeof parsedData === "object" &&
      Array.isArray(parsedData.line_items)
    ) {
      parsedData.line_items = normalizeExtractedLineItems(parsedData.line_items, {
        globalDeliveryPeriod: parsedData.delivery_period,
      });
    }
    resultParseTime = Date.now() - parseStart;

    const totalElapsedTime = Date.now() - requestStartTime;

    console.log(`\n=== EXTRACTION PERFORMANCE BREAKDOWN ===`);
    console.log(
      `- Request Overhead / File Preparation: ${filePrepareTime}ms (${(
        (filePrepareTime / Math.max(1, totalElapsedTime)) *
        100
      ).toFixed(1)}%)`
    );
    console.log(
      `- Gemini API Endpoint Round-trip: ${geminiApiTime}ms (${(
        (geminiApiTime / Math.max(1, totalElapsedTime)) *
        100
      ).toFixed(1)}%)`
    );
    console.log(
      `- Local JSON Parsing & Track S2 Normalization: ${resultParseTime}ms (${(
        (resultParseTime / Math.max(1, totalElapsedTime)) *
        100
      ).toFixed(1)}%)`
    );
    console.log(`- Total Server Elapsed Duration: ${totalElapsedTime}ms`);
    console.log(`=========================================\n`);

    return res.json({
      ...parsedData,
      _ai_model_used: usedModel,
      __performance: {
        filePrepareTimeMs: filePrepareTime,
        geminiApiTimeMs: geminiApiTime,
        resultParseTimeMs: resultParseTime,
        totalServerTimeMs: totalElapsedTime,
      },
    });
  } catch (error: any) {
    if (error?.name === "AbortError" || abortTracker.isAborted() || res.writableEnded) {
      return;
    }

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
      userFriendlyMessage =
        "Invalid Gemini API Key or authentication credentials (401 Unauthenticated). Please check your GEMINI_API_KEY in AI Studio Settings or enter a personal API key.";
      console.warn(`[geminiHandlers] Gemini API request unauthenticated (401). Key missing or invalid.`);
    } else if (isQuotaError) {
      statusCode = 429;
      userFriendlyMessage =
        "Gemini API quota or prepayment credits depleted (429 Rate Limit/Quota). Please enter your personal Gemini API key in Settings, or use Smart Paste (100% free & offline).";
      console.warn(`[geminiHandlers] Gemini API quota / credits depleted (429/RESOURCE_EXHAUSTED).`);
    } else if (
      errMsg.includes("503") ||
      errMsg.includes("high demand") ||
      errMsg.includes("UNAVAILABLE")
    ) {
      userFriendlyMessage =
        "The Gemini AI model is currently experiencing high demand. Please wait a moment and try clicking Autofill again.";
    } else {
      userFriendlyMessage = error?.message || userFriendlyMessage;
      console.error(`\n=== [AI EXTRACTION DIAGNOSTIC ERROR] ===`);
      console.error(`- Error occurred after: ${totalElapsedTime}ms`);
      console.error(`- Error stack/message:`, error);
      console.error(`=========================================\n`);
    }

    return res.status(statusCode).json({
      error: userFriendlyMessage,
      isAuthError,
      isQuotaError,
      __performance: {
        filePrepareTimeMs: filePrepareTime,
        geminiApiTimeMs: geminiApiTime,
        totalServerTimeMs: totalElapsedTime,
        error: true,
      },
    });
  } finally {
    abortTracker.cleanup();
  }
};

// ============================================================================
// 2. POST /api/gemini/quick-assist
// ============================================================================
export const handleQuickAssist: GeminiRouteHandler = async (req, res) => {
  const abortTracker = createClientAbortTracker(req, res);
  try {
    const customUserKey = getSingleHeader(req.headers, "x-user-gemini-api-key");
    const ai = getGeminiClient(customUserKey);
    if (!ai) {
      return res.status(401).json({
        error:
          "No active Gemini API Key found. Please enter your personal API key in Settings or AI Studio.",
        isApiKeyMissing: true,
      });
    }

    let body: Record<string, any>;
    try {
      body = await parseJsonBody(req);
    } catch {
      return res.status(400).json({ error: "Invalid JSON request body." });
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
    } = body;

    if (!notes || !String(notes).trim()) {
      return res
        .status(400)
        .json({ error: "Please enter or dictate some notes first before using AI Assist." });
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

    const defaultPool = [...DEFAULT_MODEL_CASCADE];
    const response = await retryWithBackoffAndFallback(
      (modelName) => {
        const config: Record<string, any> = {
          maxOutputTokens: 2048,
        };
        if (modelName === "gemini-helium" || modelName.startsWith("gemini-4-")) {
          config.thinkingConfig = { thinkingLevel: "LOW" };
        }
        return ai.models.generateContent({
          model: modelName,
          contents: prompt,
          config,
        });
      },
      defaultPool,
      defaultPool.length,
      400,
      abortTracker.isAborted
    );

    if (abortTracker.isAborted()) return;

    const resultText = response.text ? response.text.trim() : "";
    return res.json({ result: resultText });
  } catch (error: any) {
    if (error?.name === "AbortError" || abortTracker.isAborted() || res.writableEnded) {
      return;
    }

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

    return res.status(isAuthError ? 401 : isQuotaError ? 429 : 500).json({
      error: isAuthError
        ? "Gemini API key is invalid or missing."
        : isQuotaError
        ? "Gemini API quota exceeded. Please configure a personal API key."
        : errMsg,
      isAuthError,
      isQuotaError,
    });
  } finally {
    abortTracker.cleanup();
  }
};

// ============================================================================
// 3. POST /api/gemini/extract-catalog-products
// ============================================================================
export const handleExtractCatalogProducts: GeminiRouteHandler = async (req, res) => {
  const abortTracker = createClientAbortTracker(req, res);
  try {
    const customUserKey = getSingleHeader(req.headers, "x-user-gemini-api-key");
    const ai = getGeminiClient(customUserKey);
    if (!ai) {
      return res.status(401).json({
        error:
          "No active Gemini API Key found. Please enter your personal API key in Settings or AI Studio.",
        isApiKeyMissing: true,
      });
    }

    let body: Record<string, any>;
    try {
      body = await parseJsonBody(req);
    } catch {
      return res.status(400).json({ error: "Invalid JSON request body." });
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
    } = body;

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
          text: `Source File: ${
            fileName || "Pasted_Catalog_Data.txt"
          }\n\nRaw Content / Specification Table:\n${content}`,
        };

    const systemInstruction = getCatalogExtractionSystemPrompt({
      existingCategories: Array.isArray(existingCategories) ? existingCategories : [],
      existingParentFamilies: Array.isArray(existingParentFamilies) ? existingParentFamilies : [],
      workspaceCatalogGuidelines: String(workspaceCatalogGuidelines || ""),
    });

    const safePreferredModel = sanitizePreferredModel(preferredModel);
    const defaultCascade =
      normalizedScanMode === "deep"
        ? [...DEEP_MODEL_CASCADE]
        : [...DEFAULT_MODEL_CASCADE];

    const modelsPool = Array.from(
      new Set(
        safePreferredModel !== "auto"
          ? [safePreferredModel, ...defaultCascade.filter((m) => m !== safePreferredModel)]
          : defaultCascade
      )
    );

    let usedModel = modelsPool[0];
    const parsedData = await retryWithBackoffAndFallback(
      async (modelName) => {
        usedModel = modelName;
        const generationConfig = buildCompatibleGenerationConfig(modelName, normalizedScanMode);
        const response = await ai.models.generateContent({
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
        const rawText = (response.text || "").trim();
        const parsed = parseAndRepairGeminiJson<Record<string, any>>(rawText);
        if (parsed.repaired) {
          console.warn(
            `[extract-catalog-products] Repaired truncated/malformed JSON returned by "${modelName}".`
          );
        }
        return parsed.data;
      },
      modelsPool,
      modelsPool.length,
      400,
      abortTracker.isAborted
    );

    if (abortTracker.isAborted()) return;

    return res.json({
      ...parsedData,
      _ai_model_used: usedModel,
    });
  } catch (error: any) {
    if (error?.name === "AbortError" || abortTracker.isAborted() || res.writableEnded) {
      return;
    }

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
  } finally {
    abortTracker.cleanup();
  }
};

// ============================================================================
// 4. POST /api/gemini/health-check
// ============================================================================
export const handleHealthCheck: GeminiRouteHandler = async (req, res) => {
  const startTime = Date.now();
  const abortTracker = createClientAbortTracker(req, res);
  try {
    const customUserKey = getSingleHeader(req.headers, "x-user-gemini-api-key");
    const ai = getGeminiClient(customUserKey);
    if (!ai) {
      return res.status(401).json({
        ok: false,
        error:
          "No active Gemini API key is configured on the server. Set GEMINI_API_KEY in Settings > Secrets or add a personal key.",
        isApiKeyMissing: true,
        latencyMs: Date.now() - startTime,
      });
    }

    const healthModelsPool = Array.from(new Set([...DEFAULT_MODEL_CASCADE]));

    let connectedModel = healthModelsPool[0];
    const response = await retryWithBackoffAndFallback(
      (modelName) => {
        connectedModel = modelName;
        const config: Record<string, any> = {
          maxOutputTokens: 256,
        };
        if (modelName === "gemini-helium") {
          config.thinkingConfig = { thinkingLevel: "MINIMAL" };
        } else if (modelName.startsWith("gemini-4-")) {
          config.thinkingConfig = { thinkingLevel: "LOW" };
        }
        return ai.models.generateContent({
          model: modelName,
          contents: "PING_API_KEY_HEALTH_TEST. Just reply 'OK'.",
          config,
        });
      },
      healthModelsPool,
      healthModelsPool.length,
      400,
      abortTracker.isAborted
    );

    if (abortTracker.isAborted()) return;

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
    if (error?.name === "AbortError" || abortTracker.isAborted() || res.writableEnded) {
      return;
    }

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
  } finally {
    abortTracker.cleanup();
  }
};

export type { AuthenticatedRequest };
