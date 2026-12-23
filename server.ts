import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import dotenv from "dotenv";
import {
  createGeminiAuthMiddleware,
  createGeminiRateLimiter,
  handleExtractEnquiry,
  handleQuickAssist,
  handleExtractCatalogProducts,
  handleHealthCheck,
} from "./api/_lib/geminiHandlers.js";

dotenv.config();

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json({ limit: "15mb" }));

  const geminiAuthMiddleware = createGeminiAuthMiddleware();
  const geminiRateLimitMiddleware = createGeminiRateLimiter({
    maxRequests: 20,
    windowMs: 60_000,
  });

  // Enforce POST-only JSON responses on /api/gemini/* before auth/rate-limit middleware
  app.use("/api/gemini", (req, res, next) => {
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST");
      return res.status(405).json({
        error: `Method ${req.method} Not Allowed. Use POST.`,
      });
    }
    return next();
  });

  // Require verified Firebase Auth ID token + per-user sliding-window rate limit on all /api/gemini/* routes
  app.use("/api/gemini", geminiAuthMiddleware, geminiRateLimitMiddleware);

  // Shared Gemini API Routes (identical handlers run on Express and Vercel Serverless Functions)
  app.post("/api/gemini/extract-enquiry", (req, res) => {
    void handleExtractEnquiry(req, res);
  });
  app.post("/api/gemini/quick-assist", (req, res) => {
    void handleQuickAssist(req, res);
  });
  app.post("/api/gemini/extract-catalog-products", (req, res) => {
    void handleExtractCatalogProducts(req, res);
  });
  app.post("/api/gemini/health-check", (req, res) => {
    void handleHealthCheck(req, res);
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
