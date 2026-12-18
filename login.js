"use strict";
const $ = (id) => document.getElementById(id);
Sky.start($("sky"));
let signingUp = false;
let inviteMode = false;
let watched = false;
// An invite link looks like https://your-lookout/?invite=CODE
const linkInvite = (new URLSearchParams(location.search).get("invite") || "").replace(/[^A-Z0-9]/gi, "").toUpperCase().slice(0, 20);

function show(up) {
  signingUp = up;
  $("intro").textContent = up
    ? "Make an account to save your settings, tabs and sites."
    : "Sign in to get your tabs, settings and sites back.";
  $("againrow").hidden = !up;
  $("again").required = up;
  $("inviterow").hidden = !(up && (inviteMode || linkInvite));
  $("watchnote").hidden = !(up && watched);
  $("invite").required = up && inviteMode;
  $("password").autocomplete = up ? "new-password" : "current-password";
  $("enter").textContent = up ? "Sign up" : "Sign in";
  $("swap").textContent = up ? "I already have an account" : "Make an account";
  $("problem").textContent = "";
  $("door").hidden = false;
  $("username").focus();
}
$("swap").onclick = () => show(!signingUp);

$("door").onsubmit = async (e) => {
  e.preventDefault();
  const username = $("username").value.trim();
  const password = $("password").value;
  const problem = (t) => { $("problem").textContent = t; };
  problem("");
  if (signingUp && password.length < 8) return problem("Use at least 8 characters for the password.");
  if (signingUp && password !== $("again").value) return problem("The two passwords do not match.");
  $("enter").disabled = true;
  $("enter").textContent = signingUp ? "Making your account" : "Signing in";
  try {
    await (signingUp ? Vault.signUp(username, password, $("invite").value.trim()) : Vault.signIn(username, password));
    // Opened from an invite link in a normal tab: Lookout only runs from the launcher, so show the download page.
    if (location.pathname === "/" && window.top === window.self) { try { sessionStorage.setItem("lookout-get", "1"); } catch {} }
    location.replace(location.pathname);
  } catch (err) {
    problem(err.message);
    $("enter").disabled = false;
    $("enter").textContent = signingUp ? "Sign up" : "Sign in";
  }
};

(async () => {
  if (!globalThis.crypto?.subtle) {
    $("intro").textContent = "Open this site with https, in an up-to-date browser.";
    return;
  }
  try {
    const state = await Vault.json("state");
    const { ready, signupOpen, private: isPrivate, priority: isPriority, invite, maintenance } = state;
    if (!ready) {
      $("intro").textContent = "One step left: this site needs a database to save your account. In your host's settings, add an environment variable named DATABASE_URL. The README file shows how to get one for free.";
      return;
    }
    if (maintenance) {
      $("intro").textContent = maintenance;
      return;
    }
    inviteMode = !!invite;
    watched = !!state.watched;
    if (linkInvite) $("invite").value = linkInvite;
    show(!!linkInvite && !isPriority);
    if (linkInvite && !isPriority) $("intro").textContent = "You've been invited! Pick a username and password to make your account.";
    $("swap").hidden = !signupOpen && !linkInvite;
    if (isPrivate && !signupOpen) $("intro").textContent = "This Lookout is private. Sign in to continue.";
    if (isPrivate) { $("brand").textContent = "Lookout Owner"; document.title = "Lookout Owner"; }
    if (isPriority) {
      $("brand").textContent = "Lookout Priority";
      document.title = "Lookout Priority";
      $("intro").textContent = "The faster Lookout for a few people. Sign in with the same username and password you use on the public Lookout.";
    }
    $("getrow").hidden = !!isPrivate;
    $("getrow").querySelector("a").onclick = () => { try { sessionStorage.setItem("lookout-get", "1"); } catch {} };
  } catch (err) {
    $("intro").textContent = err.message;
  }
})();
