"use strict";
// Lookout's AI. The server sends each message to a free AI service and streams the answer back.
// Chats are kept only in this browser.
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter((k) => k != null && k !== false)); return e; };
const svg = (d, view = "0 0 20 20") => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); s.setAttribute("viewBox", view); s.setAttribute("aria-hidden", "true"); s.innerHTML = d; return s; };
const SPARK = '<path d="M12 2.5l1.9 5.6 5.6 1.9-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.9z"/><path d="M18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>';
const PAGE = '<path d="M5 2.5h7l3 3v12H5z"/><path d="M12 2.5v3h3M7.5 9.5h5M7.5 12.5h5"/>';
const X = '<path d="M5 5l10 10M15 5L5 15"/>';
const STORE = "lookout-ai-chats-v1";

// ---------- theme and tab title, like Lookout's other built-in pages ----------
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
function openLink(url) { try { if (embedded && window.parent.newTab) return window.parent.newTab(url); } catch {} window.open(url, "_blank", "noopener"); }

// ---------- saved chats (this browser only) ----------
let chats = [];
try { chats = JSON.parse(localStorage.getItem(STORE) || "[]").filter((c) => c && Array.isArray(c.msgs)); } catch {}
function save() {
  const keep = chats.slice(0, 60);
  for (let tries = 0; tries < 6; tries++) {
    try { localStorage.setItem(STORE, JSON.stringify(keep)); return; } catch {
      // Out of room: drop the pictures from the oldest chats that still have some, then try again.
      const old = [...keep].reverse().find((c) => c.msgs.some((m) => m.images?.length));
      if (!old) { keep.pop(); continue; }
      for (const m of old.msgs) if (m.images) { m.images = undefined; m.hadPics = true; }
    }
  }
}
let chat = null; // the open chat
const newId = () => Math.random().toString(36).slice(2, 10);
const settings = (() => { try { return JSON.parse(localStorage.getItem("lookout-ai-settings") || "{}"); } catch { return {}; } })();
const saveSettings = () => { try { localStorage.setItem("lookout-ai-settings", JSON.stringify(settings)); } catch {} };

// ---------- math, drawn with KaTeX when it's needed ----------
let katexLoad = null;
function typeset(root) {
  const spots = root.querySelectorAll(".tex:not(.done)");
  if (!spots.length) return;
  if (!window.katex) {
    if (!katexLoad) {
      katexLoad = new Promise((ok) => {
        document.head.append(el("link", { rel: "stylesheet", href: "/katex/katex.min.css" }));
        const s = el("script", { src: "/katex/katex.min.js" });
        s.onload = ok; s.onerror = ok;
        document.head.append(s);
      });
    }
    katexLoad.then(() => typeset(document.body));
    return;
  }
  for (const s of spots) {
    try { window.katex.render(s.dataset.tex, s, { displayMode: s.dataset.display === "1", throwOnError: false, output: "htmlAndMathml" }); } catch { s.textContent = s.dataset.tex; }
    s.classList.add("done");
  }
}

