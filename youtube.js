"use strict";
// Lookout's YouTube app. Everything comes from YouTube's official Data API through Lookout's server,
// and videos play in YouTube's official embedded player. Subscriptions, history, Watch later and
// liked videos are kept in this browser only.
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter((k) => k != null && k !== false)); return e; };
const svg = (d) => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true"); s.innerHTML = d; return s; };
const EMBED = "https://www.youtube-nocookie.com/embed/";
const thumbOf = (id, size = "mqdefault") => `https://i.ytimg.com/vi/${id}/${size}.jpg`;
const I = {
  like: '<path d="M7.5 10.5v9h-3v-9zM7.5 10.5l4-6.5a2 2 0 0 1 3 2.2l-.9 3.8h5.3a2 2 0 0 1 2 2.4l-1.3 6a2 2 0 0 1-2 1.6H7.5"/>',
  later: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  share: '<path d="M14 5l6 6-6 6M20 11H10a6 6 0 0 0-6 6v1"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  trash: '<path d="M4.5 6.5h15M9.5 6.5V4.5h5v2M6.5 6.5l1 13h9l1-13"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  play: '<path d="M8 5.5v13l10-6.5z"/>',
  clock: '<path d="M3.5 12a8.5 8.5 0 1 0 2.5-6M3.5 4v4h4"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/>',
  up: '<path d="M6 14l6-6 6 6"/>', down: '<path d="M6 10l6 6 6-6"/>',
  shorts: '<path d="M14.5 3.5 7 8a4 4 0 0 0 0 7l1 .6-1 .6a4 4 0 1 0 4 7l7.5-4.4a4 4 0 0 0 0-7l-1-.6 1-.6a4 4 0 1 0-4-7z"/><path d="m10.5 9.5 4 2.5-4 2.5z"/>',
  bell: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15zM10 20.5h4"/>',
};

// ---------- the Lookout tab around this page ----------
const embedded = (() => { try { return window.parent !== window && !!window.parent.document; } catch { return false; } })();
const setTabTitle = (t) => { document.title = t; try { if (embedded) window.parent.lookoutChatTitle?.(window, t); } catch {} };
function openOutside(url) { try { if (embedded && window.parent.newTab) return window.parent.newTab(url); } catch {} window.open(url, "_blank", "noopener"); }

// ---------- saved in this browser ----------
const KEY = (k) => "lookout-yt-" + k;
const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(KEY(k))); return v ?? d; } catch { return d; } };
const store = (k, v) => { try { localStorage.setItem(KEY(k), JSON.stringify(v)); } catch {} };
const slim = (v) => ({ id: v.id, title: v.title || "", channel: v.channel || "", channelId: v.channelId || "", length: v.length || "", views: v.views || null, published: v.published || null });
const prefs = Object.assign({ pauseHistory: false, pauseSearches: false, autoplay: true }, load("prefs", {}));
const savePrefs = () => store("prefs", prefs);
const lists = {
  recent: () => load("recent", []).filter((v) => v && /^[\w-]{11}$/.test(v.id)),
  later: () => load("later", []), liked: () => load("liked", []),
  subs: () => load("subs", []).filter((c) => /^UC[\w-]{22}$/.test(c.id)),
  searches: () => load("searches", []).filter((s) => typeof s === "string"),
};
function watched(v) {
  if (prefs.pauseHistory) return;
  store("recent", [{ ...slim(v), at: Date.now() }, ...lists.recent().filter((x) => x.id !== v.id)].slice(0, 200));
}
function rememberSearch(q) {
  if (prefs.pauseSearches) return;
  store("searches", [q, ...lists.searches().filter((s) => s.toLowerCase() !== q.toLowerCase())].slice(0, 50));
}
const progress = load("progress", {});
let progressTimer = 0;
function saveProgress(id, t, total) {
  if (prefs.pauseHistory || !id) return;
  if (total && t > total - 15) delete progress[id]; else if (t > 5) progress[id] = Math.round(t);
  const keys = Object.keys(progress);
  if (keys.length > 300) for (const k of keys.slice(0, keys.length - 300)) delete progress[k];
  clearTimeout(progressTimer);
  progressTimer = setTimeout(() => store("progress", progress), 1500);
}
function toggleIn(name, v) {
  const has = lists[name]().some((x) => x.id === v.id);
  store(name, has ? lists[name]().filter((x) => x.id !== v.id) : [slim(v), ...lists[name]()].slice(0, 500));
  return !has;
}
const isSubbed = (id) => lists.subs().some((c) => c.id === id);
function toggleSub(ch) {
  const on = !isSubbed(ch.id);
  store("subs", on ? [{ id: ch.id, title: ch.title, avatar: ch.avatar || "" }, ...lists.subs()] : lists.subs().filter((c) => c.id !== ch.id));
  drawSubList();
  toast(on ? `Subscribed to ${ch.title}` : `Unsubscribed from ${ch.title}`);
  return on;
}

