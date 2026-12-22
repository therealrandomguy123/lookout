"use strict";
// The settings window and the history window.
const el = (tag, props = {}, ...kids) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids);
  return node;
};
const toggle = (key, label, help) => ({ type: "toggle", key, label, help });
const choice = (key, label, options, help) => ({ type: "choice", key, label, options, help });
const range = (key, label, min, max, unit = "%", step = 1) => ({ type: "range", key, label, min, max, unit, step });
const words = (key, label, help, placeholder) => ({ type: "text", key, label, help, placeholder });
const button = (label, name, run, help, danger) => ({ type: "button", label, name, run, help, danger });

const SECTIONS = [
  ["Look", [
    { type: "themes", label: "Theme" },
    { type: "color", key: "accent", label: "Highlight color", help: "Used for buttons and anything switched on." },
    choice("background", "Background", [["live", "Moving galaxy"], ["still", "Still galaxy"], ["plain", "Just stars"], ["picture", "My picture"]]),
    { type: "picture", label: "My picture", help: "Pick a picture from this device to use as the background." },
    range("pictureDim", "Darken my picture", 0, 85),
    range("stars", "Stars", 0, 150), range("glow", "Galaxy glow", 10, 120), range("speed", "Galaxy speed", 0, 200),
    toggle("shooting", "Shooting stars"), toggle("parallax", "Sky follows the mouse"),
    range("clear", "See-through glass", 0, 100), range("blur", "Glass blur", 0, 50, "px"), range("corners", "Round corners", 0, 30, "px"),
    range("size", "Button and text size", 80, 130, "%", 5),
  ]],
  ["Tabs and toolbar", [
    choice("tabSide", "Tabs", [["top", "Along the top"], ["left", "Down the left"]]),
    toggle("hideTabs", "Hide the tabs", "More room for pages. The tabs button at the left of the toolbar, or Alt+X, brings them back."),
    toggle("compact", "Slim toolbar"), toggle("tabIcons", "Site icons on tabs"),
    toggle("showHome", "Start page button"), toggle("showStar", "Add to start page button"), toggle("showDark", "Dark pages button"), toggle("showSplit", "Split screen button"),
    toggle("showZoom", "Zoom buttons"), toggle("showFull", "Full screen button"), toggle("showHistory", "History button"),
    toggle("showCloak", "Blank-tab button", "Opens Lookout inside an about:blank tab to hide the address."),
    toggle("showYouTube", "YouTube button", "Opens Lookout's YouTube app: search and watch videos. Alt+Y does it too."),
    { ...toggle("showAI", "Ask AI button", "The big button under the search box. Type a question first and it asks the AI. Alt+A opens the AI too."), show: () => !!Cloud.me?.ai },
    { ...toggle("showAIButton", "Ask about this page button", "A ✦ button in the top bar that asks the AI about the page you're on. Alt+Q does it too."), show: () => !!Cloud.me?.ai },
    { ...toggle("showChat", "Chat button", "Opens the chat with everyone on this Lookout."), show: () => !!Cloud.me?.chat },
    { ...toggle("showShare", "Share button", "Shows a step-by-step guide for helping a friend get Lookout."), show: () => !!Cloud.me?.share },
  ]],
  ["Start page", [
    choice("startLayout", "Layout", [["center", "Center"], ["left", "Left"]]),
    toggle("showClock", "Clock"), toggle("clock24", "24-hour clock"), toggle("seconds", "Show seconds"), toggle("showDate", "Date"),
    toggle("showLogo", "Lookout logo"), toggle("showGreeting", "Greeting"), words("name", "Your name", "Added to the greeting."),
    toggle("showSearch", "Search box"), toggle("showQuick", "Quick search buttons", "Google, DuckDuckGo, YouTube and Wikipedia under the search box."), toggle("showTiles", "Your sites"), choice("tileSize", "Site size", [["s", "Small"], ["m", "Medium"], ["l", "Large"]]), toggle("tileLabels", "Site names"),
    toggle("showWeather", "Weather", "Weather data by Open-Meteo.com, CC BY 4.0."), { type: "button", label: "Weather city", name: () => (set.city ? `${set.city.name}, change` : "Pick a city"), run: () => pickCity() },
    choice("unit", "Temperature", [["f", "Fahrenheit"], ["c", "Celsius"]]), toggle("showNotes", "Notes"),
    { ...toggle("showFeedback", "Feedback button", "A button in the corner for sending ideas and broken sites to the owner."), show: () => !!Cloud.me?.feedback },
  ]],
  ["Browsing", [
    choice("startup", "When Lookout opens", [["restore", "Bring my tabs back"], ["fresh", "Start page"], ["page", "One set page"]]),
    words("homePage", "Set page", "Opens when you choose “One set page”.", "example.com"),
    choice("engine", "Search with", Object.entries(ENGINES).map(([k, v]) => [k, v.name]), "Google often asks visitors coming through a server to prove they are human."),
    words("customEngine", "My own search address", "Put %s where the search words go.", "https://example.com/search?q=%s"),
    toggle("suggest", "Suggest sites while I type", "Uses only your history and your sites."),
    toggle("confirmClose", "Ask before closing Lookout", "An extra step so you do not close it by accident."),
    toggle("newTabNext", "Open new tabs next to the current one"), toggle("linksBehind", "Open new-tab links in the background"),
  ]],
  ["Web pages", [
    toggle("dark", "Dark pages", "Turns light pages dark. Some pages may look odd."),
    range("zoom", "Zoom", 50, 200, "%", 5), toggle("siteZoom", "Remember zoom for each site"),
    toggle("blockAds", "Block common ads and trackers", "Turn this off if a page does not work."), toggle("blockPopups", "Block pop-ups you did not click"),
    choice("transport", "Connection engine", [["epoxy", "Epoxy (faster)"], ["libcurl", "libcurl (fallback)"]], "If a site keeps loading forever or disconnecting, try the other one."),
    { type: "button", label: "Connection", name: "Reconnect Lookout", run: () => { $("settings").close?.(); heal("manual", { force: true }); }, help: "If pages stop loading, this reconnects Lookout and reloads your tabs. It also happens by itself when Lookout notices. Alt+Shift+R does it too." },
    toggle("realPopups", "Sign-in windows open as real pop-ups", "Needed for buttons like \u201cSign in with Google\u201d."),
  ]],
  ["Keyboard", [toggle("keysOn", "Use keyboard shortcuts", "Alt+1 to Alt+9 also jump to a tab. Alt+/ shows every shortcut."), { type: "keys" }]],
  ["Privacy", [
    { type: "note", label: "What the owner can see", text: "The owner of this Lookout can see the names of the websites your account visits, like youtube.com. Not the pages, searches or what you type. Kept for 7 days.", show: () => !!Cloud.me?.watched },
    toggle("keepHistory", "Keep history"), choice("historyDays", "Delete history after", [[7, "1 week"], [30, "1 month"], [90, "3 months"], [365, "1 year"]]),
    button("History", "Clear history", async () => {
      if (!(await ask({ title: "Clear all history?", text: "This removes it from your account on every device.", yes: "Clear history", danger: true }))) return;
      profile.history = [];
      Cloud.touch("profile");
      toast("History cleared");
    }),
    button("Cookies and site data", "Clear site data", clearSites, "Signs you out of every website you opened here."),
    toggle("wipeOnSignOut", "Clean this device when I sign out", "Your account keeps its copy."),
  ]],
  ["Account", [
    { type: "account" },
    { type: "button", label: "Admin", name: "Open admin panel", run: () => openAdmin(), show: () => !!Cloud.me?.admin, help: "Opens in a Lookout tab. Manage all three of your sites." },
    { type: "note", label: "Data this month", text: () => `${gb(Cloud.me.data.used)} of ${gb(Cloud.me.data.cap)} used. It resets on the 1st of each month.`, show: () => !!Cloud.me?.data },
    { type: "button", label: "Priority access", name: "Switch to Lookout Priority", run: () => switchToPriority(), show: () => !!Cloud.me?.priority, help: "A faster copy for a few people. Sign in there with the same username and password." },
    { type: "button", label: "Lookout file", name: "Download", run: () => downloadLauncher("own"), help: () => (Cloud.me?.site === "priority" ? "Lookout Priority.html" : "Lookout.html") + ": Lookout runs right inside this file." },
    { type: "button", label: "Launcher", name: "Download launcher", run: () => downloadLauncher("own", true), help: () => (Cloud.me?.site === "priority" ? "Lookout Priority Launcher.html" : "Lookout Launcher.html") + ": opens Lookout in a blank tab, for browsers that won't keep you signed in inside a file." },
    { type: "button", label: "Priority file", name: "Download", run: () => downloadLauncher("priority"), show: () => !!Cloud.me?.priority, help: "Lookout Priority.html: Lookout Priority runs right inside this file." },
    { type: "button", label: "Priority launcher", name: "Download it", run: () => downloadLauncher("priority", true), show: () => !!Cloud.me?.priority, help: "Lookout Priority Launcher.html: opens Lookout Priority in a blank tab." },
    { type: "button", label: "Send feedback", name: "Send feedback", run: () => sendFeedback(), show: () => !!Cloud.me?.feedback, help: "Send a site that doesn't work, an idea, or a problem to the owner." },
    toggle("saveSites", "Save my signed-in sites", "Keeps website sign-ins in your account, locked with your password."),
    button("Save", "Save now", async () => { await Cloud.saveNow(); refreshSettings(); }),
    button("Backup file", "Download backup", () => {
      const { settings, keys, tiles, notes, zooms } = profile;
      const a = el("a", { href: URL.createObjectURL(new Blob([JSON.stringify({ lookout: 1, settings, keys, tiles, notes, zooms }, null, 2)], { type: "application/json" })), download: "lookout-backup.json" });
      a.click();
    }, "Your settings, sites and notes. It has no passwords or sign-ins in it."),
    button("Restore", "Use a backup file", restoreBackup),
    button("Defaults", "Reset all settings", async () => {
      if (!(await ask({ title: "Reset all settings?", text: "Your sites, notes, history and sign-ins stay.", yes: "Reset settings", danger: true }))) return;
      profile.settings = {};
      profile.keys = {};
      Cloud.touch("profile");
      applySettings();
      refreshSettings();
    }),
    button("Password", "Change password", () => ask({
      title: "Change password", text: "Your other devices will need to sign in again.", yes: "Change password",
      fields: [{ label: "Current password", type: "password", autocomplete: "current-password" }, { label: "New password", type: "password", autocomplete: "new-password" }, { label: "New password again", type: "password", autocomplete: "new-password" }],
      run: async ([old, next, again]) => {
        if (next.length < 8) throw new Error("Use at least 8 characters for the new password.");
        if (next !== again) throw new Error("The two new passwords do not match.");
        await Vault.changePassword(Cloud.me.username, old, next);
        toast("Password changed");
      },
    }), "If you forget it, nobody can recover your saved data."),
    button("This device", "Sign out", () => signOut("logout")),
    button("All devices", "Sign out everywhere", () => signOut("signout-all")),
    button("Delete", "Delete account", () => ask({
      title: "Delete your account?", text: "This erases your settings, history and saved sign-ins for good. It cannot be undone.", yes: "Delete account", danger: true,
      fields: [{ label: "Password", type: "password", autocomplete: "current-password" }],
      run: async ([password]) => { stopSaving(); try { await Vault.deleteAccount(Cloud.me.username, password); } catch (e) { location.reload(); throw e; } location.replace(location.pathname); },
    }), "", true),
  ]],
];