// ---------- a small, safe Markdown renderer ----------
const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const texSpan = (tex, display) => `<span class="tex${display ? " display" : ""}" data-display="${display ? 1 : 0}" data-tex="${esc(tex)}">${esc(tex)}</span>`;
function inline(raw) {
  const keep = [];
  const hold = (html) => { keep.push(html); return `\u0000${keep.length - 1}\u0000`; };
  let s = raw
    .replace(/`([^`\n]+)`/g, (_, c) => hold(`<code>${esc(c)}</code>`))
    .replace(/\\\((.+?)\\\)/g, (_, t) => hold(texSpan(t, false)))
    .replace(/\$\$([^$\n]+?)\$\$/g, (_, t) => hold(texSpan(t, true)))
    .replace(/(^|[^\\$\w])\$(?![\s$])([^$\n]*?[^\s\\$])\$(?![\d\w$])/g, (m, a, t) => /^\d+([.,]\d+)?$/.test(t) ? m : a + hold(texSpan(t, false)));
  s = esc(s);
  s = s.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, t, u) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${t}</a>`)
    .replace(/(^|[\s(])(https?:\/\/[^\s<)]+[^\s<).,!?:;])/g, (_, a, u) => `${a}<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`)
    .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>").replace(/__([^_\n]+)__/g, "<strong>$1</strong>")
    .replace(/(^|[^*\w])\*([^*\n]+)\*(?!\w)/g, "$1<em>$2</em>").replace(/(^|[^_\w])_([^_\n]+)_(?!\w)/g, "$1<em>$2</em>")
    .replace(/~~([^~\n]+)~~/g, "<del>$1</del>");
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => keep[i]);
}
// Colours for code: strings, comments, numbers and common keywords, for most languages.
const KEYWORDS = new Set("if else for while do return function const let var class def import from export new try catch finally throw switch case break continue in of is not and or True False None true false null undefined this self async await yield public private static void int float double bool boolean string char struct enum interface extends implements package using namespace print elif lambda with as pass fn match mut impl pub use go func defer type select from where".split(" "));
function highlight(code) {
  const re = /(\/\/[^\n]*|#[^\n]*|\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_][\w]*)/g;
  let out = "", last = 0, m;
  while ((m = re.exec(code))) {
    out += esc(code.slice(last, m.index));
    const [t] = m;
    out += m[1] ? `<span class="c">${esc(t)}</span>` : m[2] ? `<span class="s">${esc(t)}</span>` : m[3] ? `<span class="n">${esc(t)}</span>` : KEYWORDS.has(t) ? `<span class="k">${esc(t)}</span>` : esc(t);
    last = re.lastIndex;
  }
  return out + esc(code.slice(last));
}
function codeBlock(text, lang) {
  const copy = el("button", { type: "button", textContent: "Copy" });
  copy.onclick = () => navigator.clipboard?.writeText(text).then(() => { copy.textContent = "Copied"; setTimeout(() => (copy.textContent = "Copy"), 1500); }, () => {});
  const code = el("code");
  code.innerHTML = /^(html|xml|text|txt|plain)$/i.test(lang) ? esc(text) : highlight(text);
  return el("div", { className: "code" }, el("div", { className: "bar" }, el("span", { textContent: lang || "code" }), copy), el("pre", {}, code));
}
function render(md) {
  const out = document.createDocumentFragment();
  const lines = md.replace(/\r/g, "").split("\n");
  let i = 0;
  const isList = (l) => /^\s*([-*+]|\d+[.)])\s+/.test(l);
  while (i < lines.length) {
    const line = lines[i];
    const fence = /^\s*```\s*([\w+#.-]*)/.exec(line);
    if (fence) {
      const body = [];
      i++;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) body.push(lines[i++]);
      i++;
      out.append(codeBlock(body.join("\n"), fence[1]));
      continue;
    }
    // math on its own lines: $$ ... $$ or \[ ... \]
    const open = /^\s*(\$\$|\\\[)(.*)$/.exec(line);
    if (open) {
      const close = open[1] === "$$" ? "$$" : "\\]";
      let rest = open[2], body = [];
      const endHere = rest.indexOf(close);
      if (endHere >= 0) { body.push(rest.slice(0, endHere)); i++; }
      else {
        body.push(rest); i++;
        while (i < lines.length && !lines[i].includes(close)) body.push(lines[i++]);
        if (i < lines.length) { body.push(lines[i].slice(0, lines[i].indexOf(close))); i++; }
      }
      const p = document.createElement("div");
      p.className = "mathblock";
      p.innerHTML = texSpan(body.join("\n").trim(), true);
      out.append(p);
      continue;
    }
    if (!line.trim()) { i++; continue; }
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    if (h) { out.append(Object.assign(document.createElement("h" + h[1].length), { innerHTML: inline(h[2]) })); i++; continue; }
    if (/^\s*([-*_])\s*\1\s*\1[\s\-*_]*$/.test(line)) { out.append(document.createElement("hr")); i++; continue; }
    if (/^\s*>/.test(line)) {
      const q = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) q.push(lines[i++].replace(/^\s*>\s?/, ""));
      out.append(Object.assign(document.createElement("blockquote"), { innerHTML: q.map(inline).join("<br>") }));
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line) && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1] || "")) {
      const cells = (l) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
      const head = cells(line);
      i += 2;
      const rows = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(cells(lines[i++]));
      out.append(Object.assign(document.createElement("table"), {
        innerHTML: `<thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`).join("")}</tbody>`,
      }));
      continue;
    }
    if (isList(line)) {
      const ordered = /^\s*\d+[.)]/.test(line);
      const list = document.createElement(ordered ? "ol" : "ul");
      const start = /^\s*(\d+)[.)]/.exec(line);
      if (ordered && start && start[1] !== "1") list.start = Number(start[1]);
      while (i < lines.length && (isList(lines[i]) || (/^\s{2,}\S/.test(lines[i]) && list.lastChild))) {
        if (isList(lines[i])) list.append(Object.assign(document.createElement("li"), { innerHTML: inline(lines[i].replace(/^\s*([-*+]|\d+[.)])\s+/, "")) }));
        else list.lastChild.innerHTML += "<br>" + inline(lines[i].trim());
        i++;
      }
      out.append(list);
      continue;
    }
    const para = [];
    while (i < lines.length && lines[i].trim() && !/^\s*```/.test(lines[i]) && !/^#{1,4}\s/.test(lines[i]) && !isList(lines[i]) && !/^\s*>/.test(lines[i]) && !/^\s*(\$\$|\\\[)/.test(lines[i])) para.push(lines[i++]);
    out.append(Object.assign(document.createElement("p"), { innerHTML: para.map(inline).join("<br>") }));
  }
  return out;
}
// Links in answers open in a new Lookout tab.
document.addEventListener("click", (e) => {
  const a = e.target.closest?.(".md a[href^='http'], .sources a");
  if (!a) return;
  e.preventDefault();
  openLink(a.href);
});

// ---------- reading answers out loud ----------
let speaking = null;
function speak(m, btn) {
  if (!("speechSynthesis" in window)) return;
  speechSynthesis.cancel();
  if (speaking === m) { speaking = null; btn.textContent = "Read aloud"; return; }
  const text = m.content.replace(/```[\s\S]*?```/g, " (code) ").replace(/\$\$[\s\S]*?\$\$/g, " (math) ").replace(/[#*_`>|]/g, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
  const u = new SpeechSynthesisUtterance(text);
  u.onend = u.onerror = () => { if (speaking === m) { speaking = null; btn.textContent = "Read aloud"; } };
  speaking = m; btn.textContent = "Stop reading";
  speechSynthesis.speak(u);
}