// ---------- small helpers ----------
const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
const count = (n, word) => n == null ? "" : `${compact.format(n)} ${word}${n === 1 ? "" : "s"}`;
function ago(iso) {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (!Number.isFinite(s) || s < 0) return "";
  for (const [name, size] of [["year", 31536000], ["month", 2592000], ["week", 604800], ["day", 86400], ["hour", 3600], ["minute", 60]])
    if (s >= size) { const n = Math.floor(s / size); return `${n} ${name}${n > 1 ? "s" : ""} ago`; }
  return "just now";
}
const dot = (...parts) => parts.filter(Boolean).join(" • ");
let toastTimer = 0;
function toast(text) { $("toast").textContent = text; $("toast").hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => ($("toast").hidden = true), 2600); }
async function api(path) {
  const r = await fetch("/api/youtube/" + path, { credentials: "same-origin" });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error || "Something went wrong. Try again.");
  return body;
}
const page = $("page");
const spin = () => el("div", { className: "spin", role: "status", ariaLabel: "Loading" });
const message = (title, text, bad) => el("div", { className: "msg" }, el("h2", { textContent: title }), el("p", { className: bad ? "err" : "", textContent: text }));
// Turns plain text into text with clickable links, #tags and timestamps (which jump the video).
function richText(text, seek) {
  const frag = document.createDocumentFragment();
  const re = /(https?:\/\/[^\s<]+[^\s<.,!?;:)\]'"])|(\b(?:\d{1,2}:)?\d{1,2}:\d{2}\b)|(#[\p{L}\p{N}_]+)/gu;
  let last = 0, m;
  while ((m = re.exec(text))) {
    frag.append(text.slice(last, m.index));
    if (m[1]) {
      const a = el("a", { href: m[1], textContent: m[1].length > 60 ? m[1].slice(0, 57) + "…" : m[1] });
      a.onclick = (e) => { e.preventDefault(); const r = routeFromUrl(m[1]); if (r) location.hash = r; else openOutside(m[1]); };
      frag.append(a);
    } else if (m[2] && seek) {
      const secs = m[2].split(":").reduce((a, b) => a * 60 + Number(b), 0);
      const a = el("a", { href: "#", textContent: m[2] });
      a.onclick = (e) => { e.preventDefault(); e.stopPropagation(); seek(secs); };
      frag.append(a);
    } else if (m[3]) {
      const a = el("a", { href: "#/results?q=" + encodeURIComponent(m[3]), textContent: m[3] });
      frag.append(a);
    } else frag.append(m[0]);
    last = re.lastIndex;
  }
  frag.append(text.slice(last));
  return frag;
}
// A YouTube link typed or pasted anywhere becomes a page in this app.
function routeFromUrl(text) {
  const t = String(text).trim();
  try {
    const u = new URL(/^https?:\/\//i.test(t) ? t : "https://" + t);
    const host = u.hostname.replace(/^(www|m|music)\./, "");
    if (host === "youtu.be") { const id = /^\/([\w-]{11})/.exec(u.pathname)?.[1]; return id ? `#/watch?v=${id}` : null; }
    if (host !== "youtube.com" && host !== "youtube-nocookie.com") return null;
    const v = u.searchParams.get("v"), list = u.searchParams.get("list");
    if (v && /^[\w-]{11}$/.test(v)) return `#/watch?v=${v}${list ? "&list=" + encodeURIComponent(list) : ""}`;
    let m;
    if ((m = /^\/(?:shorts|embed|live|v)\/([\w-]{11})/.exec(u.pathname))) return `#/watch?v=${m[1]}`;
    if ((m = /^\/channel\/(UC[\w-]{22})/.exec(u.pathname))) return `#/channel/${m[1]}`;
    if ((m = /^\/(@[\w.-]{1,60})/.exec(u.pathname))) return `#/${m[1]}`;
    if (u.pathname === "/playlist" && list) return `#/playlist?list=${encodeURIComponent(list)}`;
    if (u.pathname === "/results") return `#/results?q=${encodeURIComponent(u.searchParams.get("search_query") || "")}`;
  } catch {}
  return null;
}

// ---------- pieces ----------
function thumb(v, { bar = true, size } = {}) {
  const pct = bar && progress[v.id] && v.seconds ? Math.min(100, (progress[v.id] / v.seconds) * 100) : 0;
  return el("div", { className: "thumb" }, el("img", { src: thumbOf(v.id, size), alt: "", loading: "lazy", decoding: "async" }),
    v.length ? el("span", { className: "len" + (v.length === "LIVE" ? " live" : ""), textContent: v.length }) : null,
    pct ? el("span", { className: "bar" }, el("i", { style: `width:${pct}%` })) : null);
}
const chanLink = (v) => v.channelId ? el("a", { href: "#/channel/" + v.channelId, textContent: v.channel, onclick: (e) => e.stopPropagation() }) : document.createTextNode(v.channel || "");
function videoCard(v, list = [], opts = {}) {
  const meta = el("div", { className: "vm" }, chanLink(v), el("br"), dot(v.views ? count(v.views, "view") : "", v.published ? ago(v.published) : ""));
  const card = el("div", { className: "v", tabIndex: 0, role: "link", ariaLabel: v.title },
    thumb(v), el("div", { className: "vinfo" }, el("div", { className: "vtext" }, el("h3", { className: "vt", textContent: v.title || "YouTube video" }), meta)));
  const go = () => openVideo(v, opts.list);
  card.onclick = go; card.onkeydown = (e) => { if (e.key === "Enter") go(); };
  return card;
}
function videoRow(v, { onRemove, listId, desc = true } = {}) {
  const r = el("div", { className: "row", tabIndex: 0, role: "link", ariaLabel: v.title },
    thumb(v, { size: "hqdefault" }),
    el("div", { className: "vtext" },
      el("h3", { className: "vt", textContent: v.title || "YouTube video" }),
      el("div", { className: "vm" }, dot(v.views ? count(v.views, "view") : "", v.published ? ago(v.published) : "")),
      el("div", { className: "who" }, chanLink(v)),
      desc && v.description ? el("p", { className: "desc", textContent: v.description }) : null),
    onRemove ? el("button", { type: "button", className: "ib x", ariaLabel: "Remove", title: "Remove", onclick: (e) => { e.stopPropagation(); onRemove(r); } }, svg(I.x)) : null);
  const go = () => openVideo(v, listId);
  r.onclick = go; r.onkeydown = (e) => { if (e.key === "Enter" && e.target === r) go(); };
  return r;
}
function channelRow(c) {
  const sub = el("button", { type: "button", className: "btn " + (isSubbed(c.id) ? "subbed" : "white"), textContent: isSubbed(c.id) ? "Subscribed" : "Subscribe" });
  sub.onclick = (e) => { e.stopPropagation(); const on = toggleSub(c); sub.className = "btn " + (on ? "subbed" : "white"); sub.textContent = on ? "Subscribed" : "Subscribe"; };
  const r = el("div", { className: "crow", tabIndex: 0, role: "link", ariaLabel: c.title },
    el("img", { className: "big", src: c.avatar, alt: "", loading: "lazy" }),
    el("div", { className: "vtext" }, el("h3", { textContent: c.title }), el("p", { textContent: dot(c.handle, count(c.subs, "subscriber")) }), el("p", { textContent: c.description.slice(0, 160) })),
    sub);
  r.onclick = () => (location.hash = "#/channel/" + c.id);
  return r;
}
function playlistRow(p) {
  const t = el("div", { className: "thumb" }, el("img", { src: p.thumb, alt: "", loading: "lazy" }));
  if (p.count != null) t.dataset.count = `${p.count} videos`;
  const r = el("div", { className: "row pl", tabIndex: 0, role: "link", ariaLabel: p.title }, t,
    el("div", { className: "vtext" }, el("h3", { className: "vt", textContent: p.title }), el("div", { className: "vm" }, p.channel, " • Playlist"),
      el("p", { className: "desc", textContent: "View full playlist" })));
  r.onclick = () => (location.hash = "#/playlist?list=" + encodeURIComponent(p.id));
  return r;
}
function moreButton(load) {
  const b = el("button", { type: "button", className: "more", textContent: "Show more" });
  b.onclick = async () => { b.disabled = true; b.textContent = "Loading…"; try { await load(b); } catch (e) { b.textContent = e.message; } };
  return b;
}

// ---------- sidebar ----------
function drawSubList() {
  const subs = lists.subs();
  $("subshead").hidden = $("subhr").hidden = !subs.length;
  $("sublist").replaceChildren(...subs.slice(0, 30).map((c) => { const a = el("a", { className: "nav", href: "#/channel/" + c.id }, el("img", { src: c.avatar || "", alt: "", loading: "lazy" }), el("span", { textContent: c.title })); a.dataset.route = "ch" + c.id; return a; }));
}
function markNav(route) { for (const a of document.querySelectorAll("#side .nav")) a.classList.toggle("on", a.dataset.route === route); }
const narrow = () => matchMedia("(max-width: 760px)").matches;
$("menu").onclick = () => {
  if (narrow() || document.body.classList.contains("watching")) { document.body.classList.toggle("drawer"); $("scrim").hidden = !document.body.classList.contains("drawer"); }
  else { document.body.classList.toggle("mini"); }
};
$("scrim").onclick = () => { document.body.classList.remove("drawer"); $("scrim").hidden = true; };
$("side").addEventListener("click", (e) => { if (e.target.closest("a") && document.body.classList.contains("drawer")) $("scrim").click(); });

// ---------- search box with your past searches ----------
let sel = -1;
function drawSuggest() {
  const q = $("q").value.trim().toLowerCase();
  const items = lists.searches().filter((s) => !q || s.toLowerCase().includes(q)).slice(0, 10);
  sel = -1;
  $("suggest").hidden = !items.length || document.activeElement !== $("q");
  $("suggest").replaceChildren(...items.map((s) => {
    const rm = el("button", { type: "button", textContent: "Remove" });
    rm.onmousedown = (e) => { e.preventDefault(); store("searches", lists.searches().filter((x) => x !== s)); drawSuggest(); };
    const li = el("li", { role: "option" }, svg(I.clock), el("span", { textContent: s }), rm);
    li.onmousedown = (e) => { if (e.target === rm) return; e.preventDefault(); $("q").value = s; submitSearch(); };
    return li;
  }));
}
$("q").addEventListener("focus", drawSuggest);
$("q").addEventListener("input", drawSuggest);
$("q").addEventListener("blur", () => setTimeout(() => ($("suggest").hidden = true), 120));
$("q").addEventListener("keydown", (e) => {
  const items = [...$("suggest").children];
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    if (!items.length || $("suggest").hidden) return;
    e.preventDefault();
    sel = (sel + (e.key === "ArrowDown" ? 1 : -1) + items.length + 1) % (items.length + 1) - (0);
    if (sel >= items.length) sel = -1;
    items.forEach((li, i) => li.setAttribute("aria-selected", String(i === sel)));
    if (sel >= 0) $("q").value = items[sel].querySelector("span").textContent;
  } else if (e.key === "Escape") { $("suggest").hidden = true; }
});
function submitSearch() {
  const q = $("q").value.trim();
  $("suggest").hidden = true;
  $("q").blur();
  if (!q) return;
  const r = routeFromUrl(q);
  if (r) { location.hash = r; return; }
  if (/^[\w-]{11}$/.test(q) && /\d/.test(q) && /[A-Z]/.test(q) && /[a-z]/.test(q)) { location.hash = "#/watch?v=" + q; return; }
  rememberSearch(q);
  location.hash = "#/results?q=" + encodeURIComponent(q);
}
$("searchbar").onsubmit = (e) => { e.preventDefault(); submitSearch(); };

