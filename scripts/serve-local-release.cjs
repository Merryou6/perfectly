// Run the built H5 and same-origin proxy on loopback for local release acceptance, not production.
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "../apps/web/dist");
const port = Number(process.env.PERFECTLY_RELEASE_PORT || 10187);
const api = Number(process.env.PERFECTLY_API_PORT || 3000);
if (!fs.existsSync(path.join(root, "index.html"))) throw new Error("Build the web app before starting the local release preview.");
if (![port, api].every((value) => Number.isInteger(value) && value > 0 && value < 65536) || port === api) throw new Error("Invalid preview/API port.");
const types = { ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".html": "text/html; charset=utf-8",
  ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const forward = (request, response) => {
  const proxy = http.request({ hostname: "127.0.0.1", port: api, path: request.url, method: request.method, headers: request.headers }, (upstream) => {
    response.writeHead(upstream.statusCode, upstream.headers);
    upstream.pipe(response);
  });
  proxy.on("error", () => { if (!response.headersSent) response.writeHead(502); response.end(); });
  request.on("error", () => proxy.destroy());
  response.on("close", () => { if (!response.writableEnded) proxy.destroy(); });
  request.pipe(proxy);
};
const server = http.createServer((request, response) => {
  if (request.url?.startsWith("/api/")) return forward(request, response);
  if (!["GET", "HEAD"].includes(request.method)) return response.writeHead(405).end();
  let pathname;
  try { pathname = decodeURIComponent(new URL(request.url, "http://127.0.0.1").pathname); }
  catch { return response.writeHead(400).end(); }
  const target = path.resolve(root, "." + pathname);
  if (target !== root && !target.startsWith(root + path.sep)) return response.writeHead(404).end();
  const file = fs.existsSync(target) && fs.statSync(target).isFile() ? target : path.extname(pathname) ? null : path.join(root, "index.html");
  if (!file) return response.writeHead(404).end();
  response.setHeader("Content-Type", types[path.extname(file)] ?? "application/octet-stream");
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Cache-Control", "no-store");
  if (request.method === "HEAD") return response.end();
  const stream = fs.createReadStream(file);
  stream.on("error", () => { if (!response.headersSent) response.writeHead(404); response.end(); });
  response.on("close", () => stream.destroy());
  stream.pipe(response);
});
server.on("upgrade", (request, client, head) => {
  if (!request.url?.startsWith("/ws/")) return client.end("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
  const step = http.request({ hostname: "127.0.0.1", port: api, path: request.url, headers: request.headers });
  step.on("response", (response) => client.end(`HTTP/1.1 ${response.statusCode} Rejected\r\nConnection: close\r\n\r\n`));
  step.on("error", () => client.destroy());
  client.on("error", () => step.destroy());
  step.on("upgrade", (response, peer, initial) => {
    client.write("HTTP/1.1 101 Switching Protocols\r\n" + response.rawHeaders.reduce((headers, piece, index) =>
      headers + piece + (index % 2 ? "\r\n" : ": "), "") + "\r\n");
    if (initial.length) client.write(initial);
    if (head.length) peer.write(head);
    client.on("close", () => peer.destroy());
    peer.on("error", () => client.destroy());
    peer.on("close", () => client.destroy());
    peer.pipe(client).pipe(peer);
  });
  step.end();
});
server.listen(port, "127.0.0.1", () => console.log(`Local Perfectly preview: http://127.0.0.1:${port}`));