const gb = (b) => (b >= 1e9 ? (b / 1e9).toFixed(1) + " GB" : Math.round(b / 1e6) + " MB");
const SECTION_ICONS = { Look: "look", "Tabs and toolbar": "window", "Start page": "home", Browsing: "globe", "Web pages": "page", Keyboard: "keyboard", Privacy: "shield", Account: "person" };
async function sendFeedback() {
  const box = $("ask");
  const area = el("textarea", { rows: 5, maxLength: 2000, placeholder: "A site that doesn't work, an idea, anything..." });
  area.setAttribute("aria-label", "Your feedback");
  const problem = el("p", { className: "problem" });
  const no = el("button", { type: "button", className: "plain", textContent: "Cancel" });
  const ok = el("button", { className: "main", textContent: "Send" });
  const form = el("form", {}, el("h2", { textContent: "Send feedback" }), el("p", { className: "hint", textContent: "Goes straight to the owner of this Lookout." }), area, problem, el("div", { className: "row" }, no, ok));
  box.replaceChildren(form);
  box.showModal();
  no.onclick = () => box.close();
  area.focus();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const text = area.value.trim();
    if (text.length < 2) { problem.textContent = "Type a message first."; return; }
    ok.disabled = true;
    try { await Vault.json("feedback", { text }); box.close(); toast("Thanks! Sent to the owner."); }
    catch (err) { problem.textContent = err.message; ok.disabled = false; }
  };
}
function stopSaving() {
  Cloud.leaving = true;
  for (const t of tabs) dropFrame(t);
  for (const k of Object.keys(Cloud.timers)) clearTimeout(Cloud.timers[k]);
  Cloud.touch = Cloud.send = Cloud.checkSites = async () => {};
}
async function signOut(route) {
  Cloud.leaving = true;
  await Cloud.saveNow();
  if (Cloud.status !== "Saved" && !(await ask({ title: "Sign out without saving?", text: "The last changes could not be saved to your account.", yes: "Sign out", danger: true }))) return;
  const wipe = set.wipeOnSignOut;
  stopSaving();
  await Vault.json(route, {}).catch(() => {});
  if (wipe) {
    controller?.cookieJar.clear();
    await controller?.persistCookies();
    await Vault.wipeDevice();
  } else await Vault.set("key", null);
  location.replace(location.pathname);
}
async function clearSites() {
  if (!(await ask({ title: "Clear site data?", text: "This signs you out of every website you opened here, on all your devices, and reloads Lookout.", yes: "Clear site data", danger: true }))) return;
  for (const t of tabs) dropFrame(t);
  for (const k of Object.keys(localStorage)) if (k.includes("@")) localStorage.removeItem(k);
  sessionStorage.clear();
  controller?.cookieJar.clear();
  await controller?.persistCookies();
  for (const { name } of (await indexedDB.databases?.()) || []) if (name.includes("@")) indexedDB.deleteDatabase(name);
  for (const name of await caches.keys()) await caches.delete(name);
  if (Cloud.jar) while (Cloud.busy.sites) await new Promise((r) => setTimeout(r, 100));
  if (Cloud.jar) await Cloud.send("sites");
  await Cloud.saveNow();
  Cloud.leaving = true;
  location.reload();
}
function pickFile(accept) {
  return new Promise((done) => {
    const input = el("input", { type: "file", accept });
    input.onchange = () => done(input.files[0]);
    input.oncancel = () => done(null);
    input.click();
  });
}
async function restoreBackup() {
  const file = await pickFile(".json,application/json");
  if (!file) return;
  try {
    const b = JSON.parse(await file.text());
    if (b.lookout !== 1 || !Array.isArray(b.tiles)) throw 0;
    const settings = {};
    for (const k of Object.keys(DEFAULTS)) if (b.settings?.[k] !== undefined && (DEFAULTS[k] === null || typeof b.settings[k] === typeof DEFAULTS[k])) settings[k] = b.settings[k];
    profile.settings = settings;
    profile.keys = Object.fromEntries(Object.entries(b.keys || {}).filter(([k, v]) => ACTIONS[k] && typeof v === "string"));
    profile.tiles = b.tiles.filter((t) => /^https?:/.test(t.url)).map((t) => ({ id: uid(), url: t.url, title: String(t.title || hostOf(t.url)) }));
    profile.notes = String(b.notes || "");
    profile.zooms = Object.fromEntries(Object.entries(b.zooms || {}).filter(([, v]) => v >= 30 && v <= 300));
    Cloud.touch("profile");
    applySettings();
    refreshSettings();
    toast("Backup restored");
  } catch { toast("That file is not a Lookout backup"); }
}
async function pickPicture() {
  const file = await pickFile("image/*");
  if (!file) return;
  try {
    const img = await createImageBitmap(file);
    let data, side = 2560;
    do { // shrink until it is small enough to save
      const k = Math.min(1, side / Math.max(img.width, img.height));
      const c = el("canvas", { width: Math.round(img.width * k), height: Math.round(img.height * k) });
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      data = c.toDataURL("image/jpeg", 0.84);
      side *= 0.8;
    } while (data.length > 1_700_000);
    picture = data;
    await Vault.set("copy:picture", picture);
    set.background = "picture";
    Cloud.touch("picture");
    applySettings();
    refreshSettings();
  } catch { toast("That file could not be opened as a picture"); }
}