// ---------- pages ----------
let gen = 0; // stops a slow page from drawing over a newer one
const fresh = () => ++gen;
const still = (g) => g === gen;
const CATS = [["0", "All"], ["10", "Music"], ["20", "Gaming"], ["17", "Sports"], ["24", "Entertainment"], ["23", "Comedy"], ["28", "Science & tech"], ["26", "How-to"], ["25", "News"], ["1", "Film"]];

async function homePage(params) {
  const g = fresh(), cat = params.get("cat") || "0";
  markNav(cat === "0" ? "home" : "cat" + cat);
  setTabTitle("YouTube");
  const chips = el("div", { className: "chips", role: "toolbar", ariaLabel: "Topics" }, ...CATS.map(([id, name]) =>
    el("button", { type: "button", className: "chip" + (id === cat ? " on" : ""), textContent: name, onclick: () => (location.hash = id === "0" ? "#/" : "#/?cat=" + id) })));
  page.replaceChildren(chips, spin());
  const recent = lists.recent().filter((v) => progress[v.id]).slice(0, 8);
  let data;
  try { data = await api("home?cat=" + cat); } catch (e) { if (still(g)) page.replaceChildren(chips, message("Couldn't load videos", e.message, true)); return; }
  if (!still(g)) return;
  if (!data.ready) {
    page.replaceChildren(message("Paste a link to watch", "YouTube search isn't set up on this Lookout yet. You can still paste any YouTube link into the search box to play it."),
      recent.length ? el("section", { className: "shelf" }, el("h2", { textContent: "Keep watching" }), el("div", { className: "grid" }, ...recent.map((v) => videoCard(v)))) : null);
    return;
  }
  const parts = [chips];
  if (cat === "0" && recent.length) parts.push(el("section", { className: "shelf" }, el("h2", { textContent: "Keep watching" }), el("div", { className: "grid" }, ...recent.slice(0, 4).map((v) => videoCard(v)))));
  const vids = data.popular || [];
  if (!vids.length) parts.push(message("Nothing here right now", "Try another topic."));
  parts.push(el("div", { className: "grid" }, ...vids.slice(0, 12).map((v) => videoCard(v))));
  if (cat === "0") {
    const shelf = el("section", { className: "shelf", hidden: true });
    parts.push(shelf);
    api("shorts").then((s) => {
      if (!still(g) || !s.items.length) return;
      shelf.hidden = false;
      shelf.replaceChildren(el("h2", {}, svg(I.shorts), "Shorts"), el("div", { className: "shortsrow" }, ...s.items.slice(0, 6).map((v, i) => shortCard(v, i))));
    }).catch(() => {});
  }
  if (vids.length > 12) parts.push(el("div", { className: "grid", style: "margin-top:2.4rem" }, ...vids.slice(12).map((v) => videoCard(v))));
  page.replaceChildren(...parts);
}
function shortCard(v, i) {
  const c = el("div", { className: "sh", tabIndex: 0, role: "link", ariaLabel: v.title },
    el("div", { className: "thumb" }, el("img", { src: thumbOf(v.id, "hqdefault"), alt: "", loading: "lazy" })),
    el("h3", { className: "vt", textContent: v.title }), el("div", { className: "vm", textContent: v.views ? count(v.views, "view") : "" }));
  c.onclick = () => (location.hash = "#/shorts/" + v.id);
  c.onkeydown = (e) => { if (e.key === "Enter") c.onclick(); };
  return c;
}

