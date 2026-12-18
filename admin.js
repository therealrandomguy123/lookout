"use strict";
// The admin panel. "My site" talks to this server; "Friends' site" goes through this
// server, which passes the request on with the secret admin key.
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids.filter((k) => k !== null && k !== undefined && k !== false));
  return node;
};
Sky.start($("sky"), { mode: "still", stars: 45, glow: 45 });

let site = "private";
let busy = false;
let toastTimer;
function toast(text) {
  $("toast").textContent = text;
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $("toast").hidden = true; }, 2600);
}
function confirmBox(title, text, yes, danger = true) {
  const box = $("ask");
  const no = el("button", { className: "plain", type: "button", textContent: "Cancel" });
  const go = el("button", { className: danger ? "main danger" : "main", type: "button", textContent: yes });
  box.replaceChildren(el("form", {}, el("h2", { textContent: title }), el("p", { textContent: text }), el("div", { className: "row" }, no, go)));
  box.showModal();
  return new Promise((done) => {
    let answer = false;
    no.onclick = () => box.close();
    go.onclick = () => { answer = true; box.close(); };
    box.onclose = () => done(answer);
  });
}

async function call(path, body, which = site) {
  const join = path.includes("?") ? "&" : "?";
  const url = `/api/admin/${path}${which !== "private" ? join + "site=" + which : ""}`;
  let res;
  try {
    res = await fetch(url, body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    throw Object.assign(new Error("Your site did not answer. Check your internet."), { status: 0 });
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || "Something went wrong."), { status: res.status });
  return data;
}
async function act(run, done) {
  if (busy) return;
  busy = true;
  try { await run(); if (done) toast(done); await load(); }
  catch (e) { toast(e.message); }
  finally { busy = false; }
}

