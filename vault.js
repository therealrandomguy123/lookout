"use strict";
// Locks and unlocks your saves inside the browser. The server is only ever sent
// a proof made from your password, never the password or the key itself.
const Vault = (() => {
  const ROUNDS = 600_000;
  const bytes = (n) => crypto.getRandomValues(new Uint8Array(n));
  const text = new TextEncoder();
  const b64 = (buf) => btoa(Array.from(new Uint8Array(buf), (c) => String.fromCharCode(c)).join("")).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

  // One password makes two separate things: a proof for the server, and a key that stays here.
  async function derive(password, salt) {
    const raw = await crypto.subtle.importKey("raw", text.encode(password.normalize("NFKC")), "PBKDF2", false, ["deriveBits"]);
    const master = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: unb64(salt), iterations: ROUNDS }, raw, 256);
    const base = await crypto.subtle.importKey("raw", master, "HKDF", false, ["deriveBits", "deriveKey"]);
    const part = (info) => ({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: text.encode(info) });
    return {
      proof: b64(await crypto.subtle.deriveBits(part("lookout-proof"), base, 256)),
      lock: await crypto.subtle.deriveKey(part("lookout-lock"), base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]),
    };
  }
  async function lockKey(lock, rawKey) {
    const iv = bytes(12);
    return `${b64(iv)}.${b64(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, lock, rawKey))}`;
  }
  async function unlockKey(lock, locked) {
    const [iv, data] = locked.split(".").map(unb64);
    return crypto.subtle.decrypt({ name: "AES-GCM", iv }, lock, data);
  }
  const useKey = (raw) => crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);

  const pipe = (data, stream) => new Response(new Blob([data]).stream().pipeThrough(stream)).arrayBuffer();
  async function seal(key, kind, value) {
    const iv = bytes(12);
    const packed = await pipe(JSON.stringify(value), new CompressionStream("gzip"));
    const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: text.encode(kind) }, key, packed);
    return new Blob([iv, data]);
  }
  async function open(key, kind, buf) {
    const all = new Uint8Array(buf);
    const packed = await crypto.subtle.decrypt({ name: "AES-GCM", iv: all.slice(0, 12), additionalData: text.encode(kind) }, key, all.slice(12));
    return JSON.parse(new TextDecoder().decode(await pipe(packed, new DecompressionStream("gzip"))));
  }

  // A small local store: the key and a copy of your saves on this device.
  let db;
  const box = (mode, run) => {
    db ??= new Promise((done, fail) => {
      const r = indexedDB.open("lookout", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("kv");
      r.onsuccess = () => done(r.result);
      r.onerror = () => fail(r.error);
    });
    return db.then((d) => new Promise((done, fail) => {
      const t = d.transaction("kv", mode);
      const r = run(t.objectStore("kv"));
      t.oncomplete = () => done(r.result);
      t.onerror = t.onabort = () => fail(t.error);
    }));
  };
  const get = (k) => box("readonly", (s) => s.get(k));
  const set = (k, v) => box("readwrite", (s) => s.put(v, k));

  // Removes cookies, site data and the local copy from this device.
  async function wipeDevice() {
    localStorage.clear();
    sessionStorage.clear();
    await box("readwrite", (s) => s.clear());
    for (const { name } of (await indexedDB.databases?.()) || []) {
      if (name !== "lookout") indexedDB.deleteDatabase(name);
    }
    for (const name of await caches.keys()) await caches.delete(name);
  }

  async function call(path, body, method = body === undefined ? "GET" : "POST") {
    let res;
    try {
      res = await fetch("/api/" + path, {
        method,
        headers: body === undefined || body instanceof Blob ? {} : { "Content-Type": "application/json" },
        body: body === undefined || body instanceof Blob ? body : JSON.stringify(body),
      });
    } catch {
      throw Object.assign(new Error("The site did not answer. Check your internet, then try again."), { status: 0 });
    }
    if (!res.ok) {
      const { error } = await res.json().catch(() => ({}));
      throw Object.assign(new Error(error || "Something went wrong. Try again."), { status: res.status });
    }
    return res;
  }
  const json = async (...args) => (await call(...args)).json();

  async function signUp(username, password, invite) {
    const salt = b64(bytes(16));
    const raw = bytes(32);
    const { proof, lock } = await derive(password, salt);
    const { id } = await json("signup", { username, salt, proof, lockedKey: await lockKey(lock, raw), invite: invite || undefined });
    await set("user", id);
    await set("key", await useKey(raw));
  }
  async function signIn(username, password) {
    const { salt } = await json("salt", { username });
    const { proof, lock } = await derive(password, salt);
    const { id, lockedKey } = await json("login", { username, proof });
    const key = await useKey(await unlockKey(lock, lockedKey));
    if ((await get("user")) !== id) await wipeDevice();
    await set("user", id);
    await set("key", key);
  }
  async function changePassword(username, oldPassword, newPassword) {
    const before = await derive(oldPassword, (await json("salt", { username })).salt);
    const { lockedKey } = await json("login", { username, proof: before.proof });
    const raw = await unlockKey(before.lock, lockedKey);
    const salt = b64(bytes(16));
    const after = await derive(newPassword, salt);
    await json("password", { oldProof: before.proof, salt, proof: after.proof, lockedKey: await lockKey(after.lock, raw) });
  }
  async function deleteAccount(username, password) {
    const { proof } = await derive(password, (await json("salt", { username })).salt);
    await json("delete", { oldProof: proof });
    await wipeDevice();
  }
  // For the admin panel's account reset: a fresh login for a new password, with a new empty key.
  async function makeLogin(password) {
    const salt = b64(bytes(16));
    const { proof, lock } = await derive(password, salt);
    return { salt, proof, lockedKey: await lockKey(lock, bytes(32)) };
  }
  return { call, json, get, set, seal, open, signUp, signIn, changePassword, deleteAccount, wipeDevice, makeLogin };
})();