async function resultsPage(params) {
  const g = fresh(), q = params.get("q") || "", type = params.get("type") || "all";
  markNav("");
  $("q").value = q;
  setTabTitle(q + " - YouTube");
  const chips = el("div", { className: "chips" }, ...[["all", "All"], ["video", "Videos"], ["channel", "Channels"], ["playlist", "Playlists"]].map(([id, name]) =>
    el("button", { type: "button", className: "chip" + (id === type ? " on" : ""), textContent: name, onclick: () => (location.hash = `#/results?q=${encodeURIComponent(q)}${id === "all" ? "" : "&type=" + id}`) })));
  page.replaceChildren(chips, spin());
  const list = el("div", { className: "list" });
  const draw = (items) => list.append(...items.map((it) => it.kind === "channel" ? channelRow(it) : it.kind === "playlist" ? playlistRow(it) : videoRow(it)));
  const get = (pg) => api(`search?q=${encodeURIComponent(q)}${type === "all" ? "" : "&type=" + type}${pg ? "&page=" + encodeURIComponent(pg) : ""}`);
  try {
    const found = await get("");
    if (!still(g)) return;
    if (!found.items.length) return page.replaceChildren(chips, message("No results found", "Try different words, or remove some filters."));
    draw(found.items);
    let next = found.next;
    const more = next ? moreButton(async (b) => { const r = await get(next); if (!still(g)) return; draw(r.items); next = r.next; if (next) { b.disabled = false; b.textContent = "Show more"; } else b.remove(); }) : null;
    page.replaceChildren(chips, list, more);
  } catch (e) { if (still(g)) page.replaceChildren(chips, message("Search didn't work", e.message, true)); }
}

// ---------- the watch page ----------
let player = null; // { frame, id, time, total, list, next }
function sendPlayer(func, args = []) { try { player?.frame.contentWindow.postMessage(JSON.stringify({ event: "command", func, args }), "*"); } catch {} }
addEventListener("message", (e) => {
  if (!player || e.source !== player.frame.contentWindow) return;
  let d; try { d = typeof e.data === "string" ? JSON.parse(e.data) : e.data; } catch { return; }
  const info = d?.info;
  if (!info || typeof info !== "object") return;
  if (typeof info.currentTime === "number") { player.time = info.currentTime; saveProgress(player.id, info.currentTime, info.duration || player.total); }
  if (typeof info.duration === "number" && info.duration) player.total = info.duration;
  if (info.playerState === 0 && prefs.autoplay && player.next) { const n = player.next; player.next = null; openVideo(n, player.list); }
});
function makePlayer(id, start = 0) {
  const params = new URLSearchParams({ autoplay: "1", rel: "0", playsinline: "1", modestbranding: "1", enablejsapi: "1", origin: location.origin });
  if (start > 5) params.set("start", String(Math.floor(start)));
  const frame = el("iframe", {
    src: `${EMBED}${id}?${params}`, title: "YouTube video player",
    allow: "autoplay; encrypted-media; picture-in-picture; fullscreen; web-share; clipboard-write",
    referrerPolicy: "strict-origin-when-cross-origin", // YouTube's player needs to know which site it's on
  });
  frame.allowFullscreen = true;
  // Ask the player to report its time, so "Keep watching" can resume where you stopped.
  frame.addEventListener("load", () => { try { frame.contentWindow.postMessage(JSON.stringify({ event: "listening", id: 1, channel: "widget" }), "*"); } catch {} });
  return frame;
}
function openVideo(v, list) { location.hash = `#/watch?v=${v.id}${list ? "&list=" + encodeURIComponent(list) : ""}`; }

