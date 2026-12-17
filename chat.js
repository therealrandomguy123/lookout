// Lookout chat page: one shared server with channels, plus group chats.
// Everything people type is shown with textContent, never as HTML.
"use strict";
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  for (const k of kids) if (k != null && k !== false) n.append(k);
  return n;
};
const ICONS = {
  hash: "M8 3.500 6.500 16.500M13.500 3.500 12 16.500M3.500 7.500h13.500M3 12.500h13.500",
  group: "M7.500 9a2.700 2.700 0 1 0 0-5.400A2.700 2.700 0 0 0 7.500 9M2.500 16c.6-2.700 2.500-4.200 5-4.200s4.400 1.500 5 4.200M13.500 8.700a2.300 2.300 0 1 0-.8-4.500M14.800 11.800c1.500.4 2.500 1.600 2.900 3.600",
  plus: "M10 4v12M4 10h12",
  gear: "M10 12.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5M10 2.500v2M10 15.500v2M3.500 6.200l1.700 1M14.800 12.800l1.700 1M3.500 13.800l1.700-1M14.800 7.200l1.700-1",
  send: "M3.500 10 16 4l-4.500 12.500-2.200-5.200z",
  smile: "M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14M7 11.700c.8 1 1.800 1.500 3 1.500s2.200-.5 3-1.500M7.500 8h.01M12.500 8h.01",
  reply: "M8 5 3.500 9.500 8 14M3.500 9.500h7c3 0 5 2 5 5v1",
  edit: "M12.500 4.500l3 3L7 16H4v-3z",
  trash: "M4.500 6h11M8 6V4h4v2M6 6l.8 10h6.400L14 6",
  flag: "M5 17V3.500M5 4h9l-2 3.500 2 3.500H5",
  more: "M5 10h.01M10 10h.01M15 10h.01",
  x: "M6 6l8 8M14 6l-8 8",
  people: "M7.500 9a2.700 2.700 0 1 0 0-5.400A2.700 2.700 0 0 0 7.500 9M2.500 16c.6-2.700 2.500-4.200 5-4.200s4.400 1.500 5 4.200M13.500 8.700a2.300 2.300 0 1 0-.8-4.500M14.800 11.800c1.500.4 2.500 1.600 2.900 3.600",
  menu: "M3.500 5.500h13M3.500 10h13M3.500 14.500h13",
  lock: "M5.500 9h9v7.500h-9zM7.500 9V6.500a2.500 2.500 0 0 1 5 0V9",
  addperson: "M8 9a2.700 2.700 0 1 0 0-5.400A2.700 2.700 0 0 0 8 9M3 16c.6-2.700 2.500-4.200 5-4.200 1.200 0 2.200.3 3 .9M15 11.500v5M12.500 14h5",
  leave: "M8 4H4.500v12H8M12 6.500 15.500 10 12 13.500M15.500 10H8",
  pencil: "M12.500 4.500l3 3L7 16H4v-3z",
  shield: "M10 3l6 2.200v4.300c0 3.600-2.500 6.100-6 7.500-3.500-1.400-6-3.900-6-7.500V5.200z",
  crown: "M3.500 14.500h13l1-8-4.200 3L10 4.500 6.700 9.500l-4.200-3z",
  info: "M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14M10 9v4.500M10 6.500h.01",
  copy: "M7 7h9v9H7zM4 13V4h9",
  block: "M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14M5 15 15 5",
  clock: "M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14M10 6.500V10l2.500 1.500",
  chat: "M3.500 4.500h13v9H9l-4 3v-3H3.500z",
  up: "M10 15V5M5.500 9.500 10 5l4.500 4.500",
  mask: "M3 8.500c0-1.400 1-2.500 2.500-2.500h9c1.500 0 2.500 1.100 2.500 2.500 0 3-2 5-4 5-1.200 0-2-.8-3-2-1 1.200-1.800 2-3 2-2 0-4-2-4-5zM6.500 9h1M12.500 9h1",
  bolt: "M11 2.500 4.500 11h5l-1 6.500L15 9h-5z",
  pin: "M12.500 3.500l4 4-2.500 1-3 3 .5 3.500L4.500 8 8 8.500l3-3z M7.500 12.500 3.500 16.500",
  pause: "M7.500 5v10M12.500 5v10",
  down: "M10 5v10M5.500 10.500 10 15l4.500-4.500",
};
const svg = (name) => `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;
const iconBtn = (name, label, onclick, cls = "ib") => {
  const b = el("button", { type: "button", className: cls, innerHTML: svg(name), title: label, onclick });
  b.setAttribute("aria-label", label);
  return b;
};
const QUICK = ["👍", "❤️", "😂", "😮", "😢", "🔥", "💀", "🎉"];
const EMOJI = ["👍", "👎", "❤️", "😂", "🤣", "😭", "😮", "😢", "😡", "😎", "🥺", "😳", "🤔", "🙄", "😴", "🤡", "💀", "🔥", "✨", "🎉", "👀", "🙏", "👏", "💯", "✅", "❌", "⭐", "💜", "🫡", "🤝", "🎮", "🍕"];
const RANK = { owner: 4, admin: 3, mod: 2, member: 1 };
const ROLE_NAME = { owner: "Owner", admin: "Admin", mod: "Mod" };

// ---------- state ----------
const S = {
  me: null, people: new Map(), channels: [], groups: new Map(), lasts: {}, reads: {}, blocks: new Set(), reports: 0,
  room: null, rooms: new Map(), typing: new Map(), mode: null, // mode: { kind: "reply"|"edit", id }
  priority: new Set(), // owner only: who has priority access
  lockdown: false, pins: {},
  shown: new Set(), view: "chat",
};
let ws = null, rid = 0, tries = 0, gone = false;
const waits = new Map();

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

// ---------- connection ----------
function connect() {
  if (gone) return;
  setStatus(tries ? "Reconnecting to the chat" : "Connecting to the chat");
  ws = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/chat/ws");
  ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } on(m); };
  ws.onclose = (e) => {
    for (const w of waits.values()) w.no(new Error("Lost the connection. Try again in a moment."));
    waits.clear();
    if (e.code === 4003) return goneScreen(S.banned ? "You've been removed from the chat. Ask the owner if you think that's a mistake." : "Your account can't use the chat right now.");
    tries++;
    setStatus(e.code === 4004 ? "Waking up the chat. The first connection can take up to a minute." : "Lost the connection. Reconnecting");
    setTimeout(connect, Math.min(15000, 800 * 2 ** Math.min(tries, 4)));
  };
}
function call(t, data = {}) {
  return new Promise((yes, no) => {
    if (!ws || ws.readyState !== 1) return no(new Error("Still connecting. Try again in a moment."));
    const id = ++rid;
    waits.set(id, { yes, no });
    ws.send(JSON.stringify({ t, rid: id, ...data }));
    setTimeout(() => { if (waits.has(id)) { waits.delete(id); no(new Error("The chat didn't answer. Try again.")); } }, 20000);
  });
}
function setStatus(text) {
  $("status").textContent = text || "";
  $("status").hidden = !text;
  if (text) $("boottext").textContent = text;
  if (!S.me) $("count").textContent = text ? "Connecting" : "";
}
function goneScreen(text) {
  gone = true;
  $("gonetext").textContent = text;
  $("gone").hidden = false;
  document.body.classList.remove("loading");
}
let toastTimer;
function toast(text) {
  $("toast").textContent = text;
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $("toast").hidden = true; }, 3000);
}
const fail = (e) => toast(e.message || String(e));

// ---------- events from the server ----------
function on(m) {
  switch (m.t) {
    case "re": {
      const w = waits.get(m.rid);
      if (!w) { if (!m.ok && m.error) toast(m.error); return; }
      waits.delete(m.rid);
      return m.ok ? w.yes(m) : w.no(new Error(m.error || "Something went wrong."));
    }
    case "init": {
      tries = 0;
      setStatus("");
      S.me = m.me;
      S.people = new Map(m.people.map((p) => [p.id, p]));
      S.channels = m.channels;
      S.groups = new Map(m.groups.map((g) => [g.id, g]));
      S.lasts = m.lasts; S.reads = m.reads; S.blocks = new Set(m.blocks); S.reports = m.reports;
      S.priority = new Set(m.priority || []);
      S.lockdown = !!m.lockdown; S.pins = m.pins || {};
      S.rooms.clear(); // anything could have changed while we were away
      document.body.classList.remove("loading");
      let want = S.room;
      try { want ||= localStorage.getItem("lookout-chat-room"); } catch {}
      if (!roomExists(want)) want = "c" + (S.channels.find((c) => c.name === "general") || S.channels[0])?.id;
      openRoom(want, true);
      drawMe();
      return;
    }
    case "msg": {
      const r = S.rooms.get(m.m.room);
      if (r && !r.list.some((x) => x.id === m.m.id)) r.list.push(m.m);
      S.lasts[m.m.room] = Math.max(S.lasts[m.m.room] || 0, m.m.id);
      if (m.m.author === S.me.id) S.reads[m.m.room] = m.m.id;
      const tm = S.typing.get(m.m.room);
      if (tm) tm.delete(m.m.author);
      if (m.m.room === S.room && S.view === "chat") { drawFeed({ keepBottom: m.m.author === S.me.id }); markRead(); }
      drawRooms(); drawTyping(); updateTitle();
      return;
    }
    case "edit": {
      const r = S.rooms.get(m.m.room);
      if (r) { const i = r.list.findIndex((x) => x.id === m.m.id); if (i >= 0) r.list[i] = m.m; }
      if (m.m.room === S.room) drawFeed();
      return;
    }
    case "del": {
      for (const r of S.rooms.values()) {
        r.list = r.list.filter((x) => x.id !== m.id);
        for (const x of r.list) if (x.reply?.id === m.id) x.reply = { id: m.id, gone: true };
      }
      if (S.mode?.id === m.id) setMode(null);
      if (m.room === S.room) drawFeed();
      return;
    }
    case "react": {
      const msg = S.rooms.get(m.room)?.list.find((x) => x.id === m.id);
      if (!msg) return;
      const list = (msg.reactions[m.emoji] ||= []);
      if (m.on && (m.user === -2 || !list.includes(m.user))) list.push(m.user);
      if (!m.on) { const i = list.indexOf(m.user); if (i >= 0) list.splice(i, 1); }
      if (!msg.reactions[m.emoji].length) delete msg.reactions[m.emoji];
      if (m.room === S.room) drawFeed();
      return;
    }
    case "typing": {
      if (!S.typing.has(m.room)) S.typing.set(m.room, new Map());
      S.typing.get(m.room).set(m.id, Date.now() + 4500);
      drawTyping();
      return;
    }
    case "presence": {
      const p = S.people.get(m.id);
      if (p) p.online = m.online;
      drawPeople(); drawRooms(); drawMe();
      return;
    }
    case "person": {
      S.people.set(m.p.id, { ...S.people.get(m.p.id), ...m.p });
      if (m.p.id === S.me?.id) { S.me = { ...S.me, ...m.p }; drawMe(); drawRooms(); drawHead(); }
      drawPeople(); drawFeed();
      return;
    }
    case "channels": {
      S.channels = m.channels;
      if (S.room?.[0] === "c" && !roomExists(S.room)) openRoom("c" + S.channels[0]?.id);
      else { drawRooms(); drawHead(); }
      return;
    }
    case "group": {
      const isNew = !S.groups.has(m.g.id);
      S.groups.set(m.g.id, m.g);
      if (isNew) S.lasts["g" + m.g.id] ||= 0;
      drawRooms();
      if (S.room === "g" + m.g.id) { drawHead(); drawPeople(); }
      return;
    }
    case "group-gone": {
      S.groups.delete(m.id);
      S.rooms.delete("g" + m.id);
      if (S.room === "g" + m.id) openRoom("c" + (S.channels.find((c) => c.name === "general") || S.channels[0]).id);
      else drawRooms();
      return;
    }
    case "reports": {
      S.reports = m.count;
      drawRooms();
      if (S.view === "reports") showReports();
      return;
    }
    case "banned": S.banned = true; return;
    case "prioritylist": S.priority = new Set(m.ids); return;
    case "settings": {
      S.lockdown = !!m.lockdown;
      toast(S.lockdown ? "The chat is paused. Only mods and admins can talk." : "The chat is back on.");
      drawHead();
      return;
    }
    case "pins": {
      S.pins[m.room] = m.ids;
      if (m.room === S.room) { drawHead(); drawFeed(); }
      return;
    }
    case "priority": {
      toast(m.on ? "You got priority access! Your Lookout will show you how to switch." : "Your priority access was removed.");
      try { if (embedded) window.parent.lookoutPriorityNow?.(); } catch {}
      return;
    }
  }
}

// ---------- helpers ----------
const person = (id) => S.people.get(id) || { id, name: id === -1 ? "Lookout" : id === -2 ? "Anonymous" : "Deleted account", role: "member", online: false };
// Who a message shows as. Anonymous people stay hidden from everyone except themselves and the owner.
const ANON = -2;
// Anonymous people show as their highest role instead of their name.
const roleWord = (role) => ROLE_NAME[role] || "Member";
function authorOf(m, field = m) {
  if (field.author === ANON) return { id: ANON, name: roleWord(field.anonRole), role: field.anonRole || "member", online: false, anon: true, tag: field.anonTag };
  const p = person(field.author);
  return field.anon ? { ...p, realAnon: true } : p;
}
const rankOf = (id) => RANK[person(id).role] || 0;
const myRank = () => RANK[S.me?.role] || 1;
function hue(name) { let n = 0; for (const ch of String(name)) n = (n * 31 + ch.codePointAt(0)) % 360; return n; }
function avatar(p, size = "", presence = false) {
  const a = el("span", { className: `av ${size}${presence ? (p.online ? " on" : " off") : ""}${p.anon ? " anon" : ""}`, textContent: p.anon ? "?" : ([...String(p.name).trim()][0] || "?").toUpperCase() });
  a.style.setProperty("--h", hue(p.anon ? p.tag || "anon" : p.name));
  a.setAttribute("aria-hidden", "true");
  return a;
}
const nameEl = (p, tag = "span") => el(tag, { className: "name " + (p.role !== "member" ? p.role : ""), textContent: p.name });
const roleEl = (p) => (ROLE_NAME[p.role] ? el("span", { className: "role " + p.role, textContent: ROLE_NAME[p.role] }) : null);
function roomExists(key) {
  if (!key) return false;
  const id = Number(String(key).slice(1));
  return key[0] === "c" ? S.channels.some((c) => c.id === id) : key[0] === "g" && S.groups.has(id);
}
function groupTitle(g) {
  if (g.name) return g.name;
  const others = g.members.filter((u) => u !== S.me.id).map((u) => person(u).name);
  return others.length ? others.join(", ") : "Just you";
}
function roomInfo(key) {
  const id = Number(key.slice(1));
  if (key[0] === "c") {
    const c = S.channels.find((x) => x.id === id);
    return { kind: "c", title: c.name, topic: c.topic, channel: c, place: "#" + c.name };
  }
  const g = S.groups.get(id);
  const dm = !g.name && g.members.length === 2;
  return { kind: "g", title: groupTitle(g), topic: dm ? "" : `${g.members.length} people`, group: g, dm, place: groupTitle(g) };
}
const unread = (key) => (S.lasts[key] || 0) > (S.reads[key] || 0) && !(key === S.room && S.view === "chat" && atBottom());
const fmtTime = (t) => new Date(t).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
function fmtWhen(t) {
  const d = new Date(t), now = new Date();
  if (d.toDateString() === now.toDateString()) return "Today at " + fmtTime(t);
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return "Yesterday at " + fmtTime(t);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" }) + ", " + fmtTime(t);
}
const fmtDay = (t) => new Date(t).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: new Date(t).getFullYear() === new Date().getFullYear() ? undefined : "numeric" });

// Bold, italic, code, links and @mentions, built as DOM nodes.
const TOKEN = /(`[^`\n]{1,400}`)|(\*\*[^*\n]{1,400}\*\*)|(\*[^*\s][^*\n]{0,400}\*)|(https?:\/\/[^\s<>"']{2,800})|(@[\p{L}\p{N}_.-]{1,32})/gu;
function richText(text) {
  const out = document.createDocumentFragment();
  let at = 0;
  for (const m of text.matchAll(TOKEN)) {
    if (m.index > at) out.append(text.slice(at, m.index));
    const [all, code, bold, ital, url, mention] = m;
    if (code) out.append(el("code", { textContent: code.slice(1, -1) }));
    else if (bold) out.append(el("strong", { textContent: bold.slice(2, -2) }));
    else if (ital) out.append(el("em", { textContent: ital.slice(1, -1) }));
    else if (url) {
      const clean = url.replace(/[.,!?;:)\]]+$/, "");
      const a = el("a", { href: clean, textContent: clean, target: "_blank", rel: "noopener noreferrer" });
      a.onclick = (e) => { e.preventDefault(); openLink(clean); };
      out.append(a, url.slice(clean.length));
    } else if (mention) {
      const who = [...S.people.values()].find((p) => p.name.toLowerCase() === mention.slice(1).toLowerCase());
      out.append(who ? el("span", { className: "at", textContent: "@" + who.name }) : mention);
    }
    at = m.index + all.length;
  }
  if (at < text.length) out.append(text.slice(at));
  return out;
}
const mentionsMe = (text) => S.me && new RegExp(`(^|[^\\p{L}\\p{N}_.-])@${S.me.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}_-])`, "iu").test(text);
// Links open as a new Lookout tab when the chat is inside Lookout.
function openLink(url) {
  try {
    if (embedded && typeof window.parent.newTab === "function") return void window.parent.newTab(url);
  } catch {}
  window.open(url, "_blank", "noopener");
}