// ---------- drawing the settings ----------
let section = "Look", query = "";
function drawItem(item) {
  const change = (value, redraw) => {
    set[item.key] = value;
    applySettings();
    if (item.key === "dark") tabs.forEach(shade);
    if (item.key === "historyDays") trimHistory();
    if (item.key === "transport") switchTransport(value);
    if (item.key === "saveSites") value ? Cloud.checkSites() : Cloud.upload("sites", { cookies: "{}", storage: {} }).then(() => { Cloud.siteHash = ""; }).catch(() => {});
    if (redraw) refreshSettings();
  };
  const row = (control, tag = "label") => el(tag, { className: "item" }, el("span", { className: "text" }, el("b", { textContent: item.label }), ...(item.help ? [el("small", { textContent: typeof item.help === "function" ? item.help() : item.help })] : [])), control);
  if (item.type === "toggle") {
    const box = el("input", { type: "checkbox", className: "switch", checked: set[item.key] });
    box.onchange = () => change(box.checked);
    return row(box);
  }
  if (item.type === "range") {
    const out = el("output", { textContent: set[item.key] + item.unit });
    const slide = el("input", { type: "range", min: item.min, max: item.max, step: item.step, value: set[item.key] });
    slide.oninput = () => { out.textContent = slide.value + item.unit; change(Number(slide.value)); };
    return row(el("span", { className: "slide" }, slide, out));
  }
  if (item.type === "choice") {
    const pick = el("select", {}, ...item.options.map(([v, name]) => el("option", { value: v, textContent: name, selected: v === set[item.key] })));
    pick.onchange = () => change(item.options[pick.selectedIndex][0]);
    return row(pick);
  }
  if (item.type === "text") {
    const input = el("input", { type: "text", value: set[item.key], placeholder: item.placeholder || "", maxLength: 300 });
    input.onchange = () => change(input.value.trim());
    return row(input);
  }
  if (item.type === "color") {
    const input = el("input", { type: "color", value: set.accent || THEMES[set.theme].accent });
    input.oninput = () => change(input.value);
    const reset = el("button", { className: "plain", textContent: "Match theme" });
    reset.onclick = () => change("", true);
    return row(el("span", { className: "pair" }, input, reset), "div");
  }
  if (item.type === "themes") {
    return el("div", { className: "themes", role: "radiogroup" }, ...Object.entries(THEMES).map(([id, t]) => {
      const b = el("button", { className: "theme" + (set.theme === id ? " on" : "") }, el("i"), el("span", { textContent: t.name }));
      b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", set.theme === id);
      b.firstChild.style.background = `radial-gradient(ellipse at 50% 50%, ${t.colors.core} 0 5%, ${t.colors.tip} 16%, ${t.colors.arm} 36%, ${t.colors.mid} 68%, ${t.colors.deep})`;
      b.onclick = () => { profile.settings.accent = ""; set.theme = id; applySettings(); refreshSettings(); };
      return b;
    }));
  }
  if (item.type === "picture") {
    const b = el("button", { className: "plain", textContent: picture ? "Change picture" : "Choose picture" });
    b.onclick = pickPicture;
    return row(b, "div");
  }
  if (item.type === "button") {
    const b = el("button", { className: item.danger ? "plain danger" : "plain", textContent: typeof item.name === "function" ? item.name() : item.name });
    b.onclick = item.run;
    return row(b, "div");
  }
  if (item.type === "note") {
    return el("div", { className: "item note" }, el("span", { className: "text" }, el("b", { textContent: item.label }), el("small", { textContent: typeof item.text === "function" ? item.text() : item.text })));
  }
  if (item.type === "account") {
    const when = Cloud.savedAt ? `, ${new Date(Cloud.savedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : "";
    return el("div", { className: "who" }, el("strong", { textContent: Cloud.me.username }), el("span", { id: "savestate", textContent: Cloud.status + when }));
  }
  if (item.type === "keys") {
    return el("div", {}, ...Object.entries(ACTIONS).map(([id, [name]]) => {
      const b = el("button", { className: "plain key", textContent: keyFor(id) || "None" });
      b.onclick = () => {
        b.textContent = "Press keys";
        b.onkeydown = (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (e.key === "Escape") return refreshSettings();
          if (e.key === "Backspace" || e.key === "Delete") profile.keys[id] = "";
          else {
            const combo = keyName(e);
            if (!combo) return;
            if (!/Ctrl|Alt|Meta|F\d/.test(combo)) { b.textContent = "Add Alt or Ctrl"; return; }
            for (const other of Object.keys(ACTIONS)) if (other !== id && keyFor(other) === combo) profile.keys[other] = "";
            profile.keys[id] = combo;
          }
          Cloud.touch("profile");
          applySettings();
          refreshSettings();
        };
        b.onblur = () => refreshSettings();
      };
      return el("div", { className: "item" }, el("span", { className: "text" }, el("b", { textContent: name })), b);
    }), el("p", { className: "hint", textContent: "Click a shortcut, then press the new keys. Backspace removes it. Your main browser keeps some keys, like Ctrl+T, for itself." }));
  }
}
function openSettings(to) {
  if (typeof to === "string") section = to;
  query = "";
  const box = $("settings");
  const find = el("input", { type: "text", placeholder: "Find a setting", id: "findsetting" });
  find.setAttribute("aria-label", "Find a setting");
  find.oninput = () => { query = find.value.trim().toLowerCase(); refreshSettings(); };
  const shut = el("button", { className: "icon", innerHTML: icon("cross") });
  shut.setAttribute("aria-label", "Close settings");
  shut.onclick = () => box.close();
  box.replaceChildren(el("nav", {}, el("h2", { textContent: "Settings" }), find, el("div", { id: "sections" })), el("div", { id: "items" }), shut);
  refreshSettings();
  if (!box.open) box.showModal();
}
function refreshSettings() {
  if (!$("items")) return;
  $("sections").replaceChildren(...SECTIONS.map(([name]) => {
    const b = el("button", { innerHTML: icon(SECTION_ICONS[name] || "gear"), className: !query && name === section ? "on" : "" });
    b.append(name);
    b.onclick = () => { section = name; query = ""; $("findsetting").value = ""; refreshSettings(); $("items").scrollTop = 0; };
    return b;
  }));
  const groups = query
    ? SECTIONS.map(([n, items]) => [n, items.filter((i) => i.label && `${i.label} ${typeof i.help === "function" ? i.help() : i.help || ""}`.toLowerCase().includes(query))]).filter(([, items]) => items.length)
    : SECTIONS.filter(([n]) => n === section);
  for (const g of groups) g[1] = g[1].filter((i) => !i.show || i.show());
  const at = $("items").scrollTop;
  $("items").replaceChildren(...(groups.length ? groups.flatMap(([n, items]) => [el("h3", { textContent: n }), ...items.map(drawItem)]) : [el("p", { className: "hint", textContent: "No setting matches that." })]));
  $("items").scrollTop = at;
}
Cloud.onchange = () => { if ($("savestate")) $("savestate").textContent = Cloud.status; };

// ---------- history ----------
function openHistory() {
  const box = $("history");
  const find = el("input", { type: "text", placeholder: "Search history" });
  find.setAttribute("aria-label", "Search history");
  const list = el("div", { className: "days" });
  const shut = el("button", { className: "icon", innerHTML: icon("cross") });
  shut.setAttribute("aria-label", "Close history");
  shut.onclick = () => box.close();
  const show = () => {
    const words = find.value.toLowerCase().split(/\s+/).filter(Boolean);
    const hits = profile.history.filter((e) => words.every((w) => (e.u + " " + e.t).toLowerCase().includes(w))).slice(0, 400);
    let day = "";
    list.replaceChildren(...hits.flatMap((e) => {
      const d = new Date(e.d);
      const name = d.toDateString() === new Date().toDateString() ? "Today" : d.toDateString() === new Date(Date.now() - 864e5).toDateString() ? "Yesterday" : d.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
      const open = el("button", { className: "open", title: e.u }, iconEl(e.u), el("b", { textContent: e.t || hostOf(e.u) }), el("span", { textContent: hostOf(e.u) }), el("time", { textContent: d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) }));
      open.onclick = () => { box.close(); current.url ? newTab(e.u) : visit(e.u); };
      const cut = el("button", { className: "shut", innerHTML: icon("cross") });
      cut.setAttribute("aria-label", "Remove from history");
      cut.onclick = () => { profile.history = profile.history.filter((x) => x !== e); Cloud.touch("profile"); show(); };
      const row = el("div", { className: "visit" }, open, cut);
      const head = name !== day ? [el("h3", { textContent: name })] : [];
      day = name;
      return [...head, row];
    }));
    if (!hits.length) list.append(el("p", { className: "hint", textContent: words.length ? "Nothing in your history matches that." : set.keepHistory ? "Pages you visit will show up here." : "History is off. You can turn it on in Settings, under Privacy." }));
  };
  find.oninput = show;
  box.replaceChildren(el("h2", { textContent: "History" }), find, list, shut);
  show();
  box.showModal();
}
for (const box of document.querySelectorAll("dialog.sheet")) {
  box.addEventListener("pointerdown", (e) => { if (e.target === box && box.id !== "ask") { const r = box.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) box.close(); } });
}
