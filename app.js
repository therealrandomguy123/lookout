"use strict";
const $ = (id) => document.getElementById(id);
const SEARCH = "https://duckduckgo.com/?q=";
const SAVED_KEY = "lookout-saved";
const CROSS = '<svg viewBox="0 0 20 20"><path d="M5 5l10 10M15 5L5 15"/></svg>';

let controller; // the browser engine, once it is running
let current = null;
const tabs = [];

// ---------- small helpers ----------
function toUrl(text) {
  text = text.trim();
  if (!text) return null;
  if (/^https?:\/\//i.test(text)) {
    try { return new URL(text).href; } catch { return SEARCH + encodeURIComponent(text); }
  }
  const looksLikeSite = /^([a-z0-9-]+\.)+[a-z]{2,}(:\d+)?([/?#]\S*)?$/i.test(text);
  if (looksLikeSite) {
    try { return new URL("https://" + text).href; } catch {}
  }
  return SEARCH + encodeURIComponent(text);
}
const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; } };
const notice = (text) => { $("notice").textContent = text; };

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

// ---------- saved pages ----------
const firstPlaces = [
  { title: "Wikipedia", url: "https://en.wikipedia.org/" },
  { title: "YouTube", url: "https://www.youtube.com/" },
  { title: "Reddit", url: "https://www.reddit.com/" },
  { title: "GitHub", url: "https://github.com/" },
];
let saved = firstPlaces;
try { saved = JSON.parse(localStorage.getItem(SAVED_KEY)) || firstPlaces; } catch {}
function keepSaved() {
  try { localStorage.setItem(SAVED_KEY, JSON.stringify(saved)); } catch {}
  drawPlaces();
  draw();
}
function drawPlaces() {
  $("places").replaceChildren(...saved.map((place) => {
    const li = document.createElement("li");
    const open = Object.assign(document.createElement("button"), { className: "open", textContent: place.title, title: place.url });
    open.onclick = () => visit(place.url);
    const shut = Object.assign(document.createElement("button"), { className: "shut", innerHTML: CROSS, title: "Remove" });
    shut.setAttribute("aria-label", `Remove ${place.title}`);
    shut.onclick = () => { saved = saved.filter((p) => p !== place); keepSaved(); };
    li.append(open, shut);
    return li;
  }));
}

// ---------- tabs ----------
function newTab(url) {
  const tab = { title: "New tab", url: null, trail: [], at: -1, loading: false, frame: null };
  tab.el = document.createElement("div");
  tab.el.className = "tab";
  tab.pick = Object.assign(document.createElement("button"), { className: "pick" });
  tab.pick.setAttribute("role", "tab");
  tab.pick.onclick = () => select(tab);
  const shut = Object.assign(document.createElement("button"), { className: "shut", innerHTML: CROSS, title: "Close tab" });
  shut.setAttribute("aria-label", "Close tab");
  shut.onclick = () => closeTab(tab);
  tab.el.append(tab.pick, shut);
  tab.el.onauxclick = (e) => { if (e.button === 1) closeTab(tab); };
  $("tabs").append(tab.el);
  tabs.push(tab);
  select(tab);
  if (url) load(tab, url);
  return tab;
}
function select(tab) {
  current = tab;
  draw(true);
  tab.el.scrollIntoView({ block: "nearest", inline: "nearest" });
  if (!tab.url) $("startaddress").focus();
}
function closeTab(tab) {
  const i = tabs.indexOf(tab);
  tabs.splice(i, 1);
  tab.el.remove();
  if (tab.frame) {
    tab.frame.element.remove();
    controller.frames = controller.frames.filter((f) => f !== tab.frame);
  }
  if (!tabs.length) newTab();
  else if (current === tab) select(tabs[Math.min(i, tabs.length - 1)]);
}

function makeFrame(tab) {
  const el = document.createElement("iframe");
  el.title = "Web page";
  el.allow = "fullscreen; autoplay; clipboard-write; encrypted-media; picture-in-picture";
  el.addEventListener("load", () => { tab.loading = false; watch(tab); draw(); });
  $("stage").append(el);
  tab.frame = controller.createFrame(el);

  // Links and pop-ups that ask for a new window open as a tab here.
  $scramjet.Tap.tap(tab.frame.hooks.init.post, ({ window: win, client }) => {
    const inside = (href) => { try { return new URL(href, client.url).href; } catch { return null; } };
    win.open = (href) => {
      const url = href ? inside(String(href)) : null;
      if (url && /^https?:/.test(url)) newTab(url);
      return null;
    };
    win.document.addEventListener("click", (e) => {
      if (e.defaultPrevented || e.button) return;
      const a = e.composedPath().find((n) => n.tagName === "A" && n.hasAttribute?.("href"));
      if (!a) return;
      const target = (a.getAttribute("target") || "").toLowerCase();
      if (target !== "_blank" && !e.ctrlKey && !e.metaKey) return;
      const url = inside(a.getAttribute("href"));
      if (!url || !/^https?:/.test(url)) return;
      e.preventDefault();
      newTab(url);
    });
  });

  // A plain page in place of a raw error when a site cannot be reached.
  $scramjet.Tap.tap(tab.frame.hooks.error.request, ({ rawrequest, error }, props) => {
    if (rawrequest.destination !== "iframe" && rawrequest.destination !== "document") return;
    console.warn("Page failed to load:", error);
    props.suppressError = true;
    props.setResponse = {
      status: 502,
      statusText: "Could not open page",
      headers: [["Content-Type", "text/html; charset=utf-8"]],
      body: `<!doctype html><meta charset="utf-8"><title>Page did not open</title>
<style>body{font:18px/1.5 system-ui,sans-serif;color:#0c2b30;background:#dfeceb;display:grid;place-content:center;min-height:90vh;margin:0;padding:24px}h1{margin:0 0 8px;font-size:34px}p{margin:0;max-width:46ch}</style>
<div><h1>This page did not open</h1><p>Check the address for typos, then press Reload. If it keeps happening, the site may be down or may block visitors who come through a proxy.</p></div>`,
    };
  });
}