async function toggleAnon() {
  const on = !S.me.anon;
  try {
    await call("anon", { on });
    S.me.anon = on;
    drawMe(); drawHead();
    toast(on ? `You're anonymous. In channels you show as "${roleWord(S.me.role)}" instead of your name, and you look offline. Group chats still show your name.` : "Anonymous mode is off. People can see your name again.");
  } catch (e) { fail(e); }
}

// ---------- drawing: the left side ----------
function drawMe() {
  if (!S.me) return;
  const p = S.me;
  const card = $("mecard");
  const status = p.anon ? "Anonymous in channels" : ROLE_NAME[p.role] ? `${ROLE_NAME[p.role]} · Online` : "Online";
  const mask = iconBtn("mask", p.anon ? "Turn off anonymous mode" : "Go anonymous", () => toggleAnon());
  mask.setAttribute("aria-pressed", !!p.anon);
  mask.id = "anonbtn";
  card.replaceChildren(avatar({ ...p, online: true }, "sm", true), el("div", {}, nameEl(p, "b"), el("small", { textContent: status })), mask);
  card.classList.toggle("anon", !!p.anon);
  const n = [...S.people.values()].filter((x) => x.online).length;
  $("count").textContent = `${S.people.size} members, ${n} online`;
}
function drawRooms() {
  if (!S.me) return;
  const box = $("rooms");
  const kids = [];
  const admin = myRank() >= RANK.admin;
  if (myRank() >= RANK.mod) {
    const b = el("button", { type: "button", className: "room" + (S.view === "reports" ? " on" : ""), innerHTML: svg("shield") });
    b.querySelector("svg").classList.add("hash");
    b.append(el("span", { className: "rname", textContent: "Reports" }));
    if (S.reports) b.append(el("span", { className: "badge", textContent: S.reports > 99 ? "99+" : S.reports }));
    b.onclick = () => showReports();
    kids.push(b);
  }
  const cats = [];
  for (const c of S.channels) { let cat = cats.find((x) => x.name === c.category); if (!cat) cats.push((cat = { name: c.category, list: [] })); cat.list.push(c); }
  for (const cat of cats) {
    const head = el("div", { className: "cat" }, el("span", { textContent: cat.name }));
    if (admin) head.append(iconBtn("plus", `New channel in ${cat.name}`, () => channelDialog(null, cat.name)));
    kids.push(head);
    for (const c of cat.list) {
      const key = "c" + c.id;
      const b = el("button", { type: "button", className: "room" + (S.room === key && S.view === "chat" ? " on" : "") + (unread(key) ? " unread" : ""), innerHTML: svg("hash") });
      b.querySelector("svg").classList.add("hash");
      b.append(el("span", { className: "rname", textContent: c.name }));
      if (c.locked) { const l = el("span", { innerHTML: svg("lock") }); l.firstChild.classList.add("lock"); b.append(l.firstChild); }
      if (admin) {
        const e = iconBtn("gear", `Edit #${c.name}`, (ev) => { ev.stopPropagation(); channelDialog(c); }, "ib small edit");
        e.tabIndex = -1;
        b.append(e);
      }
      b.onclick = () => openRoom(key);
      kids.push(b);
    }
  }
  const gHead = el("div", { className: "cat" }, el("span", { textContent: "Group chats" }), iconBtn("plus", "New group chat", () => groupDialog()));
  kids.push(gHead);
  const groups = [...S.groups.values()].sort((a, b) => (S.lasts["g" + b.id] || 0) - (S.lasts["g" + a.id] || 0) || b.id - a.id);
  if (!groups.length) kids.push(el("p", { className: "empty", textContent: "Start one with the + button." }));
  for (const g of groups) {
    const key = "g" + g.id;
    const b = el("button", { type: "button", className: "room" + (S.room === key && S.view === "chat" ? " on" : "") + (unread(key) ? " unread" : "") });
    const others = g.members.filter((u) => u !== S.me.id);
    const faces = el("span", { className: "faces" });
    if (others.length === 1) faces.append(avatar(person(others[0]), "sm", true));
    else for (const u of others.slice(0, 2)) faces.append(avatar(person(u)));
    b.append(faces, el("span", { className: "rname", textContent: groupTitle(g) }));
    b.onclick = () => openRoom(key);
    kids.push(b);
  }
  box.replaceChildren(...kids);
}