async function watchPage(params) {
  const g = fresh(), id = params.get("v"), listId = params.get("list") || "";
  if (!/^[\w-]{11}$/.test(id || "")) return page.replaceChildren(message("That video link doesn't look right", "Check the link and try again.", true));
  markNav("");
  document.body.classList.add("watching");
  const frame = makePlayer(id, Number(params.get("t")) || progress[id] || 0);
  player = { frame, id, time: 0, total: 0, list: listId, next: null };
  const primary = el("div", { className: "primary" }, el("div", { className: "player" }, frame));
  const side = el("div", { className: "side" }, spin());
  page.replaceChildren(el("div", { className: "watch" }, primary, side));
  page.scrollTop = 0;
  let v = { id, title: "", channel: "" };
  try { v = await api("video?id=" + id); } catch (e) { if (still(g)) primary.append(el("p", { className: "err", textContent: e.message })); }
  if (!still(g)) return;
  setTabTitle((v.title || "YouTube") + " - YouTube");
  watched(v);
  const seek = (s) => { sendPlayer("seekTo", [s, true]); sendPlayer("playVideo"); page.scrollTo({ top: 0, behavior: "smooth" }); };
  primary.append(...watchInfo(v, seek));
  // comments
  if (v.title) primary.append(commentsBox(v, seek));
  // up next: the playlist you're in, else more from this channel, else what's popular
  const upnext = [];
  let plBox = null;
  if (listId === "WL" || listId === "LL") {
    const items = (listId === "WL" ? lists.later() : lists.liked());
    plBox = playlistBox({ title: listId === "WL" ? "Watch later" : "Liked videos", channel: "You" }, items, id, listId);
    upnext.push(...items);
  } else if (listId) {
    try { const r = await api("playlist?id=" + encodeURIComponent(listId)); if (!still(g)) return; plBox = playlistBox(r.playlist, r.items, id, listId); upnext.push(...r.items); } catch {}
  }
  let more = [];
  if (v.channelId) try { more = (await api("channel?id=" + v.channelId)).items || []; } catch {}
  if (!still(g)) return;
  if (!more.length) try { more = (await api("home")).popular || []; } catch {}
  if (!still(g)) return;
  const queue = listId ? upnext : more;
  const at = queue.findIndex((x) => x.id === id);
  player.next = (at >= 0 ? queue[at + 1] : queue.find((x) => x.id !== id)) || null;
  const toggle = el("button", { type: "button", className: "toggle", role: "switch", ariaLabel: "Autoplay", ariaChecked: String(prefs.autoplay) });
  toggle.onclick = () => { prefs.autoplay = !prefs.autoplay; savePrefs(); toggle.setAttribute("aria-checked", String(prefs.autoplay)); };
  const ups = more.filter((x) => x.id !== id).slice(0, 20).map((x) => upCard(x, x.id === id, listId && !plBox ? listId : ""));
  side.replaceChildren(...[plBox, el("div", { className: "autoplay" }, el("span", { textContent: "Autoplay" }), toggle), ...ups].filter(Boolean));
}
function watchInfo(v, seek) {
  const ch = v.channelInfo;
  const subBtn = ch ? el("button", { type: "button", className: "btn " + (isSubbed(ch.id) ? "subbed" : "white"), textContent: isSubbed(ch.id) ? "Subscribed" : "Subscribe" }) : null;
  if (subBtn) subBtn.onclick = () => { const on = toggleSub(ch); subBtn.className = "btn " + (on ? "subbed" : "white"); subBtn.textContent = on ? "Subscribed" : "Subscribe"; };
  const liked = lists.liked().some((x) => x.id === v.id), later = lists.later().some((x) => x.id === v.id);
  const like = el("button", { type: "button", className: "btn" + (liked ? " on" : ""), ariaPressed: String(liked) }, svg(I.like), v.likes ? compact.format(v.likes + (liked ? 0 : 0)) : "Like");
  like.onclick = () => { const on = toggleIn("liked", v); like.classList.toggle("on", on); like.setAttribute("aria-pressed", String(on)); toast(on ? "Added to Liked videos" : "Removed from Liked videos"); };
  const save = el("button", { type: "button", className: "btn" + (later ? " on" : "") }, svg(I.later), later ? "Saved" : "Watch later");
  save.onclick = () => { const on = toggleIn("later", v); save.classList.toggle("on", on); save.lastChild.textContent = on ? "Saved" : "Watch later"; toast(on ? "Saved to Watch later" : "Removed from Watch later"); };
  const share = el("button", { type: "button", className: "btn" }, svg(I.share), "Share");
  share.onclick = () => navigator.clipboard?.writeText("https://youtu.be/" + v.id).then(() => toast("Link copied"), () => toast("https://youtu.be/" + v.id));
  const owner = el("div", { className: "owner" },
    ch ? el("a", { href: "#/channel/" + ch.id }, el("img", { className: "av", src: ch.avatar, alt: "" })) : null,
    el("div", { style: "min-width:0" }, el("b", {}, v.channelId ? el("a", { href: "#/channel/" + v.channelId, textContent: v.channel }) : v.channel), el("small", { textContent: ch ? count(ch.subs, "subscriber") : "" })),
    subBtn);
  const box = el("div", { className: "descbox" },
    el("b", { textContent: dot(v.views ? `${Number(v.views).toLocaleString()} views` : "", v.published ? new Date(v.published).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "") }),
    el("div", { className: "desc" }, richText(v.description || "", seek)),
    v.tags?.length ? el("div", { className: "tags" }, ...v.tags.slice(0, 5).map((t) => el("a", { href: "#/results?q=" + encodeURIComponent(t), textContent: "#" + t.replace(/\s+/g, "") + " " }))) : null);
  const less = el("button", { type: "button", className: "less", textContent: "Show less", hidden: true });
  box.append(less);
  box.onclick = (e) => { if (e.target.closest("a")) return; if (!box.classList.contains("open")) { box.classList.add("open"); less.hidden = false; } };
  less.onclick = (e) => { e.stopPropagation(); box.classList.remove("open"); less.hidden = true; };
  return [el("h1", { className: "wtitle", textContent: v.title || "YouTube video" }), el("div", { className: "wbar" }, owner, el("div", { className: "actions" }, like, share, save)), v.title ? box : null];
}
function commentsBox(v, seek) {
  const wrap = el("section", { className: "comments" });
  const sort = el("select", { ariaLabel: "Sort comments" }, new Option("Top comments", "relevance"), new Option("Newest first", "time"));
  const list = el("div");
  wrap.append(el("h3", {}, v.comments != null ? `${Number(v.comments).toLocaleString()} Comments` : "Comments", sort), list);
  let next = null;
  const draw = (items) => list.append(...items.map((c) => el("div", { className: "cm" },
    el("img", { className: "av", src: c.avatar, alt: "", loading: "lazy" }),
    el("div", { style: "min-width:0" }, el("div", { className: "who" }, c.author, el("span", { textContent: c.published ? ago(c.published) : "" })),
      el("div", { className: "ctext" }, richText(c.text, seek)),
      el("div", { className: "meta" }, el("span", {}, "👍 ", c.likes ? compact.format(c.likes) : "0"), c.replies ? el("span", { textContent: count(c.replies, "reply").replace("replys", "replies") }) : null)))));
  async function get(reset) {
    if (reset) { list.replaceChildren(spin()); next = null; }
    try {
      const r = await api(`comments?id=${v.id}&order=${sort.value}${next && !reset ? "&page=" + next : ""}`);
      if (reset) list.replaceChildren();
      draw(r.items);
      next = r.next;
      wrap.querySelector(".more")?.remove();
      if (next) wrap.append(moreButton(() => get(false)));
    } catch (e) { list.replaceChildren(el("p", { className: "vm", textContent: e.message })); }
  }
  sort.onchange = () => get(true);
  // Comments load when you scroll down to them, to save YouTube's allowance.
  const io = new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting)) { io.disconnect(); get(true); } }, { root: page, rootMargin: "400px" });
  io.observe(wrap);
  return wrap;
}
function upCard(v, now, listId) {
  const c = el("div", { className: "up" + (now ? " now" : ""), tabIndex: 0, role: "link", ariaLabel: v.title }, thumb(v),
    el("div", { className: "vtext" }, el("h3", { className: "vt", textContent: v.title }), el("div", { className: "vm" }, v.channel, el("br"), dot(v.views ? count(v.views, "view") : "", v.published ? ago(v.published) : ""))));
  c.onclick = () => openVideo(v, listId);
  c.onkeydown = (e) => { if (e.key === "Enter") c.onclick(); };
  return c;
}
function playlistBox(p, items, current, listId) {
  const idx = items.findIndex((x) => x.id === current);
  return el("div", { className: "plbox" },
    el("header", {}, el("b", { textContent: p?.title || "Playlist" }), el("small", { textContent: dot(p?.channel, `${idx + 1} / ${items.length}`) })),
    el("div", { className: "items" }, ...items.map((x) => upCard(x, x.id === current, listId))));
}

