// Lookout: a private web browser that runs inside a web page.
// The server hands out the page, keeps the account's sealed saves, and carries
// encrypted traffic between your browser and the sites you visit.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import dns from "node:dns/promises";
import zlib from "node:zlib";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { server as wisp, logging } from "@mercuryworkshop/wisp-js/server";
import * as store from "./store.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const pkgDir = (name) => {
  for (const base of require.resolve.paths(name)) {
    const dir = path.join(base, name);
    if (fs.existsSync(dir)) return dir;
  }
  throw new Error(`Missing package ${name}. Run: npm install`);
};
const PORT = Number(process.env.PORT) || 3000;
const STAY_SIGNED_IN_DAYS = 60;

// ---------- which version this is ----------
// OWNER_USERNAME set: a private copy that only that one account can use, with no limits.
// Not set: an open copy anyone can sign up to, with fair-use limits per person.
const OWNER = (process.env.OWNER_USERNAME || "").trim();
const PRIVATE = OWNER.length > 0;
const isOwner = (name) => !PRIVATE || store.nameKey(name) === store.nameKey(OWNER);
const MAX_ACCOUNTS = Number(process.env.MAX_ACCOUNTS) || 50;
const TUNNELS_PER_PERSON = Number(process.env.TUNNELS_PER_PERSON) || 6;
const signupRules = () => PRIVATE ? { owner: OWNER } : process.env.LOCK_SIGNUPS === "true" ? { lock: true } : { max: MAX_ACCOUNTS };
async function signupOpen() {
  if (PRIVATE) return !(await store.hasUser(OWNER));
  const count = await store.userCount();
  return process.env.LOCK_SIGNUPS === "true" ? count === 0 : count < MAX_ACCOUNTS;
}

// ---------- limits on what the traffic tunnel may reach ----------
logging.set_level(logging.ERROR); // never write visited sites to the log
Object.assign(wisp.options, {
  allow_udp_streams: false,
  allow_private_ips: false, // keeps people out of the host's internal network
  allow_loopback_ips: false,
  port_whitelist: [80, 443, 8080, 8443],
  hostname_blacklist: [/:/], // raw IPv6 addresses
  stream_limit_total: PRIVATE ? 1024 : 160,
  send_buffer_size: PRIVATE ? 256 : 128,
  dns_method: async (host) => (await dns.lookup(host, { family: 4 })).address,
});
export const tunnelOptions = wisp.options;

// ---------- sign-in cookie ----------
const sign = (text) => crypto.createHmac("sha256", store.secret).update(text).digest("base64url");
const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const isHttps = (req) => (req.headers["x-forwarded-proto"] || "").split(",")[0].trim() === "https";
const cookie = (req, value, maxAge) =>
  `session=${value}; Path=/; HttpOnly; Max-Age=${maxAge}; ${isHttps(req) ? "SameSite=None; Secure" : "SameSite=Lax"}`;
function startSession(req, res, user) {
  known.set(user.id, { username: user.username, session_version: user.session_version });
  const seconds = STAY_SIGNED_IN_DAYS * 86400;
  const body = `${user.id}.${user.session_version}.${Date.now() + seconds * 1000}`;
  res.setHeader("Set-Cookie", cookie(req, `${body}.${sign(body)}`, seconds));
}

const known = new Map(); // remembers accounts so the database can sleep
async function whoIs(req) {
  const m = /(?:^|;\s*)session=((\d+)\.(\d+)\.(\d+))\.([\w-]+)/.exec(req.headers.cookie || "");
  if (!m || !store.configured) return null;
  await store.ready();
  if (!same(m[5], sign(m[1])) || Number(m[4]) < Date.now()) return null;
  const id = Number(m[2]);
  if (!known.has(id)) {
    const row = await store.userById(id);
    if (!row) return null;
    known.set(id, { username: row.username, session_version: row.session_version });
  }
  const user = known.get(id);
  if (!isOwner(user.username)) return null;
  return user.session_version === Number(m[3]) ? { id, username: user.username } : null;
}

