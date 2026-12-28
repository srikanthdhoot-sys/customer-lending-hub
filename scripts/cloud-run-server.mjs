import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ssr from "../.output/server/_ssr/ssr.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, "..", ".output", "public");
const port = Number(process.env["PORT"] || 8080);

const FIREBASE_CONFIG_PATH = path.join(__dirname, "..", "firebase-applet-config.json");
let firebaseWebApiKey = process.env["FIREBASE_WEB_API_KEY"] || "";
try {
  if (!firebaseWebApiKey && fs.existsSync(FIREBASE_CONFIG_PATH)) {
    const parsed = JSON.parse(fs.readFileSync(FIREBASE_CONFIG_PATH, "utf8"));
    firebaseWebApiKey = typeof parsed?.apiKey === "string" ? parsed.apiKey : "";
  }
} catch {
  // Handled gracefully when /api/scan-ledger checks auth.
}

const MIME = {
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".map": "application/json",
};

const MAX_SCAN_BODY_BYTES = 8 * 1024 * 1024;
const ALLOWED_SCAN_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);

function sendJson(res, status, payload) {
  const buf = Buffer.from(JSON.stringify(payload), "utf8");
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": buf.length,
    "cache-control": "no-store",
  });
  res.end(buf);
}

async function verifyFirebaseBearerToken(authHeader) {
  if (!authHeader || !authHeader.startsWith("Bearer ")) return null;
  const idToken = authHeader.slice(7).trim();
  if (!idToken || !firebaseWebApiKey) return null;
  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseWebApiKey)}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ idToken }),
      },
    );
    if (!resp.ok) return null;
    const data = await resp.json();
    const uid = data?.users?.[0]?.localId;
    return typeof uid === "string" && uid.length > 0 ? uid : null;
  } catch {
    return null;
  }
}

