// Zero-dependency local emulator of Cloudflare Pages (static public/ + Pages Functions + SESHA_API binding proxy).
// Usage: node scripts/dev-pages-server.mjs [port]
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { onRequest } from "../functions/api/[[path]].js";

const rootDir = resolve(fileURLToPath(new URL("../public", import.meta.url)));
const backendPort = Number(process.env.SESHA_LOCAL_BACKEND_PORT || 0) || 4399;
const dataDir = await mkdtemp(resolve(tmpdir(), "sesha-dev-pages-"));
const backend = spawn(process.execPath, ["src/server.js"], {
  cwd: resolve(fileURLToPath(new URL("..", import.meta.url))),
  env: { ...process.env, PORT: String(backendPort), HOST: "127.0.0.1", SESHA_DATA_DIR: dataDir },
  stdio: "ignore"
});

await new Promise((r) => setTimeout(r, 800));

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".csv": "text/csv; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".ico": "image/x-icon"
};

const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  try {
    if (url.pathname.startsWith("/api/")) {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const webReq = new Request("http://127.0.0.1" + url.pathname + url.search, {
        method: req.method,
        headers: { "content-type": req.headers["content-type"] || "application/json" },
        body: req.method === "GET" || req.method === "HEAD" ? undefined : Buffer.concat(chunks)
      });
      const webRes = await onRequest({
        request: webReq,
        env: { SESHA_API: { fetch: (r) => fetch("http://127.0.0.1:" + backendPort + new URL(r.url).pathname + new URL(r.url).search, { method: r.method, headers: r.headers, body: r.body, duplex: "half" }) } }
      });
      res.writeHead(webRes.status, Object.fromEntries(webRes.headers.entries()));
      res.end(Buffer.from(await webRes.arrayBuffer()));
      return;
    }
    const name = url.pathname === "/" ? "index.html" : decodeURIComponent(url.pathname.slice(1));
    if (name.includes("..") || name.includes("\\")) { res.writeHead(400); res.end("Bad path"); return; }
    const data = await readFile(resolve(rootDir, name));
    res.writeHead(200, { "content-type": MIME[extname(name)] || "application/octet-stream" });
    res.end(data);
  } catch {
    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "Not found" }));
  }
});

const port = Number(process.argv[2] || 4178);
server.listen(port, "127.0.0.1", () => console.log(`Sesha Pages emulator listening at http://127.0.0.1:${port}`));

for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => {
    backend.kill("SIGTERM");
    server.close(() => {
      rm(dataDir, { recursive: true, force: true }).finally(() => process.exit(0));
    });
  });
}