// Guess limits: 10 tries per address and 100 overall, every 15 minutes.
let tries = new Map();
let windowStart = Date.now();
const clientIp = (req) => (req.headers["x-forwarded-for"] || "").split(",")[0].trim() || req.socket.remoteAddress;
function tooMany(req) {
  if (Date.now() - windowStart > 15 * 60_000) {
    tries = new Map();
    windowStart = Date.now();
  }
  return (tries.get(clientIp(req)) || 0) >= 10 || (tries.get("all") || 0) >= 100;
}
function countTry(req) {
  for (const who of [clientIp(req), "all"]) tries.set(who, (tries.get(who) || 0) + 1);
}

// ---------- files ----------
const types = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".wasm": "application/wasm", ".woff2": "font/woff2", ".svg": "image/svg+xml",
};
const local = (file) => path.join(here, file);
const engine = (pkg, file) => path.join(pkgDir(`@mercuryworkshop/${pkg}`), "dist", file);
const font = (name) => path.join(pkgDir(`@fontsource-variable/${name}`), "files", `${name}-latin-wght-normal.woff2`);
const publicFiles = {
  "/style.css": local("style.css"), "/icon.svg": local("icon.svg"), "/sky.js": local("sky.js"),
  "/vault.js": local("vault.js"), "/login.js": local("login.js"),
  "/font-display.woff2": font("unbounded"), "/font-text.woff2": font("onest"),
  "/go": local("blank.html"),
};
const privateFiles = {
  "/data.js": local("data.js"), "/app.js": local("app.js"), "/home.js": local("home.js"), "/panels.js": local("panels.js"),
  "/sw.js": local("sw.js"),
  "/scramjet/scramjet.js": engine("scramjet", "scramjet.js"),
  "/scramjet/scramjet.wasm": engine("scramjet", "scramjet.wasm"),
  "/controller/controller.api.js": engine("scramjet-controller", "controller.api.js"),
  "/controller/controller.inject.js": engine("scramjet-controller", "controller.inject.js"),
  "/controller/controller.sw.js": engine("scramjet-controller", "controller.sw.js"),
  "/libcurl.js": engine("libcurl-transport", "index.js"),
  "/epoxy.js": engine("epoxy-transport", "index.js"),
};
// Every file is read once. Its build number goes into the page's links (?v=...), so the
// browser can keep a copy for a year and only fetch again after an update.
const assets = new Map();
const TEMPLATED = new Set([".html", ".css"]);
const COMPRESS = new Set([".html", ".css", ".js", ".svg", ".wasm"]);
const allFiles = [...new Set([...Object.values(publicFiles), ...Object.values(privateFiles), local("index.html"), local("login.html")])];
export const BUILD = (() => {
  const h = crypto.createHash("sha1");
  for (const f of allFiles.sort()) h.update(fs.readFileSync(f));
  return h.digest("base64url").slice(0, 10);
})();
function asset(file) {
  let a = assets.get(file);
  if (!a) {
    const ext = path.extname(file);
    let body = fs.readFileSync(file);
    if (TEMPLATED.has(ext)) body = Buffer.from(body.toString("utf8").replaceAll("__V__", BUILD));
    a = { body, ext, etag: crypto.createHash("sha1").update(body).digest("base64url").slice(0, 16) };
    assets.set(file, a);
  }
  return a;
}
function squeeze(a, kind) {
  const key = kind === "br" ? "br" : "gz";
  a[key] ??= new Promise((done) => {
    const finish = (e, out) => done(e ? null : out);
    if (kind === "br") zlib.brotliCompress(a.body, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: a.body.length } }, finish);
    else zlib.gzip(a.body, { level: 9 }, finish);
  });
  return a[key];
}
async function sendFile(req, res, file, isPrivate = false) {
  const a = asset(file);
  const versioned = new URL(req.url, "http://x").searchParams.get("v") === BUILD;
  const accept = String(req.headers["accept-encoding"] || "");
  const kind = !COMPRESS.has(a.ext) ? "" : /\bbr\b/.test(accept) ? "br" : /\bgzip\b/.test(accept) ? "gzip" : "";
  let body = a.body;
  if (kind) body = (await squeeze(a, kind)) || a.body;
  const encoded = body !== a.body;
  const etag = `"${a.etag}${encoded ? "-" + kind : ""}"`;
  const headers = {
    "Content-Type": types[a.ext] || "application/octet-stream",
    "Cache-Control": versioned ? `${isPrivate ? "private" : "public"}, max-age=31536000, immutable` : "no-cache",
    ETag: etag,
    Vary: "Accept-Encoding",
  };
  if (encoded) headers["Content-Encoding"] = kind;
  if (req.headers["if-none-match"] === etag) return res.writeHead(304, headers).end();
  headers["Content-Length"] = body.length;
  res.writeHead(200, headers);
  res.end(req.method === "HEAD" ? undefined : body);
}
// Warm the compressed copies in the background so the first visitor doesn't wait.
setTimeout(() => { for (const f of allFiles) { const a = asset(f); if (COMPRESS.has(a.ext)) { squeeze(a, "br"); squeeze(a, "gzip"); } } }, 50).unref?.();