// ---------- drawing ----------
const log = $("log");
function pageChip(page, removable) {
  const chip = el("div", { className: "pagechip", title: page.url || "" }, svg(PAGE), el("span", { textContent: "About: " + (page.title || page.url || "this page") }));
  if (removable) {
    const x = el("button", { type: "button", ariaLabel: "Don't attach this page" }, svg(X));
    x.onclick = () => { attach = null; drawAttach(); };
    chip.append(x);
  }
  return chip;
}
function picChips(images, removable) {
  return el("div", { className: "pics" }, ...images.map((src, i) => {
    const wrap = el("div", { className: "pic" }, el("img", { src, alt: "Picture you added" }));
    if (removable) {
      const x = el("button", { type: "button", ariaLabel: "Remove this picture" }, svg(X));
      x.onclick = () => { pending.splice(i, 1); drawAttach(); };
      wrap.append(x);
    }
    return wrap;
  }));
}
function turnEl(m, idx) {
  if (m.role === "user") {
    const bubble = el("div", { className: "bubble", textContent: m.content });
    const edit = el("button", { type: "button", className: "edit", textContent: "Edit", title: "Change this message and ask again" });
    edit.onclick = () => editTurn(idx, bubble);
    return el("div", { className: "turn user" }, el("div", { className: "stack" }, m.page ? pageChip(m.page) : null, m.images?.length ? picChips(m.images) : null,
      m.hadPics ? el("p", { className: "note", textContent: "(picture removed to save space)" }) : null, bubble, busy ? null : edit));
  }
  const body = el("div", { className: "md" });
  body.append(render(m.content || ""));
  const copy = el("button", { type: "button", textContent: "Copy" });
  copy.onclick = () => navigator.clipboard?.writeText(m.content).then(() => { copy.textContent = "Copied"; setTimeout(() => (copy.textContent = "Copy"), 1500); }, () => {});
  const tools = el("div", { className: "tools" }, copy);
  if ("speechSynthesis" in window) { const r = el("button", { type: "button", textContent: speaking === m ? "Stop reading" : "Read aloud" }); r.onclick = () => speak(m, r); tools.append(r); }
  if (idx === chat.msgs.length - 1) {
    const again = el("button", { type: "button", textContent: "Try again" });
    again.onclick = () => { if (busy) return; chat.msgs.pop(); ask(); };
    tools.append(again);
  }
  const sources = m.sources?.length ? el("div", { className: "sources" }, el("span", { textContent: "Sources:" }), ...m.sources.map((s, i) => el("a", { href: s.url, textContent: `${i + 1}. ${s.title}` }))) : null;
  return el("div", { className: "turn ai" }, el("div", { className: "who" }, svg(SPARK, "0 0 24 24"), el("span", { textContent: m.by ? `AI · ${m.by}` : "AI" })), body, sources, m.content ? tools : null);
}
function drawLog() {
  log.replaceChildren(...(chat ? chat.msgs.map(turnEl) : []));
  $("welcome").hidden = !!(chat && chat.msgs.length);
  typeset(log);
  log.scrollTop = log.scrollHeight;
}
function drawChats() {
  const find = $("findchat").value.trim().toLowerCase();
  const shown = chats.filter((c) => !find || (c.title || "").toLowerCase().includes(find) || c.msgs.some((m) => m.content.toLowerCase().includes(find)));
  $("chats").replaceChildren(...shown.map((c) => {
    const open = el("button", { type: "button", className: "open", textContent: c.title || "New chat", title: c.title || "" });
    open.onclick = () => { if (busy) return; chat = c; attach = null; pending = []; drawAttach(); drawLog(); drawChats(); setTabTitle(c.title || "AI"); $("input").focus(); };
    const ren = el("button", { type: "button", className: "act", ariaLabel: "Rename this chat", title: "Rename" }, svg('<path d="M4 16h3l8.5-8.5-3-3L4 13z"/>'));
    ren.onclick = () => {
      const box = el("input", { className: "rename", value: c.title || "", ariaLabel: "Chat name" });
      const done = (keep) => { if (keep && box.value.trim()) { c.title = box.value.trim().slice(0, 80); save(); if (c === chat) setTabTitle(c.title); } drawChats(); };
      box.onkeydown = (e) => { if (e.key === "Enter") done(true); else if (e.key === "Escape") done(false); };
      box.onblur = () => done(true);
      open.replaceWith(box); box.focus(); box.select();
    };
    const del = el("button", { type: "button", className: "act del", ariaLabel: "Delete this chat", title: "Delete" }, svg('<path d="M4.5 6h11M8 6V4.5h4V6M6 6l.7 10h6.6L14 6"/>'));
    del.onclick = () => {
      if (busy && chat === c) return;
      chats = chats.filter((x) => x !== c);
      save();
      if (chat === c) { chat = null; drawLog(); setTabTitle("AI"); }
      drawChats();
    };
    return el("div", { className: "chatrow" + (c === chat ? " on" : "") }, open, ren, del);
  }), ...(find && !shown.length ? [el("p", { className: "sidenote", textContent: "No chats match." })] : []));
}
$("findchat").addEventListener("input", drawChats);
let attach = null; // a page the user chose to ask about
let pending = []; // pictures waiting to go with the next message
function drawAttach() {
  const has = attach || pending.length;
  $("attached").hidden = !has;
  $("attached").replaceChildren(...(attach ? [pageChip(attach, true)] : []), ...(pending.length ? [picChips(pending, true)] : []));
  $("input").placeholder = attach ? "Ask about this page" : pending.length ? "Ask about the picture" : "Message the AI";
}