// ---------- drawing: the header and member list ----------
function drawHead() {
  if (!S.room || !roomExists(S.room)) return;
  const info = roomInfo(S.room);
  $("headicon").innerHTML = svg(info.kind === "c" ? "hash" : "group");
  $("title").textContent = info.title;
  $("topic").textContent = info.topic;
  const acts = [];
  const chip = (icon, label, fn) => { const b = el("button", { type: "button", className: "chip", innerHTML: svg(icon) }); b.append(el("span", { textContent: label })); b.onclick = fn; b.title = label; return b; };
  const pinCount = (S.pins[S.room] || []).length;
  if (pinCount) { const b = chip("pin", `Pinned ${pinCount}`, (e) => pinnedPop(e.currentTarget)); b.id = "pinsbtn"; acts.push(b); }
  if (myRank() >= RANK.admin) {
    const b = chip("pause", S.lockdown ? "Resume chat" : "Pause chat", () => call("lockdown", { on: !S.lockdown }).catch(fail));
    b.setAttribute("aria-pressed", S.lockdown);
    acts.push(b);
  }
  if (info.kind === "g") {
    acts.push(chip("addperson", "Add people", () => groupDialog(info.group)));
    acts.push(chip("pencil", "Rename", () => renameGroup(info.group)));
    acts.push(chip("leave", "Leave", () => leaveGroup(info.group)));
  }
  $("headactions").replaceChildren(...acts);
  const c = info.channel;
  const paused = S.lockdown && myRank() < RANK.mod;
  const canPost = !(c?.locked && myRank() < RANK.admin) && !paused;
  $("input").disabled = $("sendbtn").disabled = !canPost;
  $("input").placeholder = paused ? "The chat is paused by the owner right now" : !canPost ? "Only admins can post here" : `Message ${info.kind === "c" ? "#" + c.name : info.title}${info.kind === "c" && S.me.anon ? " anonymously" : ""}${c?.slowmode && myRank() < RANK.mod ? ` · slow mode ${c.slowmode}s` : ""}`;
  document.title = `${info.kind === "c" ? "#" + info.title : info.title} - Chat`;
  updateTitle();
}
function drawPeople() {
  if (!S.me) return;
  const box = $("people");
  const inGroup = S.room?.[0] === "g" && S.view === "chat" ? S.groups.get(Number(S.room.slice(1))) : null;
  const list = inGroup ? inGroup.members.map(person).filter((p) => !p.hidden) : [...S.people.values()].filter((p) => !p.hidden && (!p.banned || myRank() >= RANK.admin));
  const sections = [["Banned", (p) => p.banned], ["Owner", (p) => p.role === "owner"], ["Admins", (p) => p.role === "admin"], ["Mods", (p) => p.role === "mod"], ["Online", (p) => p.online], ["Offline", () => true]];
  const used = new Set();
  const kids = [];
  for (const [label, test] of sections) {
    const group = list.filter((p) => !used.has(p.id) && test(p)).sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name));
    if (!group.length) continue;
    kids.push(el("h3", { textContent: `${label} — ${group.length}` }));
    for (const p of group) {
      used.add(p.id);
      const row = el("button", { type: "button", className: "person" + (p.online ? "" : " offline") });
      const who = el("span", { className: "who" }, nameEl(p));
      if (p.muted > Date.now()) who.append(el("small", { textContent: "Timed out" }));
      row.append(avatar(p, "sm", true), who);
      if (inGroup && inGroup.owner === p.id) { const c = el("span", { innerHTML: svg("crown"), title: "Made this group" }); c.firstChild.classList.add("crown"); row.append(c.firstChild); }
      row.onclick = (e) => profileCard(p.id, row);
      kids.push(row);
    }
  }
  box.replaceChildren(...kids);
}

