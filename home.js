"use strict";
// The start page: clock, greeting, your sites, weather and notes. Also icons and small menus.
const $ = (id) => document.getElementById(id);
const ICONS = {
  share: "M10 12.500V3.500M6.700 6.500L10 3.200l3.300 3.300M6 9.500H4.500v7h11v-7H14",
  plus: "M10 4v12M4 10h12", minus: "M4 10h12", cross: "M5 5l10 10M15 5L5 15", back: "M12 4l-6 6 6 6", forward: "M8 4l6 6-6 6",
  reload: "M15.5 7A6.200 6.200 0 1 0 16.200 11M16 3.500V7.300H12.200", home: "M3.500 9.500L10 4l6.500 5.500M5.500 8.500V16h9V8.500",
  star: "M10 3l2.100 4.500 4.900.6-3.600 3.400.9 4.900L10 14l-4.300 2.400.9-4.900L3 8.100l4.900-.6z", moon: "M16 11.800A6.500 6.500 0 1 1 8.200 4a5.200 5.200 0 0 0 7.800 7.800z",
  split: "M3.500 4.500h13v11h-13zM10 4.500v11", full: "M4 8V4h4M12 4h4v4M16 12v4h-4M8 16H4v-4", clock: "M10 3.200a6.800 6.800 0 1 0 0 13.600 6.800 6.800 0 0 0 0-13.600M10 6.200V10l2.600 1.700",
  gear: "M4 6h7M15 6h1M4 14h1M9 14h7M13 4.200a1.800 1.800 0 1 0 0 3.600 1.800 1.800 0 0 0 0-3.600M7 12.200a1.800 1.800 0 1 0 0 3.600 1.800 1.800 0 0 0 0-3.600",
  search: "M8.800 3.500a5.300 5.300 0 1 0 0 10.600 5.300 5.300 0 0 0 0-10.600M12.700 12.700l3.800 3.800",
  note: "M5 3.500h10v13H5zM8 7.500h4M8 10.500h4M8 13.500h2.500",
  chat: "M3.500 4.500h13v9H9l-4 3v-3H3.500z",
  bolt: "M11 2.500 4.500 11h5l-1 6.500L15 9h-5z",
  tabs: "M2.500 4.500h15v11h-15zM2.500 8h15M6.500 4.500V8",
  mail: "M2.500 5h15v10h-15zM2.800 5.400 10 11l7.200-5.600",
  spark: "M9 2.500l1.700 4.800 4.800 1.700-4.800 1.700L9 15.500l-1.700-4.800L2.500 9l4.800-1.700zM15.500 13l.700 1.800 1.800.700-1.800.700-.700 1.800-.700-1.800-1.800-.700 1.800-.700z",
  look: "M10 3l1.600 4.400L16 9l-4.400 1.600L10 15l-1.600-4.400L4 9l4.400-1.600zM15.500 13.500l.6 1.400 1.400.6-1.400.6-.6 1.400-.6-1.400-1.400-.6 1.400-.6z",
  window: "M3.500 4.500h13v11h-13zM3.500 8h13M6 6.200h.01M8.200 6.200h.01",
  globe: "M10 3.200a6.800 6.800 0 1 0 0 13.600 6.800 6.800 0 0 0 0-13.600M3.200 10h13.600M10 3.200c-2.300 2.200-2.300 11.400 0 13.600M10 3.200c2.300 2.200 2.300 11.400 0 13.600",
  page: "M5.500 3.500h6l3 3v10h-9zM11.500 3.500v3h3M7.500 10h5M7.500 13h5",
  keyboard: "M2.800 5.500h14.400v9H2.800zM6 8.500h.01M8.700 8.500h.01M11.300 8.500h.01M14 8.500h.01M6.500 11.500h7",
  shield: "M10 3l6 2.200v4.300c0 3.600-2.500 6.100-6 7.500-3.500-1.400-6-3.900-6-7.500V5.200z",
  person: "M10 3.800a3 3 0 1 0 0 6 3 3 0 0 0 0-6M4.500 16.500c.8-2.900 3-4.300 5.500-4.300s4.700 1.400 5.500 4.300",
  mask: "M3 8.5c2.5-1.8 4.5-1.8 7 0 2.5-1.8 4.5-1.8 7 0v3a3 3 0 0 1-3 3 3 3 0 0 1-2.8-2h-2.4A3 3 0 0 1 6 14.5a3 3 0 0 1-3-3z",
};
const icon = (name) => `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;

// ---------- small menus, questions and dragging ----------
function hideMenus() { $("menu").hidden = true; }
function showMenu(e, items) {
  $("menu").replaceChildren(...items.map(([label, run, off]) => {
    const b = Object.assign(document.createElement("button"), { textContent: label, disabled: !!off });
    b.setAttribute("role", "menuitem");
    b.onclick = () => { hideMenus(); run(); };
    return b;
  }));
  $("menu").hidden = false;
  const box = $("menu").getBoundingClientRect();
  $("menu").style.left = Math.min(e.clientX, innerWidth - box.width - 8) + "px";
  $("menu").style.top = Math.min(e.clientY, innerHeight - box.height - 8) + "px";
}
addEventListener("pointerdown", (e) => { if (!$("menu").contains(e.target)) hideMenus(); });

// Shows a small form. Resolves with the answers, or null if you cancel.
function ask({ title, text = "", fields = [], yes = "OK", danger = false, run }) {
  const box = $("ask");
  const form = document.createElement("form");
  form.append(Object.assign(document.createElement("h2"), { textContent: title }));
  if (text) form.append(Object.assign(document.createElement("p"), { textContent: text }));
  const inputs = fields.map((f) => {
    const input = Object.assign(document.createElement("input"), { type: f.type || "text", value: f.value || "", required: f.required !== false, autocomplete: f.autocomplete || "off" });
    const label = document.createElement("label");
    label.append(f.label, input);
    form.append(label);
    return input;
  });
  const problem = Object.assign(document.createElement("p"), { className: "problem" });
  problem.setAttribute("role", "alert");
  const row = document.createElement("div");
  row.className = "row";
  const no = Object.assign(document.createElement("button"), { type: "button", textContent: "Cancel", className: "plain" });
  const ok = Object.assign(document.createElement("button"), { textContent: yes, className: danger ? "main danger" : "main" });
  row.append(no, ok);
  form.append(problem, row);
  box.replaceChildren(form);
  box.showModal();
  return new Promise((done) => {
    let answer = null;
    no.onclick = () => box.close();
    box.onclose = () => done(answer);
    form.onsubmit = async (e) => {
      e.preventDefault();
      const values = inputs.map((i) => i.value);
      ok.disabled = true;
      try {
        if (run) await run(values);
        answer = values;
        box.close();
      } catch (err) {
        problem.textContent = err.message;
        ok.disabled = false;
      }
    };
  });
}
// Lets you drag items of one kind into a new order.
let dragged = null;
function sortable(el, kind, index, move) {
  el.addEventListener("dragstart", (e) => { dragged = { kind, from: index() }; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", ""); el.classList.add("lifted"); });
  el.addEventListener("dragend", () => { dragged = null; el.classList.remove("lifted"); });
  el.addEventListener("dragover", (e) => { if (dragged?.kind === kind) { e.preventDefault(); el.classList.add("drop"); } });
  el.addEventListener("dragleave", () => el.classList.remove("drop"));
  el.addEventListener("drop", (e) => {
    e.preventDefault();
    el.classList.remove("drop");
    if (dragged?.kind === kind && dragged.from !== index()) move(dragged.from, index());
    dragged = null;
  });
}

// ---------- clock and greeting ----------
function drawClock() {
  const now = new Date();
  $("clock").hidden = !set.showClock;
  $("today").hidden = !set.showDate;
  $("when").hidden = !set.showClock && !set.showDate;
  $("hello").hidden = !set.showGreeting;
  $("logo").hidden = !set.showLogo;
  let time = now.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", second: set.seconds ? "2-digit" : undefined, hourCycle: set.clock24 ? "h23" : "h12" });
  if (!set.clock24) time = time.replace(/\s?[AP]M$/i, "");
  if ($("clock").textContent !== time) $("clock").textContent = time;
  const h = now.getHours();
  const part = h < 5 ? "Good night" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
  const who = set.name || Cloud.me?.username || "";
  const hello = part + (who ? `, ${who}` : "");
  const date = now.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
  if ($("today").textContent !== date) $("today").textContent = date;
  if ($("hello").textContent !== hello) $("hello").textContent = hello;
}
setInterval(() => { if (!$("start").hidden) drawClock(); }, 1000);

// ---------- quick search buttons under the search box ----------
const QUICK = [
  ["Google", "https://www.google.com/search?q=%s", "https://www.google.com/"],
  ["DuckDuckGo", "https://duckduckgo.com/?q=%s", "https://duckduckgo.com/"],
  ["YouTube", "https://www.youtube.com/results?search_query=%s", "https://www.youtube.com/"],
  ["Wikipedia", "https://en.wikipedia.org/w/index.php?search=%s", "https://en.wikipedia.org/"],
];
function drawQuick() {
  $("quick").hidden = !set.showSearch || !set.showQuick;
  if ($("quick").childElementCount) return;
  for (const [name, find, home] of QUICK) {
    const b = Object.assign(document.createElement("button"), { type: "button", className: "chip", textContent: name, title: `Search ${name}` });
    b.onclick = () => {
      const text = $("startaddress").value.trim();
      $("startaddress").value = "";
      visit(text ? find.replace("%s", encodeURIComponent(text)) : home);
    };
    $("quick").append(b);
  }
}
$("engmark").innerHTML = icon("search");

// ---------- little pop-up cards (weather, notes, feedback) ----------
const POPS = { weatherpill: "weather", notespill: "notes", fbfab: "fbbox" };
function closePops(except) {
  for (const [btn, box] of Object.entries(POPS)) {
    if (btn === except) continue;
    $(box).hidden = true;
    $(btn).setAttribute("aria-expanded", "false");
  }
}
function togglePop(btn) {
  if (btn === "weatherpill" && !set.city) return pickCity();
  const box = $(POPS[btn]);
  const open = box.hidden;
  closePops(btn);
  box.hidden = !open;
  $(btn).setAttribute("aria-expanded", open);
  if (open) box.querySelector("textarea, button.plain, button")?.focus({ preventScroll: true });
}
for (const btn of Object.keys(POPS)) $(btn).onclick = () => togglePop(btn);
document.addEventListener("pointerdown", (e) => { if (!e.target.closest?.(".dock")) closePops(); });
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || Object.values(POPS).every((id) => $(id).hidden)) return;
  const btn = Object.keys(POPS).find((b) => !$(POPS[b]).hidden);
  closePops();
  $(btn)?.focus();
});
$("notespill").innerHTML = icon("note") + "<span>Notes</span>";
$("fbfab").innerHTML = icon("chat") + "<span>Feedback</span>";

// ---------- your sites ----------
function drawTiles() {
  $("tiles").hidden = !set.showTiles;
  $("tiles").className = `size-${set.tileSize}${set.tileLabels ? "" : " nolabels"}`;
  const items = profile.tiles.map((tile, i) => {
    const li = document.createElement("li");
    li.draggable = true;
    const b = Object.assign(document.createElement("button"), { className: "tile", title: tile.url });
    const face = document.createElement("span");
    face.className = "face glass";
    face.append(iconEl(tile.url, "pic", tile.title));
    b.append(face, Object.assign(document.createElement("span"), { className: "label", textContent: tile.title }));
    b.setAttribute("aria-label", tile.title);
    b.onclick = (e) => (e.ctrlKey || e.metaKey ? newTab(tile.url, { behind: true }) : visit(tile.url));
    b.onauxclick = (e) => { if (e.button === 1) newTab(tile.url, { behind: true }); };
    li.oncontextmenu = (e) => {
      e.preventDefault();
      showMenu(e, [["Open in a new tab", () => newTab(tile.url)], ["Edit", () => editTile(tile)], ["Remove", () => { profile.tiles = profile.tiles.filter((t) => t !== tile); tilesChanged(); }]]);
    };
    sortable(li, "tile", () => i, (from, to) => { profile.tiles.splice(to, 0, profile.tiles.splice(from, 1)[0]); tilesChanged(); });
    li.append(b);
    return li;
  });
  const add = document.createElement("li");
  const plus = Object.assign(document.createElement("button"), { className: "tile add", innerHTML: `<span class="face">${icon("plus")}</span><span class="label">Add site</span>` });
  plus.onclick = () => editTile();
  add.append(plus);
  $("tiles").replaceChildren(...items, add);
}
function tilesChanged() { Cloud.touch("profile"); drawTiles(); draw(); }
async function editTile(tile) {
  await ask({
    title: tile ? "Edit site" : "Add a site", yes: tile ? "Save" : "Add",
    fields: [{ label: "Web address", value: tile?.url }, { label: "Name", value: tile?.title, required: false }],
    run: async ([address, title]) => {
      const url = /\s/.test(address.trim()) || !address.includes(".") ? null : toUrl(address);
      if (!url) throw new Error("Type a web address, like example.com.");
      const next = { id: tile?.id || uid(), url, title: title.trim() || hostOf(url) };
      if (tile) Object.assign(tile, next);
      else profile.tiles.push(next);
      tilesChanged();
      findIcon(url);
    },
  });
}

// ---------- weather ----------
const SKY_KINDS = [[[0, 1], "Clear", "sun"], [[2], "Partly cloudy", "part"], [[3], "Cloudy", "cloud"], [[45, 48], "Fog", "fog"], [[51, 53, 55, 56, 57], "Drizzle", "rain"], [[61, 63, 65, 66, 67, 80, 81, 82], "Rain", "rain"], [[71, 73, 75, 77, 85, 86], "Snow", "snow"], [[95, 96, 99], "Thunderstorms", "storm"]];
const SKY_ART = {
  sun: '<circle cx="20" cy="20" r="8"/><path d="M20 4v4M20 32v4M4 20h4M32 20h4M8.700 8.700l2.800 2.800M28.500 28.500l2.800 2.800M8.700 31.300l2.800-2.800M28.500 11.500l2.800-2.800"/>',
  moon: '<path d="M29 24A11.500 11.500 0 1 1 16 9a9.200 9.200 0 0 0 13 15z"/>',
  part: '<circle cx="15" cy="14" r="5.500"/><path d="M15 4v2M5 14h2M8 7l1.400 1.400M12 31h17a6 6 0 0 0 .6-12 8.500 8.500 0 0 0-16-1.200A6.700 6.700 0 0 0 12 31z"/>',
  cloud: '<path d="M11 30h18a6.500 6.500 0 0 0 .6-13 9.500 9.500 0 0 0-18-1.200A7.200 7.200 0 0 0 11 30z"/>',
  fog: '<path d="M6 14h28M10 20h24M6 26h22"/>',
  rain: '<path d="M11 24h18a6 6 0 0 0 .6-12 9 9 0 0 0-17-1.200A6.700 6.700 0 0 0 11 24zM13 29l-1.500 4M20 29l-1.500 4M27 29l-1.500 4"/>',
  snow: '<path d="M11 24h18a6 6 0 0 0 .6-12 9 9 0 0 0-17-1.200A6.700 6.700 0 0 0 11 24zM13 30v.1M20 32v.1M27 30v.1M16.500 35v.1M23.500 35v.1"/>',
  storm: '<path d="M11 24h18a6 6 0 0 0 .6-12 9 9 0 0 0-17-1.200A6.700 6.700 0 0 0 11 24zM21 22l-5 7h6l-4 7"/>',
};
let weather = null;
const weatherJson = async (url) => (await tunnelFetch(url)).json();
async function loadWeather() {
  if (!set.showWeather || !set.city || !controller) return drawWeather();
  const { lat, lon } = set.city;
  const unit = set.unit === "c" ? "celsius" : "fahrenheit";
  const id = [lat, lon, unit].join();
  if (weather?.id === id && Date.now() - weather.at < 20 * 60_000) return drawWeather();
  try {
    const d = await weatherJson(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,apparent_temperature,weather_code,is_day&daily=temperature_2m_max,temperature_2m_min&forecast_days=1&timezone=auto&temperature_unit=${unit}`);
    weather = { id, at: Date.now(), now: d.current, high: d.daily.temperature_2m_max[0], low: d.daily.temperature_2m_min[0] };
    drawWeather();
  } catch { drawWeather("The weather did not load. It will try again soon."); }
}
setInterval(loadWeather, 5 * 60_000);
function drawWeatherPill(text, art = "cloud") {
  const pill = $("weatherpill");
  pill.innerHTML = `<svg class="art" viewBox="0 0 40 40" aria-hidden="true">${SKY_ART[art] || SKY_ART.cloud}</svg>`;
  pill.append(...text);
}
function drawWeather(problem = "") {
  const box = $("weather");
  $("weatherdock").hidden = !set.showWeather;
  if (!set.showWeather) box.hidden = true;
  if (!set.city) drawWeatherPill([Object.assign(document.createElement("span"), { textContent: "Pick your city for weather" })]);
  else if (!weather || problem) drawWeatherPill([Object.assign(document.createElement("span"), { textContent: set.city.name })]);
  if (!set.city) {
    const b = Object.assign(document.createElement("button"), { className: "plain", textContent: "Pick your city" });
    b.onclick = pickCity;
    box.replaceChildren(Object.assign(document.createElement("h2"), { textContent: "Weather" }), b);
    return;
  }
  const place = Object.assign(document.createElement("h2"), { textContent: set.city.name });
  if (!weather || problem) return box.replaceChildren(place, Object.assign(document.createElement("p"), { textContent: problem || "Loading the weather" }));
  const kind = SKY_KINDS.find(([codes]) => codes.includes(weather.now.weather_code)) || [0, "Cloudy", "cloud"];
  const art = kind[2] === "sun" && !weather.now.is_day ? "moon" : kind[2];
  const round = (n) => Math.round(n) + "°";
  const main = document.createElement("div");
  main.className = "now";
  main.innerHTML = `<svg viewBox="0 0 40 40" aria-hidden="true">${SKY_ART[art]}</svg>`;
  main.append(Object.assign(document.createElement("strong"), { textContent: round(weather.now.temperature_2m) }));
  const p = Object.assign(document.createElement("p"), { textContent: `${kind[1]}, feels like ${round(weather.now.apparent_temperature)}. High ${round(weather.high)}, low ${round(weather.low)}.` });
  const change = Object.assign(document.createElement("button"), { className: "plain", textContent: "Change city" });
  change.onclick = pickCity;
  box.replaceChildren(place, main, p, change);
  const where = Object.assign(document.createElement("span"), { textContent: `${set.city.name}, ${kind[1].toLowerCase()}` });
  drawWeatherPill([Object.assign(document.createElement("b"), { textContent: round(weather.now.temperature_2m) }), where], art);
}
async function pickCity() {
  const answer = await ask({
    title: "Pick your city", text: "Type a city or a zip code.", yes: "Find", fields: [{ label: "City" }],
    run: async ([name]) => {
      if (!controller) throw new Error("Still starting. Try again in a moment.");
      let found;
      try { found = (await weatherJson(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name.trim().split(",")[0])}&count=6`)).results; }
      catch { throw new Error("The weather service did not answer. Try again."); }
      if (!found?.length) throw new Error("No city found with that name.");
      pickCity.found = found;
    },
  });
  if (!answer) return;
  const found = pickCity.found;
  const label = (c) => [c.name, c.admin1, c.country].filter(Boolean).join(", ");
  const use = (c) => { set.city = { name: c.name, lat: c.latitude, lon: c.longitude }; loadWeather(); refreshSettings(); };
  if (found.length === 1) return use(found[0]);
  const box = $("ask");
  box.replaceChildren(Object.assign(document.createElement("h2"), { textContent: "Which one?" }), ...found.map((c) => {
    const b = Object.assign(document.createElement("button"), { className: "choice", textContent: label(c) });
    b.onclick = () => { box.close(); use(c); };
    return b;
  }));
  box.onclose = null;
  box.showModal();
}

// ---------- feedback box (friends' site only) ----------
const FB_HINTS = { "Site not working": "Which site, and what happens when you open it?", Idea: "What would you like Lookout to do?", Problem: "What went wrong, and what were you doing?", Other: "Anything you want to tell the owner" };
let fbKind = "Site not working";
// ---------- which Lookout this is: Priority shows a badge; yours and the normal one just say Lookout ----------
const EDITION = { priority: "Priority" };
function drawEdition() {
  const name = EDITION[Cloud.me?.site] || "";
  for (const id of ["edition", "startedition"]) {
    const b = $(id);
    if (!b) continue;
    b.hidden = !name;
    b.textContent = name;
    b.className = name ? "edition " + Cloud.me.site : "edition";
    b.title = name ? "Lookout Priority" : "";
  }
  document.title = name ? `Lookout ${name}` : "Lookout";
}
// ---------- priority access (public site) ----------
function drawPriority() {
  $("prioritydock").hidden = !Cloud.me?.priority;
  if (!$("prioritydock").hidden) $("cards").hidden = false;
}
$("prioritypill").innerHTML = icon("bolt") + "<span>Priority access</span>";
$("prioritypill").onclick = () => priorityOffer(true);
function switchToPriority() {
  const url = Cloud.me?.priority;
  if (!url) return;
  Cloud.leaving = true; // no "are you sure you want to leave" check
  // Inside the launcher the main address opens Lookout; in a normal tab (only you, on your secret path) keep the path.
  location.href = url + (window.top === window.self ? location.pathname : "/");
}
// "own" is this Lookout's launcher (yours is just called Lookout); "priority" is the priority one, for people who have it.
function downloadLauncher(kind = "own") {
  // A hidden frame downloads the file without leaving this page.
  const f = Object.assign(document.createElement("iframe"), { hidden: true, src: "/download/launcher/" + kind });
  document.body.append(f);
  setTimeout(() => f.remove(), 60_000);
  toast("Downloading the launcher. Open the file to start Lookout in a blank tab.");
}
async function priorityOffer(force = false) {
  const url = Cloud.me?.priority;
  if (!url) return;
  let seen = "";
  try { seen = localStorage.getItem("lookout-priority-offer") || ""; } catch {}
  if (!force && seen === url) return;
  if (!force && document.querySelector("dialog[open]")) return void setTimeout(() => priorityOffer(), 4000);
  try { localStorage.setItem("lookout-priority-offer", url); } catch {}
  const box = $("ask");
  const go = el("button", { type: "button", className: "main", textContent: "Switch now" });
  const dl = el("button", { type: "button", className: "plain", textContent: "Download its launcher" });
  const later = el("button", { type: "button", className: "plain", textContent: "Later" });
  go.onclick = () => { box.close(); switchToPriority(); };
  dl.onclick = () => downloadLauncher("priority");
  later.onclick = () => box.close();
  const steps = el("ol", { className: "steps" },
    el("li", { textContent: "Press Switch now, or download its launcher and open that file." }),
    el("li", { textContent: "Sign in with the same username and password you use here." }),
    el("li", { textContent: "Your settings, sites and notes come with you." }));
  box.replaceChildren(el("div", { className: "prihead", innerHTML: icon("bolt") }), el("h2", { textContent: "You've got priority access" }),
    el("p", { className: "hint", textContent: "The owner gave you a spot on Lookout Priority: a faster copy shared by only a few people, with no limits." }),
    steps, el("div", { className: "row" }, later, dl, go));
  box.onclose = null;
  box.classList.add("priority");
  box.addEventListener("close", () => box.classList.remove("priority"), { once: true });
  box.showModal();
  go.focus();
}
function drawDataNote() {
  const d = Cloud.me?.data;
  const box = $("datanote");
  box.hidden = !d || d.used < d.cap * 0.8;
  if (box.hidden) return;
  box.textContent = d.used >= d.cap
    ? "You've used this month's data on this Lookout, so pages won't load until the 1st. Ask the owner if you need more."
    : `You've used ${Math.round((d.used / d.cap) * 100)}% of this month's data on this Lookout.`;
}
// ---------- share: a guide for getting a friend set up ----------
const shareLink = () => String(Cloud.me?.share || "").replace(/\/+$/, "");
const shareHost = () => shareLink().replace(/^https?:\/\//, "");
const shareText = () => [
  "How to get Lookout:",
  `1. On a computer, go to ${shareLink()} (it looks like a calculator, that's normal)`,
  "2. Press Ctrl+E",
  "3. Turn on the Degrees switch at the top",
  "4. Type 0000",
  "5. Press Download the launcher, then open Lookout.html from your Downloads",
  `6. ${signupStep()[0]}${signupStep()[1] === "Pick a username and password. That's it." ? "" : ` (${signupStep()[1]})`}`,
].join("\n");
// The last step depends on the open site's sign-up setting.
const signupStep = () => Cloud.me?.shareSignup === "invite" ? ["Make an account with an invite code", "Sign-ups need an invite code from the owner."]
  : Cloud.me?.shareSignup === "closed" ? ["Make an account once sign-ups open", "Sign-ups are closed right now. The owner can send an invite link."]
  : ["Make an account", "Pick a username and password. That's it."];
async function copyOut(text, done) {
  try { await navigator.clipboard.writeText(text); return toast(done); } catch {}
  const t = el("textarea", { value: text, style: "position:fixed;opacity:0" });
  document.body.append(t); t.select();
  let ok = false;
  try { ok = document.execCommand("copy"); } catch {}
  t.remove();
  toast(ok ? done : "Couldn't copy. Select the text and copy it yourself.");
}
function shareGuide() {
  if (!shareLink()) return;
  const box = $("ask");
  const kbd = (t) => el("kbd", { textContent: t });
  // A step: a bold title (text, plus key pictures that sit beside it) and lines of help under it.
  const step = (title, ...more) => {
    const head = el("b", { textContent: title });
    while (more.length && typeof more[0] !== "string" && more[0].classList?.contains("keys")) head.append(more.shift());
    return el("li", {}, head, ...more.map((m) => typeof m === "string" ? el("span", { textContent: m }) : m));
  };
  const link = el("code", { className: "sharelink", textContent: shareHost() });
  const copyLink = el("button", { type: "button", className: "plain", textContent: "Copy link" });
  copyLink.onclick = () => copyOut(shareLink(), "Link copied");
  const copySteps = el("button", { type: "button", className: "plain", textContent: "Copy all the steps" });
  copySteps.onclick = () => copyOut(shareText(), "Steps copied. Paste them in a message.");
  const done = el("button", { type: "button", className: "main", textContent: "Done" });
  done.onclick = () => box.close();
  const zeros = el("span", { className: "keys" }, kbd("0"), kbd("0"), kbd("0"), kbd("0"));
  const toggle = el("span", { className: "minitoggle" }, el("i"), "Degrees");
  const steps = el("ol", { className: "sharesteps" },
    step("Go to this address on a computer", el("span", { className: "linkrow" }, link, copyLink), "It looks like a plain calculator. That's on purpose."),
    step("Press ", el("span", { className: "keys" }, kbd("Ctrl"), "+", kbd("E")), "A bigger calculator opens."),
    step("Turn on the Degrees switch", toggle, "It's at the top left of the bigger calculator."),
    step("Type ", zeros, "The download page shows up."),
    step("Press Download the launcher", "Then open Lookout.html from the Downloads folder. On a Chromebook, it's in the Files app."),
    step(signupStep()[0], signupStep()[1]));
  box.replaceChildren(el("div", { className: "prihead", innerHTML: icon("share") }), el("h2", { textContent: "Help a friend get Lookout" }),
    el("p", { className: "hint", textContent: "Show them these steps, or copy them and send them in a message." }),
    steps, el("div", { className: "row" }, copySteps, done));
  box.onclose = null;
  box.classList.add("share");
  box.addEventListener("close", () => box.classList.remove("share"), { once: true });
  box.showModal();
  done.focus({ preventScroll: true });
  box.scrollTop = 0;
}
$("sharepill").innerHTML = icon("share") + "<span>Share</span>";
$("sharepill").onclick = () => shareGuide();
function drawShareButton() { $("sharedock").hidden = !(shareLink() && set.showShare); }

// ---------- the YouTube app button ----------
const YT_MARK = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="1.5" y="4.5" width="21" height="15" rx="4.5" fill="#ff1f1f"/><path d="M10 8.6v6.8l5.8-3.4z" fill="#fff"/></svg>';
$("ytpill").innerHTML = YT_MARK + "<span>YouTube</span>";
$("ytpill").onclick = () => openYouTube();
function drawYouTubeButton() { $("ytdock").hidden = !set.showYouTube; $("maildock").hidden = !set.showMail; }
$("mailpill").innerHTML = icon("mail") + "<span>Temp mail</span>";
$("mailpill").onclick = () => openInternal("lookout://mail");
function drawChatButton() {
  const on = !!(Cloud.me?.chat && set.showChat);
  $("chatbtn").hidden = !on;
  $("chatdock").hidden = !on;
  drawAIButton();
}
// ---------- the Ask AI button under the search box ----------
// Empty search box: opens the AI. Something typed: asks the AI that, in a new chat.
$("askai").querySelector(".spark").innerHTML = icon("spark");
$("askai").onclick = () => {
  const text = $("startaddress").value.trim();
  $("startaddress").value = "";
  drawAskHint();
  askAI(text);
};
function drawAskHint() {
  const text = $("startaddress").value.trim();
  $("askhint").textContent = text ? `Ask: “${text.length > 48 ? text.slice(0, 47) + "…" : text}”` : "Questions, homework help, writing, ideas";
}
$("startaddress").addEventListener("input", drawAskHint);
function drawAIButton() {
  const on = !!(Cloud.me?.ai && set.showAI);
  $("askai").hidden = !on;
  $("startaddress").placeholder = on ? "Search the web, type an address, or ask AI" : "Search the web or type an address";
  $("aibtn").hidden = !(Cloud.me?.ai && set.showAIButton);
}
$("chatpill").innerHTML = icon("chat") + "<span>Chat</span>";
$("chatpill").onclick = () => openChat();
function drawFeedbackBox() {
  const on = !!(Cloud.me?.feedback && set.showFeedback);
  $("fbdock").hidden = !on;
  if (!on) $("fbbox").hidden = true;
}
for (const b of document.querySelectorAll("#fbbox [data-kind]")) {
  b.onclick = () => {
    fbKind = b.dataset.kind;
    for (const x of document.querySelectorAll("#fbbox [data-kind]")) x.setAttribute("aria-checked", x === b);
    $("fbtext").placeholder = FB_HINTS[fbKind];
    $("fbtext").focus();
  };
}
$("fbtext").addEventListener("input", () => {
  $("fbcount").textContent = `${$("fbtext").value.length} / 1975`;
  $("fbproblem").textContent = "";
});
$("fbform").onsubmit = async (e) => {
  e.preventDefault();
  const text = $("fbtext").value.trim();
  if (text.length < 2) { $("fbproblem").textContent = "Type a message first."; $("fbtext").focus(); return; }
  $("fbsend").disabled = true;
  $("fbsend").textContent = "Sending";
  try {
    await Vault.json("feedback", { text: `[${fbKind}] ${text}` });
    $("fbtext").value = "";
    $("fbcount").textContent = "0 / 1975";
    $("fbform").hidden = true;
    $("fbdone").hidden = false;
  } catch (err) { $("fbproblem").textContent = err.message; }
  finally { $("fbsend").disabled = false; $("fbsend").textContent = "Send to owner"; }
};
$("fbagain").onclick = () => { $("fbdone").hidden = true; $("fbform").hidden = false; $("fbtext").focus(); };
$("fbhide").onclick = () => { closePops(); $("fbfab").focus(); };

// ---------- notes ----------
$("notepad").addEventListener("input", () => { profile.notes = $("notepad").value; Cloud.touch("profile", 2000); });

function drawHome() {
  $("start").className = set.startLayout;
  $("startgo").hidden = !set.showSearch;
  $("notesdock").hidden = !set.showNotes;
  if (!set.showNotes) $("notes").hidden = true;
  drawYouTubeButton();
  $("cards").hidden = !set.showNotes && !set.showWeather && !set.showYouTube && !set.showMail && !(Cloud.me?.chat && set.showChat) && !(shareLink() && set.showShare);
  drawQuick();
  if (document.activeElement !== $("notepad")) $("notepad").value = profile.notes;
  drawClock();
  drawTiles();
  drawFeedbackBox();
  drawChatButton();
  drawShareButton();
  drawPriority();
  drawEdition();
  drawDataNote();
  loadWeather();
}
