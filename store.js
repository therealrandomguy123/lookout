// Saves accounts in a Postgres database. Everything personal arrives already
// encrypted by the visitor's browser, so this file only ever handles sealed data.
import crypto from "node:crypto";
import pg from "pg";

const address = (process.env.DATABASE_URL || "").trim().replace(/^['"]|['"]$/g, "");
export const configured = /^postgres(ql)?:\/\//.test(address);

let pool;
if (configured) {
  const url = new URL(address);
  url.searchParams.delete("channel_binding");
  // Always check the database's certificate when the connection is encrypted.
  if (url.searchParams.has("sslmode") && url.searchParams.get("sslmode") !== "disable") {
    url.searchParams.set("sslmode", "verify-full");
  }
  pool = new pg.Pool({ connectionString: url.href, max: 3, idleTimeoutMillis: 20_000, connectionTimeoutMillis: 15_000 });
  pool.on("error", () => {}); // the free database closes idle connections
}
const q = (text, values) => pool.query(text, values);
export const query = q; // for the chat, which keeps its own tables

let starting;
export let secret; // signs the sign-in cookies
export function ready() {
  starting ??= (async () => {
    await q(`create table if not exists users (
      id serial primary key, username text not null, name_key text unique not null,
      salt text not null, auth text not null, locked_key text not null,
      session_version int not null default 1, created_at timestamptz not null default now())`);
    await q(`create table if not exists saves (
      user_id int not null references users(id) on delete cascade, kind text not null,
      version int not null, data bytea not null, saved_at timestamptz not null default now(),
      primary key (user_id, kind))`);
    await q(`create table if not exists meta (name text primary key, value text not null)`);
    await q(`alter table users add column if not exists last_seen timestamptz`);
    await q(`create table if not exists usage (
      user_id int not null references users(id) on delete cascade, month text not null,
      bytes bigint not null default 0, primary key (user_id, month))`);
    await q(`create table if not exists feedback (
      id serial primary key, user_id int references users(id) on delete set null,
      username text not null, text text not null, created_at timestamptz not null default now(),
      seen boolean not null default false)`);
    await q(`create table if not exists priority (
      user_id int primary key references users(id) on delete cascade, granted_at timestamptz not null default now())`);
    await q(`create table if not exists usage_daily (
      site text not null, user_id int not null references users(id) on delete cascade, day date not null,
      bytes bigint not null default 0, primary key (site, user_id, day))`);
    await q(`create table if not exists visits (
      site text not null, user_id int not null references users(id) on delete cascade, day date not null, host text not null,
      hits int not null default 0, last_at timestamptz not null default now(), primary key (site, user_id, day, host))`);
    await q(`insert into meta values ('secret', $1) on conflict do nothing`, [crypto.randomBytes(32).toString("base64url")]);
    secret = Buffer.from((await q(`select value from meta where name = 'secret'`)).rows[0].value, "base64url");
  })().catch((e) => {
    starting = null; // try again on the next request
    throw e;
  });
  return starting;
}

export const nameKey = (username) => String(username).normalize("NFKC").trim().toLowerCase();
const hash = (text, salt) =>
  new Promise((done, fail) => crypto.scrypt(text, salt, 32, (e, key) => (e ? fail(e) : done(key))));
async function makeAuth(proof) {
  const salt = crypto.randomBytes(16);
  return `${salt.toString("base64url")}.${(await hash(proof, salt)).toString("base64url")}`;
}
async function checkAuth(stored, proof) {
  const [salt, want] = stored.split(".").map((x) => Buffer.from(x, "base64url"));
  return crypto.timingSafeEqual(want, await hash(proof, salt));
}

export const userCount = async () => Number((await q("select count(*)::int as n from users")).rows[0].n);
export const hasUser = async (username) => (await q("select 1 from users where name_key = $1", [nameKey(username)])).rowCount > 0;
// rules: { owner } only lets that one username in; { max } caps the number of accounts;
// { lock } allows only the very first account.
export async function createUser({ username, salt, proof, lockedKey }, rules = {}) {
  const auth = await makeAuth(proof);
  const db = await pool.connect();
  try {
    await db.query("begin");
    await db.query("lock table users in exclusive mode");
    const count = Number((await db.query("select count(*)::int as n from users")).rows[0].n);
    const refuse =
      (rules.owner && nameKey(username) !== nameKey(rules.owner) && "closed") ||
      (rules.lock && count > 0 && "closed") ||
      (rules.max && count >= rules.max && "full");
    if (refuse) {
      await db.query("rollback");
      return { [refuse]: true };
    }
    const made = await db.query(
      `insert into users (username, name_key, salt, auth, locked_key) values ($1,$2,$3,$4,$5)
       on conflict (name_key) do nothing returning id, username, session_version`,
      [username, nameKey(username), salt, auth, lockedKey]);
    await db.query("commit");
    return made.rows[0] || { taken: true };
  } catch (e) {
    await db.query("rollback").catch(() => {});
    throw e;
  } finally {
    db.release();
  }
}
export async function saltFor(username) {
  const row = (await q("select salt from users where name_key = $1", [nameKey(username)])).rows[0];
  // Unknown names get a steady made-up answer, so this never reveals who exists.
  return row?.salt ?? crypto.createHmac("sha256", secret).update("salt:" + nameKey(username)).digest().subarray(0, 16).toString("base64url");
}
const nobody = makeAuth(crypto.randomUUID());
export async function checkUser(username, proof) {
  const row = (await q("select * from users where name_key = $1", [nameKey(username)])).rows[0];
  const ok = await checkAuth(row ? row.auth : await nobody, proof);
  return ok && row ? row : null;
}
export const userById = async (id) => (await q("select * from users where id = $1", [id])).rows[0];
export async function changePassword(id, { salt, proof, lockedKey }) {
  const auth = await makeAuth(proof);
  return (await q(
    `update users set salt=$2, auth=$3, locked_key=$4, session_version=session_version+1 where id=$1
     returning id, username, session_version`, [id, salt, auth, lockedKey])).rows[0];
}
export const endSessions = (id) => q("update users set session_version=session_version+1 where id=$1", [id]);
export const deleteUser = (id) => q("delete from users where id=$1", [id]);

export async function versions(id) {
  const rows = (await q("select kind, version from saves where user_id=$1", [id])).rows;
  return Object.fromEntries(rows.map((r) => [r.kind, r.version]));
}
export const readSave = async (id, kind) =>
  (await q("select version, data from saves where user_id=$1 and kind=$2", [id, kind])).rows[0];
// Only replaces the version the browser last saw, so two devices cannot silently overwrite each other.
export async function writeSave(id, kind, base, data) {
  const r = base === 0
    ? await q(`insert into saves (user_id, kind, version, data) values ($1,$2,1,$3) on conflict do nothing returning version`, [id, kind, data])
    : await q(`update saves set data=$4, version=version+1, saved_at=now() where user_id=$1 and kind=$2 and version=$3 returning version`, [id, kind, base, data]);
  return r.rows[0]?.version ?? null;
}

// ---------- admin ----------
export const month = () => new Date().toISOString().slice(0, 7);
// Each kind of site keeps its own admin settings, even when two of them share a database.
export async function getAdmin(key = "admin") {
  const row = (await q("select value from meta where name = $1", [key])).rows[0];
  try { return row ? JSON.parse(row.value) : {}; } catch { return {}; }
}
export const setAdmin = (value, key = "admin") =>
  q(`insert into meta values ($1, $2) on conflict (name) do update set value = excluded.value`, [key, JSON.stringify(value)]);

// ---------- priority access (the priority site lets only these people in) ----------
export const priorityIds = async () => new Set((await q("select user_id from priority")).rows.map((r) => r.user_id));
export const setPriority = (id, on) => on
  ? q("insert into priority (user_id) values ($1) on conflict do nothing", [id])
  : q("delete from priority where user_id = $1", [id]);
export const touchSeen = (id) => q("update users set last_seen = now() where id = $1", [id]);
export const addUsage = (id, bytes) =>
  q(`insert into usage (user_id, month, bytes) values ($1, $2, $3)
     on conflict (user_id, month) do update set bytes = usage.bytes + excluded.bytes`, [id, month(), Math.round(bytes)]);
export async function listUsers() {
  const rows = (await q(`select u.id, u.username, u.created_at, u.last_seen, coalesce(g.bytes, 0)::bigint as bytes
    from users u left join usage g on g.user_id = u.id and g.month = $1 order by u.created_at`, [month()])).rows;
  return rows.map((r) => ({ ...r, bytes: Number(r.bytes) }));
}
export const monthTotal = async () => Number((await q("select coalesce(sum(bytes), 0)::bigint as n from usage where month = $1", [month()])).rows[0].n);
export const dbSize = async () => Number((await q("select pg_database_size(current_database())::bigint as n")).rows[0].n);

// ---------- feedback ----------
export const addFeedback = (userId, username, text) =>
  q("insert into feedback (user_id, username, text) values ($1, $2, $3)", [userId, username, text]);
export const feedbackToday = async (userId) =>
  Number((await q("select count(*)::int as n from feedback where user_id = $1 and created_at > now() - interval '1 day'", [userId])).rows[0].n);
export const listFeedback = async () =>
  (await q("select id, username, text, created_at, seen from feedback order by seen asc, created_at desc limit 500")).rows;
export const unreadFeedback = async () =>
  Number((await q("select count(*)::int as n from feedback where not seen")).rows[0].n);
export const markFeedback = (id, seen) => q("update feedback set seen = $2 where id = $1", [id, !!seen]);
export const deleteFeedback = (id) => q("delete from feedback where id = $1", [id]);
export const clearReadFeedback = () => q("delete from feedback where seen");

// ---------- daily data use (charts and monthly caps) ----------
export const addDaily = (site, id, bytes) =>
  q(`insert into usage_daily (site, user_id, day, bytes) values ($1, $2, current_date, $3)
     on conflict (site, user_id, day) do update set bytes = usage_daily.bytes + excluded.bytes`, [site, id, Math.round(bytes)]);
export const monthUsed = async (site, id) =>
  Number((await q("select coalesce(sum(bytes), 0)::bigint as n from usage_daily where site = $1 and user_id = $2 and day >= date_trunc('month', current_date)", [site, id])).rows[0].n);
export async function usageReport(site) {
  const days = (await q(`select to_char(day, 'YYYY-MM-DD') as day, sum(bytes)::bigint as bytes from usage_daily
    where site = $1 and day > current_date - 30 group by day order by day`, [site])).rows.map((r) => ({ day: r.day, bytes: Number(r.bytes) }));
  const top = (await q(`select u.username, sum(d.bytes)::bigint as bytes from usage_daily d join users u on u.id = d.user_id
    where d.site = $1 and d.day >= date_trunc('month', current_date) group by u.username order by 2 desc limit 10`, [site])).rows.map((r) => ({ username: r.username, bytes: Number(r.bytes) }));
  const month = Number((await q("select coalesce(sum(bytes), 0)::bigint as n from usage_daily where site = $1 and day >= date_trunc('month', current_date)", [site])).rows[0].n);
  return { days, top, month };
}

// ---------- activity log: names of sites visited, kept 7 days ----------
export async function addVisits(site, rows) { // rows: [id, host, hits]
  for (const [id, host, hits] of rows) {
    await q(`insert into visits (site, user_id, day, host, hits) values ($1, $2, current_date, $3, $4)
      on conflict (site, user_id, day, host) do update set hits = visits.hits + excluded.hits, last_at = now()`, [site, id, host, hits]).catch(() => {});
  }
}
export const visitsFor = async (site, id) =>
  (await q(`select to_char(day, 'YYYY-MM-DD') as day, host, hits, last_at from visits where site = $1 and user_id = $2
    order by day desc, last_at desc limit 1000`, [site, id])).rows;
export const pruneVisits = () => q("delete from visits where day < current_date - 6");
export const clearVisits = (id) => q("delete from visits where user_id = $1", [id]);

// ---------- account reset and backup ----------
export const deleteSaves = (id) => q("delete from saves where user_id = $1", [id]);
export async function backup() {
  const out = {};
  for (const t of ["users", "meta", "priority", "feedback", "usage", "usage_daily", "chat_channels", "chat_groups", "chat_group_members", "chat_messages", "chat_reactions", "chat_people", "chat_pins", "chat_reports", "chat_blocks"]) {
    try { out[t] = (await q(`select * from ${t}`)).rows; } catch { /* table not made on this site */ }
  }
  out.meta = (out.meta || []).filter((r) => r.name !== "secret"); // the cookie-signing key stays on the server
  return out;
}
export const signEveryoneOut = (except = null) => q("update users set session_version = session_version + 1 where $1::int is null or id <> $1", [except]);
