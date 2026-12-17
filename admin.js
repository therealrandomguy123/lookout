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

async function call(path, body) {
  const join = path.includes("?") ? "&" : "?";
  const url = `/api/admin/${path}${site !== "private" ? join + "site=" + site : ""}`;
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
        el("li", { textContent: "On your friends' site, add PRIORITY_SITE with the new priority link, so people you pick get sent there." }),
        el("li", { textContent: "On this site (your private one), add PRIORITY_SITE with the same link. Save." }),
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

function drawUsers(o, users) {
  const isFriends = o.site === "friends";
  const rows = users.map((u) => {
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
      // Access is stored by the friends' site, so this goes there even from the priority tab.
      if (o.site === "priority") actions.append(btn("Remove access", () => act(() => call("users/priority?site=friends", { id: u.id, on: false }), `${u.username} no longer has priority`)));
      actions.append(...[
        btn("Kick", async () => {
          if (await confirmBox(`Kick ${u.username}?`, "This signs them out everywhere and cuts their connection right now. They can sign back in.", "Kick")) act(() => call("users/kick", { id: u.id }), `Kicked ${u.username}`);
        }),
        u.banned
          ? btn("Unblock", () => act(() => call("users/unban", { id: u.id }), `Unblocked ${u.username}`))
          : btn("Block", async () => {
            if (await confirmBox(`Block ${u.username}?`, "They get kicked now and can't sign in again until you unblock them. Their account and saves stay.", "Block")) act(() => call("users/ban", { id: u.id }), `Blocked ${u.username}`);
          }),
        o.site === "priority" ? null : btn("Delete", async () => {
          if (await confirmBox(`Delete ${u.username}?`, "This erases their account, settings and saved sign-ins for good. It can't be undone.", "Delete account")) act(() => call("users/delete", { id: u.id }), `Deleted ${u.username}`);
        }, true)].filter(Boolean));
    }
    return el("tr", {}, name, el("td", { textContent: day(u.created) }), el("td", { textContent: u.online ? "Now" : ago(u.lastSeen) }), el("td", { textContent: bytes(u.bytes) }), limitCell, actions);
  });
  const head = el("tr", {}, ...["Name", "Joined", "Last on", "Data this month", isFriends ? "Connections" : null, ""].filter((x) => x !== null).map((h) => el("th", { textContent: h })));
  return section(o.site === "priority" ? "People with priority access" : "Accounts",
    isFriends ? "Give priority sends someone to your priority site. Kick signs someone out right away. Block also stops them signing back in, and takes away priority."
      : o.site === "priority" ? "Give or remove access from the Friends' site tab, or from someone's name in the chat." : null,
    users.length ? el("div", { className: "tablewrap" }, el("table", {}, el("thead", {}, head), el("tbody", {}, ...rows))) : el("p", { className: "hint", textContent: "No accounts yet." }));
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
  const make = el("button", { className: "main", type: "button", textContent: "Make invite code" });
  make.onclick = () => act(async () => {
    const { code } = await call("invites", { max: Number(uses.value) });
    try { await navigator.clipboard.writeText(code); } catch {}
  }, "Invite code made and copied");
  const codes = s.invites.length ? el("ul", { className: "codes" }, ...s.invites.slice().reverse().map((i) => {
    const copy = el("button", { className: "plain", type: "button", textContent: "Copy" });
    copy.onclick = async () => { try { await navigator.clipboard.writeText(i.code); toast("Copied"); } catch { toast(i.code); } };
    const drop = el("button", { className: "plain danger", type: "button", textContent: "Delete" });
    drop.onclick = () => act(() => call("invites/delete", { code: i.code }), "Invite code deleted");
    const used = i.max ? `${i.uses} of ${i.max} used` : `Used ${i.uses} time${i.uses === 1 ? "" : "s"}`;
    return el("li", { className: i.max && i.uses >= i.max ? "spent" : "" }, el("code", { textContent: i.code }), el("span", { textContent: used }), copy, drop);
  })) : el("p", { className: "hint", textContent: "No invite codes yet." });

  return section("Sign-ups", null,
    seg,
    el("div", { className: "line" }, el("label", { htmlFor: "maxacc", textContent: "Most accounts" }), max, saveMax),
    el("h3", { textContent: "Invite codes" }),
    el("p", { className: "hint", textContent: "Only needed when sign-up is set to invite code. Give a friend a code; they type it when they make their account." }),
    el("div", { className: "line" }, uses, make), codes);
}

function drawLimits(o) {
  const s = o.settings;
  const box = el("input", { type: "number", min: 1, max: 50, value: s.tunnelsPerPerson || "", placeholder: String(s.defaultTunnels) });
  box.setAttribute("aria-label", "Connections per person");
  const save = el("button", { className: "plain", type: "button", textContent: "Save" });
  save.onclick = () => act(() => call("settings", { tunnelsPerPerson: box.value ? Number(box.value) : null }), "Limit saved");
  return section("Limits", "How many copies of Lookout each person can have open at once. You can also set one person's limit in Accounts.",
    el("div", { className: "line" }, el("span", { textContent: "Connections per person" }), box, save));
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
let last = null;
async function load() {
  $("refresh").disabled = true;
  $("updated").textContent = site === "friends" ? "Checking your friends' site" : site === "priority" ? "Checking your priority site" : "";
  try {
    const [o, users, feedback] = await Promise.all([call("overview"), call("users"), site === "friends" ? call("feedback").catch(() => []) : Promise.resolve([])]);
    last = o;
    const parts = [drawOverview(o), drawUsers(o, users)];
    if (o.site === "friends") parts.push(drawFeedback(feedback), drawSignups(o), drawLimits(o));
    parts.push(drawBlocked(o), drawAnnouncement(o));
    if (o.site === "friends" || o.site === "priority") parts.push(drawMaintenance(o));
    if (o.site === "private" && !o.priorityConnected) parts.push(section("Priority site not set up", "Open the Priority site tab to see how to set it up."));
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
