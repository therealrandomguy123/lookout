// Lookout chat: one shared server with channels that everyone is in, plus group chats.
// It runs on the open (friends') site. The owner joins from the private site, which
// passes their connection through with the admin key; the owner is person number 0.
import crypto from "node:crypto";
import { WebSocketServer } from "ws";

const RANK = { owner: 4, admin: 3, mod: 2, member: 1 };
const MAX_TEXT = 2000;
const GROUP_MAX = 10;
const GROUPS_PER_PERSON = 25;
const PAGE = 50;
const KEEP = 5000; // newest messages kept per channel or group chat
const SYSTEM = -1; // author of "so-and-so joined" lines
const ANON = -2; // what everyone but the owner sees instead of an anonymous person's number
const OWNER_ID = 0;
const MUTES = [0, 5, 60, 1440, 10080]; // minutes
const emojiOk = (e) => typeof e === "string" && e.length > 0 && e.length <= 16 && /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(e) && !/[<>&"'\s]/.test(e);
const cleanName = (s, max) => String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, max);
const channelName = (s) => cleanName(s, 32).toLowerCase().replace(/\s+/g, "-").replace(/[^\p{L}\p{N}_-]/gu, "").replace(/-+/g, "-").replace(/^-|-$/g, "");

const SEED = [
  ["Info", "announcements", "News from the owner", true],
  ["Info", "rules", "Read these first", true],
  ["Chat", "general", "Talk about anything", false],
  ["Chat", "off-topic", "Memes, random stuff", false],
  ["Chat", "gaming", "Games, clips, finding people to play with", false],
  ["Lookout", "site-help", "A site not working? Ask here", false],
  ["Lookout", "suggestions", "Ideas for Lookout", false],
];
const RULES = `Welcome! A few rules so this stays fun for everyone:
1. Be kind. No bullying, hate or threats.
2. No spam or flooding.
3. Don't share anyone's personal info (addresses, phone numbers, photos of people), and never post passwords.
4. Keep it appropriate for everyone.
5. If something's wrong, use Report on the message. Mods and the owner have the final say.`;

