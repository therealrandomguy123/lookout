"use strict";
// Tabs, the toolbar, split screen and the browser engine.
let controller = null; // the browser engine, once it is running
let current = null; // the tab you are using
let split = null; // { a, b, ratio } while two tabs share the screen
let failed = "";
let blocked = 0;
const BUILD = document.querySelector('meta[name="build"]')?.content || "";
const V = (p) => (BUILD ? `${p}?v=${BUILD}` : p);
const WISP = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/wisp/`;

// ---------- connection engines ----------
// Both encrypt end to end in your browser. Epoxy is usually faster; libcurl is a fallback.
const TRANSPORTS = {
  epoxy: { src: "/epoxy.js", make: () => new EpoxyTransport.default({ wisp: WISP }) },
  libcurl: { src: "/libcurl.js", make: () => new LibcurlTransport.LibcurlClient({ wisp: WISP, connections: [80, 60, 10] }) },
};
function loadScript(src) {
  return new Promise((done, fail) => {
    const tag = Object.assign(document.createElement("script"), { src, async: true });
    tag.onload = done;
    tag.onerror = () => fail(new Error("Could not load " + src));
    document.head.append(tag);
  });
}
async function makeTransport(name) {
  const t = TRANSPORTS[name] || TRANSPORTS.epoxy;
  t.loading ??= loadScript(V(t.src));
  await t.loading;
  const transport = t.make();
  if (!transport.ready) await transport.init();
  return transport;
}
async function switchTransport(name) {
  if (!controller) return;
  try {
    controller.setTransport(await makeTransport(name));
    for (const t of tabs) if (t.frame && t.url) load(t, t.url, t.at);
    toast("Connection engine changed");
  } catch (e) {
    console.warn(e);
    toast("That engine could not start. Try the other one.");
  }
}

// ---------- staying connected ----------
// Lookout's pages go through a background worker in this browser and a connection to the server.
// If something removes the worker, stops it, or cuts the connection (Wi-Fi drops, the computer
// sleeps, another program closes tabs), pages stop loading. Lookout checks every so often, when you
// come back to the tab, and whenever a page comes back as an error, and then reconnects by itself.
let healing = null, healedAt = 0, workerBorn = "";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function linkBar(text, button) {
  $("linkbar").hidden = !text;
  $("linktext").textContent = text || "";
  $("linkbtn").hidden = !button;
}
function askWorker(worker, ms = 4000) {
  return new Promise((done) => {
    if (!worker) return done(null);
    const ch = new MessageChannel();
    const t = setTimeout(() => done(null), ms);
    ch.port1.onmessage = (e) => { clearTimeout(t); done(e.data?.lookoutPong || null); };
    try { worker.postMessage({ lookoutPing: 1 }, [ch.port2]); } catch { clearTimeout(t); done(null); }
  });
}
const serverUp = () => fetch("/api/ping?c=" + Date.now(), { cache: "no-store", signal: AbortSignal.timeout(8000) }).then((r) => r.ok, () => false);
// Quick check: is the worker still registered, the same one, and answering?
async function engineOk() {
  if (!controller) return true;
  const reg = await navigator.serviceWorker.getRegistration("/").catch(() => null);
  if (!reg?.active) return false;
  if (controller.serviceWorkerController && controller.serviceWorkerController !== reg.active) return false;
  const born = await askWorker(reg.active);
  if (!born) return false;
  if (workerBorn && born !== workerBorn) { workerBorn = born; controller.setupMessagePort?.(); } // it restarted: hand it the line again
  workerBorn = born;
  return true;
}
function heal(why = "check", { force = false } = {}) {
  if (healing || !controller) return healing;
  healing = (async () => {
    try {
      if (!force && (await engineOk()) && why === "check") return false;
      linkBar("Reconnecting Lookout…");
      // 1. wait for the server
      for (let wait = 2000; !(await serverUp()); wait = Math.min(wait * 1.6, 30_000)) {
        linkBar("Lookout can't reach its server. Trying again…", true);
        await Promise.race([sleep(wait), new Promise((r) => (retryNow = r))]);
      }
      linkBar("Reconnecting Lookout…");
      // 2. bring back the background worker if it's gone or not answering
      let reg = await navigator.serviceWorker.getRegistration("/").catch(() => null);
      if (!reg?.active || !(await askWorker(reg.active))) {
        reg = await navigator.serviceWorker.register("/sw.js");
        await navigator.serviceWorker.ready;
        for (let i = 0; i < 30 && !reg.active; i++) await sleep(100);
      }
      const worker = reg.active;
      if (worker && controller.serviceWorkerController !== worker) controller.serviceWorkerController = worker;
      workerBorn = (await askWorker(worker)) || "";
      controller.setupMessagePort?.();
      // 3. a fresh connection to the server
      try { controller.setTransport(await makeTransport(set.transport)); } catch (e) { console.warn(e); }
      await sleep(150);
      // 4. reload the pages that were open
      for (const t of tabs) if (t.frame && t.url && !t.frame.internal) load(t, t.url, t.at);
      healedAt = Date.now();
      linkBar("");
      toast("Reconnected");
      return true;
    } catch (e) {
      console.warn("Reconnect failed", e);
      linkBar("Lookout lost its connection.", true);
      return false;
    } finally { healing = null; }
  })();
  return healing;
}
let retryNow = () => {};
// A page that comes back as Lookout's own "not found" or a worker error means the worker isn't there.
function brokenFrame(el) {
  try {
    const doc = el.contentDocument;
    const text = doc?.contentType === "text/plain" ? (doc.body?.innerText || "").trim() : "";
    return /^(Nothing here\.|Internal Service Worker Error)/.test(text);
  } catch { return false; }
}
setInterval(() => { if (!document.hidden && controller) heal("check"); }, 20_000);
document.getElementById("linkbtn")?.addEventListener("click", () => { retryNow(); if (!healing) heal("manual", { force: true }); });
document.addEventListener("visibilitychange", () => { if (!document.hidden) heal("check"); });
addEventListener("online", () => heal("check"));
addEventListener("pageshow", (e) => { if (e.persisted) heal("check"); });

// Sign-in windows ("Sign in with Google" and similar) need to be real pop-ups,
// because they report back to the page that opened them.
const SIGNIN_HOSTS = /(^|\.)(accounts\.google\.com|appleid\.apple\.com|login\.microsoftonline\.com|login\.live\.com|id\.twitch\.tv|auth0\.com|okta\.com)$/i;
function isSignIn(href) {
  try {
    const u = new URL(href);
    return SIGNIN_HOSTS.test(u.hostname) || /^(accounts|login|auth|signin|sso|id)\./i.test(u.hostname) ||
      /\/(oauth2?|authorize|sso|signin|sign-in|sign_in|login)(\/|$|\?)/i.test(u.pathname);
  } catch { return false; }
}
const tabs = [];
const closed = [];

// ---------- helpers ----------
const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url || ""; } };
function searchUrl(text) {
  const custom = set.engine === "custom" && /^https?:\/\/.+%s/.test(set.customEngine) && set.customEngine;
  return (custom || ENGINES[set.engine]?.url || ENGINES.ddg.url).replace("%s", () => encodeURIComponent(text));
}
function toUrl(text) {
  text = text.trim();
  if (!text) return null;
  if (/^https?:\/\//i.test(text)) {
    try { return new URL(text).href; } catch { return searchUrl(text); }
  }
  if (/^([a-z0-9-]+\.)+[a-z]{2,}(:\d+)?([/?#]\S*)?$/i.test(text)) {
    try { return new URL("https://" + text).href; } catch {}
  }
  return searchUrl(text);
}
let toastTimer;
function toast(text, ms = 2600) {
  $("toast").textContent = text;
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $("toast").hidden = true; }, ms);
}
// Reads the real address back out of a page running inside the engine.
function decode(tab, href) {
  const prefix = location.origin + tab.frame.prefix;
  if (!href || !href.startsWith(prefix)) return null;
  const [main, ...hash] = href.slice(prefix.length).split("#");
  try {
    const url = new URL(decodeURIComponent(main.split("?")[0]));
    if (hash.length) url.hash = hash.join("#");
    return /^https?:$/.test(url.protocol) ? url.href : null;
  } catch { return null; }
}
// Fetches a small file through the tunnel, the same way pages travel.
async function tunnelFetch(url, hops = 0) {
  const res = await controller.transport.request(new URL(url), "GET", null, [["User-Agent", navigator.userAgent], ["Accept", "*/*"]], undefined);
  const head = new Headers(res.headers);
  if (res.status >= 300 && res.status < 400 && head.get("location") && hops < 4) return tunnelFetch(new URL(head.get("location"), url).href, hops + 1);
  if (res.status !== 200) throw new Error("status " + res.status);
  return new Response(res.body, { headers: { "Content-Type": head.get("content-type") || "" } });
}

// ---------- site icons ----------
const iconTried = new Set();
async function findIcon(pageUrl, iconUrl) {
  const host = hostOf(pageUrl);
  if (!host || profile.icons[host] || iconTried.has(host + (iconUrl || "")) || !controller) return;
  iconTried.add(host + (iconUrl || ""));
  try {
    const blob = await (await tunnelFetch(iconUrl || new URL("/favicon.ico", pageUrl).href)).blob();
    if (blob.size > 400_000 || !blob.size) return;
    const img = new Image();
    img.src = URL.createObjectURL(blob);
    await img.decode();
    const c = Object.assign(document.createElement("canvas"), { width: 64, height: 64 });
    c.getContext("2d").drawImage(img, 0, 0, 64, 64);
    URL.revokeObjectURL(img.src);
    profile.icons[host] = c.toDataURL("image/png");
    const keep = Object.keys(profile.icons);
    const used = new Set([...profile.tiles, ...tabs].map((x) => hostOf(x.url)));
    for (const h of keep) if (Object.keys(profile.icons).length > 150 && !used.has(h)) delete profile.icons[h];
    Cloud.touch("profile");
    drawTiles();
  } catch {}
}
function iconEl(url, className = "fav", name = hostOf(url)) {
  const data = profile.icons[hostOf(url)];
  if (data) return Object.assign(document.createElement("img"), { src: data, alt: "", className });
  const span = Object.assign(document.createElement("span"), { className: className + " letter", textContent: (name[0] || "?").toUpperCase() });
  let n = 0;
  for (const ch of hostOf(url)) n = (n * 31 + ch.charCodeAt(0)) % 80;
  span.style.setProperty("--shift", n - 40 + "deg");
  return span;
}

// ---------- tabs ----------
function newTab(url, { behind = false, after = null, title = "", pinned = false, quiet = false } = {}) {
  const tab = { id: uid(), title: title || (url ? hostOf(url) : "New tab"), url: url || null, pinned, trail: url ? [url] : [], at: url ? 0 : -1, loading: false, frame: null };
  tab.el = document.createElement("div");
  tab.el.className = "tab";
  tab.el.draggable = true;
  tab.pick = Object.assign(document.createElement("button"), { className: "pick" });
  tab.pick.setAttribute("role", "tab");
  tab.pick.onclick = () => select(tab);
  tab.mark = document.createElement("span");
  tab.name = document.createElement("span");
  tab.name.className = "name";
  tab.pick.append(tab.mark, tab.name);
  const shut = Object.assign(document.createElement("button"), { className: "shut", innerHTML: icon("cross") });
  shut.setAttribute("aria-label", "Close tab");
  shut.onclick = () => closeTab(tab);
  tab.el.append(tab.pick, shut);
  tab.el.onauxclick = (e) => { if (e.button === 1) closeTab(tab); };
  tab.el.oncontextmenu = (e) => { e.preventDefault(); tabMenu(tab, e); };
  sortable(tab.el, "tab", () => tabs.indexOf(tab), (from, to) => {
    tabs.splice(to, 0, tabs.splice(from, 1)[0]);
    placeTabs();
  });
  const from = after ? tabs.indexOf(after) : set.newTabNext && current ? tabs.indexOf(current) : -1;
  tabs.splice(from < 0 ? tabs.length : from + 1, 0, tab);
  placeTabs();
  if (quiet) return tab;
  if (behind && current) {
    if (url) load(tab, url, 0);
    draw();
    toast("Opened in a new tab");
  } else select(tab);
  return tab;
}
function placeTabs() {
  tabs.sort((a, b) => Number(b.pinned) - Number(a.pinned)); // pinned tabs stay first
  $("tabs").replaceChildren(...tabs.map((t) => t.el));
}
function select(tab) {
  if (split && tab !== split.a && tab !== split.b) split[current === split.b ? "b" : "a"] = tab;
  // A page that's about to be hidden can't keep the focus, or the first click after coming back to it is lost.
  if (document.activeElement?.tagName === "IFRAME") document.activeElement.blur();
  current = tab;
  for (const t of split ? [split.a, split.b] : [tab]) wakeTab(t);
  draw(true);
  tab.el.scrollIntoView({ block: "nearest", inline: "nearest" });
  if (!tab.url && !document.querySelector("dialog[open]")) $(set.showSearch ? "startaddress" : "address").focus();
  else if (tab.url && tab.frame && !document.querySelector("dialog[open]") && document.activeElement !== $("address")) try { tab.frame.element.focus({ preventScroll: true }); } catch {}
}
// Tabs brought back from last time only load once you look at them.
function wakeTab(tab) {
  if (tab.url && !tab.frame && (controller || INTERNAL[tab.url])) load(tab, tab.url, tab.at);
}
function dropFrame(tab) {
  if (!tab.frame) return;
  tab.frame.element.remove();
  if (controller) controller.frames = controller.frames.filter((f) => f !== tab.frame);
  tab.frame = null;
}
function closeTab(tab) {
  if (split && (tab === split.a || tab === split.b)) {
    current = tab === split.a ? split.b : split.a;
    split = null;
  }
  const i = tabs.indexOf(tab);
  if (i < 0) return;
  if (tab.url) closed.push({ url: tab.url, title: tab.title });
  tabs.splice(i, 1);
  tab.el.remove();
  dropFrame(tab);
  if (!tabs.length) return void newTab();
  select(current === tab ? tabs[Math.min(i, tabs.length - 1)] : current);
}
function goStart(tab) {
  dropFrame(tab);
  Object.assign(tab, { url: null, trail: [], at: -1, title: "New tab", loading: false, seen: null });
  select(tab);
}
function tabMenu(tab, e) {
  showMenu(e, [
    ["Reload", () => tab.url && load(tab, tab.url, tab.at)],
    ["Duplicate", () => newTab(tab.url, { after: tab })],
    [tab.pinned ? "Unpin" : "Pin", () => { tab.pinned = !tab.pinned; placeTabs(); draw(); }],
    split ? ["Close split screen", () => toggleSplit()] : ["Open beside this tab", () => toggleSplit(tab), tab === current],
    ["Close other tabs", () => { for (const t of tabs.filter((t) => t !== tab && !t.pinned)) closeTab(t); }, tabs.length < 2],
    ["Close", () => closeTab(tab)],
  ]);
}

// ---------- blocking ads and trackers ----------
const AD_HOSTS = new Set(("doubleclick.net googlesyndication.com googleadservices.com google-analytics.com googletagmanager.com googletagservices.com adservice.google.com " +
  "amazon-adsystem.com adnxs.com adsrvr.org criteo.com criteo.net taboola.com outbrain.com rubiconproject.com pubmatic.com openx.net casalemedia.com indexww.com " +
  "advertising.com moatads.com scorecardresearch.com quantserve.com quantcount.com hotjar.com mouseflow.com fullstory.com mixpanel.com segment.io amplitude.com " +
  "bluekai.com demdex.net everesttech.net krxd.net rlcdn.com agkn.com exelator.com tapad.com mathtag.com turn.com yieldmo.com sharethrough.com smartadserver.com " +
  "teads.tv triplelift.com 3lift.com 33across.com sovrn.com lijit.com gumgum.com media.net adform.net adroll.com zedo.com popads.net popcash.net propellerads.com " +
  "exoclick.com juicyads.com adcolony.com applovin.com inmobi.com branch.io chartbeat.com chartbeat.net newrelic.com nr-data.net clarity.ms " +
  "connect.facebook.net ads-twitter.com analytics.twitter.com analytics.tiktok.com bat.bing.com").split(" "));
function isAd(host) {
  for (let h = host; h.includes("."); h = h.slice(h.indexOf(".") + 1)) if (AD_HOSTS.has(h)) return true;
  return false;
}

// ---------- sites the owner blocked ----------
function isBlockedHost(host) {
  host = String(host).toLowerCase();
  return (Cloud.me?.blocked || []).some((d) => host === d || host.endsWith("." + d));
}
function blockedPage(host) {
  const c = THEMES[set.theme] || THEMES.galaxy;
  const safe = String(host).replace(/[^a-z0-9.-]/gi, "");
  return `<!doctype html><meta charset="utf-8"><title>Blocked</title>
