"use strict";
// Lookout's YouTube app. Search goes through Lookout's server, which asks YouTube's official
// Data API. Videos play in YouTube's official embedded player, straight from YouTube.
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter((k) => k != null)); return e; };
const EMBED = "https://www.youtube-nocookie.com/embed/";
const thumbOf = (id, size = "mqdefault") => `https://i.ytimg.com/vi/${id}/${size}.jpg`;
const RECENT_KEY = "lookout-yt-recent";

// ---------- theme: match the Lookout tab this page sits in ----------
const embedded = (() => { try { return window.parent !== window && !!window.parent.document; } catch { return false; } })();
function copyTheme() {
  if (!embedded) return;
  try {
    const from = window.parent.getComputedStyle(window.parent.document.documentElement);
    for (const v of ["--accent", "--accent2", "--on-accent", "--glass", "--ink", "--soft", "--deep"]) {
      const val = from.getPropertyValue(v).trim();
      if (val) document.documentElement.style.setProperty(v, val);
    }
  } catch {}
}
copyTheme();
if (embedded) try { new MutationObserver(copyTheme).observe(window.parent.document.documentElement, { attributes: true, attributeFilter: ["style"] }); } catch {}
const setTabTitle = (t) => { document.title = t; try { if (embedded) window.parent.lookoutChatTitle?.(window, t); } catch {} };

// ---------- small helpers ----------
const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
function ago(iso) {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (!Number.isFinite(s) || s < 0) return "";
  const units = [["year", 31536000], ["month", 2592000], ["week", 604800], ["day", 86400], ["hour", 3600], ["minute", 60]];
  for (const [name, size] of units) if (s >= size) { const n = Math.floor(s / size); return `${n} ${name}${n > 1 ? "s" : ""} ago`; }
  return "just now";
}
const metaOf = (v) => [v.channel, v.views ? compact.format(v.views) + " views" : "", v.published ? ago(v.published) : ""].filter(Boolean).join("  ·  ");
// A YouTube link or video id typed into search plays straight away.
function idFromText(text) {
  const t = text.trim();
  if (/^[\w-]{11}$/.test(t) && /\d/.test(t) && /[A-Za-z]/.test(t) && !/\s/.test(t) && t !== t.toLowerCase()) return t;
  try {
    const u = new URL(/^https?:\/\//i.test(t) ? t : "https://" + t);
    const host = u.hostname.replace(/^(www|m|music)\./, "");
    if (host === "youtu.be") return /^\/([\w-]{11})/.exec(u.pathname)?.[1] || null;
    if (host === "youtube.com" || host === "youtube-nocookie.com") {
      if (u.searchParams.get("v")) return /^[\w-]{11}$/.test(u.searchParams.get("v")) ? u.searchParams.get("v") : null;
      return /^\/(?:shorts|embed|live|v)\/([\w-]{11})/.exec(u.pathname)?.[1] || null;
    }
  } catch {}
  return null;
}
async function api(path) {
  const r = await fetch("/api/youtube/" + path, { credentials: "same-origin" });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error || "Something went wrong. Try again.");
  return body;
}
const recent = {
  list() { try { return JSON.parse(localStorage.getItem(RECENT_KEY) || "[]").filter((v) => v && /^[\w-]{11}$/.test(v.id)); } catch { return []; } },
  add(v) {
    const list = [v, ...this.list().filter((x) => x.id !== v.id)].slice(0, 40);
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(list.map(({ id, title, channel, length }) => ({ id, title, channel, length })))); } catch {}
  },
};
function note(text = "", bad = false) { $("note").textContent = text; $("note").classList.toggle("bad", bad); }

// ---------- the info panel at the top shows whichever video is highlighted ----------
let heroTimer = 0;
function hero(v, kicker = "") {
  clearTimeout(heroTimer);
  heroTimer = setTimeout(() => {
    const bd = $("backdrop");
    if (v) {
      $("kicker").textContent = kicker || (v.length === "LIVE" ? "Live now" : v.length || "");
      $("htitle").textContent = v.title || "YouTube video";
      $("hmeta").textContent = metaOf(v);
      const img = new Image();
      img.onload = () => { bd.style.backgroundImage = `url("${img.src}")`; bd.classList.add("on"); };
      img.src = thumbOf(v.id, "hqdefault");
    } else bd.classList.remove("on");
  }, 90);
}
function heroText(kicker, title, meta = "") {
  clearTimeout(heroTimer);
  $("backdrop").classList.remove("on");
  $("kicker").textContent = kicker; $("htitle").textContent = title; $("hmeta").textContent = meta;
}

