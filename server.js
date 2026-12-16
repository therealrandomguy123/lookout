// A private web browser that runs inside a web page.
// The server does three jobs: check the password, hand out the page, and carry
// encrypted traffic between your browser and the sites you visit.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import dns from "node:dns/promises";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { server as wisp, logging } from "@mercuryworkshop/wisp-js/server";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const pkgDir = (name) => {
  for (const base of require.resolve.paths(name)) {
    const dir = path.join(base, name);
    if (fs.existsSync(dir)) return dir;
  }
  throw new Error(`Missing package ${name}. Run: npm install`);
};

const PASSWORD = process.env.PASSWORD || "";
const PORT = Number(process.env.PORT) || 3000;
const MIN_PASSWORD = 8;
const passwordReady = PASSWORD.length >= MIN_PASSWORD;
const STAY_SIGNED_IN_DAYS = 30;

// ---------- limits on what the traffic tunnel may reach ----------
logging.set_level(logging.ERROR); // never write visited sites to the log
Object.assign(wisp.options, {
  allow_udp_streams: false,
  allow_private_ips: false, // keeps people out of the host's internal network
  allow_loopback_ips: false,
  port_whitelist: [80, 443, 8080, 8443],
  hostname_blacklist: [/:/], // raw IPv6 addresses
  stream_limit_total: 256,
  dns_method: async (host) => (await dns.lookup(host, { family: 4 })).address,
});
export const tunnelOptions = wisp.options;

// ---------- sign-in ----------
// The cookie is signed with a key made from the password, so sign-ins survive
// restarts, and changing the password signs everyone out.
const key = passwordReady ? crypto.scryptSync(PASSWORD, "web-browser-session-v1", 32) : null;
const sign = (text) => crypto.createHmac("sha256", key).update(text).digest("base64url");
const same = (a, b) => {
  const x = crypto.createHash("sha256").update(a).digest();
  const y = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(x, y);
};

function signedIn(req) {
  if (!passwordReady) return false;
  const m = /(?:^|;\s*)session=(\d+)\.([\w-]+)/.exec(req.headers.cookie || "");
  return !!m && Number(m[1]) > Date.now() && same(m[2], sign(m[1]));
}

const isHttps = (req) => (req.headers["x-forwarded-proto"] || "").split(",")[0].trim() === "https";
const sessionCookie = (req, value, maxAge) =>
  `session=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${isHttps(req) ? "; Secure" : ""}`;

// Wrong-password limits: 10 per address and 100 overall, every 15 minutes.
const WINDOW = 15 * 60_000;
let misses = new Map();
let windowStart = Date.now();
function missCount(who, add = 0) {
  if (Date.now() - windowStart > WINDOW) {
    misses = new Map();
    windowStart = Date.now();
  }
  if (add) misses.set(who, (misses.get(who) || 0) + add);
  return misses.get(who) || 0;
}
const clientIp = (req) =>
  (req.headers["x-forwarded-for"] || "").split(",")[0].trim() || req.socket.remoteAddress;

// ---------- files ----------
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".wasm": "application/wasm",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
};
const engine = (pkg, file) => path.join(pkgDir(`@mercuryworkshop/${pkg}`), "dist", file);
const fontFile = path.join(pkgDir("@fontsource-variable/gabarito"), "files", "gabarito-latin-wght-normal.woff2");

const publicFiles = {
  "/style.css": path.join(here, "style.css"),
  "/icon.svg": path.join(here, "icon.svg"),
  "/font.woff2": fontFile,
};
const privateFiles = {
  "/": path.join(here, "index.html"),
  "/app.js": path.join(here, "app.js"),
  "/sw.js": path.join(here, "sw.js"),
  "/scramjet/scramjet.js": engine("scramjet", "scramjet.js"),
  "/scramjet/scramjet.wasm": engine("scramjet", "scramjet.wasm"),
  "/controller/controller.api.js": engine("scramjet-controller", "controller.api.js"),
  "/controller/controller.inject.js": engine("scramjet-controller", "controller.inject.js"),
  "/controller/controller.sw.js": engine("scramjet-controller", "controller.sw.js"),
  "/libcurl.js": engine("libcurl-transport", "index.js"),
};