<style>body{font:18px/1.55 system-ui,sans-serif;color:${c.ink};background:linear-gradient(160deg,${c.colors.mid},${c.colors.deep}) fixed;display:grid;place-content:center;min-height:90vh;margin:0;padding:24px}h1{margin:0 0 10px;font-size:32px}p{margin:0;max-width:46ch;color:${c.soft}}</style>
<div><h1>This site is blocked here</h1><p>The owner of this Lookout has blocked ${safe}.</p></div>`;
}

// ---------- announcements and maintenance ----------
// Checked every 15 seconds while you're looking, and right away when you come back
// to the tab. Hidden tabs don't check, so a forgotten tab doesn't keep the server awake.
let noticeRev = null; // changes whenever the owner changes a setting
function startNotices() {
  checkNotice();
  setInterval(() => { if (!document.hidden) checkNotice(); }, 15_000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) checkNotice(); });
}
async function checkNotice() {
  try {
    const n = await Vault.json("notice");
    if (n.maintenance) {
      Cloud.leaving = true;
      return location.reload();
    }
    const a = n.announcement;
    let closed = "";
    try { closed = localStorage.getItem("lookout-ann") || ""; } catch {}
    const box = $("banner");
    if (a && a.id !== closed) {
      box.querySelector("p").textContent = a.text;
      box.dataset.id = a.id;
      box.hidden = false;
    } else box.hidden = true;
    if (n.rev !== noticeRev) { // only fetch the blocked-sites list again after a change
      noticeRev = n.rev;
      const me = await Vault.json("me");
      if (Cloud.me) {
        Cloud.me.blocked = me.blocked || [];
        Cloud.me.admin = !!me.admin;
        Cloud.me.feedback = !!me.feedback;
        Cloud.me.chat = !!me.chat;
        Cloud.me.ai = !!me.ai;
        Cloud.me.priority = me.priority || null;
        Cloud.me.site = me.site;
        Cloud.me.watched = !!me.watched;
        Cloud.me.data = me.data || null;
        Cloud.me.share = me.share || "";
        Cloud.me.shareSignup = me.shareSignup || "open";
        drawDataNote();
        drawEdition();
        drawFeedbackBox();
        drawChatButton();
        drawShareButton();
        drawPriority();
        if (Cloud.me.priority) priorityOffer(); // shows once per site, then lives in the corner and in Settings
      }
    }
  } catch {}
}
// The chat tells us right away when the owner gives priority access.
window.lookoutPriorityNow = () => { noticeRev = null; checkNotice(); };
$("banner").querySelector("button").onclick = () => {
  try { localStorage.setItem("lookout-ann", $("banner").dataset.id); } catch {}
  $("banner").hidden = true;
};

// ---------- loading pages ----------
function makeFrame(tab) {
  const el = document.createElement("iframe");
  el.title = "Web page";
  el.allow = "fullscreen; autoplay; clipboard-write; encrypted-media; picture-in-picture; gamepad";
  el.addEventListener("load", () => {
    tab.loading = false;
    if (brokenFrame(el) && Date.now() - healedAt > 10_000) heal("page", { force: true });
    watch(tab); shade(tab); draw();
  });
  $("stage").append(el);
  const frame = (tab.frame = controller.createFrame(el));
  const { Tap, ScramjetHeaders } = $scramjet;

  Tap.tap(frame.hooks.init.post, ({ window: win, client, isTopLevel }) => {
    const inside = (href) => { try { return new URL(href, client.url).href; } catch { return null; } };
    let clickedAt = 0; // a real click or key press inside this page
    // Links and pop-ups that ask for a new window open as a tab here,
    // except sign-in windows, which open as real pop-ups so they can report back.
    const realOpen = win.open;
    win.open = (href, target, features) => {
      const url = href ? inside(String(href)) : null;
      if (!url || !/^https?:/.test(url)) return null;
      if (set.blockPopups && Date.now() - clickedAt > 2000) {
        toast("Blocked a pop-up");
        return null;
      }
      if (set.realPopups && (isSignIn(url) || (features && /width|height|popup/i.test(String(features))))) {
        return realOpen.call(win, href, target, features);
      }
      newTab(url, { after: tab, behind: set.linksBehind });
      return null;
    };
    win.document.addEventListener("click", (e) => {
      if (e.defaultPrevented || e.button) return;
      const a = e.composedPath().find((n) => n.tagName === "A" && n.hasAttribute?.("href"));
      const target = (a?.getAttribute("target") || "").toLowerCase();
      if (!a || (target !== "_blank" && !e.ctrlKey && !e.metaKey)) return;
      const url = inside(a.getAttribute("href"));
      if (!url || !/^https?:/.test(url)) return;
      e.preventDefault();
      newTab(url, { after: tab, behind: set.linksBehind || e.ctrlKey || e.metaKey });
    });
    win.document.addEventListener("pointerup", () => { clickedAt = Date.now(); }, true);
    win.document.addEventListener("keydown", () => { clickedAt = Date.now(); }, true);
    win.document.addEventListener("pointerdown", () => {
      hideMenus();
      if (split && current !== tab) { current = tab; draw(true); }
    }, true);
    win.addEventListener("keydown", onKey, true);
    if (isTopLevel) shade(tab);
  });

  Tap.tap(frame.hooks.fetch.intercept, ({ parsed }, props) => {
    const host = parsed.url.hostname;
    if (!isBlockedHost(host)) return;
    const page = parsed.destination === "document" || parsed.destination === "iframe";
    props.response = {
      body: page ? blockedPage(host) : "", status: 403, statusText: "Blocked",
      headers: ScramjetHeaders.fromRawHeaders([["Content-Type", page ? "text/html; charset=utf-8" : "text/plain"]]),
    };
  });
  Tap.tap(frame.hooks.fetch.intercept, ({ parsed }, props) => {
    if (props.response) return;
    if (!set.blockAds || parsed.destination === "iframe" || parsed.destination === "document" || !isAd(parsed.url.hostname)) return;
    blocked++;
    const headers = ScramjetHeaders.fromRawHeaders([["Content-Type", parsed.destination === "script" ? "text/javascript" : "text/plain"], ["Access-Control-Allow-Origin", "*"]]);
    props.response = { body: "", headers, status: 200, statusText: "OK" };
  });

  // A plain page in place of a raw error when a site cannot be reached.
  Tap.tap(frame.hooks.error.request, ({ rawrequest, error }, props) => {
    if (rawrequest.destination !== "iframe" && rawrequest.destination !== "document") return;
    console.warn("Page failed to load:", error);
    const c = THEMES[set.theme] || THEMES.galaxy;
    props.suppressError = true;
    props.setResponse = {
      status: 502, statusText: "Could not open page", headers: [["Content-Type", "text/html; charset=utf-8"]],
      body: `<!doctype html><meta charset="utf-8"><title>Page did not open</title>