// ---------- cards and rows ----------
function card(v, list) {
  const len = v.length ? el("span", { className: "len" + (v.length === "LIVE" ? " live" : ""), textContent: v.length }) : null;
  const img = el("img", { src: thumbOf(v.id), alt: "", loading: "lazy", decoding: "async" });
  const b = el("button", { type: "button", className: "card" },
    el("span", { className: "thumb" }, img, len),
    el("span", { className: "t", textContent: v.title || "YouTube video" }),
    el("span", { className: "c", textContent: [v.channel, v.views ? compact.format(v.views) + " views" : ""].filter(Boolean).join("  ·  ") }));
  b.addEventListener("focus", () => hero(v));
  b.addEventListener("mouseenter", () => hero(v));
  b.onclick = () => play(v, list);
  return b;
}
function row(title, items, { grid = false, more = null } = {}) {
  const wrap = el("div", { className: grid ? "grid" : "strip" }, ...items.map((v) => card(v, items)));
  if (more) {
    const m = el("button", { type: "button", className: "card" }, el("span", { className: "more", textContent: "More results" }));
    m.onclick = () => more(m);
    wrap.append(m);
  }
  return el("section", { className: "row" }, title ? el("h2", { textContent: title }) : null, wrap);
}

// ---------- views ----------
let view = "";
let homeData = null;
async function show(name) {
  view = name;
  for (const b of document.querySelectorAll(".nav")) b.classList.toggle("on", b.dataset.view === name);
  $("searchbar").hidden = name !== "search";
  $("rows").replaceChildren();
  note();
  setTabTitle("YouTube");
  if (name === "search") {
    heroText("Search", "Find something to watch", "Search YouTube, or paste a link to any video.");
    if (lastSearch.q) drawResults();
    $("q").focus();
    return;
  }
  if (name === "recent") {
    const list = recent.list();
    heroText("Watched", list.length ? "Pick up where you left off" : "Nothing watched yet", list.length ? "Videos you've played here, newest first." : "Videos you play will show up here.");
    if (list.length) $("rows").append(row("", list, { grid: true }));
    return;
  }
  // home
  const list = recent.list();
  heroText("YouTube", "What's on", "");
  if (list.length) $("rows").append(row("Keep watching", list.slice(0, 15)));
  try {
    homeData ||= await api("home");
  } catch (e) { if (view === "home") note(e.message, true); return; }
  if (view !== "home") return;
  if (!homeData.ready) {
    heroText("YouTube", "Paste a link to watch", "Search isn't set up on this Lookout yet. You can still paste any YouTube link into Search to play it.");
    return;
  }
  $("rows").append(row("Popular right now", homeData.popular));
  if (!list.length) hero(homeData.popular[0], "Popular right now");
}

// ---------- search ----------
const lastSearch = { q: "", items: [], next: null };
function drawResults() {
  $("rows").replaceChildren(lastSearch.items.length
    ? row(`Results for “${lastSearch.q}”`, lastSearch.items, { grid: true, more: lastSearch.next ? loadMore : null })
    : el("p", { className: "empty", textContent: `Nothing found for “${lastSearch.q}”. Try different words.` }));
}
async function search(q) {
  const id = idFromText(q);
  if (id) {
    note("Opening the video");
    let v = { id, title: "", channel: "" };
    try { v = await api("video?id=" + id); } catch {}
    note();
    return play(v, []);
  }
  note("Searching");
  try {
    const found = await api("search?q=" + encodeURIComponent(q));
    Object.assign(lastSearch, { q, items: found.items, next: found.next });
    note();
    if (view === "search") drawResults();
    if (found.items[0]) hero(found.items[0], "Top result");
  } catch (e) { note(e.message, true); }
}
async function loadMore(btn) {
  btn.disabled = true;
  try {
    const found = await api(`search?q=${encodeURIComponent(lastSearch.q)}&page=${encodeURIComponent(lastSearch.next)}`);
    const at = lastSearch.items.length;
    lastSearch.items.push(...found.items);
    lastSearch.next = found.next;
    drawResults();
    document.querySelectorAll("#rows .grid .card")[at]?.focus();
  } catch (e) { note(e.message, true); btn.disabled = false; }
}
$("searchbar").onsubmit = (e) => {
  e.preventDefault();
  const q = $("q").value.trim();
  if (q) search(q);
};

