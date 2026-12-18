"use strict";
// Lookout's AI. The server sends each message to a free AI service and streams the answer back.
// Chats are kept only in this browser.
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter((k) => k != null)); return e; };
const svg = (d, view = "0 0 20 20") => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); s.setAttribute("viewBox", view); s.setAttribute("aria-hidden", "true"); s.innerHTML = d; return s; };
const SPARK = '<path d="M12 2.5l1.9 5.6 5.6 1.9-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.9z"/><path d="M18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>';
const PAGE = '<path d="M5 2.5h7l3 3v12H5z"/><path d="M12 2.5v3h3M7.5 9.5h5M7.5 12.5h5"/>';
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

// ---------- saved chats (this browser only) ----------
let chats = [];
try { chats = JSON.parse(localStorage.getItem(STORE) || "[]").filter((c) => c && Array.isArray(c.msgs)); } catch {}
const save = () => { try { localStorage.setItem(STORE, JSON.stringify(chats.slice(0, 60))); } catch {} };
let chat = null; // the open chat
const newId = () => Math.random().toString(36).slice(2, 10);

// ---------- a small, safe Markdown renderer ----------
const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
function inline(raw) {
  const codes = [];
  let s = esc(raw).replace(/`([^`\n]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
  s = s.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, t, u) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${t}</a>`)
    .replace(/(^|[\s(])(https?:\/\/[^\s<)]+[^\s<).,!?:;])/g, (_, a, u) => `${a}<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`)
    .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>").replace(/__([^_\n]+)__/g, "<strong>$1</strong>")
    .replace(/(^|[^*\w])\*([^*\n]+)\*(?!\w)/g, "$1<em>$2</em>").replace(/(^|[^_\w])_([^_\n]+)_(?!\w)/g, "$1<em>$2</em>")
    .replace(/~~([^~\n]+)~~/g, "<del>$1</del>");
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[i]}</code>`);
}
function codeBlock(text, lang) {
  const copy = el("button", { type: "button", textContent: "Copy" });
  copy.onclick = () => navigator.clipboard?.writeText(text).then(() => { copy.textContent = "Copied"; setTimeout(() => (copy.textContent = "Copy"), 1500); }, () => {});
  return el("div", { className: "code" }, el("div", { className: "bar" }, el("span", { textContent: lang || "code" }), copy), el("pre", {}, el("code", { textContent: text })));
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
    while (i < lines.length && lines[i].trim() && !/^\s*```/.test(lines[i]) && !/^#{1,4}\s/.test(lines[i]) && !isList(lines[i]) && !/^\s*>/.test(lines[i])) para.push(lines[i++]);
    out.append(Object.assign(document.createElement("p"), { innerHTML: para.map(inline).join("<br>") }));
  }
  return out;
}

// ---------- drawing ----------
const log = $("log");
function pageChip(page, removable) {
  const chip = el("div", { className: "pagechip", title: page.url || "" }, svg(PAGE), el("span", { textContent: "About: " + (page.title || page.url || "this page") }));
  if (removable) {
    const x = el("button", { type: "button", ariaLabel: "Don't attach this page" }, svg('<path d="M5 5l10 10M15 5L5 15"/>'));
    x.onclick = () => { attach = null; drawAttach(); };
    chip.append(x);
  }
  return chip;
}
function turnEl(m, idx) {
  if (m.role === "user") {
    return el("div", { className: "turn user" }, el("div", {}, m.page ? pageChip(m.page) : null, el("div", { className: "bubble", textContent: m.content })));
  }
  const body = el("div", { className: "md" });
  body.append(render(m.content || ""));
  const copy = el("button", { type: "button", textContent: "Copy" });
  copy.onclick = () => navigator.clipboard?.writeText(m.content).then(() => { copy.textContent = "Copied"; setTimeout(() => (copy.textContent = "Copy"), 1500); }, () => {});
  const tools = el("div", { className: "tools" }, copy);
  if (idx === chat.msgs.length - 1) {
    const again = el("button", { type: "button", textContent: "Try again" });
    again.onclick = () => { chat.msgs.pop(); ask(); };
    tools.append(again);
  }
  return el("div", { className: "turn ai" }, el("div", { className: "who" }, svg(SPARK, "0 0 24 24"), el("span", { textContent: m.by ? `AI · ${m.by}` : "AI" })), body, m.content ? tools : null);
}
function drawLog() {
  log.replaceChildren(...(chat ? chat.msgs.map(turnEl) : []));
  $("welcome").hidden = !!(chat && chat.msgs.length);
  log.scrollTop = log.scrollHeight;
}
function drawChats() {
  $("chats").replaceChildren(...chats.map((c) => {
    const open = el("button", { type: "button", textContent: c.title || "New chat", title: c.title || "" });
    open.onclick = () => { if (busy) return; chat = c; attach = null; drawAttach(); drawLog(); drawChats(); setTabTitle(c.title || "AI"); $("input").focus(); };
    const del = el("button", { type: "button", className: "del", ariaLabel: "Delete this chat", title: "Delete" }, svg('<path d="M4.5 6h11M8 6V4.5h4V6M6 6l.7 10h6.6L14 6"/>'));
    del.onclick = () => {
      if (busy && chat === c) return;
      chats = chats.filter((x) => x !== c);
      save();
      if (chat === c) { chat = null; drawLog(); setTabTitle("AI"); }
      drawChats();
    };
    return el("div", { className: "chatrow" + (c === chat ? " on" : "") }, open, del);
  }));
}
let attach = null; // a page the user chose to ask about
function drawAttach() {
  $("attached").hidden = !attach;
  $("attached").replaceChildren(...(attach ? [pageChip(attach, true)] : []));
  $("input").placeholder = attach ? "Ask about this page" : "Message the AI";
}

// ---------- status line ----------
let status = { ready: true, services: [], left: null };
function drawFoot(left = status.left) {
  const who = status.services.length ? status.services.join(", ").replace(/, ([^,]*)$/, " or $1") : "an AI service";
  $("foot").textContent = !status.ready ? "The AI isn't set up on this Lookout yet." :
    `Answers come from ${who} and can be wrong.${left == null ? "" : ` ${left} message${left === 1 ? "" : "s"} left today.`}`;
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
  const msgs = chat.msgs.map(({ role, content }) => ({ role, content }));
  const answer = { role: "assistant", content: "", by: "" };
  chat.msgs.push(answer);
  drawLog();
  const turn = log.lastChild, body = turn.querySelector(".md");
  body.replaceChildren(el("span", { className: "thinking" }, el("i"), el("i"), el("i")));
  setBusy(true);
  stopper = new AbortController();
  let pending = false;
  const paint = () => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      const near = log.scrollHeight - log.scrollTop - log.clientHeight < 120;
      body.replaceChildren(render(answer.content));
      const last = body.lastElementChild;
      (last && !last.matches(".code, table, hr") ? last : body).classList.add("cursor");
      if (near) log.scrollTop = log.scrollHeight;
    });
  };
  let error = "";
  try {
    const r = await fetch("/api/ai/chat", {
      method: "POST", credentials: "same-origin", signal: stopper.signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: msgs, page: chat.page || null }),
    });
    if (!r.ok) { const b = await r.json().catch(() => ({})); throw new Error(b.error || "Something went wrong. Try again."); }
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
  if (!text || busy) return;
  if (!chat) {
    chat = { id: newId(), title: "", at: Date.now(), msgs: [] };
    chats.unshift(chat);
  }
  if (attach) { chat.page = attach; }
  if (!chat.title) chat.title = (attach ? `${attach.title || "Page"}: ` : "") + text.replace(/\s+/g, " ").slice(0, 60);
  chat.msgs.push({ role: "user", content: text, ...(attach ? { page: { title: attach.title, url: attach.url } } : {}) });
  attach = null;
  drawAttach();
  chats = [chat, ...chats.filter((c) => c !== chat)];
  drawChats();
  setTabTitle(chat.title);
  $("input").value = "";
  grow();
  ask();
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
$("newchat").onclick = () => { if (busy) return; chat = null; drawLog(); drawChats(); setTabTitle("AI"); input.focus(); };

const IDEAS = [
  ["Explain something", "Explain how black holes form, in simple words"],
  ["Help me write", "Help me write a short, friendly message asking for more time on a project"],
  ["Check my work", "Check this: 3x + 5 = 20, so x = 6. Is that right?"],
  ["Plan something", "Make a 4-week plan to get better at drawing, 20 minutes a day"],
];
$("ideas").replaceChildren(...IDEAS.map(([title, text]) => {
  const b = el("button", { type: "button" }, el("b", { textContent: title }), el("span", { textContent: text }));
  b.onclick = () => send(text);
  return b;
}));

// A page Lookout handed over with "Ask AI about this page".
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