// ---------- pictures: pick, paste or drop. They're shrunk first so they send quickly. ----------
function shrink(file) {
  return new Promise((ok) => {
    if (!/^image\//.test(file.type)) return ok(null);
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 1280 / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
      const g = c.getContext("2d");
      g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      ok(c.toDataURL("image/jpeg", 0.82));
    };
    img.onerror = () => { URL.revokeObjectURL(url); ok(null); };
    img.src = url;
  });
}
async function addPictures(files) {
  for (const f of [...files].slice(0, 3 - pending.length)) {
    const d = await shrink(f);
    if (d) pending.push(d);
  }
  drawAttach();
  $("input").focus();
}
$("pic").onclick = () => $("file").click();
$("file").onchange = () => { addPictures($("file").files); $("file").value = ""; };
$("input").addEventListener("paste", (e) => {
  const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith("image/"));
  if (files.length) { e.preventDefault(); addPictures(files); }
});
const zone = $("dropzone");
zone.addEventListener("dragover", (e) => { if ([...(e.dataTransfer?.items || [])].some((i) => i.kind === "file")) { e.preventDefault(); zone.classList.add("drop"); } });
zone.addEventListener("dragleave", () => zone.classList.remove("drop"));
zone.addEventListener("drop", (e) => { e.preventDefault(); zone.classList.remove("drop"); addPictures(e.dataTransfer.files); });

