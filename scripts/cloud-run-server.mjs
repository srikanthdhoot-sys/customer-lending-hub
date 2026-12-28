import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ssr from "../.output/server/_ssr/ssr.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, "..", ".output", "public");
const port = Number(process.env["PORT"] || 8080);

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
    const body = hasBody
      ? await new Promise((resolve, reject) => {
          const chunks = [];
          req.on("data", (c) => chunks.push(c));
          req.on("end", () => resolve(Buffer.concat(chunks)));
          req.on("error", reject);
        })
      : undefined;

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
