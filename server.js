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
import { WebSocketServer, WebSocket } from "ws";
import { makeChat } from "./chatd.js";
// The tunnel library's own connection class. Lookout wraps it to note which site names each
// person visits, only when the owner has the activity log on, and everyone is told.
const { NodeTCPSocket } = await import(new URL("../server/net.mjs", import.meta.resolve("@mercuryworkshop/wisp-js/server")));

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
// SITE_MODE=priority makes the priority copy: it shares the public site's database, lets in
// only the people the owner gave priority access, and has no limits.
const PRIORITY = !PRIVATE && (process.env.SITE_MODE || "").trim().toLowerCase() === "priority";
const ROOMY = PRIVATE || PRIORITY; // no fair-use limits
const SITE_NAME = PRIVATE ? "private" : PRIORITY ? "priority" : "public";
const isOwner = (name) => !PRIVATE || store.nameKey(name) === store.nameKey(OWNER);
const MAX_ACCOUNTS = Number(process.env.MAX_ACCOUNTS) || 50;
const TUNNELS_PER_PERSON = Number(process.env.TUNNELS_PER_PERSON) || 6;

// ---------- admin settings ----------
// Saved in this site's database and changed from the admin panel. They override the
// environment-variable defaults above. ADMIN_KEY lets your private site send commands here.
const ADMIN_KEY = (process.env.ADMIN_KEY || "").trim();
const siteUrl = (v) => { try { const u = new URL(v || ""); return /^https?:$/.test(u.protocol) ? u.origin : ""; } catch { return ""; } };
const FRIENDS_SITE = siteUrl(process.env.FRIENDS_SITE);
const PRIORITY_SITE = siteUrl(process.env.PRIORITY_SITE);
const keyOk = () => ADMIN_KEY.length >= 16;

// The priority site's link. PRIORITY_SITE sets it by hand; without it the sites find it
// themselves: the priority site writes its own address (Render gives it RENDER_EXTERNAL_URL)
// into the database it shares with the open site, the open site reads it from there, and
// the private site asks the open site.
let foundPriority = "", foundAt = 0, finding = null;
const prioritySite = () => PRIORITY_SITE || foundPriority;
function findPriority() {
  if (PRIORITY_SITE || PRIORITY || Date.now() - foundAt < 60_000) return Promise.resolve();
  finding ??= (async () => {
    try {
      if (PRIVATE) {
        if (!FRIENDS_SITE || !keyOk()) return;
        const r = await fetch(new URL("/api/admin/overview", FRIENDS_SITE), { headers: { "X-Admin-Key": ADMIN_KEY }, signal: AbortSignal.timeout(8000) });
        if (!r.ok) return;
        foundPriority = siteUrl((await r.json()).settings?.links?.priority);
      } else if (store.configured) {
        foundPriority = siteUrl((await store.getAdmin("priority_url")).url);
      }
      foundAt = Date.now() - (foundPriority ? 0 : 45_000); // not found yet: look again in 15s
    } catch {} finally { finding = null; }
  })();
  return finding;
}
const findSoon = () => Promise.race([findPriority(), new Promise((ok) => setTimeout(ok, 4000))]);
const startedAt = Date.now();
// The chat lives on the open site. The private site passes the owner through to it.
const chat = !ROOMY && store.configured ? makeChat({
  query: store.query, secret: () => store.secret,
  async onPriority(id, on) { await store.setPriority(id, on); priorityAt = 0; await saveAdmin(); },
  priorityIds: () => store.priorityIds(),
}) : null;
const chatOn = () => !!chat || (ROOMY && !!FRIENDS_SITE && keyOk());

// Who has priority access, re-read from the database every 20 seconds.
let priority = new Set(), priorityAt = 0, priorityLoading = null;
async function hasPriority(id) {
  if (Date.now() - priorityAt > 20_000) {
    priorityLoading ??= store.priorityIds().then((ids) => { priority = ids; priorityAt = Date.now(); }).finally(() => { priorityLoading = null; });
    await priorityLoading;
  }
  return priority.has(id);
}
let admin = {};
let adminLoading = null;
let toldOrigin = false;
async function ready() {
  await store.ready();
  if (PRIORITY && !toldOrigin) {
    toldOrigin = true;
    const me = siteUrl(process.env.RENDER_EXTERNAL_URL || process.env.PUBLIC_URL);
    if (me) await store.setAdmin({ url: me }, "priority_url").catch(() => { toldOrigin = false; });
  }
  adminLoading ??= store.getAdmin(ADMIN_NAME).then((a) => { admin = a || {}; applyBlocked(); }, (e) => { adminLoading = null; throw e; });
  await adminLoading;
}
const ADMIN_NAME = PRIORITY ? "admin_priority" : "admin";
const saveAdmin = () => { admin.rev = (admin.rev || 0) + 1; return store.setAdmin(admin, ADMIN_NAME); };
const maxAccounts = () => admin.maxAccounts || MAX_ACCOUNTS;
const signupMode = () => admin.signups || (process.env.LOCK_SIGNUPS === "true" ? "lock" : "open");
const tunnelLimit = (id) => admin.userLimits?.[id] || admin.tunnelsPerPerson || TUNNELS_PER_PERSON;
const isBanned = (name) => (admin.banned || []).includes(store.nameKey(name));
const maintenanceText = () => (!PRIVATE && admin.maintenance?.on) ? (admin.maintenance.text || "Lookout is down for maintenance. Check back soon.") : "";
const cleanHost = (h) => String(h).trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/[/:?#].*$/, "").replace(/^(\*\.|www\.)/, "");
const validHost = (h) => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(h);
function applyBlocked() {
  const list = (admin.blocked || []).filter(validHost);
  wisp.options.hostname_blacklist = [/:/, ...list.map((h) => new RegExp(`(^|\\.)${h.replace(/\./g, "\\.")}$`, "i"))];
}
const signupRules = () => PRIVATE ? { owner: OWNER } : signupMode() === "lock" ? { lock: true } : { max: maxAccounts() };
async function signupOpen() {
  if (PRIORITY) return false;
  if (PRIVATE) return !(await store.hasUser(OWNER));
  const mode = signupMode();
  if (mode === "closed") return false;
  const count = await store.userCount();
  return mode === "lock" ? count === 0 : count < maxAccounts();
}

// ---------- limits on what the traffic tunnel may reach ----------
logging.set_level(logging.ERROR); // never write visited sites to the log
Object.assign(wisp.options, {
  allow_udp_streams: false,
  allow_private_ips: false, // keeps people out of the host's internal network
  allow_loopback_ips: false,
  port_whitelist: [80, 443, 8080, 8443],
  hostname_blacklist: [/:/], // raw IPv6 addresses
  stream_limit_total: ROOMY ? 1024 : 160,
  send_buffer_size: ROOMY ? 256 : 128,
  dns_method: async (host) => (await dns.lookup(host, { family: 4 })).address,
});
export const tunnelOptions = wisp.options;

// ---------- sign-in cookie ----------
const sign = (text) => crypto.createHmac("sha256", store.secret).update(text).digest("base64url");
const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
// Hosts put https in a header; without one, any address but this computer is assumed to be https.
const isHttps = (req) => {
  const proto = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim();
  if (proto) return proto === "https";
  return !/^(localhost|127\.|\[::1\]|0\.0\.0\.0)/i.test(String(req.headers["x-forwarded-host"] || req.headers.host || ""));
};
// When a site has moved to a new host, MOVED_TO sends every visit there, so old links and launchers keep working.
const MOVED_TO = (() => { try { return process.env.MOVED_TO ? new URL(process.env.MOVED_TO).origin : ""; } catch { return ""; } })();
const cookie = (req, value, maxAge) =>
  `session=${value}; Path=/; HttpOnly; Max-Age=${maxAge}; ${isHttps(req) || process.env.COOKIE_SECURE ? "SameSite=None; Secure" : "SameSite=Lax"}`;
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
  await ready();
  if (!same(m[5], sign(m[1])) || Number(m[4]) < Date.now()) return null;
  const id = Number(m[2]);
  if (!known.has(id)) {
    const row = await store.userById(id);
    if (!row) return null;
    known.set(id, { username: row.username, session_version: row.session_version });
  }
  const user = known.get(id);
  if (!isOwner(user.username) || isBanned(user.username)) return null;
  if (PRIORITY && !(await hasPriority(id))) return null;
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
// The secret path for the owner. Set APP_PATH in Render; without it there's no direct way in.
const APP_PATH = (() => { const p = String(process.env.APP_PATH || "").trim(); return p && p !== "/" ? (p.startsWith("/") ? p : "/" + p).replace(/\/+$/, "") : ""; })();
const inFrame = (req) => ["iframe", "frame", "embed", "object"].includes(String(req.headers["sec-fetch-dest"] || ""));
const publicFiles = {
  "/style.css": local("style.css"), "/icon.svg": local("icon.svg"), "/sky.js": local("sky.js"),
  "/vault.js": local("vault.js"), "/login.js": local("login.js"),
  "/font-display.woff2": font("unbounded"), "/font-text.woff2": font("onest"),
  "/go": local("blank.html"), "/get": local("get.html"),
};
const privateFiles = {
  "/data.js": local("data.js"), "/app.js": local("app.js"), "/chat.js": local("chat.js"), "/chat.css": local("chat.css"), "/youtube.js": local("youtube.js"), "/youtube.css": local("youtube.css"), "/ai.js": local("ai.js"), "/ai.css": local("ai.css"), "/home.js": local("home.js"), "/panels.js": local("panels.js"),
  "/sw.js": local("sw.js"),
  "/scramjet/scramjet.js": engine("scramjet", "scramjet.js"),
  "/scramjet/scramjet.wasm": engine("scramjet", "scramjet.wasm"),
  "/controller/controller.api.js": engine("scramjet-controller", "controller.api.js"),
  "/controller/controller.inject.js": engine("scramjet-controller", "controller.inject.js"),
  "/controller/controller.sw.js": engine("scramjet-controller", "controller.sw.js"),
  "/libcurl.js": engine("libcurl-transport", "index.js"),
  "/epoxy.js": engine("epoxy-transport", "index.js"),
  // Math in AI answers is drawn with KaTeX, served from here so it works without other sites.
  "/katex/katex.min.js": path.join(pkgDir("katex"), "dist", "katex.min.js"),
  "/katex/katex.min.css": path.join(pkgDir("katex"), "dist", "katex.min.css"),
  ...Object.fromEntries(fs.readdirSync(path.join(pkgDir("katex"), "dist", "fonts")).filter((f) => f.endsWith(".woff2"))
    .map((f) => ["/katex/fonts/" + f, path.join(pkgDir("katex"), "dist", "fonts", f)])),
};
// Every file is read once. Its build number goes into the page's links (?v=...), so the
// browser can keep a copy for a year and only fetch again after an update.
const assets = new Map();
const TEMPLATED = new Set([".html", ".css"]);
const COMPRESS = new Set([".html", ".css", ".js", ".svg", ".wasm"]);
const allFiles = [...new Set([...Object.values(publicFiles), ...Object.values(privateFiles), local("index.html"), local("login.html"), local("admin.html"), local("admin.js"), local("chat.html"), local("youtube.html"), local("ai.html")])];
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
// Compress one file at a time with light settings; doing them all at once uses a lot of memory.
let squeezeQueue = Promise.resolve();
function squeeze(a, kind) {
  const key = kind === "br" ? "br" : "gz";
  a[key] ??= (squeezeQueue = squeezeQueue.then(() => new Promise((done) => {
    const finish = (e, out) => done(e || out.length >= a.body.length ? null : out);
    if (kind === "br") {
      zlib.brotliCompress(a.body, { params: {
        [zlib.constants.BROTLI_PARAM_QUALITY]: 6, [zlib.constants.BROTLI_PARAM_LGWIN]: 20,
        [zlib.constants.BROTLI_PARAM_SIZE_HINT]: a.body.length,
      } }, finish);
    } else zlib.gzip(a.body, { level: 6, memLevel: 8 }, finish);
  })));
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
    Vary: res.getHeader("Vary") ? `Accept-Encoding, ${res.getHeader("Vary")}` : "Accept-Encoding",
  };
  if (encoded) headers["Content-Encoding"] = kind;
  if (req.headers["if-none-match"] === etag) return res.writeHead(304, headers).end();
  headers["Content-Length"] = body.length;
  res.writeHead(200, headers);
  res.end(req.method === "HEAD" ? undefined : body);
}
// Warm the compressed copies in the background so the first visitor doesn't wait.
setTimeout(() => { for (const f of allFiles) { const a = asset(f); if (COMPRESS.has(a.ext)) squeeze(a, "br"); } }, 50).unref?.();