function load(tab, url, step) {
  if (!controller) return;
  if (!tab.frame) makeFrame(tab);
  if (step === undefined) {
    if (tab.trail[tab.at] !== url) {
      tab.trail = tab.trail.slice(0, tab.at + 1).concat(url);
      tab.at++;
    }
  } else tab.at = step;
  tab.expect = true; // the next address we see is this load, maybe redirected
  tab.url = url;
  tab.title = hostOf(url);
  tab.loading = true;
  tab.from = tab.frame.element.contentWindow?.document;
  tab.frame.go(url);
  draw(true);
}
function visit(text) {
  const url = toUrl(text);
  if (!url) return;
  if (!controller) return notice(failed || "Still starting. Try again in a moment.");
  load(current, url);
}

// Keeps the address bar, title and back/forward in step with the page.
function watch(tab) {
  if (!tab.frame || !tab.url) return;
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
}

let shown;
function draw(force) {
  if (!current) return;
  for (const tab of tabs) {
    const on = tab === current;
    tab.el.classList.toggle("on", on);
    tab.pick.setAttribute("aria-selected", on);
    if (tab.pick.textContent !== tab.title) tab.pick.textContent = tab.pick.title = tab.title;
    if (tab.frame) tab.frame.element.hidden = !on || !tab.url;
  }
  $("start").hidden = !!current.url;
  $("back").disabled = current.at < 0;
  $("forward").disabled = current.at >= current.trail.length - 1;
  $("reload").disabled = $("star").disabled = !current.url;
  $("star").setAttribute("aria-pressed", saved.some((p) => p.url === current.url));
  $("progress").hidden = !current.loading;
  const address = $("address");
  if (force || (shown !== current.url && document.activeElement !== address)) {
    address.value = current.url || "";
    shown = current.url;
  }
  document.title = current.url ? `${current.title} - Lookout` : "Lookout";
}
setInterval(() => { tabs.forEach(watch); draw(); }, 300);

// ---------- controls ----------
$("newtab").onclick = () => newTab();
$("back").onclick = () => {
  if (current.at > 0) return load(current, current.trail[current.at - 1], current.at - 1);
  current.frame.element.remove(); // first page: go back to the start page
  controller.frames = controller.frames.filter((f) => f !== current.frame);
  Object.assign(current, { frame: null, url: null, at: -1, title: "New tab", loading: false });
  select(current);
};
$("forward").onclick = () => load(current, current.trail[current.at + 1], current.at + 1);
$("reload").onclick = () => load(current, current.url, current.at);
$("go").onsubmit = (e) => { e.preventDefault(); $("address").blur(); visit($("address").value); };
$("address").onfocus = () => $("address").select();
$("startgo").onsubmit = (e) => { e.preventDefault(); visit($("startaddress").value); $("startaddress").value = ""; };
$("star").onclick = () => {
  const { url, title } = current;
  saved = saved.some((p) => p.url === url) ? saved.filter((p) => p.url !== url) : [...saved, { url, title }];
  keepSaved();
};
$("full").onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen());
addEventListener("blur", () => { $("menu").open = false; });
addEventListener("pointerdown", (e) => { if (!$("menu").contains(e.target)) $("menu").open = false; });
$("clear").onclick = async () => {
  if (!confirm("Clear cookies and site data, and close every tab? Your saved pages stay.")) return;
  for (const tab of tabs) tab.frame?.element.remove();
  const keep = JSON.stringify(saved);
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem(SAVED_KEY, keep);
  controller?.cookieJar.clear();
  await controller?.persistCookies();
  for (const { name } of (await indexedDB.databases?.()) || []) {
    if (name !== "__scramjet_controller") indexedDB.deleteDatabase(name);
  }
  for (const name of await caches.keys()) await caches.delete(name);
  location.reload();
};

// ---------- start page ----------
const hour = new Date().getHours();
document.documentElement.dataset.hour = hour < 5 || hour >= 20 ? "night" : hour < 8 ? "dawn" : hour >= 17 ? "dusk" : "day";
$("bolts").innerHTML = Array.from({ length: 8 }, (_, i) => {
  const a = (i + 0.5) * (Math.PI / 4);
  return `<circle cx="${300 + 268 * Math.cos(a)}" cy="${300 + 268 * Math.sin(a)}" r="9"/>`;
}).join("");
drawPlaces();
newTab();

// ---------- start the engine ----------
let failed = "";
(async () => {
  if (!("serviceWorker" in navigator)) {
    throw new Error("This browser blocks a feature the site needs. Use a normal (not private) window, and open the site with https.");
  }
  const reg = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  if (!navigator.serviceWorker.controller) {
    await new Promise((done) => {
      navigator.serviceWorker.addEventListener("controllerchange", done, { once: true });
      setTimeout(done, 3000);
    });
  }
  const tunnel = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/wisp/`;
  const engine = new $scramjetController.Controller({
    serviceworker: navigator.serviceWorker.controller || reg.active,
    transport: new LibcurlTransport.LibcurlClient({ wisp: tunnel }),
  });
  await engine.wait();
  controller = engine;
})().catch((e) => {
  console.error(e);
  failed = e.message.startsWith("This browser") ? e.message : "The browser could not start. Reload the page to try again.";
  notice(failed);
});