// ---------- channel ----------
async function channelPage(idOrHandle, tab) {
  const g = fresh();
  page.replaceChildren(spin());
  const q = idOrHandle.startsWith("@") ? "handle=" + encodeURIComponent(idOrHandle.slice(1)) : "id=" + idOrHandle;
  let r;
  try { r = await api(`channel?${q}${tab === "playlists" ? "&tab=playlists" : ""}`); } catch (e) { if (still(g)) page.replaceChildren(message("Couldn't open this channel", e.message, true)); return; }
  if (!still(g)) return;
  const c = r.channel;
  markNav("ch" + c.id);
  setTabTitle(c.title + " - YouTube");
  const sub = el("button", { type: "button", className: "btn " + (isSubbed(c.id) ? "subbed" : "white"), textContent: isSubbed(c.id) ? "Subscribed" : "Subscribe" });
  sub.onclick = () => { const on = toggleSub(c); sub.className = "btn " + (on ? "subbed" : "white"); sub.textContent = on ? "Subscribed" : "Subscribe"; };
  const base = "#/channel/" + c.id;
  const content = tab === "playlists"
    ? (r.items.length ? el("div", { className: "list" }, ...r.items.map(playlistRow)) : message("No playlists", "This channel hasn't made any public playlists."))
    : (r.items.length ? el("div", { className: "grid" }, ...r.items.map((v) => videoCard(v))) : message("No videos", "This channel hasn't uploaded any public videos."));
  let next = r.next;
  const more = next ? moreButton(async (b) => {
    const m = await api(`channel?id=${c.id}${tab === "playlists" ? "&tab=playlists" : ""}&page=${encodeURIComponent(next)}`);
    if (!still(g)) return;
    content.append(...m.items.map((x) => tab === "playlists" ? playlistRow(x) : videoCard(x)));
    next = m.next; if (next) { b.disabled = false; b.textContent = "Show more"; } else b.remove();
  }) : null;
  page.replaceChildren(
    c.banner ? el("div", { className: "banner", style: `background-image:url("${encodeURI(c.banner + "=w1707-fcrop64=1,00005a57ffffa5a8-k-c0xffffffff-no-nd-rj")}")` }) : null,
    el("div", { className: "chead" }, el("img", { className: "big", src: c.avatar, alt: "" }),
      el("div", { style: "min-width:0" }, el("h1", { textContent: c.title }), el("p", { textContent: dot(c.handle, count(c.subs, "subscriber"), count(c.videos, "video")) }), el("p", { className: "about", textContent: c.description }), sub)),
    el("nav", { className: "tabs" }, el("a", { href: base, className: tab === "playlists" ? "" : "on", textContent: "Videos" }), el("a", { href: base + "/playlists", className: tab === "playlists" ? "on" : "", textContent: "Playlists" })),
    content, more);
}