// ---------- account requests ----------
// ---------- Lookout AI ----------
// Answers come from free AI services, tried in order: Claude (while a key's free credit lasts),
// Groq, then Google Gemini. When one is out of quota or down, the next one answers. Keys live in
// Render settings: ANTHROPIC_API_KEY, GROQ_API_KEY, GEMINI_API_KEY. Chats are never saved here.
const AI_PROVIDERS = [
  { id: "claude", name: "Claude", key: () => process.env.ANTHROPIC_API_KEY, kind: "anthropic",
    base: process.env.ANTHROPIC_BASE || "https://api.anthropic.com/v1", model: process.env.CLAUDE_MODEL || "claude-haiku-5-5" },
  { id: "groq", name: "Groq", key: () => process.env.GROQ_API_KEY, kind: "openai",
    base: process.env.GROQ_BASE || "https://api.groq.com/openai/v1", model: process.env.GROQ_MODEL || "openai/gpt-oss-120b", vision: process.env.GROQ_VISION_MODEL || "qwen/qwen3.8-27b" },
  { id: "gemini", name: "Gemini", key: () => process.env.GEMINI_API_KEY, kind: "openai",
    base: process.env.GEMINI_BASE || "https://generativelanguage.googleapis.com/v1beta/openai", model: process.env.GEMINI_MODEL || "gemini-flash-latest" },
].map((p) => ({ ...p, key: String(p.key() || "").trim() })).filter((p) => p.key);
const aiResting = new Map(); // provider id -> time it can be tried again after a limit or outage
const aiUse = new Map(); // user id -> { day, n }
const aiDay = () => new Date().toISOString().slice(0, 10);
const aiLimit = () => Math.max(0, Number(admin.aiDaily ?? (Number(process.env.AI_DAILY) || 60)));
function aiCount(id, add = 0) {
  const u = aiUse.get(id);
  const n = u && u.day === aiDay() ? u.n + add : add;
  if (add) aiUse.set(id, { day: aiDay(), n });
  return n;
}
const AI_SYSTEM = () => `You are the AI assistant built into Lookout, a web browser that runs inside a web page.
Be genuinely helpful, accurate and clear, like a smart friend who knows a lot.
- Answer the question first, then add detail only if it helps. Match the length to the question: short questions get short answers.
- Use Markdown when it helps: short paragraphs, lists, **bold** for key terms, tables for comparisons, and code blocks with the language name.
- Write math with LaTeX: $...$ inline and $$...$$ on its own line. For homework, show the steps clearly so the person can learn how it's done.
- If you aren't sure, say so instead of guessing. Never invent facts, quotes, links or sources.
- You can't browse the web or see the screen, except text, pictures or look-ups the person chooses to share. When those are included, use them and say where facts came from.
Today's date is ${new Date().toISOString().slice(0, 10)}.`;
const AI_BUDGET = 18_000; // characters of conversation sent per question, so a free plan's per-minute limit isn't hit
// Looks facts up on Wikipedia (free and official), for the "Look it up" switch.
const WIKI_API = process.env.WIKI_API || "https://en.wikipedia.org/w/api.php";
async function wikiLookup(question) {
  const ua = { "User-Agent": "Lookout/5 (self-hosted browser; AI look-ups)", "Api-User-Agent": "Lookout/5 (self-hosted browser; AI look-ups)" };
  const q = String(question).replace(/\s+/g, " ").slice(0, 200);
  const found = await fetch(`${WIKI_API}?action=query&list=search&format=json&srlimit=3&srsearch=${encodeURIComponent(q)}`, { headers: ua, signal: AbortSignal.timeout(6000) }).then((r) => r.json());
  const titles = (found?.query?.search || []).map((x) => x.title).slice(0, 3);
  if (!titles.length) return [];
  const pages = await fetch(`${WIKI_API}?action=query&prop=extracts|info&inprop=url&exintro=1&explaintext=1&exlimit=3&format=json&titles=${encodeURIComponent(titles.join("|"))}`, { headers: ua, signal: AbortSignal.timeout(6000) }).then((r) => r.json());
  return Object.values(pages?.query?.pages || {}).filter((p) => p.extract).sort((a, b) => titles.indexOf(a.title) - titles.indexOf(b.title))
    .map((p) => ({ title: p.title, url: p.fullurl || `https://en.wikipedia.org/wiki/${encodeURIComponent(p.title.replace(/ /g, "_"))}`, text: p.extract.slice(0, 2500) }));
}
// Pictures go only with the newest question. Each provider wants them written its own way.
function aiContent(p, m) {
  if (!m.images?.length) return m.content;
  if (p.kind === "anthropic") return [...m.images.map((u) => { const [, type, data] = /^data:(image\/[\w+.-]+);base64,(.+)$/.exec(u) || []; return { type: "image", source: { type: "base64", media_type: type, data } }; }), { type: "text", text: m.content || "What's in this picture?" }];
  return [{ type: "text", text: m.content || "What's in this picture?" }, ...m.images.map((u) => ({ type: "image_url", image_url: { url: u } }))];
}
// Streams one answer from one provider. Calls onText for each piece. Throws {retry:true} to move on.
async function aiStream(p, turns, system, onText, signal) {
  const anthropic = p.kind === "anthropic";
  if (anthropic) system = "You are Claude, made by Anthropic. " + system;
  const pictures = turns.some((m) => m.images?.length);
  const model = pictures && p.vision ? p.vision : p.model;
  const messages = turns.map((m) => ({ role: m.role, content: aiContent(p, m) }));
  const r = await fetch(p.base + (anthropic ? "/messages" : "/chat/completions"), {
    method: "POST", signal,
    headers: anthropic
      ? { "x-api-key": p.key, "anthropic-version": "2023-06-01", "content-type": "application/json" }
      : { authorization: "Bearer " + p.key, "content-type": "application/json" },
    body: JSON.stringify(anthropic
      ? { model, max_tokens: 3000, system, messages, stream: true }
      : { model, messages: [{ role: "system", content: system }, ...messages], stream: true, max_tokens: 3000 }),
  });
  if (!r.ok || !r.body) {
    const why = r.status === 429 || r.status === 402 || r.status === 403 || r.status === 400 && anthropic ? "limit" : r.status >= 500 ? "down" : "error";
    throw Object.assign(new Error(`${p.name} said ${r.status}`), { retry: true, why });
  }
  const reader = r.body.getReader(), dec = new TextDecoder();
  let buf = "", got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (!data || data === "[DONE]") continue;
      let j;
      try { j = JSON.parse(data); } catch { continue; }
      const piece = anthropic ? (j.type === "content_block_delta" ? j.delta?.text : "") : j.choices?.[0]?.delta?.content;
      if (j.type === "error" || j.error) throw Object.assign(new Error(j.error?.message || "error"), { retry: !got, why: "down" });
      if (piece) { got += piece.length; onText(piece); }
    }
  }
  if (!got) throw Object.assign(new Error(`${p.name} sent nothing`), { retry: true, why: "down" });
}
async function aiAnswer(req, res, me, body) {
  if (!AI_PROVIDERS.length) throw new Problem(503, "The AI isn't set up on this Lookout yet. The owner needs to add a free AI key.");
  const isOwner = PRIVATE;
  const limit = aiLimit();
  if (!isOwner && aiCount(me.id) >= limit) throw new Problem(429, limit ? `You've used today's ${limit} AI messages. They come back tomorrow.` : "The AI is turned off for everyone right now.");
  // Clean up what the page sent: text only (plus pictures on the newest question), and only as much
  // of the conversation as fits the budget, newest first.
  const all = (Array.isArray(body.messages) ? body.messages : []).slice(-40)
    .map((m) => ({ role: m?.role === "assistant" ? "assistant" : "user", content: String(m?.content ?? "").slice(0, 12_000) }));
  const last = Array.isArray(body.messages) ? body.messages.at(-1) : null;
  const images = (Array.isArray(last?.images) ? last.images : []).filter((u) => typeof u === "string" && /^data:image\/(png|jpe?g|webp|gif);base64,[\w+/=]+$/.test(u) && u.length < 2_500_000).slice(0, 3);
  if (all.length && images.length) all[all.length - 1].images = images;
  let page = body.page && typeof body.page === "object" && body.page.text ? body.page : null;
  let room = AI_BUDGET - (page ? Math.min(String(page.text).length, 8000) : 0) - (body.lookup ? 6000 : 0);
  const turns = [];
  for (let i = all.length - 1; i >= 0; i--) {
    const m = all[i];
    if (!m.content.trim() && !m.images) continue;
    if (turns.length && room - m.content.length < 0) break;
    room -= m.content.length;
    turns.unshift(turns.length ? m : { ...m, content: m.content.slice(0, Math.max(2000, AI_BUDGET)) });
  }
  while (turns.length && turns[0].role !== "user") turns.shift();
  if (!turns.length || turns.at(-1).role !== "user") throw new Problem(400, "Type a message first.");
  let system = AI_SYSTEM();
  if (page) {
    system += `\n\nThe user attached the web page they were reading. Use it to answer.\nTitle: ${String(page.title || "").slice(0, 300)}\nAddress: ${String(page.url || "").slice(0, 500)}\nPage text:\n"""\n${String(page.text).slice(0, 8000)}\n"""`;
  }
  res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" });
  const send = (o) => res.write("data: " + JSON.stringify(o) + "\n\n");
  if (body.lookup) {
    send({ status: "Looking it up" });
    const found = await wikiLookup(String(body.lookupQuery || turns.at(-1).content)).catch(() => []);
    if (found.length) {
      system += "\n\nLook-up results from Wikipedia, for the person's question. Use them where they help, and mention which article a fact came from:\n" +
        found.map((f, i) => `[${i + 1}] ${f.title} (${f.url})\n${f.text}`).join("\n\n");
      send({ sources: found.map(({ title, url }) => ({ title, url })) });
    } else send({ sources: [] });
  }
  const stop = new AbortController();
  res.on("close", () => stop.abort());
  let started = false, lastWhy = "";
  for (const p of AI_PROVIDERS) {
    if ((aiResting.get(p.id) || 0) > Date.now()) continue;
    try {
      await aiStream(p, turns, system, (t) => { if (!started) { started = true; send({ by: p.name }); } send({ t }); }, stop.signal);
      if (!isOwner) aiCount(me.id, 1);
      send({ done: true, by: p.name, left: isOwner ? null : Math.max(0, limit - aiCount(me.id)) });
      return res.end();
    } catch (e) {
      if (stop.signal.aborted) return res.end();
      lastWhy = e.why || "error";
      // A limit rests that service for 10 minutes; an outage for 2. Then the next one gets a turn.
      aiResting.set(p.id, Date.now() + (lastWhy === "limit" ? 600_000 : 120_000));
      if (started || !e.retry) { send({ error: "The answer got cut off. Try again." }); return res.end(); }
    }
  }
  send({ error: lastWhy === "limit" ? "All the free AI services are at their limit right now. Try again in a few minutes." : "The AI services aren't answering right now. Try again in a minute." });
  res.end();
}