// ---------- Look it up ----------
function drawLookup() { $("lookup").setAttribute("aria-checked", String(!!settings.lookup)); }
$("lookup").onclick = () => { settings.lookup = !settings.lookup; saveSettings(); drawLookup(); };
drawLookup();

// ---------- talking instead of typing ----------
const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
let listening = null;
if (Speech) {
  $("mic").hidden = false;
  $("mic").onclick = () => {
    if (listening) { listening.stop(); return; }
    const r = new Speech();
    r.interimResults = true; r.continuous = false; r.lang = navigator.language || "en-US";
    const before = $("input").value.trim();
    r.onresult = (e) => { $("input").value = (before ? before + " " : "") + [...e.results].map((x) => x[0].transcript).join(""); grow(); };
    r.onerror = (e) => { if (e.error === "not-allowed" || e.error === "service-not-allowed") toastFoot("The microphone isn't allowed here. Check the browser's microphone setting."); };
    r.onend = () => { listening = null; $("mic").classList.remove("on"); $("mic").setAttribute("aria-label", "Talk instead of typing"); $("input").focus(); };
    try { r.start(); listening = r; $("mic").classList.add("on"); $("mic").setAttribute("aria-label", "Stop listening"); } catch {}
  };
}

// ---------- status line ----------
let status = { ready: true, services: [], left: null };
let footNote = "";
function toastFoot(text) { footNote = text; drawFoot(); setTimeout(() => { footNote = ""; drawFoot(); }, 5000); }
function drawFoot(left = status.left) {
  const who = status.services.length ? status.services.join(", ").replace(/, ([^,]*)$/, " or $1") : "an AI service";
  $("foot").textContent = footNote || (!status.ready ? "The AI isn't set up on this Lookout yet." :
    `Answers come from ${who} and can be wrong.${left == null ? "" : ` ${left} message${left === 1 ? "" : "s"} left today.`}`);
}
fetch("/api/ai/status", { credentials: "same-origin" }).then((r) => r.json()).then((s) => {
  status = s;
  drawFoot();
  if (!s.ready) $("whosub").textContent = "The AI isn't set up on this Lookout yet. The owner needs to add a free AI key.";
}).catch(() => {});

