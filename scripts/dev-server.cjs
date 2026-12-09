// Local-only preview. Requests to /api/wishes go to the local Cloudflare Worker.
const http = require("node:http");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { existsSync } = require("node:fs");
const { readFile } = require("node:fs/promises");
const { renderInvitation, configureWishesApi } = require("../api/invitation.js");
const { maxWishBodyBytes } = require("../lib/wish-input.cjs");

const root = path.resolve(__dirname, "..");
const envPath = path.join(root, ".env");
if (existsSync(envPath)) process.loadEnvFile(envPath);
const port = Number(process.env.WEDDING_DEV_PORT || 3000);
const wishesApiUrl = process.env.WISHES_API_URL;
let worker;
const types = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8", ".svg": "image/svg+xml",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".webp": "image/webp", ".mp3": "audio/mpeg",
};

async function serve(req, res) {
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (body) => {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify(body));
  };
  res.setHeader("Cache-Control", "no-store");
  const pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  if (pathname === "/api/wishes") {
    if (!worker) {
      res.status(503).json({ code: "not_configured" });
      return;
    }
    let body;
    if (req.method === "POST") {
      let size = 0;
      const chunks = [];
      for await (const chunk of req) {
        size += chunk.length;
        if (size > maxWishBodyBytes) {
          res.status(413).json({ code: "payload_too_large" });
          return;
        }
        chunks.push(chunk);
      }
      body = Buffer.concat(chunks);
    }
    const headers = new Headers({ "CF-Connecting-IP": req.socket.remoteAddress || "unknown" });
    for (const name of ["content-type", "origin"]) {
      if (req.headers[name]) headers.set(name, req.headers[name]);
    }
    const response = await worker.fetch(req.url, { method: req.method, headers, body });
    for (const name of ["content-type", "allow", "retry-after", "x-content-type-options"]) {
      const value = response.headers.get(name);
      if (value) res.setHeader(name, value);
    }
    res.statusCode = response.status;
    res.end(Buffer.from(await response.arrayBuffer()));
    return;
  }
  if (!["GET", "HEAD"].includes(req.method)) {
    res.setHeader("Allow", "GET, HEAD");
    res.status(405).json({ code: "method_not_allowed" });
    return;
  }
  const relative = pathname === "/" ? "index.html" : pathname.slice(1);
  const filename = path.resolve(root, relative);
  const publicAsset = relative.startsWith("assets/")
    && filename.startsWith(path.join(root, "assets") + path.sep)
    && !relative.split("/").some((part) => part.startsWith("."));
  if (!["index.html", "styles.css", "script.js"].includes(relative) && !publicAsset) {
    res.status(404).json({ code: "not_found" });
    return;
  }
  try {
    const content = relative === "index.html"
      ? renderInvitation(configureWishesApi(await readFile(filename, "utf8"), wishesApiUrl), req.url)
      : await readFile(filename);
    res.setHeader("Content-Type", types[path.extname(filename)] || "application/octet-stream");
    res.end(req.method === "HEAD" ? undefined : content);
  } catch {
    res.status(404).json({ code: "not_found" });
  }
}

const server = http.createServer((req, res) => {
  serve(req, res).catch(() => {
    if (!res.headersSent) res.status(500).json({ code: "server_error" });
    else res.end();
  });
});
async function start() {
  if (!wishesApiUrl) {
    process.env.CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV = "false";
    process.env.CLOUDFLARE_INCLUDE_PROCESS_ENV = "false";
    process.env.WRANGLER_SEND_METRICS = "false";
    process.env.WRANGLER_LOG_PATH ||= path.join(root, ".wrangler", "logs");
    const wranglerBin = path.join(path.dirname(require.resolve("wrangler/package.json")), "bin/wrangler.js");
    execFileSync(process.execPath, [wranglerBin, "d1", "migrations", "apply", "wedding-wishes", "--local"],
      { cwd: root, stdio: "inherit" });

    const { unstable_dev } = require("wrangler");
    worker = await unstable_dev(path.join(root, "worker/wishes.mjs"), {
      config: path.join(root, "wrangler.toml"),
      logLevel: "error",
      local: true,
      persist: true,
      vars: {
        WISHES_ALLOWED_ORIGINS: `http://127.0.0.1:${port},http://localhost:${port}`,
        WISHES_IP_SECRET: "wedding-wishes-local-development-only",
      },
      experimental: { disableExperimentalWarning: true, disableDevRegistry: true },
    });
  }

  server.listen(port, "127.0.0.1", () => {
    console.log(`Wedding preview + API: http://127.0.0.1:${server.address().port}`);
    console.log(worker ? "Wishes are stored in local D1." : "The browser uses the configured WISHES_API_URL.");
  });
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, async () => {
    server.close();
    await worker?.stop();
  });
}
server.on("error", async (error) => {
  console.error(error.message);
  process.exitCode = 1;
  await worker?.stop();
});
start().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