<style>body{font:18px/1.55 system-ui,sans-serif;color:${c.ink};background:linear-gradient(160deg,${c.colors.mid},${c.colors.deep}) fixed;display:grid;place-content:center;min-height:90vh;margin:0;padding:24px}h1{margin:0 0 10px;font-size:32px}p{margin:0;max-width:46ch;color:${c.soft}}</style>
<div><h1>This page did not open</h1><p>Check the address for typos, then press Reload. If it keeps happening, the site may be down or may block visitors who come through a proxy.</p></div>`,
    };
  });
}
// ---------- apps: YouTube opens like an app instead of a website ----------
const APPS = { youtube: { name: "YouTube", url: "https://www.youtube.com/", hosts: /(^|\.)(youtube\.com|youtu\.be)$/i } };
// Which app a tab is showing: Lookout's YouTube app, or any YouTube page opened through the proxy.
const appOf = (tab) => !tab?.url ? null : tab.url === "lookout://youtube" ? "youtube"
  : (!INTERNAL[tab.url] && Object.keys(APPS).find((k) => APPS[k].hosts.test(hostOf(tab.url)))) || null;
// The YouTube button, Alt+Y and lookout://youtube open Lookout's own YouTube app (search, plus
// YouTube's official player). youtube.com typed in the address bar still goes through the proxy.
const openYouTube = () => openInternal("lookout://youtube");
$("appchip").onclick = () => { document.body.classList.add("showaddr"); $("address").focus(); $("address").select(); };
$("address").addEventListener("blur", () => document.body.classList.remove("showaddr"));
// Lookout's own pages, like the chat, open in a tab without going through the engine.
const INTERNAL = {
  "lookout://chat": { path: "/chat", title: "Chat", icon: "chat" }, "lookout://admin": { path: "/admin", title: "Admin", icon: "shield" },
  "lookout://youtube": { path: "/youtube", title: "YouTube", allow: "autoplay; fullscreen; encrypted-media; picture-in-picture; clipboard-write" },
  "lookout://ai": { path: "/ai", title: "AI", icon: "spark", allow: "microphone; clipboard-write" },
};
// ---------- the AI ----------
// "Ask AI about this page" copies the text of the page you're on (or what you've selected) and
// hands it to the AI tab, which attaches it to your next question. Nothing is sent until you ask.
const openAI = () => (Cloud.me?.ai ? openInternal("lookout://ai") : toast("The AI isn't set up on this Lookout yet."));
let aiAttach = null, aiAsk = "";
window.lookoutTakeAttach = () => { const a = aiAttach; aiAttach = null; return a; };
window.lookoutTakeAsk = () => { const q = aiAsk; aiAsk = ""; return q; };
// Opens the AI, and asks it a question if one is given (the start page's Ask AI button).
function askAI(text) {
  if (!Cloud.me?.ai) return toast("The AI isn't set up on this Lookout yet.");
  aiAsk = String(text || "").slice(0, 8000);
  const open = tabs.find((t) => t.url === "lookout://ai");
  openAI();
  if (open && aiAsk) try { open.frame?.element.contentWindow?.lookoutTakeAttach?.(); } catch {}
}
function pageForAI(tab) {
  if (!tab || !tab.url || INTERNAL[tab.url] || !tab.frame?.element) return null;
  let doc;
  try { doc = tab.frame.element.contentDocument; } catch {}
  if (!doc?.body) return null;
  let picked = "";
  try { picked = String(doc.getSelection?.() || "").trim(); } catch {}
  const text = (picked || doc.body.innerText || "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  if (!text) return null;
  return { title: (picked ? "Selected text on " : "") + (tab.title || hostOf(tab.url)), url: tab.url, text: text.slice(0, 14000) };
}
function askAboutPage() {
  if (!Cloud.me?.ai) return toast("The AI isn't set up on this Lookout yet.");
  const page = pageForAI(current);
  if (!page) { if (current?.url && !INTERNAL[current.url]) toast("This page has no text the AI can read yet."); return openAI(); }
  aiAttach = page;
  const open = tabs.find((t) => t.url === "lookout://ai");
  openAI();
  if (open) try { open.frame?.element.contentWindow?.lookoutTakeAttach?.(); } catch {}
}
function makeInternal(tab, url) {
  const el = document.createElement("iframe");
  el.title = INTERNAL[url].title;
  el.className = "internal";
  el.allow = INTERNAL[url].allow || "clipboard-write";
  el.allowFullscreen = true;
  el.addEventListener("load", () => {
    tab.loading = false;
    try { el.contentWindow.addEventListener("keydown", onKey, true); } catch {}
    draw();
  });
  $("stage").append(el);
  el.src = INTERNAL[url].path;
  tab.frame = { element: el, internal: url };
}
window.lookoutChatTitle = (win, title) => {
  const tab = tabs.find((t) => t.frame?.internal && t.frame.element.contentWindow === win);
  if (tab && tab.title !== title) { tab.title = title; draw(); }
};
// Opens one of Lookout's own pages in a tab, reusing the tab if it's already open.
function openInternal(url) {
  const tab = tabs.find((t) => t.url === url);
  if (tab) return select(tab);
  if (current && !current.url) return load(current, url);
  newTab(url);
}
const openChat = () => openInternal("lookout://chat");
const openAdmin = () => { $("settings").close?.(); openInternal("lookout://admin"); };
function load(tab, url, step) {
  if (INTERNAL[url] || tab.frame?.internal) {
    if (tab.frame && tab.frame.internal !== url) dropFrame(tab);
    if (INTERNAL[url]) {
      if (step === undefined) {
        if (tab.trail[tab.at] !== url) { tab.trail = tab.trail.slice(0, tab.at + 1).concat(url); tab.at++; }
      } else tab.at = step;
      if (!tab.frame) makeInternal(tab, url);
      else if (tab.url === url) { tab.loading = true; tab.frame.element.contentWindow?.location.reload(); }
      tab.url = url;
      tab.title = INTERNAL[url].title;
      draw(tab === current);
      return;
    }
  }
  if (!controller) return;
  if (!tab.frame) makeFrame(tab);
  if (step === undefined) {
    if (tab.trail[tab.at] !== url) {
      tab.trail = tab.trail.slice(0, tab.at + 1).concat(url);
      tab.at++;
    }
  } else tab.at = step;
  tab.expect = true; // the next address we see is this load, maybe redirected
  if (tab.url !== url || !tab.title) tab.title = hostOf(url);
  tab.url = url;
  tab.loading = true;
  tab.seen = null;
  tab.from = tab.frame.element.contentWindow?.document;
  tab.frame.go(url);
  draw(tab === current);
}
function visit(text, tab = current) {
  const inner = String(text).trim().toLowerCase();
  if (INTERNAL[inner]) {
    // Lookout's own pages open once: typing one that's already open switches to it.
    const open = tabs.find((t) => t.url === inner && t !== tab);
    if (open) { select(open); if (!tab.url) closeTab(tab); return; }
    return load(tab, inner);
  }
  const url = toUrl(text);
  if (!url) return;
  if (!controller) return toast(failed || "Still starting. Try again in a moment.");
  load(tab, url);
}

// Keeps the address bar, title, history and back/forward in step with the page.
function watch(tab) {
  if (!tab.frame || !tab.url || tab.frame.internal) return;
  let url, doc;
  try {
    const win = tab.frame.element.contentWindow;
    doc = win.document;
    if (tab.from && doc === tab.from) return; // the new page has not arrived yet
    url = decode(tab, win.location.href);
  } catch { return; }
  if (!url) return;
  tab.from = null;
  if (url !== tab.url) {
    tab.url = url;
    if (tab.expect) tab.trail[tab.at] = url;
    else {
      tab.trail = tab.trail.slice(0, tab.at + 1).concat(url);
      tab.at++;
    }
  }
  tab.expect = false;
  tab.title = doc.title || hostOf(url);
  if (doc.readyState === "loading") tab.loading = true;
  else if (doc.readyState === "complete") tab.loading = false;
  if (doc.readyState === "loading" || tab.title === "Page did not open") return;

  if (tab.seen !== url) {
    tab.seen = url;
    tab.entry = null;
    let link = null;
    try {
      const raw = doc.querySelector('link[rel~="icon"]')?.getAttribute("href");
      if (raw) link = new URL(raw, url).href;
    } catch {}
    findIcon(url, link && /^https?:/.test(link) ? link : undefined);
    if (set.keepHistory) {
      if (profile.history[0]?.u === url) tab.entry = profile.history[0];
      else profile.history.unshift((tab.entry = { u: url, t: tab.title, d: Date.now() }));
      if (profile.history.length > 3000) profile.history.length = 3000;
      Cloud.touch("profile", 6000);
    }
  } else if (tab.entry && tab.entry.t !== tab.title) {
    tab.entry.t = tab.title;
    Cloud.touch("profile", 6000);
  }
  humanCheck(tab, url);
}
// Some sites check that a person is visiting ("Just a moment…", captchas). Everyone on Lookout
// shares one server address, so these show up more often. Lookout explains once per site.
const CHECK_TITLES = /^(just a moment|attention required|checking your browser|verifying you are human|verify you are human|one more step|please verify|are you a robot|security check|human verification|you've been blocked|blocked by network security)/i;
const checkedHosts = new Set();
function humanCheck(tab, url) {
  if (tab !== current || !CHECK_TITLES.test(tab.title || "")) return;
  const host = hostOf(url);
  if (checkedHosts.has(host)) return;
  checkedHosts.add(host);
  toast(`${host} is checking that you're a person. If a check box or puzzle shows up, do it, then give the page a few seconds. Lookout shares one connection with everyone using it, so some sites check more often.`, 9000);
}