// ---------- asking ----------
let busy = false, stopper = null;
function setBusy(on) {
  busy = on;
  $("sendbtn").hidden = on;
  $("stopbtn").hidden = !on;
}
async function ask() {
  const msgs = chat.msgs.map(({ role, content, images }, i) => ({ role, content, ...(i === chat.msgs.length - 1 && images?.length ? { images } : {}) }));
  const lookup = !!settings.lookup;
  const answer = { role: "assistant", content: "", by: "" };
  chat.msgs.push(answer);
  drawLog();
  const turn = log.lastChild, body = turn.querySelector(".md");
  const waiting = el("span", { className: "thinking" }, el("i"), el("i"), el("i"));
  const waitText = el("span", { className: "waittext" });
  body.replaceChildren(waiting, waitText);
  setBusy(true);
  stopper = new AbortController();
  let pending2 = false;
  const paint = () => {
    if (pending2) return;
    pending2 = true;
    requestAnimationFrame(() => {
      pending2 = false;
      const near = log.scrollHeight - log.scrollTop - log.clientHeight < 120;
      body.replaceChildren(render(answer.content));
      typeset(body);
      const last = body.lastElementChild;
      (last && !last.matches(".code, table, hr, .mathblock") ? last : body).classList.add("cursor");
      if (near) log.scrollTop = log.scrollHeight;
    });
  };
  let error = "";
  try {
    const r = await fetch("/api/ai/chat", {
      method: "POST", credentials: "same-origin", signal: stopper.signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: msgs, page: chat.page || null, lookup }),
    });
    if (!r.ok) { const b = await r.json().catch(() => ({})); throw new Error(b.error || (r.status === 413 ? "That picture is too big. Try a smaller one." : "Something went wrong. Try again.")); }
    const reader = r.body.getReader(), dec = new TextDecoder();
    let buf = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let k;
      while ((k = buf.indexOf("\n\n")) >= 0) {
        const chunk = buf.slice(0, k); buf = buf.slice(k + 2);
        if (!chunk.startsWith("data: ")) continue;
        let m; try { m = JSON.parse(chunk.slice(6)); } catch { continue; }
        if (m.status && !answer.content) waitText.textContent = m.status + "…";
        if (m.sources) answer.sources = m.sources;
        if (m.by && !answer.by) { answer.by = m.by; turn.querySelector(".who span").textContent = "AI · " + m.by; }
        if (m.t) { answer.content += m.t; paint(); }
        if (m.error) error = m.error;
        if (m.done && m.left != null) drawFoot(m.left);
      }
    }
  } catch (e) {
    if (e.name !== "AbortError") error = e.message || "Something went wrong. Try again.";
  }
  setBusy(false);
  stopper = null;
  if (!answer.content) chat.msgs.pop();
  chat.at = Date.now();
  save();
  drawLog();
  if (error) log.append(el("div", { className: "turn" }, el("p", { className: "err", role: "alert", textContent: error })));
  log.scrollTop = log.scrollHeight;
}
function send(text) {
  text = text.trim();
  if ((!text && !pending.length) || busy) return;
  if (!chat) {
    chat = { id: newId(), title: "", at: Date.now(), msgs: [] };
    chats.unshift(chat);
  }
  if (attach) { chat.page = attach; }
  if (!chat.title) chat.title = (attach ? `${attach.title || "Page"}: ` : "") + (text || "Picture").replace(/\s+/g, " ").slice(0, 60);
  chat.msgs.push({ role: "user", content: text, ...(attach ? { page: { title: attach.title, url: attach.url } } : {}), ...(pending.length ? { images: pending } : {}) });
  attach = null;
  pending = [];
  drawAttach();
  chats = [chat, ...chats.filter((c) => c !== chat)];
  drawChats();
  setTabTitle(chat.title);
  $("input").value = "";
  grow();
  ask();
}
// Editing a question: change it, and the answers after it are asked again.
function editTurn(idx, bubble) {
  if (busy) return;
  const m = chat.msgs[idx];
  const box = el("textarea", { className: "editbox", value: m.content, ariaLabel: "Edit your message" });
  const saveBtn = el("button", { type: "button", className: "sendsmall", textContent: "Send" });
  const cancel = el("button", { type: "button", className: "plain", textContent: "Cancel" });
  const wrap = el("div", { className: "editing" }, box, el("div", { className: "editbar" }, cancel, saveBtn));
  bubble.parentElement.querySelector(".edit")?.remove();
  bubble.replaceWith(wrap);
  box.style.height = Math.min(box.scrollHeight + 4, 300) + "px";
  box.focus();
  cancel.onclick = () => drawLog();
  const go = () => {
    const text = box.value.trim();
    if (!text) return;
    chat.msgs = chat.msgs.slice(0, idx + 1);
    chat.msgs[idx] = { ...m, content: text };
    if (idx === 0) chat.title = text.replace(/\s+/g, " ").slice(0, 60);
    drawChats();
    ask();
  };
  saveBtn.onclick = go;
  box.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); go(); } else if (e.key === "Escape") drawLog(); };
}