// ---------- drawing: messages ----------
const feed = $("feed");
const atBottom = () => feed.scrollHeight - feed.scrollTop - feed.clientHeight < 60;
function drawFeed({ keepBottom = false, keepTop = false } = {}) {
  if (!S.room || S.view !== "chat") return;
  const r = S.rooms.get(S.room);
  const stick = keepBottom || atBottom();
  const fromBottom = feed.scrollHeight - feed.scrollTop;
  const info = roomInfo(S.room);
  const top = $("older");
  if (!r || !r.loaded) top.replaceChildren(el("p", { className: "loadmore", textContent: "Loading messages" }));
  else if (r.more) top.replaceChildren(el("button", { type: "button", className: "loadmore btn", textContent: "Load older messages", onclick: () => loadOlder() }));
  else {
    const w = el("div", { className: "welcome" });
    const big = el("div", { className: "bigicon", innerHTML: svg(info.kind === "c" ? "hash" : "group") });
    w.append(big, el("h2", { textContent: info.kind === "c" ? `Welcome to #${info.title}` : info.title }),
      el("p", { textContent: info.kind === "c" ? (info.topic ? `${info.topic}. This is the start of the channel.` : "This is the start of the channel.") : info.dm ? `This is the start of your messages with ${info.title}.` : "This is the start of the group chat." }));
    top.replaceChildren(el("p", {}, w));
  }
  const items = [];
  let prev = null;
  for (const m of r?.list || []) {
    if (!prev || new Date(prev.at).toDateString() !== new Date(m.at).toDateString()) items.push(el("li", { className: "day", textContent: fmtDay(m.at) }));
    const cont = prev && prev.author === m.author && (prev.anonTag || "") === (m.anonTag || "") && m.author !== -1 && !m.reply && m.at - prev.at < 7 * 60_000 && new Date(prev.at).toDateString() === new Date(m.at).toDateString() && prev.author !== -1;
    items.push(messageEl(m, cont));
    prev = m;
  }
  $("msgs").replaceChildren(...items);
  if (stick) feed.scrollTop = feed.scrollHeight;
  else if (keepTop) feed.scrollTop = feed.scrollHeight - fromBottom;
  $("jump").hidden = atBottom();
}
function messageEl(m, cont) {
  const p = authorOf(m);
  if (m.author === -1) {
    const li = el("li", { className: "msg system", innerHTML: svg("info") });
    li.append(el("span", { textContent: m.text }), el("time", { textContent: fmtTime(m.at) }));
    return li;
  }
  const li = el("li", { className: "msg" + (cont ? " cont" : "") + (m.author !== S.me.id && mentionsMe(m.text) ? " mention" : "") + ((S.pins[m.room] || []).includes(m.id) ? " pinnedmsg" : "") });
  li.dataset.id = m.id;
  const hiddenMsg = S.blocks.has(m.author) && !S.shown.has(m.id);
  if (m.reply) {
    const rp = el("div", { className: "replyto" });
    if (m.reply.gone) rp.append(el("span", { textContent: "Original message was deleted" }));
    else {
      const rauth = authorOf(m, m.reply);
      rp.append(avatar(rauth, "xs"), nameEl(rauth), el("span", { textContent: S.blocks.has(m.reply.author) ? "Blocked message" : m.reply.text.replace(/\s+/g, " ") }));
      rp.onclick = () => jumpTo(m.reply.id);
    }
    li.append(el("span"), rp);
  }
  if (cont) li.append(el("span", { className: "side", textContent: fmtTime(m.at) }));
  else {
    const av = avatar(p);
    av.onclick = () => (p.anon ? anonCard(p, av) : profileCard(p.id, av));
    li.append(av);
  }
  const body = el("div", { className: "body" });
  if (!cont) {
    const n = nameEl(p);
    n.onclick = () => (p.anon ? anonCard(p, n) : profileCard(p.id, n));
    const chip = p.realAnon ? el("span", { className: "role anon", textContent: m.author === S.me.id ? `Sent anonymously as ${roleWord(m.anonRole)}` : `Anonymous, shows as ${roleWord(m.anonRole)}`, title: "Only you can see who this is" }) : null;
    body.append(el("div", { className: "top" }, n, p.anon ? null : roleEl(p), chip, el("time", { textContent: fmtWhen(m.at), title: new Date(m.at).toLocaleString() })));
  }
  const text = el("div", { className: "text" });
  if (hiddenMsg) {
    li.classList.add("hidden");
    text.append("Message from someone you blocked. ", el("button", { type: "button", textContent: "Show", onclick: () => { S.shown.add(m.id); drawFeed(); } }));
  } else {
    text.append(richText(m.text));
    if (m.edited) text.append(el("span", { className: "edited", textContent: "(edited)", title: "Edited " + fmtWhen(m.edited) }));
  }
  body.append(text);
  li.append(body);
  const reacts = el("div", { className: "reacts" });
  for (const [emoji, users] of Object.entries(m.reactions || {})) {
    if (!users.length) continue;
    const mine = users.includes(S.me.id);
    const b = el("button", { type: "button", className: "react" + (mine ? " mine" : ""), title: users.map((u) => (u === ANON ? "Anonymous" : person(u).name)).join(", ") }, emoji, el("b", { textContent: users.length }));
    b.setAttribute("aria-pressed", mine);
    b.onclick = () => call("react", { id: m.id, emoji, on: !mine }).catch(fail);
    reacts.append(b);
  }
  li.append(reacts);
  // hover tools
  const tools = el("div", { className: "tools" });
  tools.append(iconBtn("smile", "Add reaction", (e) => emojiPop(e.currentTarget, (emoji) => call("react", { id: m.id, emoji, on: true }).catch(fail), true)));
  tools.append(iconBtn("reply", "Reply", () => setMode({ kind: "reply", id: m.id })));
  if (m.author === S.me.id) tools.append(iconBtn("edit", "Edit", () => setMode({ kind: "edit", id: m.id })));
  tools.append(iconBtn("more", "More", (e) => messageMenu(m, e.currentTarget)));
  li.append(tools);
  return li;
}
function canDelete(m) {
  if (m.author === S.me.id) return true;
  const mine = myRank(), theirs = rankOf(m.author);
  return theirs < mine && ((m.room[0] === "c" && mine >= RANK.mod) || mine >= RANK.admin);
}
function messageMenu(m, anchor) {
  const items = [
    ["reply", "Reply", () => setMode({ kind: "reply", id: m.id })],
    ["copy", "Copy text", () => navigator.clipboard?.writeText(m.text).then(() => toast("Copied"), () => toast("Couldn't copy"))],
  ];
  if (m.author === S.me.id) items.push(["edit", "Edit message", () => setMode({ kind: "edit", id: m.id })]);
  const pinned = (S.pins[m.room] || []).includes(m.id);
  if (m.room[0] === "g" || myRank() >= RANK.mod) items.push(["pin", pinned ? "Unpin message" : "Pin message", () => call("pin", { id: m.id, on: !pinned }).then(() => toast(pinned ? "Unpinned" : "Pinned. Find it with the Pinned button at the top.")).catch(fail)]);
  if (m.author !== S.me.id) items.push(["flag", "Report message", () => reportMessage(m)]);
  if (canDelete(m)) items.push(["trash", "Delete message", () => deleteMessage(m), "danger"]);
  menuPop(anchor, items);
  li(m.id)?.classList.add("picked");
}
const li = (id) => $("msgs").querySelector(`[data-id="${id}"]`);
function jumpTo(id) {
  const node = li(id);
  if (!node) return toast("That message is further back. Scroll up to load older messages.");
  node.scrollIntoView({ block: "center", behavior: "smooth" });
  node.classList.remove("flash");
  void node.offsetWidth;
  node.classList.add("flash");
}
function drawTyping() {
  const now = Date.now();
  const tm = S.typing.get(S.room);
  const who = tm ? [...tm].filter(([id, until]) => until > now && id !== S.me?.id).map(([id]) => (id === ANON ? "Someone" : person(id).name)) : [];
  const box = $("typing");
  if (!who.length) return box.replaceChildren();
  const dots = el("span", { className: "dots" }, el("i"), el("i"), el("i"));
  if (who.length > 3) return box.replaceChildren(dots, "Several people are typing");
  const parts = [dots];
  who.forEach((n, i) => { if (i) parts.push(i === who.length - 1 ? " and " : ", "); parts.push(el("b", { textContent: n })); });
  parts.push(who.length === 1 ? " is typing" : " are typing");
  box.replaceChildren(...parts);
}
setInterval(drawTyping, 1500);