// ---------- dark pages and zoom ----------
// Flips light pages to dark, then flips pictures back. Pages that are already dark are left alone.
function shade(tab) {
  const el = tab.frame?.element;
  let doc;
  try { doc = el.contentDocument; } catch {}
  if (!doc?.documentElement) return;
  let on = set.dark;
  if (on && doc.body && doc.readyState !== "loading") {
    for (const node of [doc.body, doc.documentElement]) {
      const c = doc.defaultView.getComputedStyle(node).backgroundColor.match(/[\d.]+/g)?.map(Number);
      if (!c || c[3] === 0) continue;
      on = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11 > 90;
      break;
    }
  }
  let style = doc.getElementById("lookout-shade");
  if (on && !style) {
    style = doc.createElement("style");
    style.id = "lookout-shade";
    style.textContent = "img,video,canvas,picture,iframe,embed,[style*='background-image']{filter:invert(1) hue-rotate(180deg)!important}picture img{filter:none!important}";
    doc.documentElement.append(style);
  } else if (!on) style?.remove();
  el.classList.toggle("shaded", on);
}
const zoomOf = (tab) => (set.siteZoom && profile.zooms[hostOf(tab.url)]) || set.zoom;
function zoomBy(step) {
  if (!current.url) return;
  const steps = [30, 50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300];
  const now = zoomOf(current);
  const next = step === 0 ? set.zoom : step > 0 ? steps.find((z) => z > now) : steps.findLast((z) => z < now);
  if (!next) return;
  if (!set.siteZoom) set.zoom = step === 0 ? 100 : next;
  else if (next === set.zoom) delete profile.zooms[hostOf(current.url)];
  else profile.zooms[hostOf(current.url)] = next;
  Cloud.touch("profile");
  draw();
  toast(`Zoom ${zoomOf(current)}%`);
}