// ---------- YouTube app ----------
// Search uses YouTube's official Data API with the owner's key (YOUTUBE_API_KEY in Render).
// Videos play in YouTube's official embedded player, straight from YouTube to the viewer.
const YT_KEY = String(process.env.YOUTUBE_API_KEY || "").trim();
const YT_API = String(process.env.YOUTUBE_API_BASE || "https://www.googleapis.com/youtube/v3").replace(/\/+$/, "");
const ytCache = new Map();
const ytTries = new Map(); // a free key allows about 100 searches a day, so each person gets 40 an hour
function ytAllowed(id) {
  const now = Date.now();
  const list = (ytTries.get(id) || []).filter((t) => now - t < 3_600_000);
  if (list.length >= 40) return false;
  list.push(now);
  ytTries.set(id, list);
  return true;
}
const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const unescapeHtml = (t) => String(t || "").replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, c) =>
  c[0] === "#" ? String.fromCodePoint(c[1].toLowerCase() === "x" ? parseInt(c.slice(2), 16) : Number(c.slice(1))) : ENTITIES[c.toLowerCase()] ?? m);
function ytLength(iso) {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(iso || "");
  if (!m) return "";
  const h = Number(m[1] || 0) * 24 + Number(m[2] || 0), min = Number(m[3] || 0), s = String(Number(m[4] || 0)).padStart(2, "0");
  return h ? `${h}:${String(min).padStart(2, "0")}:${s}` : `${min}:${s}`;
}
const ytSeconds = (iso) => { const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(iso || ""); return m ? ((Number(m[1] || 0) * 24 + Number(m[2] || 0)) * 60 + Number(m[3] || 0)) * 60 + Number(m[4] || 0) : 0; };
const ytItem = (v) => ({
  id: v.id, title: unescapeHtml(v.snippet?.title), channel: unescapeHtml(v.snippet?.channelTitle), channelId: v.snippet?.channelId || "", published: v.snippet?.publishedAt || null,
  length: v.snippet?.liveBroadcastContent === "live" ? "LIVE" : ytLength(v.contentDetails?.duration), seconds: ytSeconds(v.contentDetails?.duration),
  views: Number(v.statistics?.viewCount) || null,
});
const ytThumb = (t) => (t?.medium || t?.high || t?.default)?.url || "";
const ytChannel = (c) => ({
  kind: "channel", id: c.id, title: unescapeHtml(c.snippet?.title), handle: c.snippet?.customUrl || "", avatar: (c.snippet?.thumbnails?.medium || c.snippet?.thumbnails?.default)?.url || "",
  description: c.snippet?.description || "", subs: c.statistics?.hiddenSubscriberCount ? null : Number(c.statistics?.subscriberCount) || null,
  videos: Number(c.statistics?.videoCount) || null, banner: c.brandingSettings?.image?.bannerExternalUrl || "",
  uploads: c.contentDetails?.relatedPlaylists?.uploads || (String(c.id).startsWith("UC") ? "UU" + String(c.id).slice(2) : ""),
});
const ytPlaylist = (p) => ({
  kind: "playlist", id: p.id?.playlistId || p.id, title: unescapeHtml(p.snippet?.title), channel: unescapeHtml(p.snippet?.channelTitle), channelId: p.snippet?.channelId || "",
  thumb: ytThumb(p.snippet?.thumbnails), count: Number(p.contentDetails?.itemCount) || null, description: p.snippet?.description || "",
});
// YouTube gives about 100 searches a day for the whole site. Everything else (channels, comments,
// playlists, the subscriptions feed) is cheap. Searches are cached for 6 hours, and the last few
// searches of the day are kept for whoever needs them.
const ytSearchDay = { day: "", n: 0 };
const YT_SEARCH_DAY = Math.max(1, Number(process.env.YOUTUBE_SEARCHES_PER_DAY) || 95);
function ytSearchBudget() {
  const day = new Date(Date.now() - 8 * 3_600_000).toISOString().slice(0, 10); // resets around midnight Pacific
  if (ytSearchDay.day !== day) Object.assign(ytSearchDay, { day, n: 0 });
  if (ytSearchDay.n >= YT_SEARCH_DAY) throw new Problem(503, "YouTube search has used up today's free allowance. It comes back after midnight Pacific time. Channels, subscriptions and links still work.");
  ytSearchDay.n++;
}
async function ytChannels(ids) {
  if (!ids.length) return [];
  const found = await ytGet("/channels", { part: "snippet,statistics,contentDetails,brandingSettings", id: ids.join(","), maxResults: 50 });
  const byId = new Map((found.items || []).map((c) => [c.id, ytChannel(c)]));
  return ids.map((id) => byId.get(id)).filter(Boolean);
}
// Newest uploads of a channel, from its uploads playlist (cheap, and no search needed).
async function ytUploads(channelId, max = 12, page = "") {
  const uploads = "UU" + channelId.slice(2);
  const found = await ytGet("/playlistItems", { part: "contentDetails", playlistId: uploads, maxResults: max, ...(page ? { pageToken: page } : {}) }).catch((e) => { if (e.status === 404) return { items: [] }; throw e; });
  return { items: await ytVideos((found.items || []).map((i) => i.contentDetails?.videoId).filter(Boolean)), next: found.nextPageToken || null };
}
const ytCatOk = new Set(["0", "10", "17", "20", "24", "25", "28", "1", "23", "26"]);
async function ytGet(pathname, params) {
  const u = new URL(YT_API + pathname);
  for (const [k, v] of Object.entries({ ...params, key: YT_KEY })) u.searchParams.set(k, v);
  let r, body = {};
  try {
    r = await fetch(u, { signal: AbortSignal.timeout(10_000) });
    body = await r.json().catch(() => ({}));
  } catch { throw new Problem(502, "YouTube didn't answer. Try again in a moment."); }
  if (!r.ok) {
    const reason = body?.error?.errors?.[0]?.reason || "";
    if (reason === "quotaExceeded" || reason === "dailyLimitExceeded") throw new Problem(503, "YouTube search has used up today's free allowance. It resets at midnight Pacific time.");
    if (/key/i.test(reason) || /API key/i.test(body?.error?.message || "")) throw new Problem(503, "The YouTube API key isn't working. The owner should check YOUTUBE_API_KEY in Render.");
    if (reason === "commentsDisabled") throw new Problem(403, "Comments are turned off for this video.");
    if (r.status === 404 || reason === "playlistNotFound" || reason === "channelNotFound" || reason === "videoChartNotFound") throw new Problem(404, "YouTube couldn't find that.");
    throw new Problem(502, "YouTube didn't answer. Try again in a moment.");
  }
  return body;
}
async function ytCached(key, ms, make) {
  const hit = ytCache.get(key);
  if (hit && Date.now() - hit.at < ms) return hit.data;
  const data = await make();
  ytCache.set(key, { at: Date.now(), data });
  if (ytCache.size > 400) ytCache.delete(ytCache.keys().next().value);
  return data;
}
async function ytVideos(ids) {
  if (!ids.length) return [];
  const found = await ytGet("/videos", { part: "snippet,contentDetails,statistics", id: ids.join(","), maxResults: 50 });
  const byId = new Map((found.items || []).map((v) => [v.id, ytItem(v)]));
  return ids.map((id) => byId.get(id)).filter(Boolean);
}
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
const readJson = async (req, limit = 8192) => {
  try { return JSON.parse(await readBody(req, limit)) || {}; }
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
const speedBytes = crypto.randomBytes(5 * 1048576); // random, so nothing along the way can squeeze it smaller

async function api(req, res, url) {
  const send = (data, status = 200) => {
    res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(JSON.stringify(data));
  };
  if (!store.configured) {
    if (url.pathname === "/api/state") return send({ ready: false });
    throw new Problem(503, "This site has no database yet.");
  }
  // Speed test endpoints, open to the admin panel on your other sites.
  if (url.pathname === "/api/ping" || url.pathname === "/api/speed") {
    const head = { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store", "Content-Type": url.pathname === "/api/ping" ? "application/json" : "application/octet-stream" };
    if (url.pathname === "/api/ping") return res.writeHead(200, head).end(JSON.stringify({ t: Date.now() }));
    const mb = Math.max(0.25, Math.min(5, Number(url.searchParams.get("mb")) || 1));
    res.writeHead(200, { ...head, "Content-Length": String(Math.round(mb * 1048576)) });
    return res.end(speedBytes.subarray(0, Math.round(mb * 1048576)));
  }
  await ready();
  runSchedule().catch(() => {});
  if (url.pathname.startsWith("/api/admin/")) return adminApi(req, res, url, send);
  if (maintenanceText() && !["/api/state", "/api/notice"].includes(url.pathname)) throw new Problem(503, maintenanceText());
  const route = `${req.method} ${url.pathname}`;
  if (req.method !== "GET" && !sameSite(req)) throw new Problem(403, "That request came from another site.");

  if (route === "GET /api/state") {
    return send({ ready: true, signupOpen: await signupOpen(), private: PRIVATE, priority: PRIORITY, watched: logOn(), invite: !PRIVATE && signupMode() === "invite", maintenance: maintenanceText() });
  }
  if (route === "GET /api/download") return send(await openSiteInfo());
  if (route === "GET /api/notice") return send({ announcement: admin.announcement || null, maintenance: maintenanceText(), rev: admin.rev || 0 });
  if (route === "POST /api/salt") return send({ salt: await store.saltFor(String((await readJson(req)).username || "").slice(0, 60)) });
  if (route === "POST /api/signup") {
    if (tooMany(req)) throw new Problem(429, "Too many tries. Wait 15 minutes, then try again.");
    const b = await readJson(req);
    const username = String(b.username || "").trim();
    if (PRIORITY) throw new Problem(403, "You can't make accounts here. Make one on the public Lookout, then ask the owner for priority access.");
    if (username.length < 2 || username.length > 30) throw new Problem(400, "Pick a username between 2 and 30 characters.");
    let invite = null;
    const given = String(b.invite || "").trim().toUpperCase();
    if (!PRIVATE && (given || signupMode() === "invite")) {
      invite = (admin.invites || []).find((i) => i.code === given);
      if (!invite && signupMode() === "invite") throw new Problem(403, "That invite code isn't right.");
      if (invite && invite.max && invite.uses >= invite.max) throw new Problem(403, "That invite code has been used up.");
    }
    // A priority invite lets people in even while sign-up is closed.
    const rules = invite?.priority && signupMode() !== "lock" ? { max: maxAccounts() } : signupRules();
    if (!PRIVATE && signupMode() === "closed" && !invite?.priority) throw new Problem(403, "Sign-up is closed on this site.");
    const made = await store.createUser({ username, salt: code(b.salt), proof: code(b.proof), lockedKey: code(b.lockedKey) }, rules);
    if (made.closed) throw new Problem(403, PRIVATE ? "This Lookout is private." : "Sign-up is closed on this site.");
    if (made.full) throw new Problem(403, "This Lookout is full. Ask the owner for a spot.");
    if (made.taken) throw new Problem(409, "That username is taken.");
    if (invite) {
      invite.uses = (invite.uses || 0) + 1;
      if (invite.priority && made.id) { await store.setPriority(made.id, true); priorityAt = 0; }
      await saveAdmin();
    }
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
    if (isBanned(user.username)) throw new Problem(403, "This account has been blocked on this site.");
    if (PRIORITY && !(await hasPriority(user.id))) throw new Problem(403, "This account doesn't have priority access. Ask the owner, or use the public Lookout.");
    store.touchSeen(user.id).catch(() => {});
    startSession(req, res, user);
    return send({ id: user.id, lockedKey: user.locked_key });
  }
  if (route === "POST /api/logout") {
    res.setHeader("Set-Cookie", cookie(req, "", 0));
    return send({});
  }

  const me = await whoIs(req);
  if (!me) throw new Problem(401, "Sign in first.");
  if (route === "GET /api/me") {
    return send({ id: me.id, username: me.username, versions: await store.versions(me.id), blocked: (admin.blocked || []).filter(validHost), admin: PRIVATE && isOwner(me.username), feedback: !PRIVATE, chat: chatOn(), ai: AI_PROVIDERS.length > 0,
      site: SITE_NAME, watched: logOn(), defaults: admin.defaults || null,
      data: capFor(me.id) ? { cap: capFor(me.id) * GB, used: await monthUsedNow(me.id).catch(() => 0) } : null,
      priority: !ROOMY && (await hasPriority(me.id)) && (await findPriority(), prioritySite()) || null,
      // The address in the Share guide: the priority site's (it looks like a plain calculator site) when
      // there is one, otherwise the open site. Every download page there gives the normal launcher.
      share: shareSite(req), shareSignup: ROOMY ? (openSiteInfo(), openInfo?.signup || "open") : (await openSiteInfo()).signup });
  }
  if (route === "POST /api/ai/chat") return aiAnswer(req, res, me, await readJson(req, 8_000_000));
  if (route === "GET /api/ai/status") {
    const isOwner = PRIVATE;
    return send({ ready: AI_PROVIDERS.length > 0, services: AI_PROVIDERS.map((p) => p.name), left: isOwner ? null : Math.max(0, aiLimit() - aiCount(me.id)), limit: isOwner ? null : aiLimit() });
  }
  if (route.startsWith("GET /api/youtube/")) {
    const q = (k, n = 100) => String(url.searchParams.get(k) || "").trim().slice(0, n);
    const idOk = (v, re = /^[\w-]{2,64}$/) => { if (!re.test(v)) throw new Problem(400, "That isn't a YouTube link."); return v; };
    const page = q("page", 80).replace(/[^\w-]/g, "");
    const need = () => { if (!YT_KEY) throw new Problem(503, "YouTube isn't set up yet. The owner needs to add a YouTube API key. You can still paste any video link to play it."); };
    const what = route.slice("GET /api/youtube/".length);
    if (what === "home") {
      if (!YT_KEY) return send({ ready: false });
      const cat = ytCatOk.has(q("cat")) ? q("cat") : "0";
      const popular = await ytCached("popular:" + cat, 30 * 60_000, async () =>
        (await ytGet("/videos", { part: "snippet,contentDetails,statistics", chart: "mostPopular", regionCode: "US", maxResults: 48, ...(cat !== "0" ? { videoCategoryId: cat } : {}) })).items.map(ytItem))
        .catch((e) => { if (e.status === 404) return []; throw e; });
      return send({ ready: true, popular });
    }
    if (what === "shorts") {
      need();
      // One search for Shorts, shared by everyone and kept for 6 hours.
      return send(await ytCached("shorts:" + page, 6 * 3_600_000, async () => {
        ytSearchBudget();
        const found = await ytGet("/search", { part: "snippet", type: "video", q: "#shorts", videoDuration: "short", order: "viewCount", publishedAfter: new Date(Date.now() - 7 * 86_400_000).toISOString(), regionCode: "US", maxResults: 30, safeSearch: "moderate", ...(page ? { pageToken: page } : {}) });
        return { items: (await ytVideos(found.items.map((i) => i.id?.videoId).filter(Boolean))).filter((v) => v.seconds && v.seconds <= 180), next: found.nextPageToken || null };
      }));
    }
    if (what === "search") {
      need();
      const text = q("q");
      if (!text) throw new Problem(400, "Type something to search for.");
      const kind = ["video", "channel", "playlist"].includes(q("type")) ? q("type") : "all";
      const key = `s:${kind}:${text.toLowerCase()}:${page}`;
      if (!ytCache.has(key) && !ytAllowed(me.id)) throw new Problem(429, "That's a lot of searches. Try again in a little while.");
      return send(await ytCached(key, 6 * 3_600_000, async () => {
        ytSearchBudget();
        const found = await ytGet("/search", { part: "snippet", type: kind === "all" ? "video,channel,playlist" : kind, q: text, maxResults: 25, safeSearch: "moderate", ...(page ? { pageToken: page } : {}) });
        const vids = await ytVideos(found.items.filter((i) => i.id?.videoId).map((i) => i.id.videoId));
        const chans = await ytChannels(found.items.filter((i) => i.id?.kind === "youtube#channel").map((i) => i.id.channelId));
        const vmap = new Map(vids.map((v) => [v.id, v])), cmap = new Map(chans.map((c) => [c.id, c]));
        const items = found.items.map((i) => i.id?.videoId ? vmap.get(i.id.videoId) : i.id?.channelId && i.id.kind === "youtube#channel" ? cmap.get(i.id.channelId)
          : i.id?.playlistId ? ytPlaylist({ id: i.id, snippet: i.snippet }) : null).filter(Boolean);
        return { items, next: found.nextPageToken || null };
      }));
    }
    if (what === "video") {
      const id = idOk(q("id"), /^[\w-]{11}$/);
      if (!YT_KEY) return send({ id, title: "", channel: "" });
      return send(await ytCached("vd:" + id, 30 * 60_000, async () => {
        const found = await ytGet("/videos", { part: "snippet,contentDetails,statistics", id });
        const v = found.items?.[0];
        if (!v) throw new Problem(404, "That video isn't available.");
        const item = { ...ytItem(v), description: v.snippet?.description || "", likes: Number(v.statistics?.likeCount) || null, comments: Number(v.statistics?.commentCount) || null, tags: (v.snippet?.tags || []).slice(0, 12) };
        const [ch] = await ytChannels([item.channelId]).catch(() => []);
        return { ...item, channelInfo: ch || null };
      }));
    }
    if (what === "comments") {
      need();
      const id = idOk(q("id"), /^[\w-]{11}$/);
      const order = q("order") === "time" ? "time" : "relevance";
      return send(await ytCached(`cm:${id}:${order}:${page}`, 15 * 60_000, async () => {
        const found = await ytGet("/commentThreads", { part: "snippet", videoId: id, maxResults: 20, order, textFormat: "plainText", ...(page ? { pageToken: page } : {}) });
        return { items: (found.items || []).map((t) => { const c = t.snippet?.topLevelComment?.snippet || {};
          return { author: c.authorDisplayName || "", avatar: c.authorProfileImageUrl || "", channelId: c.authorChannelId?.value || "", text: String(c.textDisplay || c.textOriginal || "").slice(0, 4000), likes: Number(c.likeCount) || 0, published: c.publishedAt || null, replies: Number(t.snippet?.totalReplyCount) || 0 }; }),
          next: found.nextPageToken || null };
      }));
    }
    if (what === "channel") {
      need();
      const handle = q("handle").replace(/^@/, "");
      const id = handle ? "" : idOk(q("id"), /^UC[\w-]{22}$/);
      const ch = await ytCached("ch:" + (id || "@" + handle.toLowerCase()), 60 * 60_000, async () => {
        const found = await ytGet("/channels", { part: "snippet,statistics,contentDetails,brandingSettings", ...(id ? { id } : { forHandle: "@" + idOk(handle, /^[\w.-]{1,60}$/) }) });
        if (!found.items?.[0]) throw new Problem(404, "That channel isn't on YouTube.");
        return ytChannel(found.items[0]);
      });
      const tab = q("tab");
      if (tab === "playlists") return send({ channel: ch, ...(await ytCached(`chp:${ch.id}:${page}`, 60 * 60_000, async () => {
        const found = await ytGet("/playlists", { part: "snippet,contentDetails", channelId: ch.id, maxResults: 24, ...(page ? { pageToken: page } : {}) });
        return { items: (found.items || []).map(ytPlaylist), next: found.nextPageToken || null };
      })) });
      return send({ channel: ch, ...(await ytCached(`chu:${ch.id}:${page}`, 20 * 60_000, () => ytUploads(ch.id, 30, page))) });
    }
    if (what === "playlist") {
      need();
      const id = idOk(q("id"), /^[\w-]{10,64}$/);
      return send(await ytCached(`pl:${id}:${page}`, 20 * 60_000, async () => {
        const info = page ? null : (await ytGet("/playlists", { part: "snippet,contentDetails", id })).items?.[0];
        if (!page && !info) throw new Problem(404, "That playlist isn't available. It may be private.");
        const found = await ytGet("/playlistItems", { part: "contentDetails", playlistId: id, maxResults: 50, ...(page ? { pageToken: page } : {}) });
        return { playlist: info ? ytPlaylist(info) : null, items: await ytVideos((found.items || []).map((i) => i.contentDetails?.videoId).filter(Boolean)), next: found.nextPageToken || null };
      }));
    }
    if (what === "feed") {
      need();
      // The subscriptions feed: newest uploads from up to 40 channels someone follows. No searches used.
      const ids = [...new Set(q("ids", 2000).split(",").filter((c) => /^UC[\w-]{22}$/.test(c)))].slice(0, 40);
      const lists = await Promise.all(ids.map((c) => ytCached("feed:" + c, 30 * 60_000, () => ytUploads(c, 6).then((r) => r.items)).catch(() => [])));
      const items = lists.flat().sort((x, y) => Date.parse(y.published || 0) - Date.parse(x.published || 0)).slice(0, 60);
      return send({ items });
    }
    if (what === "channels") {
      need();
      const ids = [...new Set(q("ids", 2000).split(",").filter((c) => /^UC[\w-]{22}$/.test(c)))].slice(0, 50);
      return send({ items: await ytCached("chs:" + ids.sort().join(","), 60 * 60_000, () => ytChannels(ids)) });
    }
    throw new Problem(404, "Nothing here.");
  }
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
      await chat?.forget(me.id).catch(() => {});
      res.setHeader("Set-Cookie", cookie(req, "", 0));
      return send({});
    }
    startSession(req, res, await store.changePassword(me.id, { salt: code(b.salt), proof: code(b.proof), lockedKey: code(b.lockedKey) }));
    return send({});
  }

  if (route === "POST /api/feedback") {
    if (PRIVATE) throw new Problem(404, "Nothing here.");
    const text = String((await readJson(req)).text || "").replace(/\s+$/g, "").trim();
    if (text.length < 2) throw new Problem(400, "Type a message first.");
    if (text.length > 2000) throw new Problem(400, "That message is too long.");
    if ((await store.feedbackToday(me.id)) >= 20) throw new Problem(429, "You've sent a lot today. Try again tomorrow.");
    await store.addFeedback(me.id, me.username, text);
    return send({ ok: true });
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

// ---------- admin api ----------
const live = new Map(); // person id -> their open tunnel sockets
const keyHash = (k) => crypto.createHash("sha256").update(String(k)).digest("hex");
function flush(id, sock) {
  const total = sock.bytesRead + sock.bytesWritten;
  const extra = total - (sock.counted || 0);
  if (extra > 0) {
    sock.counted = total;
    store.addUsage(id, extra).catch(() => {});
    store.addDaily(SITE_NAME, id, extra).catch(() => {});
    if (monthCache.has(id)) monthCache.get(id).bytes += extra;
  }
}
// ---------- monthly data caps (public site only) ----------
const GB = 1e9;
const monthCache = new Map(); // id -> { bytes, at }
async function monthUsedNow(id) {
  let c = monthCache.get(id);
  if (!c || Date.now() - c.at > 10 * 60_000) { c = { bytes: await store.monthUsed(SITE_NAME, id), at: Date.now() }; monthCache.set(id, c); }
  return c.bytes + unsaved(id);
}
const capFor = (id) => (ROOMY ? null : admin.dataCaps?.[id] ?? admin.dataCapGB ?? null);
async function overCap(id) {
  const cap = capFor(id);
  return cap ? (await monthUsedNow(id)) >= cap * GB : false;
}
if (!ROOMY) setInterval(async () => {
  for (const [id, set] of live) if (set.size && (await overCap(id).catch(() => false))) for (const sock of set) { flush(id, sock); sock.destroy(); }
}, 60_000).unref();

// ---------- activity log: which site names each person visits ----------
const logOn = () => !PRIVATE && admin.activityLog !== false;

// ---------- keep awake ----------
// Render puts a free site to sleep after 15 minutes without visitors. Every 10 minutes each site
// visits its own address and the other Lookout sites it already knows (never the private one's),
// so none of them sit idle long enough to fall asleep. A switch in the admin panel turns it off.
const AWAKE_EVERY_MIN = Math.max(0.05, Number(process.env.KEEP_AWAKE_MINUTES) || 10);
const awakeOn = () => !MOVED_TO && admin.keepAwake !== false;
const awakeLast = new Map(); // address -> { ok, at }
function awakeTargets() {
  const list = [process.env.RENDER_EXTERNAL_URL, process.env.PUBLIC_URL, FRIENDS_SITE, prioritySite(), ...String(process.env.KEEP_AWAKE || "").split(",")];
  return [...new Set(list.map((u) => baseOf(String(u || "").trim())).filter(Boolean))];
}
async function keepAwake() {
  if (store.configured) await ready().catch(() => {}); // load the owner's on/off choice first
  if (!awakeOn()) return;
  await Promise.all(awakeTargets().map(async (u) => {
    let ok = false;
    try { ok = (await fetch(new URL("/api/ping", u), { headers: { "User-Agent": "Lookout keep-awake" }, signal: AbortSignal.timeout(90_000) })).ok; } catch {}
    awakeLast.set(u, { ok, at: Date.now() });
  }));
}
setInterval(keepAwake, AWAKE_EVERY_MIN * 60_000 * (0.9 + Math.random() * 0.1)).unref();
setTimeout(keepAwake, 20_000).unref();
const TWO_PART = new Set("co.uk org.uk ac.uk gov.uk me.uk com.au net.au org.au edu.au co.nz co.jp ne.jp co.kr com.br com.mx com.ar co.in co.za com.tr com.cn com.hk com.sg com.tw co.il".split(" "));
function siteOf(host) {
  host = String(host).toLowerCase().replace(/\.$/, "");
  if (/^[\d.]+$/.test(host) || host.includes(":")) return host;
  const parts = host.split(".");
  return parts.slice(TWO_PART.has(parts.slice(-2).join(".")) ? -3 : -2).join(".");
}
const visitBuffer = new Map(); // "id|site" -> hits
function noteVisit(id, host) {
  if (!logOn()) return;
  const key = id + "|" + siteOf(host);
  visitBuffer.set(key, (visitBuffer.get(key) || 0) + 1);
}
function flushVisits() {
  if (!visitBuffer.size) return;
  const rows = [...visitBuffer].map(([k, hits]) => { const i = k.indexOf("|"); return [Number(k.slice(0, i)), k.slice(i + 1), hits]; });
  visitBuffer.clear();
  store.addVisits(SITE_NAME, rows).catch(() => {});
}
if (!PRIVATE) {
  setInterval(flushVisits, 60_000).unref();
  setInterval(() => store.pruneVisits().catch(() => {}), 6 * 3600_000).unref();
}
const socketFor = (id) => class extends NodeTCPSocket {
  constructor(hostname, port) { super(hostname, port); noteVisit(id, hostname); }
};
setInterval(() => { for (const [id, set] of live) for (const sock of set) flush(id, sock); }, 5 * 60_000).unref();
const unsaved = (id) => [...(live.get(id) || [])].reduce((n, s) => n + s.bytesRead + s.bytesWritten - (s.counted || 0), 0);
async function kick(id) {
  await store.endSessions(id);
  known.delete(id);
  for (const sock of live.get(id) || []) sock.destroy();
}
function adminSettings() {
  return {
    signups: signupMode(), maxAccounts: admin.maxAccounts || null, defaultMax: MAX_ACCOUNTS,
    tunnelsPerPerson: admin.tunnelsPerPerson || null, defaultTunnels: TUNNELS_PER_PERSON,
    blocked: admin.blocked || [], announcement: admin.announcement || null,
    maintenance: admin.maintenance || { on: false, text: "" }, invites: admin.invites || [],
    dataCapGB: admin.dataCapGB || null, dataCaps: admin.dataCaps || {}, activityLog: logOn(),
    ai: { services: AI_PROVIDERS.map((p) => p.name), daily: aiLimit(), usedToday: [...aiUse.values()].filter((u) => u.day === aiDay()).reduce((a, u) => a + u.n, 0) },
    keepAwake: { on: awakeOn(), every: AWAKE_EVERY_MIN, sites: awakeTargets().map((u) => ({ url: u, ...(awakeLast.get(u) || {}) })) },
    schedule: admin.schedule || [], defaults: admin.defaults || {},
    links: { friends: FRIENDS_SITE || null, priority: prioritySite() || null },
  };
}

// ---------- things the owner scheduled ----------
async function runSchedule() {
  const due = (admin.schedule || []).filter((x) => x.at <= Date.now());
  if (!due.length) return;
  admin.schedule = admin.schedule.filter((x) => x.at > Date.now());
  for (const x of due) {
    if (x.kind === "announce") admin.announcement = { id: Date.now().toString(36) + x.id, text: x.text };
    if (x.kind === "announce-clear") admin.announcement = null;
    if (x.kind === "maintenance-on" && !PRIVATE) {
      admin.maintenance = { on: true, text: x.text || admin.maintenance?.text || "" };
      for (const set of live.values()) for (const sock of set) sock.destroy();
    }
    if (x.kind === "maintenance-off") admin.maintenance = { ...(admin.maintenance || {}), on: false };
  }
  await saveAdmin();
}
setInterval(() => { if (adminLoading) runSchedule().catch(() => {}); }, 20_000).unref();
async function forward(req, res, url, base, label) {
  if (!base || !keyOk()) throw new Problem(409, `The ${label} isn't connected yet.`);
  const target = new URL(url.pathname, base);
  for (const [k, v] of url.searchParams) if (k !== "site") target.searchParams.set(k, v);
  const body = req.method === "GET" ? undefined : await readBody(req, 65536);
  let reply;
  try {
    reply = await fetch(target, { method: req.method, body, redirect: "manual", signal: AbortSignal.timeout(15000),
      headers: { "X-Admin-Key": ADMIN_KEY, "Content-Type": "application/json" } });
  } catch { throw new Problem(504, `The ${label} is asleep or waking up.`); }
  const text = await reply.text();
  if (!(reply.headers.get("content-type") || "").includes("application/json")) throw new Problem(504, `The ${label} is asleep or waking up.`);
  res.writeHead(reply.status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(text);
}
async function adminApi(req, res, url, send) {
  const byKey = ADMIN_KEY.length >= 16 && same(keyHash(req.headers["x-admin-key"] || ""), keyHash(ADMIN_KEY));
  let byOwner = false;
  if (!byKey && PRIVATE) {
    const me = await whoIs(req).catch(() => null);
    byOwner = !!me && isOwner(me.username) && (req.method === "GET" || sameSite(req));
  }
  if (!byKey && !byOwner) throw new Problem(404, "Nothing here.");
  if (byOwner && url.searchParams.get("site") === "friends") return forward(req, res, url, FRIENDS_SITE, "friends' site");
  if (byOwner && url.searchParams.get("site") === "priority") { await findSoon(); return forward(req, res, url, prioritySite(), "priority site"); }
  const route = `${req.method} ${url.pathname.slice("/api/admin".length)}`;

  if (route === "GET /overview") {
    await findSoon();
    let online = 0, connections = 0, pending = 0;
    for (const [id, set] of live) { if (set.size) online++; connections += set.size; pending += unsaved(id); }
    return send({
      site: PRIVATE ? "private" : PRIORITY ? "priority" : "friends", owner: PRIVATE ? OWNER : null, build: BUILD, startedAt,
      origin: `${isHttps(req) ? "https" : "http"}://${String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim()}`,
      memory: process.memoryUsage().rss, online, connections, accounts: PRIORITY ? (await store.priorityIds()).size : await store.userCount(),
      maxAccounts: PRIVATE ? 1 : PRIORITY ? null : maxAccounts(), monthBytes: (await store.monthTotal()) + pending,
      db: await store.dbSize(), dbLimit: 1024 ** 3, friendsConnected: PRIVATE ? !!FRIENDS_SITE && keyOk() : null,
      priorityConnected: PRIVATE ? !!prioritySite() && keyOk() : null,
      feedback: ROOMY ? 0 : await store.unreadFeedback(),
      settings: adminSettings(),
    });
  }
  if (route === "GET /users") {
    const pri = await store.priorityIds();
    return send((await store.listUsers()).filter((u) => !PRIORITY || pri.has(u.id)).map((u) => ({
      priority: pri.has(u.id),
      id: u.id, username: u.username, created: u.created_at, lastSeen: live.get(u.id)?.size ? new Date() : u.last_seen,
      online: live.get(u.id)?.size || 0, bytes: u.bytes + unsaved(u.id), limit: admin.userLimits?.[u.id] || null,
      banned: isBanned(u.username), owner: PRIVATE && isOwner(u.username),
    })));
  }
  const b = req.method === "POST" ? await readJson(req) : {};
  const userAction = /^POST \/users\/(kick|ban|unban|delete|limit|priority)$/.exec(route)?.[1];
  if (userAction) {
    const id = Number(b.id);
    const target = Number.isSafeInteger(id) ? await store.userById(id) : null;
    if (!target) throw new Problem(404, "That account doesn't exist anymore.");
    if (PRIVATE && isOwner(target.username) && userAction !== "limit") throw new Problem(400, "You can't do that to your own account.");
    if (userAction === "priority") {
      if (ROOMY) throw new Problem(400, "Give priority from the friends' site.");
      await store.setPriority(id, !!b.on);
      priorityAt = 0;
      await saveAdmin(); // lets their Lookout notice within 15 seconds
      chat?.priorityChanged(id, !!b.on);
    }
    if (userAction === "kick") await kick(id);
    if (["kick", "ban"].includes(userAction)) chat?.kick(id);
    if (userAction === "delete") await chat?.forget(id).catch(() => {});
    if (userAction === "ban") {
      if (!ROOMY) { await store.setPriority(id, false); priorityAt = 0; chat?.priorityChanged(id, false); }
      admin.banned = [...new Set([...(admin.banned || []), store.nameKey(target.username)])];
      await saveAdmin();
      await kick(id);
    }
    if (userAction === "unban") {
      admin.banned = (admin.banned || []).filter((k) => k !== store.nameKey(target.username));
      await saveAdmin();
    }
    if (userAction === "delete") {
      await kick(id);
      await store.deleteUser(id);
      if (admin.userLimits) delete admin.userLimits[id];
      admin.banned = (admin.banned || []).filter((k) => k !== store.nameKey(target.username));
      await saveAdmin();
    }
    if (userAction === "limit") {
      const n = Math.round(Number(b.limit));
      admin.userLimits ||= {};
      if (n >= 1 && n <= 50) admin.userLimits[id] = n;
      else delete admin.userLimits[id];
      await saveAdmin();
    }
    return send({ ok: true });
  }
  if (route === "POST /settings") {
    const whole = (v, lo, hi) => { const n = Math.round(Number(v)); return n >= lo && n <= hi ? n : null; };
    const text = (v) => String(v || "").trim().slice(0, 300);
    if (!PRIVATE && ["open", "invite", "closed", "lock"].includes(b.signups)) admin.signups = b.signups;
    if ("maxAccounts" in b) admin.maxAccounts = whole(b.maxAccounts, 1, 1000);
    if ("tunnelsPerPerson" in b) admin.tunnelsPerPerson = whole(b.tunnelsPerPerson, 1, 50);
    if (Array.isArray(b.blocked)) {
      admin.blocked = [...new Set(b.blocked.slice(0, 500).map(cleanHost).filter(validHost))];
      applyBlocked();
    }
    if ("dataCapGB" in b) admin.dataCapGB = Number(b.dataCapGB) > 0 && Number(b.dataCapGB) <= 1000 ? Math.round(Number(b.dataCapGB) * 10) / 10 : null;
    if ("activityLog" in b && !PRIVATE) admin.activityLog = !!b.activityLog;
    if ("aiDaily" in b) admin.aiDaily = Math.max(0, Math.min(1000, Math.round(Number(b.aiDaily) || 0)));
    if ("keepAwake" in b) { admin.keepAwake = !!b.keepAwake; if (admin.keepAwake) setTimeout(keepAwake, 1000); }
    if (b.defaults && typeof b.defaults === "object") {
      const d = b.defaults, pick = {};
      if (typeof d.theme === "string" && /^[a-z]{2,20}$/.test(d.theme)) pick.theme = d.theme;
      if (["center", "left"].includes(d.startLayout)) pick.startLayout = d.startLayout;
      if (typeof d.engine === "string" && /^[a-z]{2,20}$/.test(d.engine)) pick.engine = d.engine;
      for (const k of ["showWeather", "showNotes", "showQuick", "showChat", "showFeedback"]) if (typeof d[k] === "boolean") pick[k] = d[k];
      admin.defaults = pick;
    }
    if ("announcement" in b) admin.announcement = text(b.announcement?.text) ? { id: Date.now().toString(36), text: text(b.announcement.text) } : null;
    if (!PRIVATE && b.maintenance && typeof b.maintenance === "object") {
      admin.maintenance = { on: !!b.maintenance.on, text: text(b.maintenance.text) };
      if (admin.maintenance.on) for (const set of live.values()) for (const sock of set) sock.destroy();
    }
    await saveAdmin();
    return send({ settings: adminSettings() });
  }
  if (route === "POST /invites") {
    const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const code = Array.from(crypto.randomBytes(8), (x) => letters[x % letters.length]).join("");
    const max = Math.max(0, Math.min(100, Math.round(Number(b.max)) || 0));
    if (b.priority && ROOMY) throw new Problem(400, "Make priority invites on the friends' site.");
    admin.invites = [...(admin.invites || []), { code, max, uses: 0, made: Date.now(), priority: !!b.priority }].slice(-100);
    await saveAdmin();
    return send({ code, settings: adminSettings() });
  }
  if (route === "POST /invites/delete") {
    admin.invites = (admin.invites || []).filter((i) => i.code !== String(b.code || "").toUpperCase());
    await saveAdmin();
    return send({ settings: adminSettings() });
  }
  if (route === "GET /feedback") {
    return send((await store.listFeedback()).map((f) => ({ id: f.id, username: f.username, text: f.text, created: f.created_at, seen: f.seen })));
  }
  if (route === "POST /feedback/read") { await store.markFeedback(Number(b.id), b.seen); return send({ ok: true }); }
  if (route === "POST /feedback/delete") { await store.deleteFeedback(Number(b.id)); return send({ ok: true }); }
  if (route === "POST /feedback/clear") { await store.clearReadFeedback(); return send({ ok: true }); }

  // ----- people -----
  if (route === "GET /users/activity") {
    if (PRIVATE) throw new Problem(400, "Your own site doesn't keep an activity log.");
    flushVisits();
    await new Promise((r) => setTimeout(r, 150));
    return send({ on: logOn(), rows: (await store.visitsFor(SITE_NAME, Number(url.searchParams.get("id")))).map((r) => ({ day: r.day, site: r.host, hits: r.hits, last: r.last_at })) });
  }
  if (route === "POST /users/cap") {
    if (ROOMY) throw new Problem(400, "Data caps are for the friends' site.");
    const id = Number(b.id), gb = Number(b.gb);
    admin.dataCaps ||= {};
    if (gb > 0 && gb <= 1000) admin.dataCaps[id] = Math.round(gb * 10) / 10; else delete admin.dataCaps[id];
    await saveAdmin();
    return send({ ok: true });
  }
  if (route === "POST /users/reset") {
    const id = Number(b.id);
    const target = Number.isSafeInteger(id) ? await store.userById(id) : null;
    if (!target) throw new Problem(404, "That account doesn't exist anymore.");
    if (PRIVATE && isOwner(target.username)) throw new Problem(400, "Change your own password in Settings instead.");
    await store.changePassword(id, { salt: code(b.salt), proof: code(b.proof), lockedKey: code(b.lockedKey) });
    await store.deleteSaves(id);
    known.delete(id);
    for (const sock of live.get(id) || []) sock.destroy();
    chat?.kick(id);
    return send({ ok: true });
  }
  // ----- the whole site -----
  if (route === "POST /kickall") {
    let n = 0;
    for (const [id, set] of live) for (const sock of set) { flush(id, sock); sock.destroy(); n++; }
    chat?.kickAll();
    for (const ws of bridge.clients) ws.close(4000, "kicked");
    if (b.signout) {
      const owner = PRIVATE ? (await store.listUsers()).find((u) => isOwner(u.username))?.id ?? null : null;
      await store.signEveryoneOut(owner);
      known.clear();
    }
    return send({ ok: true, closed: n });
  }
  if (route === "POST /restart") {
    send({ ok: true });
    setTimeout(() => process.exit(1), 400); // Render starts it again by itself
    return;
  }
  if (route === "GET /netspeed") { // how fast this site's own internet is
    const t0 = Date.now();
    let bytes = 0;
    try {
      const r = await fetch("https://speed.cloudflare.com/__down?bytes=10000000", { signal: AbortSignal.timeout(12000) });
      for await (const chunk of r.body) bytes += chunk.length;
    } catch {}
    const secs = (Date.now() - t0) / 1000;
    return send({ mbps: bytes ? Math.round((bytes * 8) / secs / 1e5) / 10 : null, bytes, secs });
  }
  if (route === "GET /usage") return send({ ...(await store.usageReport(SITE_NAME)), renderLimit: 5 * GB, site: SITE_NAME });
  if (route === "GET /backup") {
    const data = await store.backup();
    return send({ lookoutBackup: 1, site: SITE_NAME, made: new Date().toISOString(), admin, ...data });
  }
  if (route === "POST /schedule") {
    const at = Number(b.at);
    if (!["announce", "announce-clear", "maintenance-on", "maintenance-off"].includes(b.kind)) throw new Problem(400, "Pick what should happen.");
    if (!(at > Date.now() - 60_000 && at < Date.now() + 90 * 86400_000)) throw new Problem(400, "Pick a time in the next 90 days.");
    if (b.kind === "announce" && !String(b.text || "").trim()) throw new Problem(400, "Type the announcement.");
    admin.schedule = [...(admin.schedule || []), { id: crypto.randomBytes(4).toString("hex"), at, kind: b.kind, text: String(b.text || "").trim().slice(0, 300) }]
      .sort((x, y) => x.at - y.at).slice(0, 30);
    await saveAdmin();
    return send({ settings: adminSettings() });
  }
  if (route === "POST /schedule/delete") {
    admin.schedule = (admin.schedule || []).filter((x) => x.id !== String(b.id));
    await saveAdmin();
    return send({ settings: adminSettings() });
  }
  // ----- the chat (lives on the friends' site) -----
  if (route === "GET /chat") {
    if (!chat) throw new Problem(400, "The chat lives on the friends' site.");
    return send(await chat.adminView());
  }
  if (route === "POST /chat") {
    if (!chat) throw new Problem(400, "The chat lives on the friends' site.");
    try { return send((await chat.adminAct(b)) || { ok: true }); }
    catch (e) { throw new Problem(400, e.say || "That didn't work."); }
  }
  throw new Problem(404, "Nothing here.");
}

// A launcher file with this site's address already filled in.
const launcherTemplate = fs.readFileSync(local("launcher.html"), "utf8");
// Launchers. Anyone downloading from any site gets the normal (open site) one. Your own and the
// priority launcher only come from inside the app, signed in.
function shareSite(req) {
  if (PRIORITY) return `${isHttps(req) ? "https" : "http"}://${String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim()}`;
  findPriority(); // uses what's known now; a fresh answer is ready for the next look
  return baseOf(prioritySite()) || (ROOMY && baseOf(FRIENDS_SITE)) || `${isHttps(req) ? "https" : "http"}://${String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim()}`;
}
// Sign-up rules and the activity-log notice of the open site, which every download page is for.
// The private and priority sites ask the open site (kept a minute).
let openInfo = null, openInfoAt = 0;
async function openSiteInfo() {
  if (!ROOMY || !FRIENDS_SITE) {
    const open = await signupOpen();
    return { signup: !open ? "closed" : signupMode() === "invite" ? "invite" : "open", watched: logOn() };
  }
  if (openInfo && Date.now() - openInfoAt < 60_000) return openInfo;
  try {
    const r = await fetch(new URL("/api/state", FRIENDS_SITE), { signal: AbortSignal.timeout(6000) });
    if (r.ok) {
      const s = await r.json();
      openInfo = { signup: !s.signupOpen ? "closed" : s.invite ? "invite" : "open", watched: !!s.watched };
      openInfoAt = Date.now();
    }
  } catch {}
  return openInfo || { signup: "open", watched: true }; // can't ask: still tell people about the activity log
}
const OPEN_LAUNCHER = ["Lookout", "lookout-launch-url-public"];
const baseOf = (u) => { try { return new URL(u).origin + "/"; } catch { return ""; } };
function sendLauncher(req, res, kind = "open") {
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim();
  if (!/^[a-z0-9.-]+(:\d+)?$/i.test(host)) return res.writeHead(400).end();
  const here = `${isHttps(req) ? "https" : "http"}://${host}/`;
  let origin = here, name, key;
  if (kind === "own") [name, key] = PRIVATE ? ["Lookout", "lookout-launch-url-private"] : PRIORITY ? ["Lookout Priority", "lookout-launch-url-priority"] : OPEN_LAUNCHER;
  else if (kind === "priority") { origin = baseOf(prioritySite()); [name, key] = ["Lookout Priority", "lookout-launch-url-priority"]; }
  else { origin = (ROOMY && baseOf(FRIENDS_SITE)) || here; [name, key] = OPEN_LAUNCHER; }
  if (!origin) return res.writeHead(404, { "Content-Type": "text/plain" }).end("No launcher here.");
  // Two kinds of file: Lookout itself, which runs right inside the file, and the Launcher, which opens
  // Lookout in a blank tab (for browsers that won't keep you signed in inside a file).
  const blank = new URL(req.url, "http://x").searchParams.get("style") === "blank";
  const body = launcherTemplate.replaceAll("__URL__", origin).replaceAll("__KEY__", key).replaceAll("__NAME__", name).replaceAll("__START__", blank ? "go" : "");
  res.writeHead(200, {
    "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store",
    "Content-Disposition": `attachment; filename="${name}${blank ? " Launcher" : ""}.html"`,
  });
  res.end(req.method === "HEAD" ? undefined : body);
}

async function handle(req, res) {
  const url = new URL(req.url, "http://x");
  if (MOVED_TO) return res.writeHead(307, { Location: MOVED_TO + url.pathname + url.search, "Cache-Control": "no-store" }).end();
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
  // Lookout only opens inside a frame: the launcher and blank tabs frame /go and the main address.
  // Opened normally, both show the download page behind its calculator. The owner's own way in is
  // the secret path in APP_PATH, set in Render; it's never written in the code.
  const framed = inFrame(req);
  if (url.pathname === "/" || url.pathname === "/go") res.setHeader("Vary", "Sec-Fetch-Dest");
  if (url.pathname === "/go" && !framed) return sendFile(req, res, local("get.html"));
  if (publicFiles[url.pathname]) return sendFile(req, res, publicFiles[url.pathname]);
  if (url.pathname === "/download/launcher") return sendLauncher(req, res);
  const secret = !!APP_PATH && url.pathname === APP_PATH;
  // An invite link (the main address with ?invite=) opens sign-up; after that, people get the launcher.
  const inviting = url.pathname === "/" && !framed && url.searchParams.has("invite");
  const isApp = secret || (url.pathname === "/" && (framed || inviting));
  if (url.pathname === "/" && !isApp) return sendFile(req, res, local("get.html"));
  if (store.configured) await ready().catch(() => {});
  if (maintenanceText()) {
    if (isApp) return sendFile(req, res, local("login.html"));
    return res.writeHead(503, { "Content-Type": "text/plain" }).end(maintenanceText());
  }
  const me = await whoIs(req).catch(() => null);
  if (isApp) return sendFile(req, res, local(!me ? "login.html" : inviting ? "get.html" : "index.html"));
  if (url.pathname === "/admin" || url.pathname === "/admin.js") {
    if (!PRIVATE || !me || !isOwner(me.username)) return res.writeHead(404, { "Content-Type": "text/plain" }).end("Nothing here.");
    return sendFile(req, res, local(url.pathname === "/admin" ? "admin.html" : "admin.js"), true);
  }
  if (!me && (url.pathname === "/chat" || url.pathname === "/youtube" || url.pathname === "/ai")) return res.writeHead(302, { Location: "/" }).end();
  if (!me) return res.writeHead(401, { "Content-Type": "text/plain" }).end("Sign in first.");
  if (url.pathname === "/youtube") return sendFile(req, res, local("youtube.html"), true);
  if (url.pathname === "/ai") return sendFile(req, res, local("ai.html"), true);
  if (url.pathname === "/download/launcher/own") return sendLauncher(req, res, "own");
  if (url.pathname === "/download/launcher/priority") {
    if (ROOMY || !(await hasPriority(me.id))) return res.writeHead(404, { "Content-Type": "text/plain" }).end("Nothing here.");
    await findPriority();
    return sendLauncher(req, res, "priority");
  }
  if (url.pathname === "/chat") {
    if (!chatOn()) return res.writeHead(404, { "Content-Type": "text/plain" }).end("The chat isn't set up on this Lookout.");
    return sendFile(req, res, local("chat.html"), true);
  }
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
server.on("upgrade", async (req, socket, head) => {
  socket.on("error", () => {});
  if (MOVED_TO) return socket.end("HTTP/1.1 410 Gone\r\nConnection: close\r\n\r\n");
  if (req.url === "/chat/ws") return chatUpgrade(req, socket, head).catch(() => socket.destroy());
  const me = req.url === "/wisp/" && sameSite(req) ? await whoIs(req).catch(() => null) : null;
  if (!me || maintenanceText()) return socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
  const set = live.get(me.id) || new Set();
  if (!ROOMY && set.size >= tunnelLimit(me.id)) return socket.end("HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\n\r\n");
  if (!ROOMY && (await overCap(me.id).catch(() => false))) return socket.end("HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\n\r\n");
  set.add(socket);
  live.set(me.id, set);
  store.touchSeen(me.id).catch(() => {});
  socket.once("close", () => {
    set.delete(socket);
    if (!set.size && live.get(me.id) === set) live.delete(me.id);
    flush(me.id, socket);
    store.touchSeen(me.id).catch(() => {});
  });
  wisp.routeRequest(req, socket, head, PRIVATE ? {} : { TCPSocket: socketFor(me.id) });
});

// The priority site signs people out soon after the owner takes their access away.
if (PRIORITY) setInterval(async () => {
  try {
    priorityAt = 0;
    for (const id of [...live.keys()]) if (!(await hasPriority(id))) { await kick(id); for (const ws of bridge.clients) if (ws.me === id) ws.close(4003, "gone"); }
  } catch {}
}, 20_000).unref();

// ---------- chat connections ----------
const refuse = (socket, code = "403 Forbidden") => socket.end(`HTTP/1.1 ${code}\r\nConnection: close\r\n\r\n`);
const bridge = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
async function chatUpgrade(req, socket, head) {
  if (chat) {
    const byKey = keyOk() && same(keyHash(req.headers["x-admin-key"] || ""), keyHash(ADMIN_KEY));
    if (byKey) {
      // The priority site passes its people through as themselves; the private site passes the owner.
      const as = Number(req.headers["x-chat-user"]);
      if (Number.isSafeInteger(as) && as > 0) return chat.upgrade(req, socket, head, as);
      return chat.upgrade(req, socket, head, 0, String(req.headers["x-owner-name"] || "Owner"));
    }
    const me = sameSite(req) ? await whoIs(req).catch(() => null) : null;
    if (!me || maintenanceText()) return refuse(socket);
    return chat.upgrade(req, socket, head, me.id);
  }
  // Private and priority sites: pass the connection through to the friends' site.
  const me = ROOMY && sameSite(req) ? await whoIs(req).catch(() => null) : null;
  if (!me || !isOwner(me.username) || !chatOn() || maintenanceText()) return refuse(socket);
  bridge.handleUpgrade(req, socket, head, (browser) => {
    browser.me = me.id;
    browser.on("error", () => {});
    const up = new WebSocket(FRIENDS_SITE.replace(/^http/, "ws") + "/chat/ws", {
      headers: PRIVATE ? { "X-Admin-Key": ADMIN_KEY, "X-Owner-Name": OWNER } : { "X-Admin-Key": ADMIN_KEY, "X-Chat-User": String(me.id) },
      handshakeTimeout: 60_000, maxPayload: 4 * 1024 * 1024,
    });
    const waiting = [];
    up.on("error", () => {});
    up.on("open", () => { for (const m of waiting.splice(0)) up.send(m); });
    up.on("message", (data) => { if (browser.readyState === 1) browser.send(data.toString()); });
    up.on("close", (code) => { if (browser.readyState <= 1) browser.close(code === 4003 ? 4003 : 4004, "friends site closed"); });
    browser.on("message", (data) => {
      if (up.readyState === 1) up.send(data.toString());
      else if (waiting.length < 50) waiting.push(data.toString());
    });
    browser.on("close", () => up.terminate());
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  server.listen(PORT, "0.0.0.0", () => {
    if (MOVED_TO) return console.log(`Running on port ${PORT}, sending everyone to ${MOVED_TO}`);
    console.log(`Running on port ${PORT} as ${PRIVATE ? `a private copy for ${OWNER}` : PRIORITY ? "the priority copy" : "an open copy"}`);
    if (!store.configured) console.log("No database yet. Add an environment variable named DATABASE_URL.");
    else if (PRIORITY) ready().catch(() => {}); // saves this site's link for the others right away
  });
}
