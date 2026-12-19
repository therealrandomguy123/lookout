"use strict";
// Your settings and everything else that follows your account around.
const THEMES = {
  galaxy: { name: "Galaxy", accent: "#a97bff", glass: "36 20 74", ink: "#f1ebff", soft: "#b9abdd", colors: { deep: "#07040f", mid: "#170b33", arm: "#8d5cff", tip: "#e06bff", cool: "#6f8dff", core: "#fff0dc" } },
  nebula: { name: "Nebula", accent: "#ff7ab8", glass: "66 18 52", ink: "#ffecf5", soft: "#deabc6", colors: { deep: "#0f040b", mid: "#320b28", arm: "#ff5c9e", tip: "#ff9a6b", cool: "#b46bff", core: "#fff3e0" } },
  deep: { name: "Deep space", accent: "#6ea8ff", glass: "16 32 74", ink: "#eaf2ff", soft: "#a3b8dd", colors: { deep: "#03060f", mid: "#0a1738", arm: "#4a7dff", tip: "#63d3ff", cool: "#7a6bff", core: "#f3f8ff" } },
  aurora: { name: "Aurora", accent: "#5fe3b0", glass: "12 52 56", ink: "#e8fff7", soft: "#9cccc0", colors: { deep: "#030b0c", mid: "#08292c", arm: "#2fd6a0", tip: "#9bf06b", cool: "#4fb4ff", core: "#f7ffe8" } },
  supernova: { name: "Supernova", accent: "#ffa14f", glass: "66 28 18", ink: "#fff2e6", soft: "#dfb79c", colors: { deep: "#0e0503", mid: "#32120a", arm: "#ff7a3d", tip: "#ffcf5c", cool: "#ff5c7a", core: "#fffbe8" } },
  eclipse: { name: "Eclipse", accent: "#d9dbe8", glass: "34 36 46", ink: "#f4f5fa", soft: "#aeb1c0", colors: { deep: "#050507", mid: "#15161d", arm: "#9498ad", tip: "#d6d8e6", cool: "#7f88a8", core: "#ffffff" } },
};
const ENGINES = {
  ddg: { name: "DuckDuckGo", url: "https://duckduckgo.com/?q=%s" },
  google: { name: "Google", url: "https://www.google.com/search?q=%s" },
  bing: { name: "Bing", url: "https://www.bing.com/search?q=%s" },
  brave: { name: "Brave Search", url: "https://search.brave.com/search?q=%s" },
  startpage: { name: "Startpage", url: "https://www.startpage.com/do/search?q=%s" },
  custom: { name: "My own", url: "" },
};
const DEFAULTS = {
  theme: "galaxy", accent: "", background: "live", stars: 60, glow: 65, speed: 40, shooting: true, parallax: true, pictureDim: 35,
  clear: 60, blur: 22, corners: 18, size: 100, compact: false, tabSide: "top", hideTabs: false, tabIcons: true,
  showHome: true, showStar: true, showSplit: true, showDark: true, showZoom: false, showFull: true, showHistory: true, showCloak: true,
  startLayout: "center", showLogo: true, showQuick: false, showChat: true, showClock: false, clock24: false, seconds: false, showDate: false, showGreeting: false, name: "", showSearch: true,
  showTiles: true, tileSize: "m", tileLabels: true, showWeather: false, city: null, unit: "f", showNotes: false, showFeedback: true, showShare: true, showYouTube: true, showMail: true, showAI: true, showAIButton: true,
  startup: "restore", homePage: "", engine: "ddg", customEngine: "", newTabNext: false, linksBehind: false, confirmClose: true, suggest: true,
  zoom: 100, siteZoom: true, dark: false, blockAds: true, blockPopups: true, realPopups: true, transport: "epoxy",
  keepHistory: true, historyDays: 90, saveSites: true, wipeOnSignOut: true, keysOn: true,
};
const ACTIONS = {
  newTab: ["New tab", "Alt+T"], closeTab: ["Close tab", "Alt+W"], reopen: ["Reopen closed tab", "Alt+Shift+T"],
  nextTab: ["Next tab", "Alt+]"], prevTab: ["Previous tab", "Alt+["], address: ["Go to the address bar", "Alt+L"],
  back: ["Back", "Alt+ArrowLeft"], forward: ["Forward", "Alt+ArrowRight"], reload: ["Reload", "Alt+R"], home: ["Start page", "Alt+Home"],
  split: ["Split screen", "Alt+S"], cloak: ["Open in a blank tab", "Alt+K"], zoomIn: ["Zoom in", "Alt+="], zoomOut: ["Zoom out", "Alt+-"], zoomReset: ["Normal zoom", "Alt+0"],
  dark: ["Dark pages on or off", "Alt+N"], star: ["Add to start page", "Alt+B"], history: ["History", "Alt+H"], settings: ["Settings", "Alt+,"], full: ["Full screen", "Alt+Enter"], help: ["Keyboard shortcuts", "Alt+/"], chat: ["Chat", "Alt+C"], youtube: ["YouTube", "Alt+Y"], mail: ["Temp mail", "Alt+M"], ai: ["AI", "Alt+A"], toggleTabs: ["Hide or show tabs", "Alt+X"], reconnect: ["Reconnect Lookout", "Alt+Shift+R"], askPage: ["Ask AI about this page", "Alt+Q"],
};
const uid = () => Math.random().toString(36).slice(2, 10);
const freshProfile = () => ({
  settings: {}, keys: {}, notes: "", tabs: [], active: 0, history: [], icons: {}, zooms: {},
  tiles: [], tidy: 1, // the start page begins empty; people add their own sites
});
// The sites Lookout used to start everyone with. Taken off once, in 5.4, for people who still had them.
const OLD_TILES = new Set(["https://en.wikipedia.org/", "https://www.youtube.com/", "https://www.reddit.com/", "https://github.com/", "https://www.twitch.tv/"]);