// ---------- split screen ----------
function toggleSplit(partner) {
  if (split) split = null;
  else {
    const b = partner && partner !== current ? partner : tabs.find((t) => t !== current && t.url) || newTab(null, { quiet: true });
    split = { a: current, b, ratio: 0.5 };
    wakeTab(b);
  }
  draw(true);
}
$("divider").onpointerdown = (e) => {
  $("divider").setPointerCapture(e.pointerId);
  document.body.classList.add("dragging");
  const box = $("stage").getBoundingClientRect();
  $("divider").onpointermove = (m) => {
    split.ratio = Math.min(0.85, Math.max(0.15, (m.clientX - box.left) / box.width));
    draw();
  };
  $("divider").onpointerup = $("divider").onpointercancel = () => {
    document.body.classList.remove("dragging");
    $("divider").onpointermove = null;
  };
};

// ---------- drawing ----------
let shown, savedTabs = "";
// Hiding the tabs: the tabs button at the left of the toolbar hides and shows them. While they're
// hidden it shows how many tabs are open.
function drawTabsToggle() {
  const hide = !!set.hideTabs;
  document.body.classList.toggle("notabs", hide);
  const b = $("tabsbtn");
  b.setAttribute("aria-pressed", String(hide));
  b.setAttribute("aria-label", hide ? `Show tabs (${tabs.length} open)` : "Hide tabs");
  b.title = (hide ? "Show tabs" : "Hide tabs") + ` (${keyFor("toggleTabs")})`;
}
function draw(force) {
  if (!current) return;
  if (set.hideTabs) drawTabsToggle();
  const panes = split ? [[split.a, 0, split.ratio], [split.b, split.ratio, 1 - split.ratio]] : [[current, 0, 1]];
  let startPane = null;
  for (const tab of tabs) {
    const on = tab === current;
    tab.el.classList.toggle("on", on);
    tab.el.classList.toggle("beside", !!split && !on && (tab === split.a || tab === split.b));
    tab.el.classList.toggle("pinned", tab.pinned);
    tab.pick.setAttribute("aria-selected", on);
    if (tab.name.textContent !== tab.title) tab.name.textContent = tab.pick.title = tab.title;
    const app = appOf(tab);
    tab.el.classList.toggle("app", !!app);
    const face = tab.loading ? "busy" : INTERNAL[tab.url] ? "internal:" + tab.url : app ? "app:" + app : !tab.url || !(set.tabIcons || tab.pinned) ? "" : hostOf(tab.url) + !!profile.icons[hostOf(tab.url)];
    if (tab.face !== face) {
      tab.face = face;
      tab.mark.className = face === "busy" ? "spinner" : face.startsWith("internal") ? "inner" : face.startsWith("app:") ? "appmark" : "";
      if (face.startsWith("internal")) tab.mark.innerHTML = tab.url === "lookout://youtube" ? YT_MARK : icon(INTERNAL[tab.url].icon);
      else if (face === "app:youtube") tab.mark.innerHTML = YT_MARK;
      else tab.mark.replaceChildren(...(face && face !== "busy" ? [iconEl(tab.url)] : []));
    }
    const pane = panes.find((p) => p[0] === tab);
    if (pane && !tab.url && (!startPane || on)) startPane = pane;
    if (!tab.frame) continue;
    const el = tab.frame.element;
    el.hidden = !pane || !tab.url;
    if (pane) {
      el.style.setProperty("--l", pane[1] * 100 + "%");
      el.style.setProperty("--w", pane[2] * 100 + "%");
      el.style.setProperty("--z", zoomOf(tab) / 100);
      el.classList.toggle("focus", !!split && on);
    }
  }
  $("start").hidden = !startPane;
  if (startPane) Object.assign($("start").style, { left: startPane[1] * 100 + "%", width: startPane[2] * 100 + "%" });
  Sky.sleep(!startPane);
  $("divider").hidden = !split;
  if (split) $("divider").style.left = split.ratio * 100 + "%";

  const button = (name) => document.querySelector(`[data-do="${name}"]`);
  button("back").disabled = current.at < 0;
  button("forward").disabled = current.at >= current.trail.length - 1;
  button("reload").disabled = button("star").disabled = !current.url;
  button("star").classList.toggle("lit", profile.tiles.some((p) => p.url === current.url));
  button("dark").classList.toggle("lit", set.dark);
  button("split").classList.toggle("lit", !!split);
  $("zoomnow").textContent = zoomOf(current) + "%";
  $("progress").hidden = !current.loading;
  // An app tab shows the app's name where the address would be.
  const app = appOf(current);
  document.body.classList.toggle("apptab", !!app);
  if (app) $("appchip").innerHTML = YT_MARK + `<span>${APPS[app].name}</span>`;
  const address = $("address");
  if (force || (shown !== current.url && document.activeElement !== address)) {
    address.value = current.url || "";
    shown = current.url;
  }
  const brand = Cloud.me?.site === "priority" ? "Lookout Priority" : "Lookout";
  document.title = current.url ? `${current.title} - ${brand}` : brand;
}
function rememberTabs() {
  const list = tabs.filter((t) => t.url).map(({ url, title, pinned }) => ({ url, title, pinned }));
  const active = tabs.filter((t) => t.url).indexOf(current);
  const now = JSON.stringify([list.map((t) => t.url + t.pinned), active]);
  if (now === savedTabs) return;
  savedTabs = now;
  profile.tabs = list;
  profile.active = active;
  Cloud.touch("profile", 4000);
}