const etags = new Map();
function etagFor(file) {
  if (!etags.has(file)) {
    etags.set(file, `"${crypto.createHash("sha1").update(fs.readFileSync(file)).digest("base64url")}"`);
  }
  return etags.get(file);
}
function sendFile(req, res, file) {
  const etag = etagFor(file);
  const headers = { "Content-Type": types[path.extname(file)], "Cache-Control": "no-cache", ETag: etag };
  if (file.endsWith(".html")) headers["X-Frame-Options"] = "DENY";
  if (req.headers["if-none-match"] === etag) return res.writeHead(304, headers).end();
  res.writeHead(200, headers);
  fs.createReadStream(file).pipe(res);
}

const loginPage = fs.readFileSync(path.join(here, "login.html"), "utf8");
function sendLogin(res, status, message = "") {
  res.writeHead(status, {
    "Content-Type": types[".html"],
    "Cache-Control": "no-store",
    "X-Frame-Options": "DENY",
  });
  res.end(loginPage.replace("<!--MESSAGE-->", message && `<p class="problem" role="alert">${message}</p>`));
}

async function readBody(req, limit = 4096) {
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (body.length > limit) throw new Error("too large");
  }
  return body;
}

async function handle(req, res) {
  const { pathname } = new URL(req.url, "http://x");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "same-origin");

  if (req.method === "POST" && pathname === "/login") {
    if (!passwordReady) return sendLogin(res, 503, notReady);
    const who = clientIp(req);
    if (missCount(who) >= 10 || missCount("everyone") >= 100) {
      return sendLogin(res, 429, "Too many wrong passwords. Wait 15 minutes, then try again.");
    }
    const given = new URLSearchParams(await readBody(req)).get("password") || "";
    if (!same(given, PASSWORD)) {
      missCount(who, 1);
      missCount("everyone", 1);
      return sendLogin(res, 401, "That password is not right. Try again.");
    }
    const seconds = STAY_SIGNED_IN_DAYS * 86400;
    const expires = String(Date.now() + seconds * 1000);
    res.writeHead(303, { Location: "/", "Set-Cookie": sessionCookie(req, `${expires}.${sign(expires)}`, seconds) });
    return res.end();
  }
  if (req.method === "POST" && pathname === "/logout") {
    res.writeHead(303, { Location: "/", "Set-Cookie": sessionCookie(req, "", 0) });
    return res.end();
  }
  if (req.method !== "GET" && req.method !== "HEAD") return res.writeHead(405).end();

  if (publicFiles[pathname]) return sendFile(req, res, publicFiles[pathname]);
  if (!signedIn(req)) {
    if (pathname === "/") return passwordReady ? sendLogin(res, 200) : sendLogin(res, 503, notReady);
    return res.writeHead(401, { "Content-Type": "text/plain" }).end("Sign in first.");
  }
  if (privateFiles[pathname]) return sendFile(req, res, privateFiles[pathname]);
  res.writeHead(404, { "Content-Type": "text/plain" }).end("Nothing here.");
}
const notReady = `This site has no password yet. In your host's settings, add an environment variable named PASSWORD with at least ${MIN_PASSWORD} characters.`;

export const server = http.createServer((req, res) => {
  handle(req, res).catch(() => {
    if (!res.headersSent) res.writeHead(400);
    res.end();
  });
});

// The traffic tunnel. Only signed-in visitors on this same site may open it.
server.on("upgrade", (req, socket, head) => {
  socket.on("error", () => {});
  let sameSite = false;
  try {
    sameSite = new URL(req.headers.origin).host === req.headers.host;
  } catch {}
  if (req.url !== "/wisp/" || !sameSite || !signedIn(req)) {
    return socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
  }
  wisp.routeRequest(req, socket, head);
});

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Running on port ${PORT}`);
    if (!passwordReady) console.log(notReady);
  });
}
