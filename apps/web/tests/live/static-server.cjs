const { createServer } = require("node:http");
const { createReadStream, statSync } = require("node:fs");
const { resolve, extname, sep } = require("node:path");

const root = resolve(process.env.PERFECTLY_E2E_DIST || "dist");
const contentTypes = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".json": "application/json" };
createServer((req, res) => {
  const { pathname } = new URL(req.url, "http://localhost");
  const path = resolve(root, "." + pathname);
  if (path !== root && !path.startsWith(root + sep)) { res.writeHead(404).end(); return; }
  const file = extname(path) ? path : resolve(root, "index.html");
  try {
    if (!statSync(file).isFile()) throw new Error("File unavailable");
  } catch {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { "Content-Type": contentTypes[extname(file)] ?? "application/octet-stream" });
  createReadStream(file).pipe(res);
}).listen(Number(process.env.PERFECTLY_E2E_PORT || 10187), "127.0.0.1");