export function makeChat({ query: q, secret = () => null, onPriority = async () => {}, priorityIds = async () => new Set() }) {
  let starting = null;
  function ready() {
    starting ??= (async () => {
      await q(`create table if not exists chat_channels (
        id serial primary key, name text not null, topic text not null default '', category text not null default 'Chat',
        position int not null default 0, locked boolean not null default false, slowmode int not null default 0,
        created_at timestamptz not null default now())`);
      await q(`create table if not exists chat_groups (
        id serial primary key, name text not null default '', owner_id int not null, created_at timestamptz not null default now())`);
      await q(`create table if not exists chat_group_members (
        group_id int not null references chat_groups(id) on delete cascade, user_id int not null, primary key (group_id, user_id))`);
      await q(`create table if not exists chat_messages (
        id bigserial primary key, channel_id int references chat_channels(id) on delete cascade,
        group_id int references chat_groups(id) on delete cascade, author int not null, text text not null,
        reply_to bigint, created_at timestamptz not null default now(), edited_at timestamptz)`);
      await q(`create index if not exists chat_messages_channel on chat_messages (channel_id, id)`);
      await q(`create index if not exists chat_messages_group on chat_messages (group_id, id)`);
      await q(`create table if not exists chat_reactions (
        message_id bigint not null references chat_messages(id) on delete cascade, user_id int not null, emoji text not null,
        primary key (message_id, user_id, emoji))`);
      await q(`create table if not exists chat_people (
        user_id int primary key, role text not null default 'member', muted_until timestamptz, banned boolean not null default false)`);
      await q(`create table if not exists chat_reads (user_id int not null, room text not null, last_id bigint not null, primary key (user_id, room))`);
      await q(`create table if not exists chat_reports (
        id serial primary key, message_id bigint, reporter int not null, author int not null, text text not null,
        room text not null, created_at timestamptz not null default now(), unique (message_id, reporter))`);
      await q(`create table if not exists chat_blocks (user_id int not null, blocked int not null, primary key (user_id, blocked))`);
      await q(`alter table chat_messages add column if not exists anon boolean not null default false`);
      await q(`alter table chat_reactions add column if not exists anon boolean not null default false`);
      await q(`alter table chat_people add column if not exists anon boolean not null default false`);
      await q(`alter table chat_reports add column if not exists anon boolean not null default false`);
      await q(`create table if not exists chat_pins (
        room text not null, message_id bigint not null references chat_messages(id) on delete cascade,
        pinned_by int not null, pinned_at timestamptz not null default now(), primary key (room, message_id))`);
      const saved = (await q("select value from meta where name = 'chat_settings'")).rows[0];
      try { if (saved) Object.assign(settings, JSON.parse(saved.value)); } catch {}
      if (!(await q("select 1 from chat_channels limit 1")).rowCount) {
        let pos = 0;
        for (const [category, name, topic, locked] of SEED) {
          const id = (await q("insert into chat_channels (name, topic, category, position, locked) values ($1,$2,$3,$4,$5) returning id",
            [name, topic, category, pos++, locked])).rows[0].id;
          if (name === "rules") await q("insert into chat_messages (channel_id, author, text) values ($1, $2, $3)", [id, OWNER_ID, RULES]);
        }
      }
    })().catch((e) => { starting = null; throw e; });
    return starting;
  }

  // ---------- people ----------
  const people = new Map(); // id -> { id, name, role, mutedUntil, banned }
  let peopleAt = 0;
  async function loadPeople(force = false) {
    if (!force && Date.now() - peopleAt < 60_000) return;
    const users = (await q("select id, username from users")).rows;
    const extra = new Map((await q("select user_id, role, muted_until, banned, anon from chat_people")).rows.map((r) => [r.user_id, r]));
    const ownerName = (await q("select value from meta where name = 'chat_owner'")).rows[0]?.value;
    people.clear();
    const ownerAnon = !!extra.get(OWNER_ID)?.anon;
    if (ownerName) people.set(OWNER_ID, { id: OWNER_ID, name: ownerName, role: "owner", mutedUntil: 0, banned: false, anon: ownerAnon });
    for (const u of users) {
      const x = extra.get(u.id);
      people.set(u.id, { id: u.id, name: u.username, role: RANK[x?.role] && x.role !== "owner" ? x.role : "member", mutedUntil: x?.muted_until ? +x.muted_until : 0, banned: !!x?.banned, anon: !!x?.anon });
    }
    peopleAt = Date.now();
  }
  const rank = (id) => RANK[people.get(id)?.role] || 0;
  // Anonymous people look offline to everyone except themselves and the owner.
  const sees = (viewer, id) => viewer === id || viewer === OWNER_ID;
  // The owner stays out of everyone else's member list: nobody sees when they're online or can DM them.
  const hiddenFrom = (viewer, id) => id === OWNER_ID && viewer !== OWNER_ID;
  const pub = (p, viewer) => ({
    id: p.id, name: p.name, role: p.role, online: online.has(p.id) && (!p.anon || sees(viewer, p.id)) && !hiddenFrom(viewer, p.id),
    ...(hiddenFrom(viewer, p.id) ? { hidden: true } : {}),
    muted: p.mutedUntil > Date.now() ? p.mutedUntil : 0, banned: p.banned, ...(sees(viewer, p.id) && p.anon ? { anon: true } : {}),
  });
  const savePerson = (p) => q(`insert into chat_people (user_id, role, muted_until, banned, anon) values ($1,$2,$3,$4,$5)
    on conflict (user_id) do update set role = excluded.role, muted_until = excluded.muted_until, banned = excluded.banned, anon = excluded.anon`,
    [p.id, p.role, p.mutedUntil ? new Date(p.mutedUntil) : null, p.banned, !!p.anon]);
  // ---------- chat-wide settings: lockdown and the word filter ----------
  const settings = { lockdown: false, words: [] };
  const saveSettings = () => q(`insert into meta values ('chat_settings', $1) on conflict (name) do update set value = excluded.value`, [JSON.stringify(settings)]);
  const LEET = { 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t", "@": "a", $: "s", "!": "i" };
  const squash = (t) => String(t).toLowerCase().replace(/[013457@$!]/g, (c) => LEET[c]).replace(/[^\p{L}\p{N}\s]/gu, "");
  function blocked(text) {
    if (!settings.words.length) return false;
    const flat = squash(text), joined = flat.replace(/\s+/g, "");
    const words = new Set(flat.split(/\s+/));
    return settings.words.some((w) => (w.length >= 4 ? joined.includes(w) : words.has(w)));
  }
  const filterCheck = (myRank, ...texts) => {
    if (myRank < RANK.admin && texts.some((t) => t && blocked(t))) throw no("That has a word that isn't allowed here.");
  };

  // A tag like "Anonymous 4821" that stays the same for one person for one day.
  function tagOf(id) {
    const day = new Date().toISOString().slice(0, 10);
    const h = crypto.createHmac("sha256", secret() || "lookout").update(`anon:${id}:${day}`).digest();
    return String(1000 + (h.readUInt32BE(0) % 9000));
  }

  // ---------- rooms ----------
  let channels = [];
  async function loadChannels() {
    channels = (await q("select id, name, topic, category, position, locked, slowmode from chat_channels order by position, id")).rows;
  }
  const groupCache = new Map(); // group id -> { id, name, owner, members: Set }
  async function group(id) {
    if (!groupCache.has(id)) {
      const g = (await q("select id, name, owner_id from chat_groups where id = $1", [id])).rows[0];
      if (!g) return null;
      const members = new Set((await q("select user_id from chat_group_members where group_id = $1", [id])).rows.map((r) => r.user_id));
      groupCache.set(id, { id: g.id, name: g.name, owner: g.owner_id, members });
    }
    return groupCache.get(id);
  }
  const groupPub = (g) => ({ id: g.id, name: g.name, owner: g.owner, members: [...g.members] });
  // A room key is "c<channel id>" or "g<group id>".
  async function room(key, me) {
    const m = /^([cg])(\d{1,9})$/.exec(String(key));
    if (!m) return null;
    const id = Number(m[2]);
    if (m[1] === "c") {
      const c = channels.find((x) => x.id === id);
      return c ? { key: "c" + id, kind: "c", id, channel: c } : null;
    }
    const g = await group(id);
    return g && g.members.has(me) ? { key: "g" + id, kind: "g", id, group: g } : null;
  }
  const col = (r) => (r.kind === "c" ? "channel_id" : "group_id");

  // ---------- live connections ----------
  const sockets = new Set();
  const online = new Map(); // person id -> number of open connections
  const sendTo = (ws, msg) => { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); };
  // msg can be a function that builds what each person sees (for anonymous messages).
  function tell(r, msg, except) {
    const text = typeof msg === "function" ? null : JSON.stringify(msg);
    for (const ws of sockets) {
      if (ws === except || ws.readyState !== 1) continue;
      if (r.kind === "g" && !r.group.members.has(ws.me)) continue;
      if (text) ws.send(text);
      else { const m = msg(ws.me); if (m) ws.send(JSON.stringify(m)); }
    }
  }
  const tellAll = (msg) => {
    const text = typeof msg === "function" ? null : JSON.stringify(msg);
    for (const ws of sockets) if (ws.readyState === 1) ws.send(text || JSON.stringify(msg(ws.me)));
  };
  const tellPerson = (id, msg) => { for (const ws of sockets) if (ws.me === id) sendTo(ws, msg); };
  const tellMods = (msg) => { for (const ws of sockets) if (rank(ws.me) >= RANK.mod) sendTo(ws, msg); };

  // ---------- messages ----------
  async function shape(rows, me) {
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const reacts = (await q("select message_id, user_id, emoji, anon from chat_reactions where message_id = any($1::bigint[])", [ids])).rows;
    const replyIds = [...new Set(rows.map((r) => r.reply_to).filter(Boolean))];
    const replies = replyIds.length ? new Map((await q("select id, author, text, anon from chat_messages where id = any($1::bigint[])", [replyIds])).rows.map((r) => [String(r.id), r])) : new Map();
    return rows.map((r) => {
      const reactions = {}, hidden = {};
      for (const x of reacts) if (String(x.message_id) === String(r.id)) {
        (reactions[x.emoji] ||= []).push(x.user_id);
        if (x.anon) (hidden[x.emoji] ||= []).push(x.user_id);
      }
      const rep = r.reply_to ? replies.get(String(r.reply_to)) : null;
      return {
        id: Number(r.id), room: r.channel_id ? "c" + r.channel_id : "g" + r.group_id, author: r.author, text: r.text,
        at: +r.created_at, edited: r.edited_at ? +r.edited_at : 0, reactions, anon: !!r.anon, hidden,
        reply: r.reply_to ? (rep ? { id: Number(rep.id), author: rep.author, anon: !!rep.anon, text: rep.text.slice(0, 140) } : { id: Number(r.reply_to), gone: true }) : null,
      };
    });
  }
  // What one person is allowed to see of a message.
  function view(m, viewer) {
    const out = { ...m, reactions: {} };
    delete out.hidden;
    for (const [emoji, users] of Object.entries(m.reactions)) {
      const masked = m.hidden[emoji] || [];
      out.reactions[emoji] = users.map((u) => (masked.includes(u) && !sees(viewer, u) ? ANON : u));
    }
    if (m.anon) {
      out.anonTag = tagOf(m.author);
      out.anonRole = people.get(m.author)?.role || "member";
      if (!sees(viewer, m.author)) out.author = ANON;
    }
    if (m.reply?.anon) {
      out.reply = { ...m.reply, anonTag: tagOf(m.reply.author), anonRole: people.get(m.reply.author)?.role || "member" };
      if (!sees(viewer, m.reply.author)) out.reply.author = ANON;
    }
    return out;
  }
  let inserts = 0;
  async function prune(r) {
    if (++inserts % 100) return;
    await q(`delete from chat_messages where ${col(r)} = $1 and id < coalesce((select id from chat_messages where ${col(r)} = $1 order by id desc offset $2 limit 1), 0)`, [r.id, KEEP]);
  }
  async function post(r, author, text, replyTo = null, anon = false) {
    const row = (await q(`insert into chat_messages (${col(r)}, author, text, reply_to, anon) values ($1,$2,$3,$4,$5) returning *`, [r.id, author, text, replyTo, anon])).rows[0];
    const [m] = await shape([row]);
    tell(r, (viewer) => ({ t: "msg", m: view(m, viewer) }));
    prune(r).catch(() => {});
    return m;
  }

  // ---------- connecting ----------
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
  setInterval(() => {
    for (const ws of sockets) {
      if (ws.stale) { ws.terminate(); continue; }
      ws.stale = true;
      ws.ping();
    }
  }, 25_000).unref();

  async function welcome(ws, me) {
    await ready();
    const fresh = !people.has(me);
    await loadPeople(fresh);
    await loadChannels();
    const p = people.get(me);
    if (fresh && p) tellAll((viewer) => ({ t: "person", p: pub(p, viewer) }));
    if (!p) return ws.close(4003, "unknown");
    if (p.banned) { sendTo(ws, { t: "banned" }); return ws.close(4003, "banned"); }
    ws.me = me;
    ws.stale = false;
    ws.on("pong", () => { ws.stale = false; });
    sockets.add(ws);
    const was = online.get(me) || 0;
    online.set(me, was + 1);
    if (!was) tellAll((viewer) => ({ t: "presence", id: me, online: (!p.anon || sees(viewer, me)) && !hiddenFrom(viewer, me) }));
    ws.on("close", () => {
      sockets.delete(ws);
      const n = (online.get(me) || 1) - 1;
      if (n) online.set(me, n);
      else { online.delete(me); tellAll({ t: "presence", id: me, online: false }); }
    });
    ws.bucket = { n: 0, at: Date.now() };
    ws.on("message", (data) => {
      const now = Date.now();
      if (now - ws.bucket.at > 10_000) ws.bucket = { n: 0, at: now };
      if (++ws.bucket.n > 40) return sendTo(ws, { t: "re", ok: false, error: "Slow down a little." });
      let msg;
      try { msg = JSON.parse(data); } catch { return; }
      if (!msg || typeof msg !== "object") return;
      act(ws, msg).then(
        (out) => msg.rid && sendTo(ws, { t: "re", rid: msg.rid, ok: true, ...(out || {}) }),
        (e) => msg.rid && sendTo(ws, { t: "re", rid: msg.rid, ok: false, error: e.say || "Something went wrong. Try again." }),
      );
    });

    const groupIds = (await q("select group_id from chat_group_members where user_id = $1", [me])).rows.map((r) => r.group_id);
    const groups = [];
    for (const id of groupIds) { const g = await group(id); if (g) groups.push(groupPub(g)); }
    const lasts = {};
    for (const r of (await q("select channel_id, max(id) as id from chat_messages where channel_id is not null group by channel_id")).rows) lasts["c" + r.channel_id] = Number(r.id);
    if (groupIds.length) for (const r of (await q("select group_id, max(id) as id from chat_messages where group_id = any($1::int[]) group by group_id", [groupIds])).rows) lasts["g" + r.group_id] = Number(r.id);
    const reads = Object.fromEntries((await q("select room, last_id from chat_reads where user_id = $1", [me])).rows.map((r) => [r.room, Number(r.last_id)]));
    const blocks = (await q("select blocked from chat_blocks where user_id = $1", [me])).rows.map((r) => r.blocked);
    const reports = rank(me) >= RANK.mod ? Number((await q("select count(*)::int as n from chat_reports")).rows[0].n) : 0;
    const pri = me === OWNER_ID ? [...(await priorityIds())] : undefined;
    const pinRows = (await q("select room, message_id from chat_pins")).rows;
    const pins = {};
    for (const x of pinRows) if (x.room[0] === "c" || groupIds.includes(Number(x.room.slice(1)))) (pins[x.room] ||= []).push(Number(x.message_id));
    sendTo(ws, { t: "init", lockdown: settings.lockdown, pins, me: pub(p, me), people: [...people.values()].map((x) => pub(x, me)), channels, groups, lasts, reads, blocks, reports, priority: pri });
  }

  // ---------- what people can do ----------
  const no = (say) => Object.assign(new Error(say), { say });
  const slow = new Map(); // "person:channel" -> last post time
  const typingAt = new Map();
  async function act(ws, m, inside = false) {
    const me = ws.me;
    const p = people.get(me);
    if (!p || p.banned) throw no("You can't use the chat right now.");
    const myRank = rank(me);
    switch (m.t) {
      case "history": {
        const r = await room(m.room, me);
        if (!r) throw no("That chat isn't there anymore.");
        const before = Number(m.before) > 0 ? Number(m.before) : null;
        const rows = (await q(`select * from chat_messages where ${col(r)} = $1 ${before ? "and id < $3" : ""} order by id desc limit $2`,
          before ? [r.id, PAGE, before] : [r.id, PAGE])).rows.reverse();
        return { msgs: (await shape(rows)).map((x) => view(x, me)), more: rows.length === PAGE };
      }
      case "send": {
        const r = await room(m.room, me);
        if (!r) throw no("That chat isn't there anymore.");
        const text = String(m.text ?? "").replace(/\r/g, "").replace(/\n{4,}/g, "\n\n\n").trim();
        if (!text) throw no("Type a message first.");
        if (text.length > MAX_TEXT) throw no(`Messages can be up to ${MAX_TEXT} characters.`);
        if (p.mutedUntil > Date.now()) throw no(`You're timed out until ${new Date(p.mutedUntil).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}.`);
        if (r.kind === "c" && r.channel.locked && myRank < RANK.admin) throw no("Only admins can post here.");
        if (settings.lockdown && myRank < RANK.mod) throw no("The chat is paused right now. Try again later.");
        filterCheck(myRank, text);
        if (r.kind === "c" && r.channel.slowmode && myRank < RANK.mod) {
          const key = me + ":" + r.id, last = slow.get(key) || 0, wait = r.channel.slowmode * 1000 - (Date.now() - last);
          if (wait > 0) throw no(`Slow mode is on. Wait ${Math.ceil(wait / 1000)} more seconds.`);
          slow.set(key, Date.now());
        }
        let replyTo = null;
        if (m.reply) {
          const row = (await q(`select id from chat_messages where id = $1 and ${col(r)} = $2`, [Number(m.reply), r.id])).rows[0];
          replyTo = row ? row.id : null;
        }
        const msg = await post(r, me, text, replyTo, !!p.anon && r.kind === "c");
        await q(`insert into chat_reads values ($1,$2,$3) on conflict (user_id, room) do update set last_id = greatest(chat_reads.last_id, excluded.last_id)`, [me, r.key, msg.id]);
        return { id: msg.id };
      }
      case "edit": {
        const text = String(m.text ?? "").replace(/\r/g, "").trim();
        if (!text || text.length > MAX_TEXT) throw no(`Messages need 1 to ${MAX_TEXT} characters.`);
        if (settings.lockdown && myRank < RANK.mod) throw no("The chat is paused right now. Try again later.");
        filterCheck(myRank, text);
        const row = (await q("update chat_messages set text = $3, edited_at = now() where id = $1 and author = $2 returning *", [Number(m.id), me, text])).rows[0];
        if (!row) throw no("You can only edit your own messages.");
        const [msg] = await shape([row]);
        const r = await room(msg.room, me);
        if (r) tell(r, (viewer) => ({ t: "edit", m: view(msg, viewer) }));
        return;
      }
      case "delete": {
        const row = (await q("select * from chat_messages where id = $1", [Number(m.id)])).rows[0];
        if (!row) return;
        const key = row.channel_id ? "c" + row.channel_id : "g" + row.group_id;
        const mine = row.author === me;
        const allowed = mine || (row.channel_id && myRank >= RANK.mod && rank(row.author) < myRank) || (myRank >= RANK.admin && rank(row.author) < myRank);
        if (!allowed) throw no("You can't delete that message.");
        await q("delete from chat_messages where id = $1", [row.id]);
        const r = row.channel_id ? await room(key, me) : { kind: "g", group: await group(row.group_id) };
        if (r?.kind === "c" || r?.group) tell(r, { t: "del", id: Number(row.id), room: key });
        return;
      }
      case "react": {
        const row = (await q("select id, channel_id, group_id from chat_messages where id = $1", [Number(m.id)])).rows[0];
        if (!row) throw no("That message is gone.");
        const r = await room(row.channel_id ? "c" + row.channel_id : "g" + row.group_id, me);
        if (!r) throw no("That chat isn't there anymore.");
        if (!emojiOk(m.emoji)) throw no("Pick an emoji.");
        if (m.on) {
          const kinds = Number((await q("select count(distinct emoji)::int as n from chat_reactions where message_id = $1 and emoji <> $2", [row.id, m.emoji])).rows[0].n);
          if (kinds >= 20) throw no("That message has lots of reactions already.");
          await q("insert into chat_reactions (message_id, user_id, emoji, anon) values ($1,$2,$3,$4) on conflict do nothing", [row.id, me, m.emoji, !!p.anon && r.kind === "c"]);
        } else {
          const gone = (await q("delete from chat_reactions where message_id = $1 and user_id = $2 and emoji = $3 returning anon", [row.id, me, m.emoji])).rows[0];
          if (!gone) return;
          const hide = gone.anon;
          tell(r, (viewer) => ({ t: "react", id: Number(row.id), room: r.key, emoji: m.emoji, user: hide && !sees(viewer, me) ? ANON : me, on: false }));
          return;
        }
        const hide = !!p.anon && r.kind === "c";
        tell(r, (viewer) => ({ t: "react", id: Number(row.id), room: r.key, emoji: m.emoji, user: hide && !sees(viewer, me) ? ANON : me, on: true }));
        return;
      }
      case "typing": {
        const r = await room(m.room, me);
        const key = me + ":" + m.room;
        if (!r || Date.now() - (typingAt.get(key) || 0) < 2500) return;
        typingAt.set(key, Date.now());
        const hide = !!p.anon && r.kind === "c";
        tell(r, (viewer) => ({ t: "typing", room: r.key, id: hide && !sees(viewer, me) ? ANON : me }), ws);
        return;
      }
      case "read": {
        const r = await room(m.room, me);
        if (r && Number(m.id) > 0) await q(`insert into chat_reads values ($1,$2,$3) on conflict (user_id, room) do update set last_id = greatest(chat_reads.last_id, excluded.last_id)`, [me, r.key, Number(m.id)]);
        return;
      }

      // ----- group chats -----
      case "group.create": {
        const others = [...new Set((Array.isArray(m.people) ? m.people : []).map(Number))].filter((id) => id !== me && people.has(id));
        if (!others.length) throw no("Pick at least one person.");
        if (!inside && others.some((id) => hiddenFrom(me, id))) throw no("The owner doesn't take messages.");
        if (others.length + 1 > GROUP_MAX) throw no(`Group chats can have up to ${GROUP_MAX} people.`);
        const blockedBy = (await q("select user_id from chat_blocks where blocked = $1 and user_id = any($2::int[])", [me, others])).rows.map((r) => r.user_id);
        if (blockedBy.length) throw no(`${people.get(blockedBy[0]).name} isn't taking messages from you.`);
        const name = cleanName(m.name, 40);
        filterCheck(myRank, name);
        if (others.length === 1 && !name) { // a plain DM: reuse the one you already have
          const old = (await q(`select g.id from chat_groups g where g.name = '' and
            (select count(*) from chat_group_members x where x.group_id = g.id) = 2 and
            exists (select 1 from chat_group_members x where x.group_id = g.id and x.user_id = $1) and
            exists (select 1 from chat_group_members x where x.group_id = g.id and x.user_id = $2) limit 1`, [me, others[0]])).rows[0];
          if (old) return { id: old.id };
        }
        const mine = Number((await q("select count(*)::int as n from chat_groups where owner_id = $1", [me])).rows[0].n);
        if (mine >= GROUPS_PER_PERSON) throw no("You've made lots of group chats. Leave some old ones first.");
        const id = (await q("insert into chat_groups (name, owner_id) values ($1,$2) returning id", [name, me])).rows[0].id;
        for (const u of [me, ...others]) await q("insert into chat_group_members values ($1,$2)", [id, u]);
        const g = await group(id);
        for (const u of g.members) tellPerson(u, { t: "group", g: groupPub(g) });
        return { id };
      }
      case "group.add": {
        const r = await room("g" + Number(m.id), me);
        if (!r) throw no("You're not in that group chat.");
        const add = [...new Set((Array.isArray(m.people) ? m.people : []).map(Number))].filter((id) => people.has(id) && !r.group.members.has(id));
        if (!add.length) throw no("Pick someone who isn't in it yet.");
        if (add.some((id) => hiddenFrom(me, id))) throw no("The owner doesn't take messages.");
        if (r.group.members.size + add.length > GROUP_MAX) throw no(`Group chats can have up to ${GROUP_MAX} people.`);
        const blockedBy = (await q("select user_id from chat_blocks where blocked = $1 and user_id = any($2::int[])", [me, add])).rows.map((x) => x.user_id);
        if (blockedBy.length) throw no(`${people.get(blockedBy[0]).name} isn't taking messages from you.`);
        // Adding people to a plain DM turns it into a new group, like Discord.
        if (!r.group.name && r.group.members.size === 2) return act(ws, { t: "group.create", people: [...r.group.members, ...add], name: "" }, true);
        for (const u of add) { await q("insert into chat_group_members values ($1,$2) on conflict do nothing", [r.id, u]); r.group.members.add(u); }
        for (const u of r.group.members) tellPerson(u, { t: "group", g: groupPub(r.group) });
        await post(r, SYSTEM, `${p.name} added ${add.map((u) => people.get(u).name).join(", ")}`);
        return { id: r.id };
      }
      case "group.rename": {
        const r = await room("g" + Number(m.id), me);
        if (!r) throw no("You're not in that group chat.");
        if (r.group.members.size === 2 && !r.group.name && !cleanName(m.name, 40)) return;
        filterCheck(myRank, m.name);
        r.group.name = cleanName(m.name, 40);
        await q("update chat_groups set name = $2 where id = $1", [r.id, r.group.name]);
        for (const u of r.group.members) tellPerson(u, { t: "group", g: groupPub(r.group) });
        await post(r, SYSTEM, r.group.name ? `${p.name} named the group ${r.group.name}` : `${p.name} removed the group name`);
        return;
      }
      case "group.leave":
      case "group.remove": {
        const r = await room("g" + Number(m.id), me);
        if (!r) throw no("You're not in that group chat.");
        const who = m.t === "group.leave" ? me : Number(m.user);
        if (who !== me && r.group.owner !== me) throw no("Only the person who made the group can remove people.");
        if (!r.group.members.has(who)) return;
        await q("delete from chat_group_members where group_id = $1 and user_id = $2", [r.id, who]);
        r.group.members.delete(who);
        tellPerson(who, { t: "group-gone", id: r.id });
        if (!r.group.members.size) {
          await q("delete from chat_groups where id = $1", [r.id]);
          groupCache.delete(r.id);
          return;
        }
        if (r.group.owner === who) {
          r.group.owner = [...r.group.members][0];
          await q("update chat_groups set owner_id = $2 where id = $1", [r.id, r.group.owner]);
        }
        for (const u of r.group.members) tellPerson(u, { t: "group", g: groupPub(r.group) });
        await post(r, SYSTEM, who === me ? `${p.name} left` : `${p.name} removed ${people.get(who)?.name || "someone"}`);
        return;
      }

      // ----- channels (admins and the owner) -----
      case "channel.save": {
        if (myRank < RANK.admin) throw no("Only admins can change channels.");
        const name = channelName(m.name);
        if (!name) throw no("Give the channel a name.");
        const fields = [name, cleanName(m.topic, 120), cleanName(m.category, 24) || "Chat", !!m.locked, [0, 5, 10, 30, 60, 300].includes(Number(m.slowmode)) ? Number(m.slowmode) : 0];
        if (m.id) {
          const done = await q("update chat_channels set name=$2, topic=$3, category=$4, locked=$5, slowmode=$6 where id=$1", [Number(m.id), ...fields]);
          if (!done.rowCount) throw no("That channel isn't there anymore.");
        } else {
          if (channels.length >= 50) throw no("That's a lot of channels. Delete some first.");
          const pos = channels.length ? Math.max(...channels.map((c) => c.position)) + 1 : 0;
          await q("insert into chat_channels (name, topic, category, locked, slowmode, position) values ($1,$2,$3,$4,$5,$6)", [...fields, pos]);
        }
        await loadChannels();
        tellAll({ t: "channels", channels });
        return;
      }
      case "channel.delete": {
        if (myRank < RANK.admin) throw no("Only admins can change channels.");
        if (channels.length <= 1) throw no("Keep at least one channel.");
        await q("delete from chat_channels where id = $1", [Number(m.id)]);
        await loadChannels();
        tellAll({ t: "channels", channels });
        return;
      }
      case "channel.move": {
        if (myRank < RANK.admin) throw no("Only admins can change channels.");
        const list = [...channels];
        const i = list.findIndex((c) => c.id === Number(m.id));
        const j = i + (m.dir < 0 ? -1 : 1);
        if (i < 0 || j < 0 || j >= list.length) return;
        [list[i], list[j]] = [list[j], list[i]];
        for (const [n, c] of list.entries()) await q("update chat_channels set position = $2 where id = $1", [c.id, n]);
        await loadChannels();
        tellAll({ t: "channels", channels });
        return;
      }

      // ----- people (mods, admins and the owner) -----
      case "role":
      case "mute":
      case "ban": {
        const target = people.get(Number(m.user));
        if (!target || target.id === me) throw no("Pick someone else.");
        if (rank(target.id) >= myRank) throw no("You can only do that to people below you.");
        if (m.t === "role") {
          const role = String(m.role);
          if (!["admin", "mod", "member"].includes(role)) throw no("Pick a role.");
          if (myRank < RANK.admin || RANK[role] >= myRank) throw no("You can only give roles below your own.");
          target.role = role;
        }
        if (m.t === "mute") {
          const minutes = Number(m.minutes);
          if (myRank < RANK.mod || !MUTES.includes(minutes)) throw no("Pick how long.");
          target.mutedUntil = minutes ? Date.now() + minutes * 60_000 : 0;
        }
        if (m.t === "ban") {
          if (myRank < RANK.admin) throw no("Only admins can ban people from the chat.");
          target.banned = !!m.on;
        }
        await savePerson(target);
        tellAll((viewer) => ({ t: "person", p: pub(target, viewer) }));
        if (target.banned) for (const s of sockets) if (s.me === target.id) { sendTo(s, { t: "banned" }); s.close(4003, "banned"); }
        return;
      }
      case "block": {
        const id = Number(m.user);
        if (!people.has(id) || id === me) throw no("Pick someone else.");
        if (m.on) await q("insert into chat_blocks values ($1,$2) on conflict do nothing", [me, id]);
        else await q("delete from chat_blocks where user_id = $1 and blocked = $2", [me, id]);
        return;
      }
      case "report": {
        const row = (await q("select id, channel_id, group_id, author, text, anon from chat_messages where id = $1", [Number(m.id)])).rows[0];
        if (!row) throw no("That message is gone.");
        const key = row.channel_id ? "c" + row.channel_id : "g" + row.group_id;
        if (!(await room(key, me))) throw no("You can't report that.");
        if (row.author === me) throw no("That's your own message.");
        await q("insert into chat_reports (message_id, reporter, author, text, room, anon) values ($1,$2,$3,$4,$5,$6) on conflict do nothing", [row.id, me, row.author, row.text, key, row.anon]);
        tellMods({ t: "reports", count: Number((await q("select count(*)::int as n from chat_reports")).rows[0].n) });
        return;
      }
      case "reports": {
        if (myRank < RANK.mod) throw no("Only mods can see reports.");
        const rows = (await q("select r.*, exists (select 1 from chat_messages m where m.id = r.message_id) as still from chat_reports r order by id desc limit 100")).rows;
        const roomName = (key) => key[0] === "c" ? "#" + (channels.find((c) => "c" + c.id === key)?.name || "deleted") : "a group chat";
        return { reports: rows.map((r) => ({
          id: r.id, message: Number(r.message_id), reporter: r.reporter, text: r.text, where: roomName(r.room), at: +r.created_at, still: r.still,
          author: r.anon && me !== OWNER_ID ? ANON : r.author, anon: r.anon, anonTag: r.anon ? tagOf(r.author) : undefined, anonRole: r.anon ? people.get(r.author)?.role || "member" : undefined,
          canMute: rank(r.author) < myRank && people.has(r.author),
        })) };
      }
      case "report.mute": { // time out whoever wrote a reported message, without showing mods who it is
        if (myRank < RANK.mod) throw no("Only mods can handle reports.");
        const r = (await q("select author from chat_reports where id = $1", [Number(m.id)])).rows[0];
        const target = r && people.get(r.author);
        if (!target) throw no("That person isn't here anymore.");
        if (rank(target.id) >= myRank) throw no("You can only do that to people below you.");
        target.mutedUntil = Date.now() + 60 * 60_000;
        await savePerson(target);
        tellAll((viewer) => ({ t: "person", p: pub(target, viewer) }));
        return;
      }
      case "lockdown": {
        if (myRank < RANK.admin) throw no("Only admins can pause the chat.");
        settings.lockdown = !!m.on;
        await saveSettings();
        tellAll({ t: "settings", lockdown: settings.lockdown });
        return;
      }
      case "pin": {
        const row = (await q("select id, channel_id, group_id from chat_messages where id = $1", [Number(m.id)])).rows[0];
        if (!row) throw no("That message is gone.");
        const r = await room(row.channel_id ? "c" + row.channel_id : "g" + row.group_id, me);
        if (!r) throw no("You can't pin that.");
        if (r.kind === "c" && myRank < RANK.mod) throw no("Only mods can pin messages in channels.");
        if (m.on) {
          const n = Number((await q("select count(*)::int as n from chat_pins where room = $1", [r.key])).rows[0].n);
          if (n >= 50) throw no("That chat has 50 pinned messages. Unpin some first.");
          await q("insert into chat_pins (room, message_id, pinned_by) values ($1,$2,$3) on conflict do nothing", [r.key, row.id, me]);
        } else await q("delete from chat_pins where room = $1 and message_id = $2", [r.key, row.id]);
        const ids = (await q("select message_id from chat_pins where room = $1 order by pinned_at desc", [r.key])).rows.map((x) => Number(x.message_id));
        tell(r, { t: "pins", room: r.key, ids });
        return;
      }
      case "pins": {
        const r = await room(m.room, me);
        if (!r) throw no("That chat isn't there anymore.");
        const rows = (await q("select m.* from chat_pins p join chat_messages m on m.id = p.message_id where p.room = $1 order by p.pinned_at desc", [r.key])).rows;
        return { msgs: (await shape(rows)).map((x) => view(x, me)) };
      }
      case "anon": {
        p.anon = !!m.on;
        await savePerson(p);
        tellAll((viewer) => ({ t: "person", p: pub(p, viewer) }));
        return;
      }
      case "priority": {
        if (me !== OWNER_ID) throw no("Only the owner can give priority access.");
        const target = people.get(Number(m.user));
        if (!target || target.id === OWNER_ID) throw no("Pick someone else.");
        await onPriority(target.id, !!m.on);
        await priorityChanged(target.id, !!m.on);
        return;
      }
      case "report.done": {
        if (myRank < RANK.mod) throw no("Only mods can handle reports.");
        const r = (await q("delete from chat_reports where id = $1 returning *", [Number(m.id)])).rows[0];
        if (r && m.remove) {
          await q("delete from chat_reports where message_id = $1", [r.message_id]);
          const row = (await q("delete from chat_messages where id = $1 returning id, channel_id, group_id", [r.message_id])).rows[0];
          if (row) {
            const target = row.channel_id ? await room("c" + row.channel_id, me) : { kind: "g", group: await group(row.group_id) };
            if (target?.kind === "c" || target?.group) tell(target, { t: "del", id: Number(row.id), room: row.channel_id ? "c" + row.channel_id : "g" + row.group_id });
          }
        }
        tellMods({ t: "reports", count: Number((await q("select count(*)::int as n from chat_reports")).rows[0].n) });
        return;
      }
    }
    throw no("Unknown action.");
  }

  // A stand-in connection, so the admin panel can act as the owner.
  function adminWs() {
    if (!people.has(OWNER_ID)) people.set(OWNER_ID, { id: OWNER_ID, name: "Owner", role: "owner", mutedUntil: 0, banned: false, anon: false });
    return { me: OWNER_ID, readyState: 3 };
  }
  async function priorityChanged(id, on) {
    tellPerson(id, { t: "priority", on });
    const ids = [...(await priorityIds())];
    tellPerson(OWNER_ID, { t: "prioritylist", ids });
  }

  return {
    ready,
    priorityChanged(id, on) { priorityChanged(id, on).catch(() => {}); },
    kickAll() { for (const ws of sockets) if (ws.me !== OWNER_ID) ws.close(4000, "kicked"); },
    // The admin panel acts as the owner.
    async adminView() {
      await ready();
      await loadPeople(true);
      await loadChannels();
      const reports = (await act(adminWs(), { t: "reports" })).reports;
      const list = [...people.values()].filter((p) => p.id !== OWNER_ID).map((p) => ({ ...pub(p, OWNER_ID), anon: !!p.anon }));
      return {
        settings: { ...settings }, reports, people: list, channels: channels.length,
        messages: Number((await q("select count(*)::int as n from chat_messages")).rows[0].n),
        online: online.size,
      };
    },
    async adminAct(m) {
      await ready();
      await loadPeople();
      if (m.t === "words") {
        settings.words = [...new Set((Array.isArray(m.words) ? m.words : []).map((w) => squash(w).replace(/\s+/g, "")).filter((w) => w.length >= 2))].slice(0, 300);
        await saveSettings();
        return { settings: { ...settings } };
      }
      if (!["role", "mute", "ban", "lockdown", "report.done", "report.mute"].includes(m.t)) throw no("Unknown action.");
      return act(adminWs(), m);
    },
    // Called by the server once it knows who is connecting.
    upgrade(req, socket, head, me, ownerName) {
      wss.handleUpgrade(req, socket, head, async (ws) => {
        ws.on("error", () => {});
        try {
          if (me === OWNER_ID && ownerName) {
            await ready();
            const clean = cleanName(ownerName, 32) || "Owner";
            await q(`insert into meta values ('chat_owner', $1) on conflict (name) do update set value = excluded.value`, [clean]);
            peopleAt = 0;
          }
          await welcome(ws, me);
        } catch (e) {
          console.error("Chat problem:", e.code || e.message);
          ws.close(1011, "error");
        }
      });
    },
    // A Lookout account was banned, kicked or deleted.
    kick(id) { for (const ws of sockets) if (ws.me === id) ws.close(4003, "gone"); },
    async forget(id) {
      this.kick(id);
      if (!starting) return;
      await ready();
      const groups = (await q("delete from chat_group_members where user_id = $1 returning group_id", [id])).rows.map((r) => r.group_id);
      for (const g of groups) groupCache.delete(g);
      await q("delete from chat_groups g where not exists (select 1 from chat_group_members x where x.group_id = g.id)");
      await q("delete from chat_people where user_id = $1", [id]);
      await q("delete from chat_reads where user_id = $1", [id]);
      await q("delete from chat_blocks where user_id = $1 or blocked = $1", [id]);
      peopleAt = 0;
    },
  };
}
