"use strict";
// Lookout's temporary email. It uses mail.tm's free API straight from this browser (their rules ask
// that it isn't passed through another server, and that mail.tm is credited). Addresses and their
// passwords are kept in this browser only.
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter((k) => k != null && k !== false)); return e; };
let API = "https://api.mail.tm";
try { API = localStorage.getItem("lookout-mail-api") || API; } catch {} // only changed for testing
const STORE = "lookout-mail-v1";

// ---------- the Lookout tab around this page ----------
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
const setTabTitle = (t) => { document.title = t; try { if (embedded) window.parent.lookoutChatTitle?.(window, t); } catch {} };
function openTab(url) { try { if (embedded && window.parent.newTab) return window.parent.newTab(url); } catch {} window.open(url, "_blank", "noopener"); }

// ---------- saved addresses ----------
let saved = { list: [], current: 0 };
try { saved = Object.assign(saved, JSON.parse(localStorage.getItem(STORE) || "{}")); } catch {}
const keep = () => { try { localStorage.setItem(STORE, JSON.stringify(saved)); } catch {} };
const me = () => saved.list[saved.current] || null;

// ---------- talking to mail.tm ----------
async function call(path, { method = "GET", body, token } = {}) {
  let r;
  try {
    r = await fetch(API + path, {
      method, headers: { Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: "Bearer " + token } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch { throw Object.assign(new Error("offline"), { offline: true }); }
  if (r.status === 204) return null;
  const data = await r.json().catch(() => null);
  if (!r.ok) throw Object.assign(new Error(data?.["hydra:description"] || data?.detail || data?.message || `mail.tm said ${r.status}`), { status: r.status });
  return data;
}
const items = (d) => Array.isArray(d) ? d : d?.["hydra:member"] || [];
const words = ["blue", "quick", "sunny", "lucky", "brave", "calm", "swift", "pixel", "maple", "river", "cloud", "ember", "nova", "orbit", "tiger", "lemon"];
const randomName = () => words[Math.floor(Math.random() * words.length)] + words[Math.floor(Math.random() * words.length)] + Math.floor(1000 + Math.random() * 9000);
const randomPass = () => Array.from(crypto.getRandomValues(new Uint8Array(18)), (b) => "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"[b % 56]).join("");
async function login(acc) {
  const t = await call("/token", { method: "POST", body: { address: acc.address, password: acc.password } });
  acc.token = t.token; acc.id = t.id || acc.id;
  keep();
}
async function newAddress() {
  setStatus("Making an address…");
  const domains = items(await call("/domains")).filter((d) => d.isActive !== false && !d.isPrivate);
  if (!domains.length) throw new Error("mail.tm has no addresses free right now. Try again later.");
  const domain = domains[Math.floor(Math.random() * domains.length)].domain;
  for (let i = 0; i < 4; i++) {
    const acc = { address: `${randomName()}@${domain}`, password: randomPass(), made: Date.now() };
    try {
      const made = await call("/accounts", { method: "POST", body: { address: acc.address, password: acc.password } });
      acc.id = made.id;
      await login(acc);
      saved.list.unshift(acc);
      saved.list = saved.list.slice(0, 8);
      saved.current = 0;
      keep();
      return acc;
    } catch (e) { if (e.status !== 422) throw e; } // that name was taken: try another
  }
  throw new Error("Couldn't make an address. Try again in a moment.");
}

// ---------- drawing ----------
let messages = [], openId = null, timer = 0, failing = false;
function setStatus(t) { $("status").textContent = t || ""; }
function drawTop() {
  const acc = me();
  $("address").textContent = acc ? acc.address : "No address yet";
  $("copy").disabled = $("drop").disabled = !acc;
  $("pickwrap").hidden = saved.list.length < 2;
  $("pick").replaceChildren(...saved.list.map((a, i) => new Option(a.address, String(i), false, i === saved.current)));
  setTabTitle(acc ? "Temp mail" : "Temp mail");
}
const when = (iso) => { const d = new Date(iso); return isNaN(d) ? "" : d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : d.toLocaleDateString(); };
// Verification codes: 4 to 8 digits, or short letter-and-number codes, near words like "code".
function findCodes(text) {
  const out = new Set();
  for (const m of String(text).matchAll(/\b(\d{4,8})\b/g)) out.add(m[1]);
  for (const m of String(text).matchAll(/(?:code|pin|otp)[^A-Za-z0-9]{1,20}([A-Z0-9]{5,10})\b/gi)) if (/\d/.test(m[1])) out.add(m[1]);
  return [...out].filter((c) => !/^(19|20)\d\d$/.test(c)).slice(0, 3);
}
function drawList() {
  $("msgs").replaceChildren(...messages.map((m) => {
    const codes = findCodes(`${m.subject} ${m.intro}`);
    const li = el("li", { className: m.seen ? "" : "new" },
      el("button", { type: "button", className: "msg" },
        el("span", { className: "from", textContent: m.from?.name || m.from?.address || "Someone" }),
        el("span", { className: "when", textContent: when(m.createdAt) }),
        el("span", { className: "subj", textContent: m.subject || "(no subject)" }),
        el("span", { className: "intro", textContent: m.intro || "" }),
        codes.length ? el("span", { className: "codechip", textContent: "Code: " + codes[0] }) : null));
    li.firstChild.onclick = () => openMessage(m.id);
    return li;
  }));
  $("empty").hidden = messages.length > 0;
}
async function refresh(quiet) {
  const acc = me();
  if (!acc) return;
  if (!quiet) setStatus("Checking…");
  try {
    if (!acc.token) await login(acc);
    let data;
    try { data = await call("/messages", { token: acc.token }); }
    catch (e) { if (e.status === 401) { await login(acc); data = await call("/messages", { token: acc.token }); } else throw e; }
    const before = new Set(messages.map((m) => m.id));
    messages = items(data);
    drawList();
    const fresh = messages.filter((m) => !before.has(m.id) && !m.seen).length;
    setStatus(fresh && before.size ? `${fresh} new` : "");
    showFail(false);
  } catch (e) {
    if (e.status === 404 || e.status === 401) { setStatus("This address doesn't exist anymore."); return; }
    showFail(true, e);
  }
}
function showFail(on, e) {
  failing = on;
  $("fail").hidden = !on;
  $("list").hidden = on || !!openId;
  if (on) $("failwhy").textContent = e?.offline ? "Lookout couldn't reach mail.tm from this network. Some schools and workplaces block temporary email. You can still open mail.tm in a normal Lookout tab." : e?.message || "Something went wrong.";
}
async function openMessage(id) {
  const acc = me();
  openId = id;
  $("list").hidden = true; $("view").hidden = false;
  $("vsubject").textContent = "Loading…"; $("vfrom").textContent = ""; $("codes").replaceChildren();
  $("vbody").srcdoc = "";
  let m;
  try { m = await call("/messages/" + encodeURIComponent(id), { token: acc.token }); } catch (e) { $("vsubject").textContent = e.message; return; }
  if (openId !== id) return;
  $("vsubject").textContent = m.subject || "(no subject)";
  $("vfrom").textContent = `${m.from?.name ? m.from.name + " · " : ""}${m.from?.address || ""} · ${when(m.createdAt)}`;
  const codes = findCodes(`${m.subject} ${m.text || m.intro || ""}`);
  $("codes").replaceChildren(...codes.map((c) => {
    const b = el("button", { type: "button", className: "code" }, el("span", { textContent: c }), el("small", { textContent: "Copy" }));
    b.onclick = () => navigator.clipboard?.writeText(c).then(() => { b.lastChild.textContent = "Copied"; setTimeout(() => (b.lastChild.textContent = "Copy"), 1500); }, () => {});
    return b;
  }));
  // The email is shown with scripts off. Its links open in a Lookout tab.
  const html = Array.isArray(m.html) ? m.html.join("") : m.html;
  const safeText = (t) => String(t || "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
  $("vbody").srcdoc = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="script-src 'none'; object-src 'none'; form-action 'none'"><base target="_blank"><style>body{font:15px/1.5 system-ui,sans-serif;margin:16px;color:#111;background:#fff;word-wrap:break-word}img{max-width:100%;height:auto}</style>` +
    (html || `<pre style="white-space:pre-wrap;font:inherit">${safeText(m.text || m.intro)}</pre>`);
  $("vbody").onload = () => {
    try {
      const doc = $("vbody").contentDocument;
      doc.addEventListener("click", (e) => {
        const a = e.target.closest?.("a[href]");
        if (!a) return;
        e.preventDefault();
        // Take focus back out of the email first, or the first click after coming back gets lost.
        try { doc.activeElement?.blur(); $("vbody").blur(); $("back").focus({ preventScroll: true }); } catch {}
        if (/^https?:/i.test(a.href)) { const href = a.href; setTimeout(() => openTab(href), 50); }
      });
      $("vbody").style.height = Math.max(300, doc.documentElement.scrollHeight + 20) + "px";
    } catch {}
  };
  const i = messages.findIndex((x) => x.id === id);
  if (i >= 0 && !messages[i].seen) { messages[i].seen = true; drawList(); call("/messages/" + encodeURIComponent(id), { method: "PATCH", token: acc.token, body: { seen: true } }).catch(() => {}); }
}
function closeMessage() { openId = null; $("view").hidden = true; $("list").hidden = failing; }
$("back").onclick = closeMessage;
$("vdel").onclick = async () => {
  const id = openId;
  try { await call("/messages/" + encodeURIComponent(id), { method: "DELETE", token: me().token }); } catch {}
  messages = messages.filter((m) => m.id !== id);
  closeMessage(); drawList();
};

// ---------- buttons ----------
$("copy").onclick = () => navigator.clipboard?.writeText(me().address).then(() => { $("copy").textContent = "Copied"; setTimeout(() => ($("copy").textContent = "Copy"), 1500); }, () => {});
$("fresh").onclick = async () => {
  $("fresh").disabled = true;
  try { await newAddress(); messages = []; closeMessage(); drawTop(); drawList(); setStatus(""); refresh(true); }
  catch (e) { showFail(true, e); }
  $("fresh").disabled = false;
};
$("drop").onclick = async () => {
  const acc = me();
  if (!acc || !confirm(`Delete ${acc.address}? Its emails go too, and you won't be able to get into accounts made with it.`)) return;
  try { if (acc.id) await call("/accounts/" + encodeURIComponent(acc.id), { method: "DELETE", token: acc.token }); } catch {}
  saved.list.splice(saved.current, 1);
  saved.current = 0;
  keep();
  messages = []; closeMessage(); drawTop(); drawList();
  if (!saved.list.length) $("fresh").click(); else refresh();
};
$("pick").onchange = () => { saved.current = Number($("pick").value); keep(); messages = []; closeMessage(); drawTop(); drawList(); refresh(); };
$("refresh").onclick = () => refresh();
$("retry").onclick = () => (me() ? refresh() : $("fresh").click());
$("opensite").onclick = () => openTab("https://mail.tm/");
$("credit").onclick = (e) => { e.preventDefault(); openTab("https://mail.tm/"); };

// New mail is checked every 8 seconds while this tab is showing.
function tick() { clearTimeout(timer); timer = setTimeout(async () => { if (!document.hidden && me() && !failing) await refresh(true); tick(); }, 8000); }
document.addEventListener("visibilitychange", () => { if (!document.hidden && me()) refresh(true); });

drawTop(); drawList();
(async () => {
  if (!me()) { try { await newAddress(); drawTop(); } catch (e) { showFail(true, e); return; } }
  await refresh(true);
  tick();
})();