// ---------- moving around ----------
async function openRoom(key, force = false) {
  if (!roomExists(key)) return;
  const same = S.room === key && S.view === "chat";
  S.room = key;
  S.view = "chat";
  try { localStorage.setItem("lookout-chat-room", key); } catch {}
  $("reportsview").hidden = true;
  $("feed").hidden = $("composer").hidden = false;
  $("app").classList.remove("showside");
  if (!same) setMode(null);
  drawHead(); drawRooms(); drawPeople(); drawTyping();
  if (!S.rooms.has(key)) {
    S.rooms.set(key, { list: [], more: true, loaded: false });
    drawFeed({ keepBottom: true });
    try {
      const out = await call("history", { room: key });
      const r = S.rooms.get(key);
      if (!r) return;
      const seen = new Set(r.list.map((x) => x.id));
      r.list = [...out.msgs.filter((x) => !seen.has(x.id)), ...r.list].sort((a, b) => a.id - b.id);
      r.more = out.more;
      r.loaded = true;
    } catch (e) { S.rooms.delete(key); return fail(e); }
  }
  if (S.room !== key) return;
  drawFeed({ keepBottom: true });
  markRead();
  if (matchMedia("(pointer: fine)").matches && !$("input").disabled) $("input").focus({ preventScroll: true });
}
let loadingOlder = false;
async function loadOlder() {
  const key = S.room, r = S.rooms.get(key);
  if (!r || !r.more || loadingOlder || !r.list.length) return;
  loadingOlder = true;
  try {
    const out = await call("history", { room: key, before: r.list[0].id });
    r.list = [...out.msgs, ...r.list];
    r.more = out.more;
    if (S.room === key) drawFeed({ keepTop: true });
  } catch (e) { fail(e); } finally { loadingOlder = false; }
}
let readTimer;
function markRead() {
  clearTimeout(readTimer);
  readTimer = setTimeout(() => {
    const key = S.room, last = S.lasts[key] || 0;
    if (!key || S.view !== "chat" || !atBottom() || document.hidden || last <= (S.reads[key] || 0)) return;
    S.reads[key] = last;
    call("read", { room: key, id: last }).catch(() => {});
    drawRooms(); updateTitle();
  }, 400);
}
feed.addEventListener("scroll", () => {
  $("jump").hidden = atBottom();
  if (atBottom()) markRead();
  if (feed.scrollTop < 150) loadOlder();
}, { passive: true });
$("jump").onclick = () => { feed.scrollTo({ top: feed.scrollHeight, behavior: "smooth" }); };
document.addEventListener("visibilitychange", markRead);
function updateTitle() {
  const n = [...Object.keys(S.lasts)].filter((k) => roomExists(k) && unread(k) && (k[0] === "g")).length;
  const label = n ? `Chat (${n})` : "Chat";
  try { if (embedded) window.parent.lookoutChatTitle?.(window, label); } catch {}
}