// ---------- the player: YouTube's official embedded player ----------
let returnFocus = null;
function play(v, list = []) {
  returnFocus = document.activeElement;
  const frame = el("iframe", {
    src: `${EMBED}${v.id}?autoplay=1&rel=0&playsinline=1&modestbranding=1`,
    title: v.title || "YouTube video",
    allow: "autoplay; encrypted-media; picture-in-picture; fullscreen; web-share",
    referrerPolicy: "strict-origin-when-cross-origin", // YouTube's player needs to know which site it's on
  });
  frame.allowFullscreen = true;
  $("screen").replaceChildren(frame);
  $("ptitle").textContent = v.title || "YouTube video";
  $("pmeta").textContent = metaOf(v);
  const next = list.filter((x) => x.id !== v.id).slice(0, 20);
  $("upnext").replaceChildren(...(next.length ? [row("Up next", next)] : []));
  $("player").hidden = false;
  setTabTitle(v.title || "YouTube");
  recent.add(v);
  $("back").focus({ preventScroll: true });
}
function closePlayer() {
  $("screen").replaceChildren(); // stops the video
  $("player").hidden = true;
  setTabTitle("YouTube");
  if (view === "recent" || view === "home") show(view);
  (returnFocus && document.contains(returnFocus) ? returnFocus : document.querySelector(".card, #q"))?.focus({ preventScroll: true });
}
$("back").onclick = closePlayer;

// ---------- TV-style moving around with the arrow keys ----------
function focusables() {
  const scope = $("player").hidden ? document : $("player");
  return [...scope.querySelectorAll(".nav, .card, #q, #back")].filter((e) => e.offsetParent !== null && !(e.closest("#rail") && !$("player").hidden));
}
function move(dir) {
  const from = document.activeElement;
  const all = focusables();
  if (!all.includes(from)) return all.find((e) => e.classList.contains("card"))?.focus() ?? all[0]?.focus();
  const a = from.getBoundingClientRect();
  const ax = a.left + a.width / 2, ay = a.top + a.height / 2;
  let best = null, bestScore = Infinity;
  for (const e of all) {
    if (e === from) continue;
    const b = e.getBoundingClientRect();
    const bx = b.left + b.width / 2, by = b.top + b.height / 2;
    const dx = bx - ax, dy = by - ay;
    const ok = dir === "left" ? dx < -4 : dir === "right" ? dx > 4 : dir === "up" ? dy < -4 : dy > 4;
    if (!ok) continue;
    const along = dir === "left" || dir === "right" ? Math.abs(dx) : Math.abs(dy);
    const across = dir === "left" || dir === "right" ? Math.abs(dy) : Math.abs(dx);
    const score = along + across * 2.5;
    if (score < bestScore) { bestScore = score; best = e; }
  }
  if (best) { best.focus({ preventScroll: true }); best.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" }); }
}
document.addEventListener("keydown", (e) => {
  if (e.altKey || e.ctrlKey || e.metaKey) return;
  const typing = document.activeElement === $("q");
  if (e.key === "Escape") {
    if (!$("player").hidden) { e.preventDefault(); return closePlayer(); }
    if (typing) { $("q").blur(); return; }
  }
  if (e.key === "/" && !typing && $("player").hidden) { e.preventDefault(); if (view !== "search") show("search"); else $("q").focus(); return; }
  const dirs = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" };
  if (!dirs[e.key]) return;
  if (typing && e.key !== "ArrowDown") return; // arrows move the cursor while typing
  e.preventDefault();
  move(dirs[e.key]);
});
for (const b of document.querySelectorAll(".nav")) b.onclick = () => show(b.dataset.view);

show("home");