// ---------- composer ----------
const input = $("input");
function grow() { input.style.height = "auto"; input.style.height = Math.min(input.scrollHeight, 192) + "px"; }
input.addEventListener("input", grow);
input.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(input.value); }
});
$("composer").onsubmit = (e) => { e.preventDefault(); send(input.value); };
$("stopbtn").onclick = () => stopper?.abort();
$("newchat").onclick = () => { if (busy) return; chat = null; pending = []; attach = null; drawAttach(); drawLog(); drawChats(); setTabTitle("AI"); input.focus(); };

const IDEAS = [
  ["Explain something", "Explain how black holes form, in simple words"],
  ["Check my work", "Check this: 3x + 5 = 20, so x = 6. Is that right?"],
  ["Help me write", "Help me write a short, friendly message asking for more time on a project"],
  ["Plan something", "Make a 4-week plan to get better at drawing, 20 minutes a day"],
];
$("ideas").replaceChildren(...IDEAS.map(([title, text]) => {
  const b = el("button", { type: "button" }, el("b", { textContent: title }), el("span", { textContent: text }));
  b.onclick = () => send(text);
  return b;
}));

// A page or question handed over by Lookout ("Ask AI about this page", or the start page's Ask AI).
function takeAttach() {
  try {
    const q = embedded && window.parent.lookoutTakeAsk?.();
    if (q) {
      if (busy) return;
      chat = null; attach = null; drawAttach(); drawLog(); drawChats();
      return send(q);
    }
    const a = embedded && window.parent.lookoutTakeAttach?.();
    if (a && a.text) {
      if (busy) return;
      chat = null; drawLog(); drawChats();
      attach = a; drawAttach(); setTabTitle("AI"); input.focus();
    }
  } catch {}
}
window.addEventListener("focus", takeAttach);
document.addEventListener("visibilitychange", () => { if (!document.hidden) takeAttach(); });
window.lookoutTakeAttach = takeAttach; // Lookout calls this when the AI tab is already open

drawChats();
drawLog();
drawFoot();
takeAttach();
input.focus();