// ---------- writing ----------
const input = $("input");
function grow() { input.style.height = "auto"; input.style.height = Math.min(input.scrollHeight, 192) + "px"; }
let typedAt = 0;
input.addEventListener("input", () => {
  grow();
  if (input.value.trim() && Date.now() - typedAt > 2500 && S.mode?.kind !== "edit") { typedAt = Date.now(); call("typing", { room: S.room }).catch(() => {}); }
});
input.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
  else if (e.key === "Escape" && S.mode) { e.preventDefault(); setMode(null); }
  else if (e.key === "ArrowUp" && !input.value) {
    const mine = [...(S.rooms.get(S.room)?.list || [])].reverse().find((m) => m.author === S.me.id);
    if (mine) { e.preventDefault(); setMode({ kind: "edit", id: mine.id }); }
  }
});
$("sendform").onsubmit = (e) => { e.preventDefault(); send(); };
async function send() {
  const text = input.value.trim();
  if (!text || !S.room) return;
  const mode = S.mode;
  const old = input.value;
  input.value = ""; grow();
  setMode(null, true);
  try {
    if (mode?.kind === "edit") await call("edit", { id: mode.id, text });
    else await call("send", { room: S.room, text, reply: mode?.kind === "reply" ? mode.id : null });
  } catch (err) {
    input.value = old; grow();
    if (mode) setMode(mode, true);
    fail(err);
  }
}
function setMode(mode, keepText = false) {
  const wasEdit = S.mode?.kind === "edit";
  S.mode = mode;
  for (const n of $("msgs").querySelectorAll(".picked")) n.classList.remove("picked");
  if (!mode) {
    $("bar").hidden = true;
    if (wasEdit && !keepText) { input.value = ""; grow(); }
    return;
  }
  const m = S.rooms.get(S.room)?.list.find((x) => x.id === mode.id);
  if (!m) return setMode(null);
  $("bar").hidden = false;
  if (mode.kind === "reply") $("bartext").replaceChildren("Replying to ", el("b", { textContent: person(m.author).name }));
  else {
    $("bartext").replaceChildren(el("b", { textContent: "Editing message" }), " · Enter to save, Esc to cancel");
    if (!keepText) { input.value = m.text; grow(); }
  }
  li(m.id)?.classList.add("picked");
  input.focus();
  if (mode.kind === "edit") input.setSelectionRange(input.value.length, input.value.length);
}
$("barx").innerHTML = svg("x");
$("barx").onclick = () => setMode(null);
$("sendbtn").innerHTML = svg("send");
$("emojibtn").innerHTML = svg("smile");
$("emojibtn").onclick = (e) => emojiPop(e.currentTarget, (emoji) => {
  const at = input.selectionStart ?? input.value.length;
  input.setRangeText(emoji, at, input.selectionEnd ?? at, "end");
  input.focus(); grow();
});

// ---------- pop-ups ----------
const pop = $("pop");
let popAnchor = null;
function place(anchor) {
  pop.hidden = false;
  const a = anchor.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
  let x = Math.min(a.right - w, innerWidth - w - 8);
  if (x < 8) x = Math.min(a.left, innerWidth - w - 8);
  let y = a.bottom + 6;
  if (y + h > innerHeight - 8) y = Math.max(8, a.top - h - 6);
  pop.style.left = Math.max(8, x) + "px";
  pop.style.top = y + "px";
  popAnchor = anchor;
}
function closePop() {
  pop.hidden = true;
  pop.replaceChildren();
  popAnchor = null;
  if (S.mode?.kind !== "reply" && S.mode?.kind !== "edit") for (const n of $("msgs").querySelectorAll(".picked")) n.classList.remove("picked");
}
document.addEventListener("pointerdown", (e) => { if (!pop.hidden && !pop.contains(e.target) && !popAnchor?.contains(e.target)) closePop(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !pop.hidden) { closePop(); e.stopPropagation(); } }, true);
function menuPop(anchor, items) {
  pop.className = "";
  pop.replaceChildren(...items.map((it) => {
    if (it === "-") return el("hr");
    if (typeof it === "string") return el("div", { className: "label", textContent: it });
    const [icon, label, fn, cls] = it;
    const b = el("button", { type: "button", className: "item" + (cls ? " " + cls : ""), innerHTML: icon ? svg(icon) : "" });
    b.append(label);
    b.onclick = () => { closePop(); fn(); };
    return b;
  }));
  place(anchor);
  pop.querySelector("button")?.focus();
}
function emojiPop(anchor, pick, quickFirst = false) {
  pop.className = "";
  const grid = el("div", { className: "emojis" });
  for (const e of quickFirst ? [...QUICK, ...EMOJI.filter((x) => !QUICK.includes(x))] : EMOJI) {
    grid.append(el("button", { type: "button", textContent: e, title: e, onclick: () => { closePop(); pick(e); } }));
  }
  pop.replaceChildren(grid);
  place(anchor);
  const li0 = anchor.closest(".msg");
  li0?.classList.add("picked");
}
function profileCard(id, anchor) {
  const p = person(id);
  if (!S.people.has(id)) return;
  pop.className = "card";
  const head = el("div", { className: "head" }, avatar(p, "big", true), el("div", {}, nameEl(p, "b"), " ", roleEl(p)),
    el("small", { textContent: (p.hidden ? "Runs Lookout" : p.online ? "Online" : "Offline") + (p.muted > Date.now() ? ` · Timed out until ${fmtTime(p.muted)}` : "") + (S.me.role === "owner" && S.priority.has(id) ? " · Has priority access" : "") }));
  const kids = [head];
  const add = (icon, label, fn, cls) => {
    const b = el("button", { type: "button", className: "item" + (cls ? " " + cls : ""), innerHTML: svg(icon) });
    b.append(label);
    b.onclick = () => { closePop(); fn(); };
    kids.push(b);
  };
  if (id !== S.me.id) {
    if (!p.hidden) add("chat", "Message", () => startDm(id));
    if (S.me.role === "owner") {
      const has = S.priority.has(id);
      add("bolt", has ? "Remove priority access" : "Give priority access", () => call("priority", { user: id, on: !has }).then(() => {
        if (has) S.priority.delete(id); else S.priority.add(id);
        toast(has ? `${p.name} no longer has priority access` : `${p.name} has priority access now. Their Lookout will offer to switch them over.`);
      }).catch(fail));
    }
    const g = S.room?.[0] === "g" ? S.groups.get(Number(S.room.slice(1))) : null;
    if (g && g.owner === S.me.id && g.members.includes(id)) add("leave", "Remove from group", () => call("group.remove", { id: g.id, user: id }).catch(fail), "danger");
    add("block", S.blocks.has(id) ? "Unblock" : "Block", () => toggleBlock(id));
    const mine = myRank(), theirs = rankOf(id);
    if (theirs < mine && mine >= RANK.mod) {
      kids.push(el("hr"), el("div", { className: "label", textContent: "Moderation" }));
      if (p.muted > Date.now()) add("clock", "End time-out", () => call("mute", { user: id, minutes: 0 }).catch(fail));
      else add("clock", "Time out", () => timeoutMenu(id, anchor));
      if (mine >= RANK.admin) {
        for (const role of ["admin", "mod", "member"]) {
          if (role === p.role || RANK[role] >= mine) continue;
          add("shield", role === "member" ? "Remove role" : `Make ${ROLE_NAME[role]}`, () => call("role", { user: id, role }).then(() => toast(`${p.name} is now ${role === "member" ? "a member" : (role === "admin" ? "an " : "a ") + ROLE_NAME[role]}`)).catch(fail));
        }
        if (p.banned) add("block", "Unban from chat", () => call("ban", { user: id, on: false }).then(() => toast(`${p.name} can use the chat again`)).catch(fail));
        else add("block", "Ban from chat", () => confirmBox(`Ban ${p.name} from the chat?`, "They won't be able to open the chat until you unban them. Banned people show at the top of the member list for admins.", "Ban", () => call("ban", { user: id, on: true }).catch(fail)), "danger");
      }
    }
  }
  pop.replaceChildren(...kids);
  place(anchor);
}
async function pinnedPop(anchor) {
  pop.className = "card pins";
  pop.replaceChildren(el("div", { className: "label", textContent: "Pinned messages" }), el("p", { className: "empty", textContent: "Loading" }));
  place(anchor);
  let msgs;
  try { msgs = (await call("pins", { room: S.room })).msgs; } catch (e) { return fail(e); }
  if (pop.hidden) return;
  const kids = [el("div", { className: "label", textContent: "Pinned messages" })];
  if (!msgs.length) kids.push(el("p", { className: "empty", textContent: "Nothing pinned." }));
  for (const m of msgs) {
    const a = authorOf(m);
    const b = el("button", { type: "button", className: "pinned" }, el("span", { className: "pinwho" }, nameEl(a), el("time", { textContent: fmtWhen(m.at) })), el("span", { className: "pintext", textContent: m.text }));
    b.onclick = () => { closePop(); jumpTo(m.id); };
    kids.push(b);
  }
  pop.replaceChildren(...kids);
  place(anchor);
}
function anonCard(p, anchor) {
  pop.className = "card";
  pop.replaceChildren(el("div", { className: "head" }, avatar(p, "big"), el("div", {}, nameEl(p, "b")),
    el("small", { textContent: "This person is posting anonymously. If they break the rules, report the message and the mods can deal with it." })));
  place(anchor);
}
function timeoutMenu(id, anchor) {
  const name = person(id).name;
  menuPop(anchor, [`Time out ${name} for`, ...[[5, "5 minutes"], [60, "1 hour"], [1440, "1 day"], [10080, "1 week"]].map(([min, label]) =>
    ["clock", label, () => call("mute", { user: id, minutes: min }).then(() => toast(`${name} is timed out for ${label}`)).catch(fail)])]);
}
async function toggleBlock(id) {
  const on = !S.blocks.has(id);
  try {
    await call("block", { user: id, on });
    if (on) S.blocks.add(id); else S.blocks.delete(id);
    toast(on ? `Blocked ${person(id).name}. Their messages are hidden, and they can't add you to group chats.` : `Unblocked ${person(id).name}`);
    drawFeed();
  } catch (e) { fail(e); }
}
async function startDm(id) {
  try {
    const out = await call("group.create", { people: [id], name: "" });
    await waitFor(() => S.groups.has(out.id));
    openRoom("g" + out.id);
  } catch (e) { fail(e); }
}
const waitFor = (test, ms = 3000) => new Promise((done) => { const t0 = Date.now(); const tick = () => (test() || Date.now() - t0 > ms ? done() : setTimeout(tick, 50)); tick(); });