// ---------- things you can do, from buttons or keys ----------
// Opens a Lookout page inside a disguised about:blank tab, so the address stays hidden.
function openInBlank(path = "/", guardCurrent = false) {
  if (guardCurrent && window.top !== window.self) return toast("Already in a blank tab");
  const win = window.open("about:blank", "_blank");
  if (!win) return toast("Your browser blocked the new tab. Allow pop-ups, then try again.");
  const esc = (t) => String(t).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  let name = "", ic = "";
  try { name = localStorage.getItem("lookout-tab-title") || ""; ic = localStorage.getItem("lookout-tab-icon") || ""; } catch {}
  const head = "<title>" + (name ? esc(name) : "about:blank") + "</title>" + (ic ? '<link rel="icon" href="' + esc(ic) + '">' : "");
  win.document.open();
  const guard = '<scr' + 'ipt>addEventListener("beforeunload",function(e){var k=false;try{k=document.querySelector("iframe").contentWindow.lookoutConfirmClose();}catch(x){k=true;}if(k){e.preventDefault();e.returnValue="Leave?";}})</scr' + 'ipt>';
  win.document.write('<!doctype html><html><head><meta charset="utf-8">' + head + '<style>html,body,iframe{margin:0;height:100%;width:100%;border:0;display:block}</style></head><body><iframe src="' + location.origin + esc(path) + '" allow="fullscreen; autoplay; encrypted-media; picture-in-picture; clipboard-read; clipboard-write"></iframe>' + guard + '</body></html>');
  win.document.close();
  toast("Opened in a blank tab");
}
function openCloak() { openInBlank("/", true); }
// A quick list of every keyboard shortcut. Alt+/ opens it.
function openShortcuts() {
  const box = $("ask");
  const list = document.createElement("dl");
  list.className = "keylist";
  const rows = [...Object.keys(ACTIONS).map((a) => [ACTIONS[a][0], keyFor(a)]), ["Jump to tab 1 to 8", "Alt+1–8"], ["Jump to the last tab", "Alt+9"]];
  for (const [name, key] of rows) {
    if (!key) continue;
    const dt = Object.assign(document.createElement("dt"), { textContent: name });
    const dd = document.createElement("dd");
    for (const part of key.split("+")) dd.append(Object.assign(document.createElement("kbd"), { textContent: part.replace("Arrow", "") }));
    list.append(dt, dd);
  }
  const shut = Object.assign(document.createElement("button"), { type: "button", className: "plain", textContent: "Change shortcuts" });
  shut.onclick = () => { box.close(); openSettings("Keyboard"); };
  const ok = Object.assign(document.createElement("button"), { type: "button", className: "main", textContent: "Done" });
  ok.onclick = () => box.close();
  const row = Object.assign(document.createElement("div"), { className: "row" });
  row.append(shut, ok);
  const head = Object.assign(document.createElement("h2"), { textContent: "Keyboard shortcuts" });
  const note = Object.assign(document.createElement("p"), { className: "hint", textContent: set.keysOn ? "These work anywhere in Lookout, even inside a web page." : "Shortcuts are off. Turn them on in Settings, under Keyboard." });
  box.replaceChildren(head, note, list, row);
  box.onclose = null;
  box.classList.add("keys");
  box.addEventListener("close", () => box.classList.remove("keys"), { once: true });
  box.showModal();
  ok.focus();
}
const actions = {
  newTab: () => newTab(), closeTab: () => closeTab(current),
  reopen: () => { const t = closed.pop(); t ? newTab(t.url, { title: t.title }) : toast("No closed tabs to bring back"); },
  nextTab: () => select(tabs[(tabs.indexOf(current) + 1) % tabs.length]),
  prevTab: () => select(tabs[(tabs.indexOf(current) + tabs.length - 1) % tabs.length]),
  address: () => { window.focus(); $("address").focus(); $("address").select(); },
  back: () => { if (current.at > 0) load(current, current.trail[current.at - 1], current.at - 1); else if (current.url) goStart(current); },
  forward: () => { if (current.at < current.trail.length - 1) load(current, current.trail[current.at + 1], current.at + 1); },
  reload: () => { if (current.url) load(current, current.url, current.at); },
  home: () => (set.homePage && set.startup === "page" ? visit(set.homePage) : goStart(current)),
  split: () => toggleSplit(), zoomIn: () => zoomBy(1), zoomOut: () => zoomBy(-1), zoomReset: () => zoomBy(0),
  dark: () => { set.dark = !set.dark; tabs.forEach(shade); draw(); toast(set.dark ? "Dark pages on" : "Dark pages off"); },
  star: () => {
    const { url, title } = current;
    if (!url) return;
    const had = profile.tiles.some((p) => p.url === url);
    profile.tiles = had ? profile.tiles.filter((p) => p.url !== url) : [...profile.tiles, { id: uid(), url, title }];
    Cloud.touch("profile");
    drawTiles();
    draw();
    toast(had ? "Removed from your start page" : "Added to your start page");
  },
  history: () => openHistory(), settings: () => openSettings(), cloak: () => openCloak(), help: () => openShortcuts(), chat: () => (Cloud.me?.chat ? openChat() : toast("The chat isn't set up on this Lookout.")), youtube: () => openYouTube(), ai: () => openAI(), askPage: () => askAboutPage(),
  reconnect: () => heal("manual", { force: true }),
  toggleTabs: () => { set.hideTabs = !set.hideTabs; drawTabsToggle(); toast(set.hideTabs ? `Tabs hidden. ${keyFor("toggleTabs")} or the tabs button brings them back.` : "Tabs showing"); },
  full: () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()),
};
for (const b of document.querySelectorAll("[data-icon]")) b.innerHTML = icon(b.dataset.icon);
for (const b of document.querySelectorAll("[data-do]")) b.onclick = () => actions[b.dataset.do]();
// Right-click the new-tab button to bring back a recently closed tab.
document.querySelector("#tabbar [data-do=newTab]").oncontextmenu = (e) => {
  e.preventDefault();
  const recent = closed.slice(-8).reverse();
  showMenu(e, recent.length
    ? recent.map((t) => [t.title || hostOf(t.url), () => { closed.splice(closed.lastIndexOf(t), 1); newTab(t.url, { title: t.title }); }])
    : [["No closed tabs yet", () => {}, true]]);
};