// ---------- playlists, including your own Watch later and Liked videos ----------
async function playlistPage(params) {
  const g = fresh(), id = params.get("list") || "";
  if (id === "WL" || id === "LL") return ownList(id);
  markNav("");
  page.replaceChildren(spin());
  let r;
  try { r = await api("playlist?id=" + encodeURIComponent(id)); } catch (e) { if (still(g)) page.replaceChildren(message("Couldn't open this playlist", e.message, true)); return; }
  if (!still(g)) return;
  setTabTitle(r.playlist.title + " - YouTube");
  const listEl = el("div", {}, ...r.items.map((v, i) => prow(v, i, id)));
  let next = r.next;
  const more = next ? moreButton(async (b) => {
    const m = await api(`playlist?id=${encodeURIComponent(id)}&page=${encodeURIComponent(next)}`);
    const start = listEl.childElementCount;
    listEl.append(...m.items.map((v, i) => prow(v, start + i, id)));
    next = m.next; if (next) { b.disabled = false; b.textContent = "Show more"; } else b.remove();
  }) : null;
  const playAll = el("button", { type: "button", className: "btn white" }, svg(I.play), "Play all");
  playAll.onclick = () => r.items[0] && openVideo(r.items[0], id);
  page.replaceChildren(el("div", { className: "plpage" },
    el("aside", { className: "plcard" }, r.items[0] ? el("div", { className: "thumb" }, el("img", { src: thumbOf(r.items[0].id, "hqdefault"), alt: "" })) : null,
      el("h1", { textContent: r.playlist.title }), el("p", {}, r.playlist.channelId ? el("a", { href: "#/channel/" + r.playlist.channelId, textContent: r.playlist.channel }) : r.playlist.channel),
      el("p", { textContent: count(r.playlist.count, "video") }), r.playlist.description ? el("p", { textContent: r.playlist.description.slice(0, 300) }) : null,
      el("div", { className: "actions" }, playAll)),
    el("div", {}, listEl, more)));
}
function prow(v, i, listId, onRemove) {
  const r = el("div", { className: "prow", tabIndex: 0, role: "link", ariaLabel: v.title }, el("span", { className: "n", textContent: String(i + 1) }), thumb(v),
    el("div", { className: "vtext" }, el("h3", { className: "vt", textContent: v.title }), el("div", { className: "vm", textContent: dot(v.channel, v.views ? count(v.views, "view") : "", v.published ? ago(v.published) : "") })),
    onRemove ? el("button", { type: "button", className: "ib", ariaLabel: "Remove", title: "Remove", onclick: (e) => { e.stopPropagation(); onRemove(r); } }, svg(I.x)) : null);
  r.onclick = () => openVideo(v, listId);
  r.onkeydown = (e) => { if (e.key === "Enter" && e.target === r) r.onclick(); };
  return r;
}
function ownList(id) {
  fresh();
  markNav(id);
  const name = id === "WL" ? "later" : "liked", title = id === "WL" ? "Watch later" : "Liked videos";
  setTabTitle(title + " - YouTube");
  const items = lists[name]();
  if (!items.length) return page.replaceChildren(message(title, id === "WL" ? "Videos you save with Watch later show up here." : "Videos you like show up here."));
  const listEl = el("div", {}, ...items.map((v, i) => prow(v, i, id, (row) => { store(name, lists[name]().filter((x) => x.id !== v.id)); row.remove(); })));
  const playAll = el("button", { type: "button", className: "btn white" }, svg(I.play), "Play all");
  playAll.onclick = () => openVideo(lists[name]()[0], id);
  const clear = el("button", { type: "button", className: "btn" }, svg(I.trash), "Remove all");
  clear.onclick = () => { if (confirm(`Remove everything from ${title}?`)) { store(name, []); ownList(id); } };
  page.replaceChildren(el("div", { className: "plpage" },
    el("aside", { className: "plcard" }, el("div", { className: "thumb" }, el("img", { src: thumbOf(items[0].id, "hqdefault"), alt: "" })),
      el("h1", { textContent: title }), el("p", { textContent: count(items.length, "video") }), el("p", { textContent: "Saved in this browser only." }), el("div", { className: "actions" }, playAll, clear)),
    listEl));
}

// ---------- history: watch history and search history, both removable ----------
function historyPage() {
  fresh();
  markNav("history");
  setTabTitle("History - YouTube");
  const items = lists.recent();
  const main = el("div");
  if (!items.length) main.append(message(prefs.pauseHistory ? "Watch history is paused" : "Your history is empty", prefs.pauseHistory ? "Videos you watch won't be saved until you turn history back on." : "Videos you watch here show up here, newest first."));
  let day = "";
  for (const v of items) {
    const d = v.at ? new Date(v.at).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" }) : "Earlier";
    const label = v.at && new Date(v.at).toDateString() === new Date().toDateString() ? "Today" : d;
    if (label !== day) { day = label; main.append(el("h2", { className: "daylabel", textContent: label })); }
    main.append(videoRow(v, { desc: false, onRemove: (row) => { store("recent", lists.recent().filter((x) => x.id !== v.id)); delete progress[v.id]; store("progress", progress); row.remove(); toast("Removed from watch history"); } }));
  }
  const clearWatch = el("button", { type: "button", className: "btn" }, svg(I.trash), "Clear all watch history");
  clearWatch.onclick = () => { if (confirm("Clear all watch history? Videos you've watched and where you stopped in them will be removed.")) { store("recent", []); for (const k in progress) delete progress[k]; store("progress", {}); historyPage(); toast("Watch history cleared"); } };
  const pause = el("button", { type: "button", className: "btn" }, svg(prefs.pauseHistory ? I.play : I.pause), prefs.pauseHistory ? "Turn on watch history" : "Pause watch history");
  pause.onclick = () => { prefs.pauseHistory = !prefs.pauseHistory; savePrefs(); historyPage(); toast(prefs.pauseHistory ? "Watch history paused" : "Watch history on"); };
  const clearSearch = el("button", { type: "button", className: "btn" }, svg(I.search), "Clear all search history");
  clearSearch.onclick = () => { store("searches", []); historyPage(); toast("Search history cleared"); };
  const pauseSearch = el("button", { type: "button", className: "btn" }, svg(prefs.pauseSearches ? I.play : I.pause), prefs.pauseSearches ? "Turn on search history" : "Pause search history");
  pauseSearch.onclick = () => { prefs.pauseSearches = !prefs.pauseSearches; savePrefs(); historyPage(); };
  const searches = lists.searches();
  const sBox = el("div", { className: "searches" }, el("h3", { textContent: "Search history" }),
    ...(searches.length ? searches.slice(0, 30).map((s) => {
      const r = el("div", { className: "srow" }, el("a", { href: "#/results?q=" + encodeURIComponent(s), textContent: s }),
        el("button", { type: "button", className: "ib", ariaLabel: `Remove “${s}”`, title: "Remove" }, svg(I.x)));
      r.lastChild.onclick = () => { store("searches", lists.searches().filter((x) => x !== s)); r.remove(); };
      return r;
    }) : [el("p", { className: "vm", textContent: prefs.pauseSearches ? "Search history is paused." : "Nothing yet." })]));
  page.replaceChildren(el("div", { className: "pagehead" }, el("h1", { textContent: "Watch history" })),
    el("div", { className: "hist" }, el("div", { className: "list" }, main), el("aside", { className: "histside" }, clearWatch, pause, clearSearch, pauseSearch, sBox)));
}