// ---------- dialogs ----------
const dlg = $("dlg");
function dialog(build) {
  dlg.replaceChildren();
  build(dlg);
  dlg.showModal();
}
function confirmBox(title, text, okLabel, fn) {
  dialog((d) => {
    const ok = el("button", { type: "button", className: "btn main", textContent: okLabel, onclick: () => { dlg.close(); fn(); } });
    if (/delete|ban|leave|remove/i.test(okLabel)) ok.className = "btn danger";
    d.append(el("h2", { textContent: title }), el("p", { textContent: text }),
      el("div", { className: "row" }, el("button", { type: "button", className: "btn", textContent: "Cancel", onclick: () => dlg.close() }), ok));
    ok.focus();
  });
}
function deleteMessage(m) {
  const mine = m.author === S.me.id;
  confirmBox("Delete this message?", mine ? "It will be gone for everyone." : `This removes ${person(m.author).name}'s message for everyone.`, "Delete", () => call("delete", { id: m.id }).catch(fail));
}
function reportMessage(m) {
  confirmBox("Report this message?", `The owner and mods will see what ${person(m.author).name} wrote and can remove it. They won't be told who reported it.`, "Report", () =>
    call("report", { id: m.id }).then(() => toast("Thanks. The mods will take a look.")).catch(fail));
}
function groupDialog(g = null) {
  const others = [...S.people.values()].filter((p) => p.id !== S.me.id && !p.hidden && !(g && g.members.includes(p.id))).sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name));
  dialog((d) => {
    const chosen = new Set();
    const name = el("input", { type: "text", maxLength: 40, placeholder: "Optional", id: "gname" });
    const search = el("input", { type: "search", placeholder: "Search people", id: "gsearch" });
    const list = el("div", { className: "picklist" });
    const problem = el("p", { className: "problem", role: "alert" });
    const room = (g ? 10 - g.members.length : 9);
    const draw = () => {
      const f = search.value.trim().toLowerCase();
      list.replaceChildren(...others.filter((p) => !f || p.name.toLowerCase().includes(f)).map((p) => {
        const box = el("input", { type: "checkbox", checked: chosen.has(p.id) });
        box.onchange = () => {
          if (box.checked && chosen.size >= room) { box.checked = false; problem.textContent = `Group chats can have up to 10 people.`; return; }
          box.checked ? chosen.add(p.id) : chosen.delete(p.id);
          problem.textContent = "";
          go.textContent = g ? `Add ${chosen.size || ""}`.trim() : chosen.size > 1 || name.value.trim() ? "Create group chat" : "Start chat";
        };
        return el("label", {}, box, avatar(p, "sm", true), nameEl(p));
      }));
      if (!list.childElementCount) list.append(el("p", { className: "empty", textContent: others.length ? "Nobody matches that." : "Everyone's already here." }));
    };
    search.oninput = draw;
    const go = el("button", { type: "button", className: "btn main", textContent: g ? "Add" : "Start chat" });
    go.onclick = async () => {
      if (!chosen.size) { problem.textContent = "Pick at least one person."; return; }
      go.disabled = true;
      try {
        const out = g ? await call("group.add", { id: g.id, people: [...chosen] }) : await call("group.create", { people: [...chosen], name: name.value });
        dlg.close();
        await waitFor(() => S.groups.has(out.id));
        openRoom("g" + out.id);
      } catch (e) { problem.textContent = e.message; } finally { go.disabled = false; }
    };
    d.append(el("h2", { textContent: g ? `Add people to ${groupTitle(g)}` : "New group chat" }),
      el("p", { textContent: g ? "They'll see messages from now on." : "Pick one person for a private chat, or a few for a group. Up to 10 people." }));
    if (!g) d.append(el("label", { htmlFor: "gname", textContent: "Group name" }), name);
    d.append(el("label", { htmlFor: "gsearch", textContent: "People" }), search, list, problem,
      el("div", { className: "row" }, el("button", { type: "button", className: "btn", textContent: "Cancel", onclick: () => dlg.close() }), go));
    draw();
    setTimeout(() => (g ? search : name).focus(), 30);
  });
}
function renameGroup(g) {
  dialog((d) => {
    const name = el("input", { type: "text", maxLength: 40, value: g.name, id: "rname", placeholder: "No name" });
    const problem = el("p", { className: "problem", role: "alert" });
    const save = el("button", { type: "button", className: "btn main", textContent: "Save" });
    save.onclick = () => call("group.rename", { id: g.id, name: name.value }).then(() => dlg.close(), (e) => { problem.textContent = e.message; });
    name.onkeydown = (e) => { if (e.key === "Enter") save.click(); };
    d.append(el("h2", { textContent: "Rename group chat" }), el("label", { htmlFor: "rname", textContent: "Name" }), name, problem,
      el("div", { className: "row" }, el("button", { type: "button", className: "btn", textContent: "Cancel", onclick: () => dlg.close() }), save));
    setTimeout(() => name.select(), 30);
  });
}
function leaveGroup(g) {
  confirmBox(`Leave ${groupTitle(g)}?`, "You won't see new messages unless someone adds you back.", "Leave", () => call("group.leave", { id: g.id }).catch(fail));
}
function channelDialog(c = null, category = "Chat") {
  dialog((d) => {
    const cats = [...new Set(S.channels.map((x) => x.category))];
    const name = el("input", { type: "text", maxLength: 32, value: c?.name || "", id: "cname", placeholder: "new-channel" });
    const topic = el("input", { type: "text", maxLength: 120, value: c?.topic || "", id: "ctopic", placeholder: "What it's for" });
    const cat = el("input", { type: "text", maxLength: 24, value: c?.category || category, id: "ccat", autocomplete: "off" });
    cat.setAttribute("list", "catlist");
    const datalist = el("datalist", { id: "catlist" }, ...cats.map((x) => el("option", { value: x })));
    const locked = el("input", { type: "checkbox", checked: !!c?.locked, id: "clock" });
    const slow = el("select", { id: "cslow" }, ...[[0, "Off"], [5, "5 seconds"], [10, "10 seconds"], [30, "30 seconds"], [60, "1 minute"], [300, "5 minutes"]].map(([v, l]) => el("option", { value: v, textContent: l, selected: (c?.slowmode || 0) === v })));
    const problem = el("p", { className: "problem", role: "alert" });
    const save = el("button", { type: "button", className: "btn main", textContent: c ? "Save" : "Create channel" });
    save.onclick = () => call("channel.save", { id: c?.id, name: name.value, topic: topic.value, category: cat.value, locked: locked.checked, slowmode: Number(slow.value) })
      .then(() => dlg.close(), (e) => { problem.textContent = e.message; });
    const row = el("div", { className: "row" });
    if (c) {
      const del = el("button", { type: "button", className: "btn danger left", textContent: "Delete" });
      del.onclick = () => { dlg.close(); confirmBox(`Delete #${c.name}?`, "All of its messages will be deleted too. This can't be undone.", "Delete channel", () => call("channel.delete", { id: c.id }).catch(fail)); };
      row.append(del, iconBtn("up", "Move up", () => call("channel.move", { id: c.id, dir: -1 }).catch(fail)), iconBtn("down", "Move down", () => call("channel.move", { id: c.id, dir: 1 }).catch(fail)));
    }
    row.append(el("button", { type: "button", className: "btn", textContent: "Cancel", onclick: () => dlg.close() }), save);
    d.append(el("h2", { textContent: c ? `Edit #${c.name}` : "New channel" }),
      el("label", { htmlFor: "cname", textContent: "Name" }), name,
      el("label", { htmlFor: "ctopic", textContent: "Topic" }), topic,
      el("label", { htmlFor: "ccat", textContent: "Category" }), cat, datalist,
      el("label", { htmlFor: "cslow", textContent: "Slow mode" }), slow,
      el("label", { className: "check" }, locked, "Only admins can post"), problem, row);
    setTimeout(() => name.focus(), 30);
  });
}