let profile = freshProfile();
let picture = ""; // your own background
// Only settings you changed are stored; the rest follow the defaults.
const set = new Proxy({}, {
  get: (_, k) => (k in profile.settings ? profile.settings[k] : DEFAULTS[k]),
  set: (_, k, v) => { profile.settings[k] = v; Cloud.touch("profile"); return true; },
});
const keyFor = (action) => profile.keys[action] ?? ACTIONS[action][1];

const Cloud = {
  me: null, key: null, versions: {}, status: "Starting", savedAt: 0, leaving: false,
  timers: {}, busy: {}, onchange: () => {}, jar: null, siteHash: "",

  async open() {
    this.key = await Vault.get("key");
    if (!this.key) throw Object.assign(new Error("locked"), { status: 401 });
    this.me = await Vault.json("me");
    if ((await Vault.get("user")) !== this.me.id) throw Object.assign(new Error("locked"), { status: 401 });
    this.versions = (await Vault.get("versions")) || {};
    this.siteHash = (await Vault.get("siteHash")) || "";
    const [p, pic] = await Promise.all([this.pull("profile"), this.pull("picture")]);
    if (p) {
      profile = { ...freshProfile(), ...p };
      if (!p.tidy) { profile.tiles = (profile.tiles || []).filter((t) => !OLD_TILES.has(t.url)); profile.tidy = 1; this.touch("profile"); }
    }
    else {
      try { // saved pages from the first version of this site
        const old = JSON.parse(localStorage.getItem("lookout-saved"));
        if (old?.length) profile.tiles = old.map(({ title, url }) => ({ id: uid(), title, url }));
      } catch {}
      if (this.me.defaults) profile.settings = { ...this.me.defaults }; // the owner's starting look for new people
      this.touch("profile");
    }
    picture = pic || "";
    this.status = "Saved";
  },
  // Takes the cloud copy when another device saved something newer. Otherwise the copy here wins.
  async pull(kind) {
    const theirs = this.me.versions[kind] || 0;
    const mine = this.versions[kind] || 0;
    const here = kind === "sites" ? null : await Vault.get("copy:" + kind);
    if (theirs && theirs !== mine) {
      const value = await this.download(kind);
      if (kind !== "sites") await Vault.set("copy:" + kind, value);
      return value;
    }
    if (here && kind === "profile" && (await Vault.get("unsent"))) this.touch(kind);
    return here ?? (theirs && kind !== "sites" ? this.download(kind) : null);
  },
  async download(kind) {
    const res = await Vault.call("save/" + kind);
    const value = await Vault.open(this.key, kind, await res.arrayBuffer());
    this.versions[kind] = Number(res.headers.get("X-Version"));
    await Vault.set("versions", this.versions);
    return value;
  },
  async upload(kind, value) {
    const sealed = await Vault.seal(this.key, kind, value);
    const { version } = await Vault.json(`save/${kind}?base=${this.versions[kind] || 0}`, sealed, "PUT");
    this.versions[kind] = version;
    await Vault.set("versions", this.versions);
  },

  touch(kind, wait = 1200) {
    if (kind === "profile") Vault.set("unsent", true).then(() => Vault.set("copy:profile", profile)).catch(() => {});
    if (this.timers[kind]) return;
    this.timers[kind] = setTimeout(() => { this.timers[kind] = 0; this.send(kind); }, wait);
  },
  async send(kind) {
    if (this.busy[kind]) return this.touch(kind);
    this.busy[kind] = true;
    this.say("Saving");
    try {
      for (let attempt = 0; ; attempt++) {
        try {
          const value = kind === "profile" ? profile : kind === "picture" ? picture : this.gatherSites();
          await this.upload(kind, value);
          if (kind === "sites") await Vault.set("siteHash", (this.siteHash = await this.hash(value)));
          break;
        } catch (e) {
          if (e.status !== 409 || attempt > 3) throw e;
          // Another device saved first: join both histories, then save over it.
          const theirs = await this.download(kind);
          if (kind === "profile") profile.history = joinHistory(profile.history, theirs.history || []);
        }
      }
      if (kind === "profile" && !this.timers.profile) await Vault.set("unsent", false);
      this.savedAt = Date.now();
      this.say("Saved");
    } catch (e) {
      if (e.status === 401) { this.leaving = true; return location.reload(); }
      this.say(e.status === 413 ? "Too big to save" : "Not saved yet, trying again");
      if (e.status !== 413) this.touch(kind, 15_000);
    } finally {
      this.busy[kind] = false;
    }
  },
  say(status) { this.status = status; this.onchange(); },

  // ---- the sites you are signed in to: their cookies and stored data ----
  gatherSites() {
    const storage = {};
    let room = 3_500_000;
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      const v = localStorage.getItem(k);
      if (!k.includes("@") || v.length > 200_000 || (room -= k.length + v.length) < 0) continue;
      storage[k] = v;
    }
    return { cookies: this.jar.dump(), storage };
  },
  async hash(value) {
    const entries = JSON.stringify([value.cookies, Object.entries(value.storage).sort()]);
    const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(entries));
    return Array.from(new Uint8Array(d).slice(0, 12)).join(".");
  },
  async startSites(controller) {
    this.jar = controller.cookieJar;
    setInterval(() => this.checkSites(), 45_000);
    const theirs = set.saveSites && (await this.pull("sites").catch(() => null));
    if (theirs) {
      for (const k of Object.keys(localStorage)) if (k.includes("@")) localStorage.removeItem(k);
      for (const [k, v] of Object.entries(theirs.storage)) try { localStorage.setItem(k, v); } catch {}
      this.jar.load(theirs.cookies);
      await controller.persistCookies();
      await Vault.set("siteHash", (this.siteHash = await this.hash(this.gatherSites())));
    }
  },
  async checkSites() {
    if (!this.jar || !set.saveSites || this.busy.sites) return;
    if ((await this.hash(this.gatherSites())) !== this.siteHash) await this.send("sites");
  },
  async saveNow() {
    clearTimeout(this.timers.profile);
    this.timers.profile = 0;
    while (this.busy.profile || this.busy.sites) await new Promise((r) => setTimeout(r, 100));
    await this.send("profile");
    await this.checkSites();
  },
};

function joinHistory(a, b) {
  const seen = new Set();
  return [...a, ...b].sort((x, y) => y.d - x.d).filter((e) => {
    const id = e.u + e.d;
    return !seen.has(id) && seen.add(id);
  }).slice(0, 3000);
}
function trimHistory() {
  const oldest = Date.now() - set.historyDays * 86_400_000;
  profile.history = profile.history.filter((e) => e.d > oldest).slice(0, 3000);
}
document.addEventListener("visibilitychange", () => {
  if (!document.hidden || !Cloud.key) return;
  if (Cloud.timers.profile) { clearTimeout(Cloud.timers.profile); Cloud.timers.profile = 0; Cloud.send("profile"); }
  Cloud.checkSites();
});