// ---------- account requests ----------
class Problem extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
async function readBody(req, limit) {
  const parts = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Problem(413, "That is too big to save.");
    parts.push(chunk);
  }
  return Buffer.concat(parts);
}
const readJson = async (req) => {
  try { return JSON.parse(await readBody(req, 8192)) || {}; }
  catch (e) { throw e instanceof Problem ? e : new Problem(400, "That request was not understood."); }
};
const code = (v, max = 512) => {
  if (typeof v !== "string" || !v || v.length > max || !/^[\w.-]+$/.test(v)) throw new Problem(400, "That request was not understood.");
  return v;
};
const sameSite = (req) => {
  try { return new URL(req.headers.origin).host === req.headers.host; } catch { return false; }
};
const LIMITS = { profile: 4e6, sites: 6e6, picture: 2e6 };

async function api(req, res, url) {
  const send = (data, status = 200) => {
    res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(JSON.stringify(data));
  };
  if (!store.configured) {
    if (url.pathname === "/api/state") return send({ ready: false });
    throw new Problem(503, "This site has no database yet.");
  }
  await store.ready();
  const route = `${req.method} ${url.pathname}`;
  if (req.method !== "GET" && !sameSite(req)) throw new Problem(403, "That request came from another site.");

  if (route === "GET /api/state") return send({ ready: true, signupOpen: await signupOpen(), private: PRIVATE });
  if (route === "POST /api/salt") return send({ salt: await store.saltFor(String((await readJson(req)).username || "").slice(0, 60)) });
  if (route === "POST /api/signup") {
    if (tooMany(req)) throw new Problem(429, "Too many tries. Wait 15 minutes, then try again.");
    const b = await readJson(req);
    const username = String(b.username || "").trim();
    if (username.length < 2 || username.length > 30) throw new Problem(400, "Pick a username between 2 and 30 characters.");
    const made = await store.createUser({ username, salt: code(b.salt), proof: code(b.proof), lockedKey: code(b.lockedKey) }, signupRules());
    if (made.closed) throw new Problem(403, PRIVATE ? "This Lookout is private." : "Sign-up is closed on this site.");
    if (made.full) throw new Problem(403, "This Lookout is full. Ask the owner for a spot.");
    if (made.taken) throw new Problem(409, "That username is taken.");
    startSession(req, res, made);
    return send({ id: made.id });
  }
  if (route === "POST /api/login") {
    if (tooMany(req)) throw new Problem(429, "Too many tries. Wait 15 minutes, then try again.");
    const b = await readJson(req);
    const name = String(b.username || "").trim().slice(0, 60);
    const user = isOwner(name) ? await store.checkUser(name, code(b.proof)) : null;
    if (!user) {
      countTry(req);
      throw new Problem(401, "That username or password is not right.");
    }
    startSession(req, res, user);
    return send({ id: user.id, lockedKey: user.locked_key });
  }
  if (route === "POST /api/logout") {
    res.setHeader("Set-Cookie", cookie(req, "", 0));
    return send({});
  }

  const me = await whoIs(req);
  if (!me) throw new Problem(401, "Sign in first.");
  if (route === "GET /api/me") return send({ id: me.id, username: me.username, versions: await store.versions(me.id) });
  if (route === "POST /api/signout-all") {
    await store.endSessions(me.id);
    known.delete(me.id);
    res.setHeader("Set-Cookie", cookie(req, "", 0));
    return send({});
  }
  if (route === "POST /api/password" || route === "POST /api/delete") {
    if (tooMany(req)) throw new Problem(429, "Too many tries. Wait 15 minutes, then try again.");
    const b = await readJson(req);
    if (!(await store.checkUser(me.username, code(b.oldProof)))) {
      countTry(req);
      throw new Problem(401, "Your current password is not right.");
    }
    known.delete(me.id);
    if (route === "POST /api/delete") {
      await store.deleteUser(me.id);
      res.setHeader("Set-Cookie", cookie(req, "", 0));
      return send({});
    }
    startSession(req, res, await store.changePassword(me.id, { salt: code(b.salt), proof: code(b.proof), lockedKey: code(b.lockedKey) }));
    return send({});
  }

  const kind = /^\/api\/save\/(\w+)$/.exec(url.pathname)?.[1];
  if (kind && LIMITS[kind]) {
    if (req.method === "GET") {
      const row = await store.readSave(me.id, kind);
      if (!row) throw new Problem(404, "Nothing saved yet.");
      res.writeHead(200, { "Content-Type": "application/octet-stream", "Cache-Control": "no-store", "X-Version": row.version });
      return res.end(row.data);
    }
    if (req.method === "PUT") {
      const base = Number(url.searchParams.get("base"));
      if (!Number.isSafeInteger(base) || base < 0) throw new Problem(400, "That request was not understood.");
      const version = await store.writeSave(me.id, kind, base, await readBody(req, LIMITS[kind]));
      if (!version) throw new Problem(409, "Another device saved first.");
      return send({ version });
    }
  }
  throw new Problem(404, "Nothing here.");
}