// ---------- reports (mods, admins, owner) ----------
async function showReports() {
  S.view = "reports";
  $("app").classList.remove("showside");
  $("feed").hidden = $("composer").hidden = $("jump").hidden = true;
  const box = $("reportsview");
  box.hidden = false;
  $("headicon").innerHTML = svg("shield");
  $("title").textContent = "Reports";
  $("topic").textContent = "Messages people flagged";
  $("headactions").replaceChildren();
  drawRooms(); drawPeople();
  let list;
  try { list = (await call("reports")).reports; } catch (e) { return fail(e); }
  if (S.view !== "reports") return;
  const kids = [el("h2", { id: "reportstitle", textContent: "Reports" }), el("p", { textContent: list.length ? "Delete the message if it breaks the rules, or dismiss the report." : "Nothing reported right now." })];
  for (const r of list) {
    const author = r.author === ANON ? { id: ANON, name: `${roleWord(r.anonRole)} (anonymous)`, role: r.anonRole || "member" } : person(r.author);
    const card = el("div", { className: "report" },
      el("div", {}, nameEl(author, "b"), el("small", { textContent: `${r.anon && r.author !== ANON ? ` (posted anonymously as ${roleWord(r.anonRole)})` : ""}  in ${r.where} · ${fmtWhen(r.at)} · reported by ${person(r.reporter).name}` })),
      el("div", { className: "text", textContent: r.text }));
    const row = el("div", { className: "row" });
    if (r.still) row.append(el("button", { type: "button", className: "btn danger", textContent: "Delete message", onclick: () => call("report.done", { id: r.id, remove: true }).then(showReports, fail) }));
    else row.append(el("small", { textContent: "Already deleted" }));
    if (r.canMute) row.append(el("button", { type: "button", className: "btn", textContent: "Time out 1 hour", onclick: () => call("report.mute", { id: r.id }).then(() => toast(`${author.name} is timed out for 1 hour`), fail) }));
    row.append(el("button", { type: "button", className: "btn", textContent: "Dismiss", onclick: () => call("report.done", { id: r.id }).then(showReports, fail) }));
    card.append(row);
    kids.push(card);
  }
  box.replaceChildren(...kids);
}

// ---------- layout buttons ----------
$("menubtn").innerHTML = svg("menu");
$("menubtn").onclick = () => $("app").classList.toggle("showside");
$("peoplebtn").innerHTML = svg("people");
function peopleShown() {
  try { return localStorage.getItem("lookout-chat-people") !== "off"; } catch { return true; }
}
$("peoplebtn").onclick = () => {
  if (matchMedia("(max-width: 1100px)").matches) {
    const on = $("app").classList.toggle("showpeople");
    $("peoplebtn").setAttribute("aria-pressed", on);
    return;
  }
  const on = $("app").classList.toggle("nopeople");
  try { localStorage.setItem("lookout-chat-people", on ? "off" : "on"); } catch {}
  $("peoplebtn").setAttribute("aria-pressed", !on);
};
if (!peopleShown()) $("app").classList.add("nopeople");
$("peoplebtn").setAttribute("aria-pressed", peopleShown());
document.addEventListener("pointerdown", (e) => {
  const app = $("app");
  if (app.classList.contains("showside") && !$("side").contains(e.target) && !$("menubtn").contains(e.target)) app.classList.remove("showside");
  if (app.classList.contains("showpeople") && !$("people").contains(e.target) && !$("peoplebtn").contains(e.target) && !pop.contains(e.target)) app.classList.remove("showpeople");
});

connect();