function keyName(e) {
  const k = { BracketLeft: "[", BracketRight: "]", Equal: "=", Minus: "-", Comma: ",", Period: ".", Slash: "/", Semicolon: ";", Quote: "'", Backquote: "`", Backslash: "\\", Space: "Space" }[e.code]
    || e.code.replace(/^(Key|Digit|Numpad)(?=.$)/, "").replace("NumpadAdd", "=").replace("NumpadSubtract", "-").replace("NumpadEnter", "Enter");
  if (/^(Control|Alt|Shift|Meta)/.test(k) || !k) return "";
  return [e.ctrlKey && "Ctrl", e.metaKey && "Meta", e.altKey && "Alt", e.shiftKey && "Shift", k].filter(Boolean).join("+");
}
function onKey(e) {
  if (!set.keysOn || e.repeat || document.querySelector("dialog[open]")) return;
  const name = keyName(e);
  if (!name) return;
  const digit = /^Alt\+([1-9])$/.exec(name);
  const action = Object.keys(ACTIONS).find((a) => keyFor(a) === name);
  if (!action && !digit) return;
  e.preventDefault();
  e.stopPropagation();
  if (action) actions[action]();
  else if (tabs.length) select(tabs[Math.min(digit[1] === "9" ? 99 : digit[1] - 1, tabs.length - 1)]);
}
addEventListener("keydown", onKey, true);

// A confirm step so the site isn't closed by accident. Also read by the
// about:blank wrapper when Lookout is running disguised inside it.
window.lookoutConfirmClose = () => !Cloud.leaving && set.confirmClose && !!Cloud.key;
addEventListener("beforeunload", (e) => {
  if (!window.lookoutConfirmClose()) return;
  e.preventDefault();
  e.returnValue = "Leave Lookout?";
});