async function readBodyBuffer(req, maxBytes) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      throw Object.assign(new Error("Request body too large."), { statusCode: 413 });
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function handleScanLedger(req, res) {
  if (req.method !== "POST") {
    sendJson(res, 405, { error: "Method not allowed." });
    return;
  }

  const uid = await verifyFirebaseBearerToken(req.headers.authorization);
  if (!uid) {
    sendJson(res, 401, {
      error: "Please sign in with Google to use automatic camera scan.",
      code: "AUTH_REQUIRED",
    });
    return;
  }

  const geminiKey = process.env["GEMINI_API_KEY"] || "";
  if (!geminiKey) {
    sendJson(res, 503, {
      error:
        "Automatic handwriting reading needs a free Gemini API key configured on Cloud Run (GEMINI_API_KEY). You can still view the photo above and add rows manually.",
      code: "MISSING_API_KEY",
    });
    return;
  }

  let body;
  try {
    const raw = await readBodyBuffer(req, MAX_SCAN_BODY_BYTES);
    body = JSON.parse(raw.toString("utf8"));
  } catch (err) {
    const status = err?.statusCode === 413 ? 413 : 400;
    sendJson(res, status, { error: status === 413 ? "Photo is too large." : "Invalid JSON body." });
    return;
  }

  const imageBase64 = typeof body?.imageBase64 === "string" ? body.imageBase64.trim() : "";
  const mimeType = typeof body?.mimeType === "string" ? body.mimeType.trim().toLowerCase() : "";
  if (!imageBase64 || !ALLOWED_SCAN_MIMES.has(mimeType)) {
    sendJson(res, 400, { error: "Upload a valid JPG, PNG, or WebP photo." });
    return;
  }

  const firmName = typeof body?.firmName === "string" ? body.firmName.slice(0, 80) : "RF";
  const defaultRate = Number.isFinite(Number(body?.defaultRate)) ? Number(body.defaultRate) : 12;
  const defaultMonths =
    Number.isFinite(Number(body?.defaultMonths)) && Number(body.defaultMonths) > 0
      ? Math.floor(Number(body.defaultMonths))
      : 12;
  const pagePrefix = typeof body?.pagePrefix === "string" ? body.pagePrefix.slice(0, 60) : "";

  const prompt = [
    `You are transcribing a handwritten or printed Indian lending paper ledger page for "${firmName}".`,
    "Extract EVERY customer/loan entry visible on this page into JSON matching the schema below.",
    "Rules:",
    "- Handwriting may be in English, Hindi, or Marathi. Transliterate names accurately to clean English letters if clear, otherwise keep original script.",
    "- Dates are usually Indian format (DD/MM/YYYY or DD/MM/YY). Convert to YYYY-MM-DD when confident; otherwise leave empty string.",
    "- Include any page/folio number written at the top corner or margin in page_ref.",
    pagePrefix ? `- Page/book prefix hint: "${pagePrefix}".` : "",
    `- If annual interest rate is not written, leave null (app defaults to ${defaultRate}%/yr).`,
    `- If loan tenure in months is not written, leave null (app defaults to ${defaultMonths} months).`,
    "- Count completed/ticked/marked EMI installments for emis_paid as an integer (0 if none shown).",
    "- NEVER invent or guess unclear digits. Set confidence to 'low' or 'medium' and explain briefly in warning whenever a name, amount, phone, or date is hard to read.",
    '- Output strictly JSON: { "page_title": "...", "rows": [ { "name": "", "page_ref": "", "phone": "", "alt_phone": "", "address": "", "id_proof": "", "guarantor_name": "", "guarantor_phone": "", "notes": "", "principal": null, "annual_rate": null, "months": null, "start_date": "", "emis_paid": 0, "confidence": "high|medium|low", "warning": "" } ] }',
  ]
    .filter(Boolean)
    .join("\n");

  const model = process.env["GEMINI_MODEL"] || "gemini-2.5-flash";
  const upstreamUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(geminiKey)}`;

  try {
    const upstream = await fetch(upstreamUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [{ text: prompt }, { inline_data: { mime_type: mimeType, data: imageBase64 } }],
          },
        ],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: "application/json",
        },
      }),
    });

    if (!upstream.ok) {
      const errText = await upstream.text().catch(() => "");
      console.error("Gemini scan failed:", upstream.status, errText.slice(0, 300));
      sendJson(res, 502, {
        error:
          upstream.status === 400 || upstream.status === 403
            ? "Gemini API key was rejected or quota exceeded. Check GEMINI_API_KEY on Cloud Run."
            : "Could not read the ledger photo right now. Please try again.",
      });
      return;
    }

    const result = await upstream.json();
    const text = result?.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
    if (!text) {
      sendJson(res, 200, { page_title: "", rows: [] });
      return;
    }
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      const match = /\{[\s\S]*\}/.exec(text);
      parsed = match ? JSON.parse(match[0]) : { rows: [] };
    }
    const rows = Array.isArray(parsed?.rows) ? parsed.rows.slice(0, 100) : [];
    const pageTitle = typeof parsed?.page_title === "string" ? parsed.page_title.slice(0, 100) : "";
    sendJson(res, 200, { page_title: pageTitle, rows });
  } catch (err) {
    console.error("Scan ledger error:", err);
    sendJson(res, 502, { error: "Scan request failed. Please try again." });
  }
}

function safePublicPath(urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  const normalized = path.normalize(decoded).replace(/^(\.\.[/\\])+/, "");
  const full = path.join(publicDir, normalized);
  if (!full.startsWith(publicDir + path.sep) && full !== publicDir) return null;
  return full;
}

const server = http.createServer(async (req, res) => {
  try {
    const rawUrl = req.url || "/";
    const host = req.headers.host || `localhost:${port}`;
    const proto = req.headers["x-forwarded-proto"] || "http";
    const fullUrl = new URL(rawUrl, `${proto}://${host}`);

    if (fullUrl.pathname === "/api/scan-ledger") {
      await handleScanLedger(req, res);
      return;
    }

    // Serve static assets directly from .output/public
    if (req.method === "GET" || req.method === "HEAD") {
      const candidate = safePublicPath(fullUrl.pathname);
      if (candidate && candidate !== publicDir && fs.existsSync(candidate)) {
        const stat = fs.statSync(candidate);
        if (stat.isFile()) {
          const ext = path.extname(candidate).toLowerCase();
          res.writeHead(200, {
            "content-type": MIME[ext] || "application/octet-stream",
            "content-length": stat.size,
            "cache-control": fullUrl.pathname.startsWith("/assets/")
              ? "public, max-age=31536000, immutable"
              : "public, max-age=300",
          });
          if (req.method === "HEAD") {
            res.end();
            return;
          }
          fs.createReadStream(candidate).pipe(res);
          return;
        }
      }
    }

    // Forward dynamic requests to TanStack Start SSR fetch handler
    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) {
      if (Array.isArray(value)) {
        for (const v of value) headers.append(key, v);
      } else if (value !== undefined) {
        headers.set(key, value);
      }
    }
    const hasBody = req.method !== "GET" && req.method !== "HEAD";
    const body = hasBody ? await readBodyBuffer(req, MAX_SCAN_BODY_BYTES) : undefined;

    const webReq = new Request(fullUrl.toString(), {
      method: req.method,
      headers,
      ...(hasBody ? { body } : {}),
    });
    const webRes = await ssr.fetch(webReq, {}, { waitUntil: () => {} });
    const outHeaders = {};
    webRes.headers.forEach((v, k) => {
      outHeaders[k] = v;
    });
    res.writeHead(webRes.status, outHeaders);
    const buf = Buffer.from(await webRes.arrayBuffer());
    res.end(buf);
  } catch (err) {
    console.error("Cloud Run server error:", err);
    res.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
    res.end("Internal Server Error");
  }
});

server.listen(port, "0.0.0.0", () => {
  console.log(`Rameshwari Financiers listening on http://0.0.0.0:${port}`);
});