// ---------- formatting ----------
function bytes(n) {
  if (n < 1024 ** 2) return `${Math.max(0, Math.round(n / 1024))} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}
function ago(when) {
  if (!when) return "Never";
  const s = (Date.now() - new Date(when)) / 1000;
  if (s < 90) return "Just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  if (s < 86400 * 14) return `${Math.round(s / 86400)} days ago`;
  return new Date(when).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}
const day = (when) => new Date(when).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
const section = (title, help, ...body) => el("section", { className: "glass apanel" }, el("h2", { textContent: title }), help ? el("p", { className: "hint", textContent: help }) : null, ...body);
function meter(used, total) {
  const bar = el("span", { className: "meter" }, el("i"));
  bar.firstChild.style.width = Math.min(100, (used / total) * 100).toFixed(1) + "%";
  if (used / total > 0.8) bar.classList.add("high");
  return bar;
}
const stat = (label, value, extra) => el("div", { className: "stat" }, el("span", { textContent: label }), el("strong", { textContent: value }), extra || null);

// ---------- drawing ----------
function drawProblem(e) {
  if (e.status === 409 && site === "priority") {
    return section("Set up your priority site", "A third copy of Lookout, only for people you give priority access. It shares accounts with your friends' site.",
      el("ol", { className: "steps" },
        el("li", { textContent: "Make the new web service on Render (the README has every step). Give it the same DATABASE_URL and ADMIN_KEY as your friends' site, SITE_MODE set to priority, and FRIENDS_SITE set to your friends' link." }),
        el("li", { textContent: "Wait about a minute, then press Refresh. Your sites find the priority link by themselves. If this still shows, add PRIORITY_SITE with the priority link on your friends' site and on this one." }),
        el("li", { textContent: "Wait for them to restart, then press Refresh here." })));
  }
  if (e.status === 504 && site === "priority") {
    return section("Your priority site is asleep", "Free sites sleep after 15 quiet minutes. Opening this tab started waking it up. Press Refresh in about a minute.");
  }
  if (e.status === 409) {
    return section("Connect your friends' site", "Do this once so this panel can control it.",
      el("ol", { className: "steps" },
        el("li", { textContent: "Make up a long secret, at least 16 letters and numbers. A password manager's generator works well." }),
        el("li", { textContent: "In Render, open your friends' site, go to Environment, and add ADMIN_KEY with that secret. Save." }),
        el("li", { textContent: "Open this site (your private one) in Render, add the same ADMIN_KEY, and add FRIENDS_SITE with your friends' link, like https://lookoutpublic.onrender.com. Save." }),
        el("li", { textContent: "Wait for both to restart, then press Refresh here." })));
  }
  if (e.status === 504) {
    return section("Your friends' site is asleep", "Free sites sleep after 15 quiet minutes. Opening this tab started waking it up. Press Refresh in about a minute.");
  }
  return section("Couldn't load this", e.message);
}

function drawOverview(o) {
  const startedMin = Math.round((Date.now() - o.startedAt) / 60000);
  return section(o.site === "private" ? `Your site (only ${o.owner})` : o.site === "priority" ? "Priority site" : "Friends' site", null,
    el("div", { className: "stats" },
      stat("Status", "Online", el("small", { textContent: startedMin < 2 ? "Just started" : `Up ${ago(o.startedAt).replace(" ago", "")}` })),
      stat("People on now", String(o.online)),
      stat("Open connections", String(o.connections)),
      stat(o.site === "priority" ? "People with access" : "Accounts", o.site === "private" ? "Just you" : o.site === "priority" ? String(o.accounts) : `${o.accounts} of ${o.maxAccounts}`),
      stat("Data this month", bytes(o.monthBytes), el("small", { textContent: "Through this site's server" })),
      stat("Database", `${bytes(o.db)} of 1 GB`, meter(o.db, o.dbLimit)),
      stat("Server memory", `${bytes(o.memory)} of 512 MB`, meter(o.memory, 512 * 1024 ** 2)),
      o.site === "friends" ? stat("New feedback", String(o.feedback || 0)) : null,
      Object.assign(stat("Version", o.build), { className: "stat small" })));
}

// ---------- small pop-up menus and dialogs ----------
let menuEl = null;
function closeMenu() { menuEl?.remove(); menuEl = null; }
document.addEventListener("pointerdown", (e) => { if (menuEl && !menuEl.contains(e.target)) closeMenu(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeMenu(); });
function menu(anchor, items) {
  closeMenu();
  menuEl = el("div", { className: "amenu glass solid", role: "menu" }, ...items.filter(Boolean).map(([label, run, danger]) => {
    const b = el("button", { type: "button", className: danger ? "danger" : "", textContent: label, role: "menuitem" });
    b.onclick = () => { closeMenu(); run(); };
    return b;
  }));
  document.body.append(menuEl);
  const r = anchor.getBoundingClientRect();
  menuEl.style.top = Math.min(r.bottom + 6, innerHeight - menuEl.offsetHeight - 8) + "px";
  menuEl.style.left = Math.max(8, Math.min(r.right - menuEl.offsetWidth, innerWidth - menuEl.offsetWidth - 8)) + "px";
  menuEl.querySelector("button")?.focus();
}
function infoBox(title, ...body) {
  const box = $("ask");
  const ok = el("button", { className: "main", type: "button", textContent: "Done" });
  ok.onclick = () => box.close();
  box.replaceChildren(el("form", { method: "dialog" }, el("h2", { textContent: title }), ...body, el("div", { className: "row" }, ok)));
  box.onclose = null;
  box.showModal();
  ok.focus();
}
function askNumber(title, text, value, placeholder, unit) {
  const box = $("ask");
  const input = el("input", { type: "number", min: 0, max: 1000, step: 0.5, value: value ?? "", placeholder });
  input.setAttribute("aria-label", title);
  const no = el("button", { className: "plain", type: "button", textContent: "Cancel" });
  const go = el("button", { className: "main", textContent: "Save" });
  const form = el("form", {}, el("h2", { textContent: title }), el("p", { textContent: text }), el("div", { className: "line" }, input, el("span", { textContent: unit })), el("div", { className: "row" }, no, go));
  box.replaceChildren(form);
  box.showModal();
  input.focus();
  return new Promise((done) => {
    let answer;
    no.onclick = () => box.close();
    form.onsubmit = (e) => { e.preventDefault(); answer = input.value; box.close(); };
    box.onclose = () => done(answer);
  });
}

// ---------- accounts ----------
let userQuery = "", userSort = "joined";
const SORTS = { name: (a, b) => a.username.localeCompare(b.username), joined: (a, b) => new Date(a.created) - new Date(b.created),
  last: (a, b) => (b.online - a.online) || new Date(b.lastSeen || 0) - new Date(a.lastSeen || 0), data: (a, b) => b.bytes - a.bytes };
async function showActivity(u) {
  let out;
  try { out = await call(`users/activity?id=${u.id}`); } catch (e) { return toast(e.message); }
  const days = new Map();
  for (const r of out.rows) (days.get(r.day) || days.set(r.day, []).get(r.day)).push(r);
  const body = [el("p", { className: "hint", textContent: out.on
    ? "Names of the websites this account visited in the last 7 days, most recent first. Lookout never saves the pages, searches or anything typed. Everyone is told this list exists."
    : "The activity log is off, so nothing new is being saved. Turn it on in People, under Activity log." })];
  if (!out.rows.length) body.push(el("p", { className: "hint", textContent: "Nothing yet." }));
  for (const [d, rows] of days) {
    body.push(el("h3", { textContent: new Date(d + "T12:00").toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" }) }),
      el("ul", { className: "visits" }, ...rows.map((r) => el("li", {}, el("span", { textContent: r.site }), el("small", { textContent: `${r.hits} ${r.hits === 1 ? "connection" : "connections"} · last ${new Date(r.last).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` })))));
  }
  infoBox(`${u.username}'s activity`, el("div", { className: "visitbox" }, ...body));
}
async function resetAccount(u) {
  if (!(await confirmBox(`Reset ${u.username}'s password?`, "You get a new temporary password to give them. Their saved settings, sites and notes get cleared, because those were locked with their old password. Their account, chat and priority stay.", "Reset password"))) return;
  const words = ["moon", "star", "nova", "comet", "orbit", "nebula", "rocket", "galaxy", "meteor", "lunar"];
  const pick = () => words[crypto.getRandomValues(new Uint32Array(1))[0] % words.length];
  const temp = `${pick()}-${pick()}-${100 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900)}`;
  await act(async () => {
    await call("users/reset", { id: u.id, ...(await Vault.makeLogin(temp)) });
    const copy = el("button", { className: "plain", type: "button", textContent: "Copy" });
    copy.onclick = async () => { try { await navigator.clipboard.writeText(temp); toast("Copied"); } catch { toast(temp); } };
    infoBox("New password", el("p", { textContent: `Give ${u.username} this password. They should change it in Settings, under Account, after signing in.` }),
      el("div", { className: "line" }, el("code", { className: "temppw", textContent: temp }), copy));
  });
}
function drawUsers(o, users) {
  const isFriends = o.site === "friends";
  const search = el("input", { type: "search", placeholder: "Search accounts", value: userQuery, id: "usersearch" });
  search.setAttribute("aria-label", "Search accounts");
  const body = el("tbody");
  const head = el("tr");
  const cols = [["name", "Name"], ["joined", "Joined"], ["last", "Last on"], ["data", "Data this month"]];
  const drawHead = () => head.replaceChildren(...cols.map(([key, label]) => {
    const b = el("button", { type: "button", className: "sort" + (userSort === key ? " on" : ""), textContent: label + (userSort === key ? " ↓" : "") });
    b.onclick = () => { userSort = key; drawHead(); drawRows(); };
    const th = el("th", {}, b);
    th.setAttribute("aria-sort", userSort === key ? "descending" : "none");
    return th;
  }), ...(isFriends ? [el("th", { textContent: "Connections" })] : []), el("th"));
  const drawRows = () => {
    const f = userQuery.trim().toLowerCase();
    const list = users.filter((u) => !f || u.username.toLowerCase().includes(f)).sort(SORTS[userSort]);
    body.replaceChildren(...list.map((u) => row(u)));
    if (!list.length) body.append(el("tr", {}, el("td", { colSpan: 6, className: "hint", textContent: "Nobody matches that." })));
  };
  const row = (u) => {
    const cap = isFriends ? (o.settings.dataCaps?.[u.id] ?? o.settings.dataCapGB) : null;
    const tags = el("span", { className: "tags" },
      u.owner ? el("b", { className: "tag", textContent: "You" }) : null,
      u.online ? el("b", { className: "tag on", textContent: "Online" }) : null,
      u.banned ? el("b", { className: "tag bad", textContent: "Blocked" }) : null,
      isFriends && u.priority ? el("b", { className: "tag pri", textContent: "Priority" }) : null);
    const name = el("td", {}, el("span", { className: "uname", textContent: u.username }), tags);
    let limitCell = null;
    if (isFriends) {
      const box = el("input", { type: "number", min: 1, max: 50, value: u.limit || "", placeholder: String(o.settings.tunnelsPerPerson || o.settings.defaultTunnels), title: "Connections allowed at once. Leave empty for the default." });
      box.setAttribute("aria-label", `Connection limit for ${u.username}`);
      box.onchange = () => act(() => call("users/limit", { id: u.id, limit: box.value ? Number(box.value) : null }), "Limit saved");
      limitCell = el("td", {}, el("span", { className: "conn", textContent: `${u.online} open, max ` }), box);
    }
    const dataCell = el("td", {}, bytes(u.bytes), cap ? el("small", { className: "capnote", textContent: ` of ${cap} GB` }) : null);
    const actions = el("td", { className: "acts" });
    if (!u.owner) {
      const btn = (label, run, danger) => {
        const b = el("button", { className: danger ? "plain danger" : "plain", type: "button", textContent: label });
        b.onclick = run;
        return b;
      };
      if (isFriends) actions.append(u.priority
        ? btn("Remove priority", () => act(() => call("users/priority", { id: u.id, on: false }), `${u.username} no longer has priority`))
        : btn("Give priority", () => act(() => call("users/priority", { id: u.id, on: true }), `${u.username} has priority access now`)));
      if (o.site === "priority") actions.append(btn("Remove access", () => act(() => call("users/priority?site=friends", { id: u.id, on: false }), `${u.username} no longer has priority`)));
      actions.append(btn("Kick", async () => {
        if (await confirmBox(`Kick ${u.username}?`, "This signs them out everywhere and cuts their connection right now. They can sign back in.", "Kick")) act(() => call("users/kick", { id: u.id }), `Kicked ${u.username}`);
      }));
      const more = btn("More", (e) => menu(e.currentTarget, [
        o.site !== "private" ? ["Activity", () => showActivity(u)] : null,
        isFriends ? ["Monthly data cap", async () => {
          const v = await askNumber(`Data cap for ${u.username}`, "How much they can use on this site each month. Leave empty to use the site-wide cap.", o.settings.dataCaps?.[u.id] ?? "", o.settings.dataCapGB ? String(o.settings.dataCapGB) : "No cap", "GB");
          if (v !== undefined) act(() => call("users/cap", { id: u.id, gb: v ? Number(v) : null }), "Data cap saved");
        }] : null,
        ["Reset password", () => resetAccount(u)],
        u.banned ? ["Unblock", () => act(() => call("users/unban", { id: u.id }), `Unblocked ${u.username}`)]
          : ["Block", async () => {
            if (await confirmBox(`Block ${u.username}?`, "They get kicked now and can't sign in again until you unblock them. Their account and saves stay.", "Block")) act(() => call("users/ban", { id: u.id }), `Blocked ${u.username}`);
          }, true],
        o.site === "priority" ? null : ["Delete account", async () => {
          if (await confirmBox(`Delete ${u.username}?`, "This erases their account, settings and saved sign-ins for good. It can't be undone.", "Delete account")) act(() => call("users/delete", { id: u.id }), `Deleted ${u.username}`);
        }, true],
      ]));
      more.setAttribute("aria-haspopup", "menu");
      actions.append(more);
    }
    return el("tr", {}, name, el("td", { textContent: day(u.created) }), el("td", { textContent: u.online ? "Now" : ago(u.lastSeen) }), dataCell, limitCell, actions);
  };
  search.oninput = () => { userQuery = search.value; drawRows(); };
  drawHead(); drawRows();
  return section(o.site === "priority" ? "People with priority access" : "Accounts",
    isFriends ? "Give priority sends someone to your priority site. Kick signs someone out right away. More has activity, data caps, password resets, blocking and deleting."
      : o.site === "priority" ? "Give or remove access from the Friends' site tab, or from someone's name in the chat." : null,
    users.length > 1 ? el("div", { className: "line" }, search) : null,
    users.length ? el("div", { className: "tablewrap" }, el("table", {}, el("thead", {}, head), body)) : el("p", { className: "hint", textContent: "No accounts yet." }));
}

function drawSignups(o) {
  const s = o.settings;
  const modes = [["open", "Open"], ["invite", "Invite code needed"], ["closed", "Closed"]];
  const seg = el("div", { className: "seg", role: "radiogroup" }, ...modes.map(([id, label]) => {
    const b = el("button", { type: "button", textContent: label, className: s.signups === id ? "on" : "" });
    b.setAttribute("role", "radio");
    b.setAttribute("aria-checked", s.signups === id);
    b.onclick = () => act(() => call("settings", { signups: id }), `Sign-up: ${label.toLowerCase()}`);
    return b;
  }));
  const max = el("input", { id: "maxacc", type: "number", min: 1, max: 1000, value: s.maxAccounts || "", placeholder: String(s.defaultMax) });
  max.setAttribute("aria-label", "Most accounts");
  const saveMax = el("button", { className: "plain", type: "button", textContent: "Save" });
  saveMax.onclick = () => act(() => call("settings", { maxAccounts: max.value ? Number(max.value) : null }), "Account limit saved");

  const uses = el("select", {}, el("option", { value: 1, textContent: "For 1 person" }), el("option", { value: 5, textContent: "For 5 people" }), el("option", { value: 0, textContent: "No limit" }));
  uses.setAttribute("aria-label", "How many people can use the code");
  const pri = el("input", { type: "checkbox", id: "invpri" });
  const make = el("button", { className: "main", type: "button", textContent: "Make invite link" });
  const linkOf = (c) => `${o.origin}/?invite=${c}`;
  make.onclick = () => act(async () => {
    const { code } = await call("invites", { max: Number(uses.value), priority: pri.checked });
    try { await navigator.clipboard.writeText(linkOf(code)); } catch {}
  }, pri.checked ? "Priority invite link made and copied" : "Invite link made and copied");
  const codes = s.invites.length ? el("ul", { className: "codes" }, ...s.invites.slice().reverse().map((i) => {
    const copy = el("button", { className: "plain", type: "button", textContent: "Copy link" });
    copy.onclick = async () => { try { await navigator.clipboard.writeText(linkOf(i.code)); toast("Link copied"); } catch { toast(linkOf(i.code)); } };
    const drop = el("button", { className: "plain danger", type: "button", textContent: "Delete" });
    drop.onclick = () => act(() => call("invites/delete", { code: i.code }), "Invite code deleted");
    const used = i.max ? `${i.uses} of ${i.max} used` : `Used ${i.uses} time${i.uses === 1 ? "" : "s"}`;
    return el("li", { className: i.max && i.uses >= i.max ? "spent" : "" }, el("code", { textContent: i.code }), i.priority ? el("b", { className: "tag pri", textContent: "Priority" }) : null, el("span", { textContent: used }), copy, drop);
  })) : el("p", { className: "hint", textContent: "No invite codes yet." });

  return section("Sign-ups", null,
    seg,
    el("div", { className: "line" }, el("label", { htmlFor: "maxacc", textContent: "Most accounts" }), max, saveMax),
    el("h3", { textContent: "Invite links" }),
    el("p", { className: "hint", textContent: "Send a friend the link: it opens the sign-up with the code filled in. A priority link also gives them priority access, and works even while sign-up is closed." }),
    el("div", { className: "line" }, uses, el("label", { className: "check" }, pri, "Gives priority access"), make), codes);
}

function drawLimits(o) {
  const s = o.settings;
  const box = el("input", { type: "number", min: 1, max: 50, value: s.tunnelsPerPerson || "", placeholder: String(s.defaultTunnels) });
  box.setAttribute("aria-label", "Connections per person");
  const save = el("button", { className: "plain", type: "button", textContent: "Save" });
  save.onclick = () => act(() => call("settings", { tunnelsPerPerson: box.value ? Number(box.value) : null }), "Limit saved");
  const cap = el("input", { type: "number", min: 0, max: 1000, step: 0.5, value: s.dataCapGB || "", placeholder: "No cap", className: "wide" });
  cap.setAttribute("aria-label", "Monthly data cap per person in GB");
  const saveCap = el("button", { className: "plain", type: "button", textContent: "Save" });
  saveCap.onclick = () => act(() => call("settings", { dataCapGB: cap.value ? Number(cap.value) : null }), "Data cap saved");
  return section("Limits", "Connections: how many copies of Lookout each person can have open at once. Data cap: how much each person can use in a month before pages stop loading; it resets on the 1st. Set one person's own cap under More in Accounts.",
    el("div", { className: "line" }, el("span", { textContent: "Connections per person" }), box, save),
    el("div", { className: "line" }, el("span", { textContent: "Data per person each month" }), cap, el("span", { textContent: "GB" }), saveCap));
}

function drawBlocked(o) {
  const area = el("textarea", { rows: 6, value: o.settings.blocked.join("\n"), placeholder: "example.com\nanother-site.com" });
  area.setAttribute("aria-label", "Blocked sites, one per line");
  const save = el("button", { className: "main", type: "button", textContent: "Save blocked sites" });
  save.onclick = () => act(() => call("settings", { blocked: area.value.split(/[\s,]+/).filter(Boolean) }), "Blocked sites saved");
  return section("Blocked sites", `One per line. Blocking a site also blocks its subdomains. Applies to ${o.site === "private" ? "your site" : o.site === "priority" ? "everyone on the priority site" : "everyone on the friends' site"}.`, area, el("div", { className: "row" }, save));
}

function drawAnnouncement(o) {
  const cur = o.settings.announcement;
  const area = el("textarea", { rows: 3, maxLength: 300, value: cur?.text || "", placeholder: "Down for updates at 8pm." });
  area.setAttribute("aria-label", "Announcement");
  const post = el("button", { className: "main", type: "button", textContent: cur ? "Update" : "Post" });
  post.onclick = () => {
    if (!area.value.trim()) return toast("Type a message first");
    act(() => call("settings", { announcement: { text: area.value } }), "Announcement posted");
  };
  const clear = cur ? el("button", { className: "plain", type: "button", textContent: "Remove" }) : null;
  if (clear) clear.onclick = () => act(() => call("settings", { announcement: null }), "Announcement removed");
  return section("Announcement", "Shows as a banner for everyone signed in, within about 15 seconds. They can close it.", area, el("div", { className: "row" }, clear, post));
}

function drawMaintenance(o) {
  const m = o.settings.maintenance;
  const area = el("textarea", { rows: 2, maxLength: 300, value: m.text || "", placeholder: "Lookout is down for maintenance. Check back soon." });
  area.setAttribute("aria-label", "Maintenance message");
  const go = el("button", { className: m.on ? "main" : "main danger", type: "button", textContent: m.on ? "Turn maintenance off" : "Turn maintenance on" });
  go.onclick = async () => {
    if (!m.on && !(await confirmBox("Turn on maintenance?", `Everyone on the ${o.site === "priority" ? "priority" : "friends'"} site gets cut off and sees your message until you turn it off.`, "Turn on"))) return;
    act(() => call("settings", { maintenance: { on: !m.on, text: area.value } }), m.on ? "Maintenance off" : "Maintenance on");
  };
  return section("Maintenance mode", m.on ? `On right now. Nobody can use the ${o.site === "priority" ? "priority" : "friends'"} site.` : `Closes the ${o.site === "priority" ? "priority" : "friends'"} site for everyone and shows your message.`,
    area, el("div", { className: "row" }, go));
}

function drawFeedback(list) {
  const items = list.map((f) => {
    const read = el("button", { className: "plain", type: "button", textContent: f.seen ? "Mark unread" : "Mark read" });
    read.onclick = () => act(() => call("feedback/read", { id: f.id, seen: !f.seen }));
    const del = el("button", { className: "plain danger", type: "button", textContent: "Delete" });
    del.onclick = () => act(() => call("feedback/delete", { id: f.id }), "Deleted");
    // Messages from the start-page box start with the kind, like "[Idea] ...".
    const m = /^\[(Site not working|Idea|Problem|Other)\] ([\s\S]*)$/.exec(f.text);
    const kind = m ? el("span", { className: "tag kind-" + m[1].split(" ")[0].toLowerCase(), textContent: m[1] }) : null;
    return el("div", { className: "fb" + (f.seen ? " seen" : "") },
      el("div", { className: "fbhead" }, el("b", { textContent: f.username || "Deleted account" }), kind || "", el("span", { textContent: ago(f.created) })),
      el("p", { className: "fbtext", textContent: m ? m[2] : f.text }),
      el("div", { className: "row" }, read, del));
  });
  const clear = el("button", { className: "plain", type: "button", textContent: "Delete all read" });
  clear.onclick = () => act(() => call("feedback/clear", {}), "Cleared read feedback");
  return section("Feedback", "Messages from people using this site. Unread first.",
    list.length ? el("div", { className: "fblist" }, ...items) : el("p", { className: "hint", textContent: "No feedback yet." }),
    list.length ? el("div", { className: "row" }, clear) : null);
}
// ---------- activity log ----------
function drawActivityLog(o) {
  const on = o.settings.activityLog;
  const b = el("button", { type: "button", className: on ? "plain" : "main", textContent: on ? "Turn off" : "Turn on" });
  b.onclick = () => act(() => call("settings", { activityLog: !on }), on ? "Activity log off" : "Activity log on");
  return section("Activity log", on
    ? "On. This site saves the names of the websites each account visits (like youtube.com), for 7 days. Never the pages, searches or anything typed. Everyone is told: it says so when they sign up, in their Settings under Privacy, and on the download page. Open someone's list from More in Accounts."
    : "Off. Nothing new is saved, and the notice to everyone is hidden. Turning it on saves the names of websites each account visits for 7 days, and tells everyone.",
    el("div", { className: "row" }, b));
}

function drawKeepAwake(o) {
  const k = o.settings.keepAwake, on = k.on;
  const b = el("button", { type: "button", className: on ? "plain" : "main", textContent: on ? "Turn off" : "Turn on" });
  b.onclick = () => act(() => call("settings", { keepAwake: !on }), on ? "Keep awake off" : "Keep awake on");
  const list = k.sites.length ? el("ul", { className: "awake" }, ...k.sites.map((s) => el("li", {},
    el("span", { className: "dot " + (s.at ? (s.ok ? "good" : "bad") : "") }),
    el("b", { textContent: s.url.replace(/^https?:\/\//, "").replace(/\/$/, "") }),
    el("span", { textContent: s.at ? `${s.ok ? "answered" : "didn't answer"} ${ago(s.at)}` : "not checked yet" }))))
    : el("p", { className: "hint", textContent: "This site doesn't know any addresses yet, so there's nothing to keep awake." });
  return section("Keep awake", on
    ? `On. Every ${k.every} minutes this site visits the addresses below, so Render never sees them sit idle for 15 minutes and never puts them to sleep.`
    : "Off. Render puts a free site to sleep after 15 minutes without visitors, and the next person waits about a minute for it to wake up.",
    list, el("div", { className: "row" }, b));
}

// ---------- AI ----------
function drawAI(o) {
  const a = o.settings.ai;
  if (!a.services.length) return section("AI", "Not set up yet. Add at least one free AI key to this site's settings on Render, then redeploy. The README has the steps: GROQ_API_KEY (free, no card), GEMINI_API_KEY (free, no card), and ANTHROPIC_API_KEY for Claude (a small free credit after you verify a phone number).");
  const daily = el("input", { id: "aidaily", type: "number", min: 0, max: 1000, value: a.daily });
  const save = el("button", { type: "button", className: "plain", textContent: "Save" });
  save.onclick = () => act(() => call("settings", { aiDaily: Number(daily.value) }), "AI limit saved");
  const parts = [el("div", { className: "line" }, el("label", { htmlFor: "aidaily", textContent: "Messages per person per day" }), daily, save),
    el("p", { className: "hint", textContent: "Set it to 0 to turn the AI off for everyone. You aren't limited on your own site." })];
  if (site === "private" && !a.services.includes("Claude")) parts.push(el("div", {},
    el("h3", { textContent: "Use Claude on your own Lookout" }),
    el("ol", { className: "steps" }, ...[
      "Go to console.anthropic.com and sign up (a Google account works).",
      "Verify your phone number. That unlocks a one-time free credit for Claude. No card needed.",
      "Open API keys, press Create key, name it Lookout, and copy the key (it starts with sk-ant-).",
      "In Render, open your own site (not the friends' or priority ones), then Environment.",
      "Add ANTHROPIC_API_KEY with the key as its value. Optional: add CLAUDE_MODEL set to claude-sonnet-5-5 for a smarter Claude that uses the credit faster.",
      "Save and deploy. Claude answers first on your site; when the free credit runs out, Groq takes over by itself and you're never charged.",
    ].map((t) => el("li", { textContent: t })))));
  return section("AI", `Answers come from ${a.services.join(", then ")}.${a.services.length > 1 ? " When one runs out of free use, the next one answers." : ""} ${a.usedToday} message${a.usedToday === 1 ? "" : "s"} asked today on this site. Chats aren't saved here.`, ...parts);
}

// ---------- chat ----------
function drawChat(c) {
  if (!c) return section("Chat", "Couldn't load the chat right now. Press Refresh.");
  const chatAct = (body, done) => act(() => call("chat", body), done);
  const pause = el("button", { type: "button", className: c.settings.lockdown ? "main" : "main danger", textContent: c.settings.lockdown ? "Resume chat" : "Pause chat" });
  pause.onclick = () => chatAct({ t: "lockdown", on: !c.settings.lockdown }, c.settings.lockdown ? "Chat resumed" : "Chat paused");
  const words = el("textarea", { rows: 4, value: (c.settings.words || []).join("\n"), placeholder: "One word or phrase per line" });
  words.setAttribute("aria-label", "Blocked words, one per line");
  const saveWords = el("button", { type: "button", className: "main", textContent: "Save word filter" });
  saveWords.onclick = () => chatAct({ t: "words", words: words.value.split("\n") }, "Word filter saved");
  const reports = c.reports.length ? el("div", { className: "fblist" }, ...c.reports.map((r) => {
    const who = r.anon ? `${c.people.find((p) => p.id === r.author)?.name || "Someone"} (posted anonymously)` : c.people.find((p) => p.id === r.author)?.name || (r.author === 0 ? "You" : "Deleted account");
    const del = el("button", { className: "plain danger", type: "button", textContent: r.still ? "Delete message" : "Already deleted", disabled: !r.still });
    del.onclick = () => chatAct({ t: "report.done", id: r.id, remove: true }, "Message deleted");
    const mute = el("button", { className: "plain", type: "button", textContent: "Time out 1 hour" });
    mute.onclick = () => chatAct({ t: "report.mute", id: r.id }, "Timed out for 1 hour");
    const dismiss = el("button", { className: "plain", type: "button", textContent: "Dismiss" });
    dismiss.onclick = () => chatAct({ t: "report.done", id: r.id }, "Dismissed");
    return el("div", { className: "fb" }, el("div", { className: "fbhead" }, el("b", { textContent: who }), el("span", { textContent: `in ${r.where} · ${ago(r.at)}` })),
      el("p", { className: "fbtext", textContent: r.text }), el("div", { className: "row" }, del, r.canMute ? mute : null, dismiss));
  })) : el("p", { className: "hint", textContent: "No reports right now." });
  const special = c.people.filter((p) => p.role !== "member" || p.muted || p.banned).sort((a, b) => a.name.localeCompare(b.name));
  const roleRows = special.map((p) => {
    const pick = el("select", {}, ...[["admin", "Admin"], ["mod", "Mod"], ["member", "Member"]].map(([v, l]) => el("option", { value: v, textContent: l, selected: p.role === v })));
    pick.setAttribute("aria-label", `Role for ${p.name}`);
    pick.onchange = () => chatAct({ t: "role", user: p.id, role: pick.value }, "Role saved");
    const cells = [el("td", {}, el("span", { className: "uname", textContent: p.name })), el("td", {}, pick),
      el("td", { textContent: p.muted ? `Timed out until ${new Date(p.muted).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}` : p.banned ? "Banned" : "" })];
    const acts = el("td", { className: "acts" });
    if (p.muted) { const b = el("button", { className: "plain", type: "button", textContent: "End time-out" }); b.onclick = () => chatAct({ t: "mute", user: p.id, minutes: 0 }, "Time-out ended"); acts.append(b); }
    if (p.banned) { const b = el("button", { className: "plain", type: "button", textContent: "Unban" }); b.onclick = () => chatAct({ t: "ban", user: p.id, on: false }, "Unbanned"); acts.append(b); }
    return el("tr", {}, ...cells, acts);
  });
  const addPick = el("select", {}, el("option", { value: "", textContent: "Pick someone" }), ...c.people.filter((p) => p.role === "member" && !p.banned).sort((a, b) => a.name.localeCompare(b.name)).map((p) => el("option", { value: p.id, textContent: p.name })));
  addPick.setAttribute("aria-label", "Person to give a role");
  const addRole = el("select", {}, el("option", { value: "mod", textContent: "Mod" }), el("option", { value: "admin", textContent: "Admin" }));
  addRole.setAttribute("aria-label", "Role to give");
  const give = el("button", { className: "plain", type: "button", textContent: "Give role" });
  give.onclick = () => addPick.value && chatAct({ t: "role", user: Number(addPick.value), role: addRole.value }, "Role given");
  return section("Chat", `${c.people.length} ${c.people.length === 1 ? "person" : "people"}, ${c.online} online now, ${c.messages} ${c.messages === 1 ? "message" : "messages"} saved.`,
    el("h3", { textContent: "Pause the chat" }),
    el("p", { className: "hint", textContent: c.settings.lockdown ? "Paused right now. Only mods and admins can send messages." : "For raids or drama: stops everyone but mods and admins from sending messages, in channels and group chats." }),
    el("div", { className: "row left" }, pause),
    el("h3", { textContent: `Reports (${c.reports.length})` }), reports,
    el("h3", { textContent: "Roles, time-outs and bans" }),
    special.length ? el("div", { className: "tablewrap" }, el("table", {}, el("tbody", {}, ...roleRows))) : el("p", { className: "hint", textContent: "Nobody has a role, time-out or ban yet." }),
    el("div", { className: "line" }, addPick, addRole, give),
    el("h3", { textContent: "Word filter" }),
    el("p", { className: "hint", textContent: "Messages and group names with these words get stopped. It catches tricks like 0 for o and spaces between letters. Admins and you aren't filtered." }),
    words, el("div", { className: "row" }, saveWords));
}

// ---------- data used, as a bar chart ----------
function drawUsage(o, u) {
  if (!u) return null;
  const days = [];
  for (let i = 29; i >= 0; i--) { const d = new Date(Date.now() - i * 86400000); days.push(d.toISOString().slice(0, 10)); }
  const byDay = new Map(u.days.map((d) => [d.day, d.bytes]));
  const values = days.map((d) => byDay.get(d) || 0);
  const max = Math.max(...values, 1);
  const W = 720, H = 170, gap = 2, bw = (W - gap * 29) / 30;
  const svgNS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("viewBox", `0 0 ${W} ${H + 22}`);
  svg.setAttribute("class", "usagechart");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", `Data used each day for the last 30 days. Most in one day: ${bytes(max)}.`);
  const tip = el("div", { className: "charttip", hidden: true });
  values.forEach((v, i) => {
    const h = v ? Math.max(3, (v / max) * H) : 0;
    const x = i * (bw + gap);
    const hit = document.createElementNS(svgNS, "rect");
    Object.entries({ x, y: 0, width: bw + gap, height: H, fill: "transparent" }).forEach(([k, val]) => hit.setAttribute(k, val));
    const bar = document.createElementNS(svgNS, "path");
    const r = Math.min(4, bw / 2, h);
    bar.setAttribute("d", h ? `M${x},${H} V${H - h + r} Q${x},${H - h} ${x + r},${H - h} H${x + bw - r} Q${x + bw},${H - h} ${x + bw},${H - h + r} V${H} Z` : "");
    bar.setAttribute("class", "bar");
    const g = document.createElementNS(svgNS, "g");
    g.append(hit, bar);
    const label = `${new Date(days[i] + "T12:00").toLocaleDateString(undefined, { month: "short", day: "numeric" })}: ${bytes(v)}`;
    g.addEventListener("pointerenter", () => { tip.textContent = label; tip.hidden = false; tip.style.left = ((x + bw / 2) / W) * 100 + "%"; bar.classList.add("hot"); });
    g.addEventListener("pointerleave", () => { tip.hidden = true; bar.classList.remove("hot"); });
    svg.append(g);
  });
  const axis = document.createElementNS(svgNS, "line");
  Object.entries({ x1: 0, x2: W, y1: H + 0.5, y2: H + 0.5, class: "axis" }).forEach(([k, val]) => axis.setAttribute(k, val));
  svg.append(axis);
  for (const [i, anchor] of [[0, "start"], [29, "end"]]) {
    const t = document.createElementNS(svgNS, "text");
    t.setAttribute("x", i === 0 ? 0 : W); t.setAttribute("y", H + 16); t.setAttribute("text-anchor", anchor); t.setAttribute("class", "tick");
    t.textContent = new Date(days[i] + "T12:00").toLocaleDateString(undefined, { month: "short", day: "numeric" });
    svg.append(t);
  }
  const share = u.month / u.renderLimit;
  return section("Data used", "Traffic through this site's server. Render's free plan includes about 5 GB a month per Render account and pauses the site when it runs out, so keep an eye on the bar.",
    el("div", { className: "stats" },
      stat("This month", bytes(u.month), meter(u.month, u.renderLimit)),
      stat("Of Render's free 5 GB", `${Math.round(share * 100)}%`, el("small", { textContent: share > 1 ? "Over the free amount. Render may pause the site until next month. A data cap can help." : share > 0.8 ? "Getting close. A data cap can help." : "A rough guide; Render counts a bit differently." }))),
    el("div", { className: "chartwrap" }, el("p", { className: "charttitle", textContent: `Each day, last 30 days · tallest bar ${bytes(max)}` }), svg, tip),
    u.top.length ? el("div", {}, el("h3", { textContent: "Most data this month" }), el("ol", { className: "toplist" }, ...u.top.map((t) => el("li", {}, el("span", { textContent: t.username }), el("b", { textContent: bytes(t.bytes) }))))) : null);
}

// ---------- tools: speed test, schedule, sign everyone out, restart, backup ----------
async function timeIt(url, opts) { const t0 = performance.now(); const r = await fetch(url, { cache: "no-store", ...opts }); await r.arrayBuffer(); return performance.now() - t0; }
async function speedOf(origin, label) {
  const out = { label, ping: null, down: null, server: null };
  try {
    const pings = [];
    for (let i = 0; i < 4; i++) pings.push(await timeIt(`${origin}/api/ping?${Math.random()}`, { signal: AbortSignal.timeout(70000) }));
    out.ping = Math.round(pings.sort((a, b) => a - b)[1]);
    const ms = await timeIt(`${origin}/api/speed?mb=2&${Math.random()}`, { signal: AbortSignal.timeout(30000) });
    out.down = Math.round((2 * 1048576 * 8) / (ms / 1000) / 1e5) / 10;
  } catch {}
  return out;
}
function drawTools(o) {
  const parts = [];
  if (o.site === "private") {
    const result = el("div", { className: "tablewrap" });
    const run = el("button", { className: "main", type: "button", textContent: "Run speed test" });
    run.onclick = async () => {
      run.disabled = true; run.textContent = "Testing, about 20 seconds";
      const sites = [["My site", location.origin, "private"], ["Friends' site", o.settings.links.friends, "friends"], ["Priority site", o.settings.links.priority, "priority"]].filter((x) => x[1]);
      const rows = [];
      for (const [label, origin, key] of sites) {
        const r = await speedOf(origin, label);
        try { r.server = (await call("netspeed", undefined, key)).mbps; } catch {}
        rows.push(r);
        result.replaceChildren(el("table", {}, el("thead", {}, el("tr", {}, ...["Site", "Response time", "Speed to you", "Site's own internet"].map((h) => el("th", { textContent: h })))),
          el("tbody", {}, ...rows.map((x) => el("tr", {}, el("td", { textContent: x.label }), el("td", { textContent: x.ping != null ? `${x.ping} ms` : "Didn't answer" }),
            el("td", { textContent: x.down != null ? `${x.down} Mbps` : "—" }), el("td", { textContent: x.server != null ? `${x.server} Mbps` : "—" }))))));
      }
      run.disabled = false; run.textContent = "Run again";
    };
    parts.push(el("h3", { textContent: "Speed test" }), el("p", { className: "hint", textContent: "Checks all three sites: how fast each one answers you, how fast it sends to you, and how fast its own internet is. A sleeping site takes up to a minute to wake first." }),
      el("div", { className: "row left" }, run), result);
  }
  // schedule
  const kinds = [["announce", "Post an announcement"], ["announce-clear", "Remove the announcement"], ["maintenance-on", "Turn maintenance on"], ["maintenance-off", "Turn maintenance off"]];
  const kind = el("select", {}, ...kinds.filter(([k]) => o.site !== "private" || !k.startsWith("maintenance")).map(([v, l]) => el("option", { value: v, textContent: l })));
  kind.setAttribute("aria-label", "What should happen");
  const when = el("input", { type: "datetime-local" });
  when.setAttribute("aria-label", "When");
  const text = el("input", { type: "text", maxLength: 300, placeholder: "Message (for announcements and maintenance)" });
  text.setAttribute("aria-label", "Message");
  const add = el("button", { className: "main", type: "button", textContent: "Schedule" });
  add.onclick = () => {
    if (!when.value) return toast("Pick a date and time.");
    act(() => call("schedule", { kind: kind.value, at: new Date(when.value).getTime(), text: text.value }), "Scheduled");
  };
  const list = (o.settings.schedule || []).map((x) => {
    const drop = el("button", { className: "plain danger", type: "button", textContent: "Cancel" });
    drop.onclick = () => act(() => call("schedule/delete", { id: x.id }), "Cancelled");
    return el("li", {}, el("b", { textContent: new Date(x.at).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) }),
      el("span", { textContent: (kinds.find((k) => k[0] === x.kind)?.[1] || x.kind) + (x.text ? `: “${x.text}”` : "") }), drop);
  });
  parts.push(el("h3", { textContent: "Schedule" }), el("p", { className: "hint", textContent: "Set an announcement or maintenance for later. If the site is asleep at that time, it happens the moment it wakes up." }),
    el("div", { className: "line wrap" }, kind, when, text, add), list.length ? el("ul", { className: "schedule" }, ...list) : el("p", { className: "hint", textContent: "Nothing scheduled." }));
  // everyone out / restart
  const kickAll = el("button", { className: "plain", type: "button", textContent: "Disconnect everyone" });
  kickAll.onclick = async () => { if (await confirmBox("Disconnect everyone?", "Cuts every open connection and the chat on this site right now. People can reconnect by reloading.", "Disconnect")) act(() => call("kickall", {}), "Everyone disconnected"); };
  const signOut = el("button", { className: "plain danger", type: "button", textContent: "Sign everyone out" });
  signOut.onclick = async () => { if (await confirmBox("Sign everyone out?", o.site === "private" ? "Signs out every other device on your site." : "Everyone on this site has to sign in again. Their saves stay.", "Sign everyone out")) act(() => call("kickall", { signout: true }), "Everyone signed out"); };
  const restart = el("button", { className: "plain danger", type: "button", textContent: "Restart site" });
  restart.onclick = async () => {
    if (!(await confirmBox("Restart this site?", "It goes offline for about a minute while Render starts it again. Everyone on it gets disconnected.", "Restart"))) return;
    try { await call("restart", {}); } catch {}
    toast("Restarting. Press Refresh in about a minute.");
  };
  parts.push(el("h3", { textContent: "Everyone at once" }), el("div", { className: "row left" }, kickAll, signOut, restart));
  // backup
  const dl = el("button", { className: "plain", type: "button", textContent: "Download backup" });
  dl.onclick = async () => {
    dl.disabled = true;
    try {
      const data = await call("backup");
      const a = el("a", { href: URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" })), download: `lookout-${data.site}-backup-${new Date().toISOString().slice(0, 10)}.json` });
      a.click();
      toast("Backup downloaded");
    } catch (e) { toast(e.message); } finally { dl.disabled = false; }
  };
  parts.push(el("h3", { textContent: "Backup" }), el("p", { className: "hint", textContent: "One file with this site's accounts, chat, feedback and settings. People's saved settings and sites aren't in it: those are locked with their own passwords. Keep the file private: it holds everyone's chat messages." }),
    el("div", { className: "row left" }, dl));
  return section("Tools", null, ...parts);
}

// ---------- the starting look for new accounts ----------
function drawDefaults(o) {
  const d = o.settings.defaults || {};
  const themes = [["galaxy", "Galaxy"], ["nebula", "Nebula"], ["deep", "Deep space"], ["aurora", "Aurora"], ["supernova", "Supernova"], ["eclipse", "Eclipse"]];
  const theme = el("select", {}, el("option", { value: "", textContent: "Galaxy (normal)" }), ...themes.map(([v, l]) => el("option", { value: v, textContent: l, selected: d.theme === v })));
  theme.setAttribute("aria-label", "Theme");
  const layout = el("select", {}, el("option", { value: "center", textContent: "Center", selected: d.startLayout !== "left" }), el("option", { value: "left", textContent: "Left", selected: d.startLayout === "left" }));
  layout.setAttribute("aria-label", "Start page layout");
  const toggles = [["showQuick", "Quick search buttons"], ["showWeather", "Weather"], ["showNotes", "Notes"], ["showChat", "Chat button"]].map(([k, l]) => {
    const box = el("input", { type: "checkbox", checked: d[k] !== false });
    box.dataset.key = k;
    return el("label", { className: "check" }, box, l);
  });
  const save = el("button", { className: "main", type: "button", textContent: "Save starting look" });
  save.onclick = () => {
    const defaults = { startLayout: layout.value };
    if (theme.value) defaults.theme = theme.value;
    for (const t of toggles) { const b = t.querySelector("input"); defaults[b.dataset.key] = b.checked; }
    act(() => call("settings", { defaults }), "Starting look saved");
  };
  return section("Starting look for new people", "What a brand-new account starts with. People can still change everything in their own Settings.",
    el("div", { className: "line wrap" }, el("span", { textContent: "Theme" }), theme, el("span", { textContent: "Layout" }), layout),
    el("div", { className: "line wrap" }, ...toggles), el("div", { className: "row" }, save));
}

let last = null;
async function load() {
  $("refresh").disabled = true;
  $("updated").textContent = site === "friends" ? "Checking your friends' site" : site === "priority" ? "Checking your priority site" : "";
  try {
    const [o, users, feedback, usage, chatData] = await Promise.all([call("overview"), call("users"),
      site === "friends" ? call("feedback").catch(() => []) : Promise.resolve([]),
      call("usage").catch(() => null),
      site === "friends" ? call("chat").catch(() => null) : Promise.resolve(null)]);
    last = o;
    const parts = [drawOverview(o), drawUsage(o, usage)];
    if (o.site === "friends") parts.push(drawFeedback(feedback));
    parts.push(drawUsers(o, users));
    if (o.site === "friends") parts.push(drawSignups(o));
    if (o.site !== "private") parts.push(drawActivityLog(o));
    if (o.settings.ai) parts.push(drawAI(o));
    if (o.settings.keepAwake) parts.push(drawKeepAwake(o));
    if (o.site === "friends") parts.push(drawChat(chatData));
    parts.push(drawTools(o));
    if (o.site === "friends") parts.push(drawLimits(o));
    parts.push(drawBlocked(o), drawAnnouncement(o));
    if (o.site === "friends" || o.site === "priority") parts.push(drawMaintenance(o), drawDefaults(o));
    if (o.site === "private" && !o.priorityConnected) parts.push(section("Priority site not set up", "Open the Priority site tab to see how to set it up."));
    // a row of jump links to each section
    const real = parts.filter(Boolean);
    real.forEach((p, i) => { p.id = "sec" + i; });
    const jump = el("nav", { className: "jump" }, ...real.map((p, i) => {
      const a = el("a", { href: "#sec" + i, textContent: p.querySelector("h2")?.textContent || "" });
      a.onclick = (e) => { e.preventDefault(); p.scrollIntoView({ behavior: "smooth", block: "start" }); };
      return a;
    }));
    jump.setAttribute("aria-label", "Jump to a section");
    parts.length = 0;
    parts.push(jump, ...real);
    if (o.site === "private" && !o.friendsConnected) parts.push(section("Friends' site not connected", "Open the Friends' site tab to see how to connect it."));
    const keep = document.activeElement && $("panel").contains(document.activeElement) && document.activeElement.matches("input, textarea");
    if (!keep) $("panel").replaceChildren(...parts);
    $("updated").textContent = `Updated ${new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
  } catch (e) {
    $("panel").replaceChildren(drawProblem(e));
    $("updated").textContent = "";
  } finally {
    $("refresh").disabled = false;
  }
}
for (const b of document.querySelectorAll("[data-site]")) {
  b.onclick = () => {
    site = b.dataset.site;
    for (const x of document.querySelectorAll("[data-site]")) x.setAttribute("aria-selected", x === b);
    $("panel").replaceChildren(el("p", { className: "hint", textContent: site === "friends" ? "Waking up your friends' site if it's asleep" : site === "priority" ? "Waking up your priority site if it's asleep" : "Loading" }));
    load();
  };
}
$("refresh").onclick = load;
setInterval(() => { if (!document.hidden && !busy && !document.querySelector("dialog[open]")) load(); }, 30_000);
load();
