import { createServer } from "node:http";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { createReadStream, existsSync, watch } from "node:fs";
import { createGzip, gzipSync } from "node:zlib";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(root, "data");
const dataFile = path.join(dataDir, "sync-data.json");
const pdfDir = path.join(root, "pdf");
const port = Number(process.env.PORT || 8082);
const host = process.env.HOST || "0.0.0.0";
const cloudMode = process.env.CLOUD_MODE === "1";

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon"
};

const COMPRESSIBLE_EXTS = new Set([".html", ".css", ".js", ".mjs", ".json", ".webmanifest", ".svg"]);
const ALLOWED_ROOT_FILES = new Set(["index.html", "app.js", "styles.css", "sw.js", "manifest.webmanifest", "favicon.ico"]);
const ALLOWED_STATIC_DIRS = new Set(["assets", "data"]);
const ALLOWED_STATIC_EXTS = new Set(Object.keys(mimeTypes));

async function buildLocalManifests() {
  await mkdir(pdfDir, { recursive: true });
  await renderPdfs();
}

async function renderPdfs() {
  const mod = await import("./scripts/render-pdfs.mjs");
  return mod.renderPdfs();
}

function scheduleBuild(label, task) {
  clearTimeout(scheduleBuild.timers[label]);
  scheduleBuild.timers[label] = setTimeout(async () => {
    try {
      await task();
    } catch (error) {
      console.error(`${label} failed:`, error);
    }
  }, 300);
}
scheduleBuild.timers = {};

function watchLocalDirectory(dir, label, task) {
  if (cloudMode || !existsSync(dir)) return;
  try {
    watch(dir, { recursive: true }, () => scheduleBuild(label, task));
  } catch (error) {
    console.warn(`Watch not available for ${dir}: ${error.message}`);
  }
}

async function readSyncData() {
  try {
    const raw = await readFile(dataFile, "utf8");
    return JSON.parse(raw);
  } catch (error) {
    if (error.code === "ENOENT") {
      return { updatedAt: null, data: null };
    }
    throw error;
  }
}

async function writeSyncData(data) {
  await mkdir(dataDir, { recursive: true });
  const payload = {
    updatedAt: new Date().toISOString(),
    data
  };
  await writeFile(dataFile, JSON.stringify(payload, null, 2), "utf8");
  return payload;
}

function acceptsGzip(req) {
  return /\bgzip\b/i.test(req.headers["accept-encoding"] || "");
}

function sendJson(req, res, statusCode, payload) {
  const body = Buffer.from(JSON.stringify(payload), "utf8");
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    Vary: "Accept-Encoding"
  };
  if (body.length > 1024 && acceptsGzip(req)) {
    const compressed = gzipSync(body);
    headers["Content-Encoding"] = "gzip";
    headers["Content-Length"] = String(compressed.length);
    res.writeHead(statusCode, headers);
    res.end(compressed);
    return;
  }
  headers["Content-Length"] = String(body.length);
  res.writeHead(statusCode, headers);
  res.end(body);
}

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 25 * 1024 * 1024) {
        reject(new Error("Request body is too large"));
        req.destroy();
      }
    });
    req.on("end", () => resolve(body));
    req.on("error", reject);
  });
}

async function handleApi(req, res) {
  if (req.method === "GET") {
    sendJson(req, res, 200, await readSyncData());
    return;
  }

  if (req.method === "PUT") {
    if (cloudMode) {
      sendJson(req, res, 403, { error: "云端模式为只读，请通过 GitHub push 更新数据。本地修改仅保存在浏览器中。" });
      return;
    }
    const body = await readRequestBody(req);
    let parsed;
    try {
      parsed = body ? JSON.parse(body) : {};
    } catch {
      sendJson(req, res, 400, { error: "Invalid JSON" });
      return;
    }
    sendJson(req, res, 200, await writeSyncData(parsed.data || parsed));
    return;
  }

  res.writeHead(405, { Allow: "GET, PUT" });
  res.end("Method Not Allowed");
}

function resolveAllowedStaticPath(pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname === "/" ? "/index.html" : pathname);
  } catch {
    return null;
  }
  if (decoded.includes("\0")) return null;

  const requestedPath = path.resolve(root, `.${decoded}`);
  const rel = path.relative(root, requestedPath);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return null;

  const segments = rel.split(path.sep);
  if (segments.some((seg) => !seg || seg.startsWith("."))) return null;

  const ext = path.extname(requestedPath).toLowerCase();
  if (!ALLOWED_STATIC_EXTS.has(ext)) return null;

  if (segments.length === 1) {
    return ALLOWED_ROOT_FILES.has(segments[0]) ? requestedPath : null;
  }
  if (!ALLOWED_STATIC_DIRS.has(segments[0])) return null;
  return requestedPath;
}

async function serveStatic(req, res) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { Allow: "GET, HEAD" });
    res.end("Method Not Allowed");
    return;
  }

  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const requestedPath = resolveAllowedStaticPath(url.pathname);
  if (!requestedPath) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  let info;
  try {
    info = await stat(requestedPath);
  } catch {
    res.writeHead(404);
    res.end("Not Found");
    return;
  }

  if (!info.isFile()) {
    res.writeHead(404);
    res.end("Not Found");
    return;
  }

  const ext = path.extname(requestedPath).toLowerCase();
  const mimeType = mimeTypes[ext] || "application/octet-stream";
  const isSw = path.basename(requestedPath) === "sw.js";
  const isStatic = !isSw && /\.(png|jpe?g|svg|ico|webp|css|js|mjs)$/.test(ext);
  const cacheHeader = isStatic ? "public, max-age=86400" : "no-cache";
  const shouldGzip = COMPRESSIBLE_EXTS.has(ext) && info.size > 1024 && acceptsGzip(req);

  const headers = {
    "Content-Type": mimeType,
    "Cache-Control": cacheHeader,
    Vary: "Accept-Encoding"
  };
  if (shouldGzip) {
    headers["Content-Encoding"] = "gzip";
  } else {
    headers["Content-Length"] = String(info.size);
  }

  res.writeHead(200, headers);
  if (req.method === "HEAD") {
    res.end();
    return;
  }

  const stream = createReadStream(requestedPath);
  stream.on("error", () => {
    if (!res.headersSent) {
      res.writeHead(500);
      res.end("Internal Server Error");
      return;
    }
    res.destroy();
  });

  if (shouldGzip) {
    const gzip = createGzip({ level: 6 });
    gzip.on("error", () => res.destroy());
    stream.pipe(gzip).pipe(res);
  } else {
    stream.pipe(res);
  }
}

const server = createServer(async (req, res) => {
  try {
    if (req.url?.startsWith("/api/data")) {
      await handleApi(req, res);
      return;
    }
    await serveStatic(req, res);
  } catch (error) {
    console.error(error);
    sendJson(req, res, 500, { error: "Internal Server Error" });
  }
});

server.listen(port, host, () => {
  console.log(`行李智查 running at http://localhost:${port}`);
  console.log(`Mode: ${cloudMode ? "CLOUD (read-only)" : "LOCAL (read-write)"}`);
  console.log(`Floor PDFs: ${pdfDir}`);
});

if (process.env.BUILD_MANIFESTS === "1" && !cloudMode) {
  buildLocalManifests().catch((error) => {
    console.error("Initial local manifest build failed:", error);
  });
}
watchLocalDirectory(pdfDir, "render PDFs", renderPdfs);