async function handle(req, res) {
  const url = new URL(req.url, "http://x");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "same-origin");
  if (url.pathname.startsWith("/api/")) {
    try {
      return await api(req, res, url);
    } catch (e) {
      if (!(e instanceof Problem)) console.error("Save problem:", e.code || e.message);
      if (res.headersSent) return res.end();
      res.writeHead(e.status || 503, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      return res.end(JSON.stringify({ error: e.status ? e.message : "The database did not answer. Try again in a moment." }));
    }
  }
  if (req.method !== "GET" && req.method !== "HEAD") return res.writeHead(405).end();
  if (publicFiles[url.pathname]) return sendFile(req, res, publicFiles[url.pathname]);
  const me = await whoIs(req).catch(() => null);
  if (url.pathname === "/") return sendFile(req, res, local(me ? "index.html" : "login.html"));
  if (!me) return res.writeHead(401, { "Content-Type": "text/plain" }).end("Sign in first.");
  if (privateFiles[url.pathname]) return sendFile(req, res, privateFiles[url.pathname], true);
  res.writeHead(404, { "Content-Type": "text/plain" }).end("Nothing here.");
}

export const server = http.createServer((req, res) => {
  handle(req, res).catch(() => {
    if (!res.headersSent) res.writeHead(400);
    res.end();
  });
});

// The traffic tunnel. Only a signed-in visitor on this same site may open it.
const tunnels = new Map(); // open tunnels per person
server.on("upgrade", async (req, socket, head) => {
  socket.on("error", () => {});
  const me = req.url === "/wisp/" && sameSite(req) ? await whoIs(req).catch(() => null) : null;
  if (!me) return socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
  const open = tunnels.get(me.id) || 0;
  if (!PRIVATE && open >= TUNNELS_PER_PERSON) return socket.end("HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\n\r\n");
  tunnels.set(me.id, open + 1);
  socket.once("close", () => {
    const left = (tunnels.get(me.id) || 1) - 1;
    if (left > 0) tunnels.set(me.id, left);
    else tunnels.delete(me.id);
  });
  wisp.routeRequest(req, socket, head);
});

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Running on port ${PORT} as ${PRIVATE ? `a private copy for ${OWNER}` : "an open copy"}`);
    if (!store.configured) console.log("No database yet. Add an environment variable named DATABASE_URL.");
  });
}