// ---------- address bar suggestions ----------
function attachSuggest(input, go) {
  const list = $("suggest");
  let at = -1;
  const hide = () => { list.hidden = true; at = -1; };
  input.addEventListener("input", () => {
    const words = input.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!set.suggest || !words.length) return hide();
    const seen = new Set();
    const hits = [...profile.tiles.map((t) => ({ u: t.url, t: t.title })), ...profile.history].filter(({ u, t }) => {
      const hay = (u + " " + t).toLowerCase();
      return !seen.has(u) && words.every((w) => hay.includes(w)) && seen.add(u);
    }).slice(0, 6);
    if (!hits.length) return hide();
    at = -1;
    list.replaceChildren(...hits.map((h) => {
      const li = document.createElement("li");
      li.append(iconEl(h.u), Object.assign(document.createElement("b"), { textContent: h.t || hostOf(h.u) }), Object.assign(document.createElement("span"), { textContent: hostOf(h.u) }));
      li.onpointerdown = (e) => { e.preventDefault(); hide(); input.blur(); go(h.u); };
      li.dataset.url = h.u;
      return li;
    }));
    const box = (input.form || input).getBoundingClientRect();
    Object.assign(list.style, { left: box.left + "px", top: box.bottom + 6 + "px", width: box.width + "px" });
    list.hidden = false;
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape") hide();
    if (list.hidden || !["ArrowDown", "ArrowUp"].includes(e.key)) return;
    e.preventDefault();
    const items = [...list.children];
    at = (at + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
    items.forEach((li, i) => li.classList.toggle("on", i === at));
    input.value = items[at].dataset.url;
  });
  input.addEventListener("blur", hide);
  input.form.addEventListener("submit", (e) => {
    e.preventDefault();
    hide();
    input.blur();
    go(input.value);
    if (input !== $("address")) input.value = "";
  });
}
attachSuggest($("address"), (text) => visit(text));
attachSuggest($("startaddress"), (text) => visit(text));
$("address").onfocus = () => $("address").select();

addEventListener("blur", () => setTimeout(() => {
  const tab = tabs.find((t) => t.frame && t.frame.element === document.activeElement);
  if (tab) hideMenus();
}));

// ---------- applying your settings ----------
function applySettings() {
  const theme = THEMES[set.theme] || THEMES.galaxy;
  const accent = /^#[0-9a-f]{6}$/i.test(set.accent) ? set.accent : theme.accent;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(accent.slice(i, i + 2), 16));
  const root = document.documentElement.style;
  const vars = {
    "--accent": accent, "--accent2": theme.colors.tip, "--on-accent": r * 0.3 + g * 0.59 + b * 0.11 > 120 ? "#120a22" : "#ffffff", "--glass": theme.glass, "--ink": theme.ink, "--soft": theme.soft, "--deep": theme.colors.deep,
    "--alpha": (0.9 - set.clear * 0.0078).toFixed(3), "--blur": set.blur + "px", "--r": set.corners + "px", "--dim": set.pictureDim / 100,
  };
  for (const [k, v] of Object.entries(vars)) root.setProperty(k, v);
  root.fontSize = (16 * set.size) / 100 + "px";
  document.querySelector("[name=theme-color]").content = theme.colors.deep;
  document.body.classList.toggle("side", set.tabSide === "left");
  drawTabsToggle();
  document.body.classList.toggle("compact", set.compact);
  const usePicture = set.background === "picture" && !!picture;
  $("wall").hidden = !usePicture;
  $("wall").style.backgroundImage = usePicture ? `url("${picture}")` : "";
  Sky.set({
    mode: usePicture ? "picture" : set.background === "picture" ? "live" : set.background,
    stars: set.stars, glow: set.glow, speed: set.speed, shooting: set.shooting, parallax: set.parallax, colors: theme.colors,
    spot: set.startLayout === "center" ? [0.5, 0.9] : [0.72, 0.38],
  });
  for (const el of document.querySelectorAll("[data-show]")) el.hidden = !set[el.dataset.show];
  for (const el of document.querySelectorAll("[data-do]")) {
    const name = ACTIONS[el.dataset.do]?.[0];
    if (name) el.title = set.keysOn && keyFor(el.dataset.do) ? `${name} (${keyFor(el.dataset.do)})` : name;
  }
  for (const t of tabs) t.face = null;
  drawHome();
  draw();
}

// ---------- starting up ----------
Sky.start($("sky"), { spot: [0.72, 0.38] });
(async () => {
  try {
    await Cloud.open();
  } catch (e) {
    if (e.status === 401) {
      Cloud.leaving = true;
      await Vault.json("logout", {}).catch(() => {});
      return location.reload();
    }
    document.body.classList.remove("loading");
    $("start").hidden = false;
    $("hero").replaceChildren(Object.assign(document.createElement("p"), { id: "notice", textContent: `${e.message} Then reload this page.` }));
    $("cards").hidden = true;
    return;
  }
  trimHistory();
  const old = profile.tabs || [];
  applySettings();
  if (set.startup === "restore" && old.length) {
    for (const t of old) newTab(t.url, { title: t.title, pinned: t.pinned, quiet: true });
    select(tabs[profile.active] || newTab(null, { quiet: true }));
  } else newTab();
  document.body.classList.remove("loading");
  startNotices();
  setInterval(() => { tabs.forEach(watch); draw(); rememberTabs(); }, 300);

  if (!("serviceWorker" in navigator)) throw new Error("This browser blocks a feature the site needs. Use a normal (not private) window, and open the site with https.");
  const reg = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  if (!navigator.serviceWorker.controller) {
    await new Promise((done) => {
      navigator.serviceWorker.addEventListener("controllerchange", done, { once: true });
      setTimeout(done, 3000);
    });
  }
  let transport;
  try { transport = await makeTransport(set.transport); }
  catch (e) { console.warn(e); transport = await makeTransport(set.transport === "libcurl" ? "epoxy" : "libcurl"); }
  const engine = new $scramjetController.Controller({
    serviceworker: navigator.serviceWorker.controller || reg.active,
    transport,
    config: { scramjetPath: V("/scramjet/scramjet.js"), injectPath: V("/controller/controller.inject.js"), wasmPath: V("/scramjet/scramjet.wasm") },
  });
  await engine.wait();
  await Cloud.startSites(engine);
  controller = engine;
  workerBorn = (await askWorker(navigator.serviceWorker.controller || reg.active, 2000)) || "";
  for (const t of split ? [split.a, split.b] : [current]) wakeTab(t);
  if (set.startup === "page" && set.homePage && !current.url) visit(set.homePage);
  loadWeather();
  for (const t of profile.tiles) findIcon(t.url);

})().catch((e) => {
  console.error(e);
  failed = e.message.startsWith("This browser") ? e.message : "The browser could not start. Reload the page to try again.";
  // Inside a launcher file, some browsers don't allow what Lookout needs. The blank-tab launcher always works.
  let foreign = false;
  try { foreign = window.top !== window.self && !window.top.location.href; } catch { foreign = true; }
  if (foreign) failed = "This browser won't run Lookout inside this file. Use the blank-tab launcher instead: it opens Lookout in a blank tab, where it always works.";
  $("notice").textContent = failed;
  if (foreign) $("notice").append(Object.assign(document.createElement("button"), { type: "button", className: "main", textContent: "Use the blank-tab launcher", style: "margin-left:.8rem", onclick: () => location.assign("/go") }));
});