// ---------- subscriptions ----------
async function subsPage() {
  const g = fresh();
  markNav("subscriptions");
  setTabTitle("Subscriptions - YouTube");
  const subs = lists.subs();
  if (!subs.length) return page.replaceChildren(message("Don't miss new videos", "Subscribe to channels and their newest videos show up here. Your subscriptions are saved in this browser only."));
  const manage = el("div", { className: "chips" }, ...subs.map((c) => el("a", { className: "chip", href: "#/channel/" + c.id, style: "display:inline-flex;align-items:center;gap:.4rem" },
    el("img", { src: c.avatar, alt: "", style: "width:1.3rem;height:1.3rem;border-radius:50%" }), c.title)));
  page.replaceChildren(manage, spin());
  try {
    const r = await api("feed?ids=" + subs.map((c) => c.id).join(","));
    if (!still(g)) return;
    page.replaceChildren(manage, el("div", { className: "pagehead" }, el("h1", { textContent: "Latest" })),
      r.items.length ? el("div", { className: "grid" }, ...r.items.map((v) => videoCard(v))) : message("No new videos", "Your channels haven't posted anything yet."));
  } catch (e) { if (still(g)) page.replaceChildren(manage, message("Couldn't load your subscriptions", e.message, true)); }
}

// ---------- shorts ----------
let shortsList = [];
async function shortsPage(id) {
  const g = fresh();
  markNav("shorts");
  setTabTitle("Shorts - YouTube");
  if (!shortsList.length) {
    page.replaceChildren(spin());
    try { shortsList = (await api("shorts")).items; } catch (e) { if (still(g)) page.replaceChildren(message("Shorts aren't available right now", e.message, true)); return; }
    if (!still(g)) return;
  }
  let at = Math.max(0, shortsList.findIndex((v) => v.id === id));
  if (!id && shortsList[0]) { history.replaceState(null, "", "#/shorts/" + shortsList[0].id); }
  const v = shortsList[at] || (id ? { id, title: "", channel: "" } : null);
  if (!v) return page.replaceChildren(message("No Shorts right now", "Try again later."));
  watched(v);
  const frame = makePlayer(v.id);
  frame.src = frame.src.replace("rel=0", "rel=0&loop=1&playlist=" + v.id);
  player = { frame, id: v.id, time: 0, total: 0, list: "", next: null };
  const go = (d) => { const n = shortsList[(at + d + shortsList.length) % shortsList.length]; if (n) location.hash = "#/shorts/" + n.id; };
  page.replaceChildren(el("div", { className: "shorts" },
    el("div", { className: "short" }, frame),
    el("div", { className: "shortinfo" }, el("b", { textContent: v.title }), v.channelId ? el("a", { href: "#/channel/" + v.channelId, textContent: v.channel }) : v.channel),
    el("div", { className: "shortnav" },
      el("button", { type: "button", className: "ib", ariaLabel: "Previous Short", onclick: () => go(-1) }, svg(I.up)),
      el("button", { type: "button", className: "ib", ariaLabel: "Next Short", onclick: () => go(1) }, svg(I.down)))));
  shortsKeys = go;
}
let shortsKeys = null;

// ---------- the router ----------
function route() {
  const hash = location.hash.replace(/^#\/?/, "");
  const [path, query = ""] = hash.split("?");
  const params = new URLSearchParams(query);
  document.body.classList.remove("watching", "drawer");
  $("scrim").hidden = true;
  if (!path.startsWith("watch") && !path.startsWith("shorts")) { player = null; }
  shortsKeys = null;
  if (path !== "results") $("q").value = "";
  page.scrollTop = 0;
  let m;
  if (path === "watch") return watchPage(params);
  if (path === "results") return resultsPage(params);
  if (path === "playlist") return playlistPage(params);
  if (path === "feed/history") return historyPage();
  if (path === "feed/subscriptions") return subsPage();
  if ((m = /^shorts\/?([\w-]{11})?$/.exec(path))) return shortsPage(m[1]);
  if ((m = /^channel\/(UC[\w-]{22})(\/playlists)?$/.exec(path))) return channelPage(m[1], m[2] ? "playlists" : "");
  if ((m = /^(@[\w.-]{1,60})(\/playlists)?$/.exec(path))) return channelPage(m[1], m[2] ? "playlists" : "");
  return homePage(params);
}
addEventListener("hashchange", route);
document.addEventListener("keydown", (e) => {
  if (e.altKey || e.ctrlKey || e.metaKey) return;
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || "");
  if (e.key === "/" && !typing) { e.preventDefault(); $("q").focus(); $("q").select(); return; }
  if (shortsKeys && !typing && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); shortsKeys(e.key === "ArrowDown" ? 1 : -1); }
});
// Older Lookout versions kept watched videos without dates; they still show up in History.
if (window.innerWidth < 1300 && window.innerWidth > 760) document.body.classList.add("mini");
drawSubList();
route();
