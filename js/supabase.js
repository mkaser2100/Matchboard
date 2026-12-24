import { screens, statusText, state, $, modal, popup, esc } from "./shared.js";
const returnTo = location.origin + location.pathname;
const table = "matchboard_accounts";
let db,
  session,
  revision = 0,
  owner,
  version = 0,
  pendingName = "",
  intent = "load";
// One account-wide queue; never overlap cloud writes.
let savedTeams = [], savedRefs = [], timer, inFlight = false, conflict = false;
let localOK = true;
const draftKey = () => "matchboard.draft.v3:" + (owner || "guest");
function captureRefs(teams) { return teams.map(team => ({team, games:[...team.games]})); }
function checkpoint() {
  try { localStorage.setItem(draftKey(), JSON.stringify({revision, teams:state.teams})); localOK=true; }
  catch { localOK=false; }
}
function readDraft(key) { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } }
function dropDraft(key) { try { localStorage.removeItem(key); } catch {} }
function schedule(delay=800) {
  clearTimeout(timer);
  if (!state.dirty) return;
  checkpoint();
  if (conflict) { statusText("Sync conflict · edits kept locally"); return; }
  if (!owner) { statusText(localOK ? "Saved locally · sign in to sync" : "Local save failed"); return; }
  if (!navigator.onLine) { statusText(localOK ? "Offline · saved locally" : "Offline · not saved"); return; }
  statusText("Saving…");
  timer=setTimeout(flush,delay);
}
async function flush() {
  if (!state.dirty || !owner || conflict || !navigator.onLine) return;
  if (inFlight || state.busy) { schedule(); return; }
  inFlight=true;
  try { await persist(); }
  catch(e) { statusText(conflict ? "Sync conflict · edits kept locally" : "Sync failed · retry"); $("#feedback").textContent=e.message || "Unable to sync changes."; }
  finally { inFlight=false; }
}
window.addEventListener("online",()=>schedule(0));
window.addEventListener("offline",()=>{if(state.dirty)schedule();});
let activeToast;
function dismissToast() {
  activeToast?.();
}
export function undoable(message, undo) {
  dismissToast();
  const toast = document.createElement("div");
  toast.className = "mb-undo-toast";
  const notice = document.createElement("span");
  notice.className = "mb-toast-message";
  notice.setAttribute("role", "status");
  notice.textContent = message;
  const icon = document.createElement("span");
  icon.className = "mb-toast-icon";
  icon.setAttribute("aria-hidden", "true");
  icon.textContent = "✓";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "mb-toast-undo";
  button.textContent = "Undo";
  const close = document.createElement("button");
  close.type = "button";
  close.className = "mb-toast-close";
  close.setAttribute("aria-label", "Dismiss notification");
  close.textContent = "×";
  const progress = document.createElement("span");
  progress.className = "mb-toast-progress";
  progress.setAttribute("aria-hidden", "true");
  let timeout, remaining = 10000, started;
  const pause = () => { if (timeout !== undefined) { clearTimeout(timeout); timeout = undefined; remaining -= performance.now() - started; } };
  const dismiss = () => { pause(); toast.remove(); if (activeToast === dismiss) activeToast = undefined; };
  const resume = () => { if (timeout !== undefined || !toast.isConnected || toast.matches(":hover, :focus-within")) return; started = performance.now(); timeout = setTimeout(dismiss, Math.max(0, remaining)); };
  activeToast = dismiss;
  button.onclick = () => { if (state.busy) return; dismiss(); undo(); change(false); };
  close.onclick = dismiss;
  toast.addEventListener("pointerenter", pause);
  toast.addEventListener("pointerleave", resume);
  toast.addEventListener("focusin", pause);
  toast.addEventListener("focusout", () => queueMicrotask(resume));
  toast.append(icon, notice, button, close, progress);
  document.body.append(toast);
  resume();
}
const rememberKey = "matchboard.remember.v2";
// Session-only by default. Persistent login is opt-in.
const storage = {
  getItem(k) {
    return sessionStorage.getItem(k) ?? localStorage.getItem(k);
  },
  setItem(k, v) {
    this.removeItem(k);
    (localStorage.getItem(rememberKey) === "yes"
      ? localStorage
      : sessionStorage
    ).setItem(k, v);
  },
  removeItem(k) {
    localStorage.removeItem(k);
    sessionStorage.removeItem(k);
  },
};
export function change(gameEdited = true) {
  if (gameEdited) screens.syncOpening?.(state.game);
  if (gameEdited && state.game) state.game.updatedAt = new Date().toISOString();
  version++;
  state.dirty = true;
  schedule();
  screens.draw();
}
function header() {
  $("#account").innerHTML =
    (state.username ? "@" + esc(state.username) + " " : "") +
    '<button id="load">Load saved teams</button> ' +
    (session ? '<button id="logout">Sign out</button>' : "");
  $("#load").hidden = !!owner;
  $("#load").textContent = session ? "Load saved teams" : "Sign in";
  $("#load").onclick = () => start("load");
  if (session)
    $("#logout").onclick = async () => {
      if (
        state.busy || inFlight ||
        (state.dirty && !confirm("Changes are not synced. Sign out anyway? Local recovery is retained."))
      )
        return;
      const { error } = await db.auth.signOut({ scope: "local" });
      if (error) {
        $("#feedback").textContent = error.message;
        return;
      }
      clearWorkspace();
    };
}
function clearWorkspace() {
  dismissToast();
  clearTimeout(timer); conflict=false;
  state.dirty = false;
  state.teams = [];
  savedTeams = [];
  savedRefs = [];
  state.username = null;
  session = null;
  owner = null;
  revision = 0;
  pendingName = "";
  modal.close();
  statusText("");
  $("#feedback").textContent = "";
  screens.home();
  header();
}
function start(action) {
  if (state.busy || inFlight) return;
  intent = action;
  $("#feedback").textContent = "";
  if (!db) {
    $("#feedback").textContent = "Cloud unavailable. Reload when online.";
    return;
  }
  if (!session) authForm(action === "save" ? "signup" : "signin");
  else run(() => openAccount());
}
function authForm(mode, notice = "", email = "") {
  const signup = mode === "signup",
    reset = mode === "reset",
    update = mode === "update",
    claim = mode === "claim";
  const nameField =
    '<label>Unique user ID<input name="username" required maxlength=24 autocomplete="off" autocapitalize="none" value="' +
    esc(pendingName) +
    '"></label><small>3–24 letters, numbers or underscores. IDs ignore capitalization.</small>';
  const password =
    "<label>" +
    (update ? "New password" : "Password") +
    '<input type=password required name=password autocomplete="' +
    (signup || update ? "new-password" : "current-password") +
    '" ' +
    (signup || update ? "minlength=10" : "") +
    "></label>";
  const titles = {
    signup: "Create an account",
    signin: "Sign in",
    reset: "Reset password",
    update: "Choose a new password",
    claim: "Choose your user ID",
  };
  const labels = {
    signup: "Create account",
    signin: "Sign in",
    reset: "Send reset link",
    update: "Update password",
    claim: "Continue",
  };
  popup(
    titles[mode],
    (notice ? "<p role=status>" + esc(notice) + "</p>" : "") +
      (signup
        ? "<p>Already have an account with another app on this project? Sign in with that email and password. Creating an account again won’t change your password.</p>"
        : "") +
      (reset
        ? "<p>Resetting your password also changes it for other apps using this same account. Keep your draft tab open.</p>"
        : "") +
      (signup || claim ? nameField : "") +
      (!claim && !update
        ? '<label>Email<input name=email type=email required autocomplete=email value="' +
          esc(email) +
          '"></label>'
        : "") +
      (!claim && !reset ? password : "") +
      (signup || update
        ? "<small>At least 10 characters</small><label>Confirm password<input type=password name=confirm required autocomplete=new-password></label>"
        : "") +
      (signup || mode === "signin"
        ? '<label style="display:block"><input type=checkbox name=remember> Remember me on this device</label>'
        : "") +
      "<div role=alert id=authError></div>",
    labels[mode],
    (data) => {
      run(() => submit(mode, data));
      return false;
    },
  );
  const switchTo = (label, target) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.onclick = () =>
      authForm(target, "", modal.querySelector("[name=email]")?.value);
    modal.append(button);
  };
  if (signup || reset) switchTo("Already registered? Sign in", "signin");
  if (mode === "signin") {
    switchTo("Forgot password?", "reset");
    switchTo("Create account", "signup");
  }
}
async function run(fn) {
  if (state.busy) return;
  state.busy = true;
  const lock = (value) => {
    for (const el of document.querySelectorAll(
      "dialog button,dialog input,#save,#load,#logout",
    ))
      el.disabled = value;
  };
  lock(true);
  try {
    await fn();
  } catch (e) {
    const message =
      e.code === "invalid_credentials" ||
      /invalid login credentials/i.test(e.message || "")
        ? "Email or password didn’t match. If you already registered, use your original password or choose Forgot password? below. Creating an account again won’t replace your password."
        : e.code === "23505"
          ? "That user ID is already taken. Choose another."
          : e.message || "Unable to connect. Try again.";
    (modal.open ? $("#authError") : $("#feedback")).textContent = message;
    statusText(
      intent === "save" && !modal.open
        ? "Save failed · retry"
        : state.dirty
          ? "Unsaved changes"
          : "",
    );
  } finally {
    state.busy = false;
    lock(false);
  }
}
async function checkName(value) {
  pendingName = value.trim().toLowerCase();
  if (!/^[a-z0-9_]{3,24}$/.test(pendingName))
    throw Error("Use 3–24 letters, numbers or underscores.");
  const { data, error } = await db.rpc("matchboard_name_available", {
    candidate: pendingName,
  });
  if (error) throw error;
  if (!data) throw Error("That user ID is already taken. Choose another.");
}
async function submit(mode, d) {
  if (d.confirm !== undefined && d.password !== d.confirm)
    throw Error("Passwords do not match.");
  if (mode === "reset") {
    const { error } = await db.auth.resetPasswordForEmail(d.email.trim(), {
      redirectTo: returnTo,
    });
    if (error) throw error;
    return authForm(
      "signin",
      "If the address is registered, check your inbox and spam folder for a reset link. After setting a new password, return here to sign in.",
      d.email,
    );
  }
  if (mode === "update") {
    const { error } = await db.auth.updateUser({ password: d.password });
    if (error) throw error;
    modal.close();
    statusText("Password updated");
    header();
    return;
  }
  if (mode === "claim") {
    await checkName(d.username);
    return register();
  }
  if (mode === "signup") await checkName(d.username);
  localStorage.setItem(rememberKey, d.remember ? "yes" : "no");
  const credentials = { email: d.email.trim(), password: d.password };
  const { data, error } =
    mode === "signup"
      ? await db.auth.signUp({
          ...credentials,
          options: {
            emailRedirectTo: returnTo,
            data: { matchboard_name: pendingName },
          },
        })
      : await db.auth.signInWithPassword(credentials);
  if (error) throw error;
  if (!data.session)
    return authForm(
      "signin",
      "New account? Confirm your email, then return to this tab to sign in. Already registered? Use your existing password or choose Forgot password? below. Keep this tab open to preserve your draft.",
      d.email,
    );
  session = data.session;
  header();
  await openAccount();
}
async function openAccount() {
  if (owner && session.user.id !== owner)
    throw Error("Sign in with the original account.");
  if (!owner) {
    const { data, error } = await db
      .from(table)
      .select("*")
      .eq("owner_id", session.user.id)
      .maybeSingle();
    if (error) throw error;
    if (!data) {
      pendingName = session.user.user_metadata?.matchboard_name || pendingName;
      if (!pendingName) return authForm("claim");
      try {
        await checkName(pendingName);
      } catch (e) {
        return authForm("claim", e.message);
      }
      return register();
    }
    owner = data.owner_id;
    revision = data.revision;
    state.username = data.username;
    savedTeams = structuredClone(data.teams);
    savedRefs = captureRefs(data.teams);
    const recovered=readDraft(draftKey());
    const guest=state.teams;
    if (recovered && recovered.revision === revision) {
      state.teams=[...recovered.teams,...guest]; state.dirty=true;
    } else if (recovered) {
      state.teams=recovered.teams; state.dirty=true; conflict=true;
    } else state.teams=[...data.teams,...guest];
    if (guest.length) state.dirty=true;
    if(state.dirty && !conflict) {checkpoint(); if(localOK)dropDraft("matchboard.draft.v3:guest");}
  }
  modal.close();
  header();
  screens.home();
  if(state.dirty) schedule(); else statusText("All changes saved");
}
async function register() {
  const { data, error } = await db
    .from(table)
    .insert({ owner_id: session.user.id, username: pendingName })
    .select("*")
    .single();
  if (error?.code === "23505")
    return authForm("claim", "That user ID is already taken. Choose another.");
  if (error) throw error;
  owner = data.owner_id;
  revision = data.revision;
  state.username = data.username;
  return openAccount();
}
async function persist() {
  const snapshot = version;
  const payload = structuredClone(state.teams);
  const refs = captureRefs(state.teams);
  statusText("Saving…");
  const { data, error } = await db
    .from(table)
    .update({ teams: payload, revision: revision + 1 })
    .eq("owner_id", owner)
    .eq("revision", revision)
    .select("revision")
    .maybeSingle();
  if (error) throw error;
  if (!data) { conflict=true;
    throw Error(
      "Save conflict. Another session changed your teams. Your edits have not been saved.",
    ); }
  revision = data.revision;
  savedTeams = payload;
  savedRefs = refs;
  state.dirty = version !== snapshot;
  if(state.dirty) schedule();
  else { dropDraft(draftKey()); statusText("All changes saved"); }

}
export async function connect() {
  screens.home();
  header();
  $("#save").onclick = () => owner ? schedule(0) : start("save");
  const recovery = location.hash.includes("type=recovery");
  try {
    db = window.supabase.createClient(
      "https://squcmdsivnnxzblsfciu.supabase.co",
      "sb_publishable_pumFxQJ7pYyRC8lrjSvtZA_x63TVYtq",
      { auth: { storageKey: "matchboard.auth.v2", storage } },
    );
    const { data, error } = await db.auth.getSession();
    if (error) throw error;
    session = data.session;
    if(!session) {const guest=readDraft(draftKey()); if(guest){state.teams=guest.teams;state.dirty=true;screens.home();schedule();}}
    header();
    if (recovery && session) authForm("update");
    else if (
      session &&
      !location.hash.includes("error") &&
      !modal.open &&
      !state.team
    ) {
      const workspace = $("main");
      workspace.inert = true;
      statusText("Loading teams…");
      try {
        await run(openAccount);
      } finally {
        workspace.inert = false;
      }
    } else if (location.hash.includes("error"))
      $("#feedback").textContent =
        "This email link expired. Request another link.";
    db.auth.onAuthStateChange((event, next) => {
      if (event === "SIGNED_OUT" && session) clearWorkspace();
      else if (next && owner && next.user.id !== owner) clearWorkspace();
      else if (next) {
        session = next;
        header();
      }
    });
  } catch {
    $("#feedback").textContent =
      "Cloud unavailable. You can still build a lineup.";
  }
}
modal.addEventListener("cancel", (e) => {
  if (state.busy) e.preventDefault();
});
window.onbeforeunload = (e) => {
  if ((state.dirty && (!localOK || owner)) || state.busy || inFlight) {
    e.preventDefault();
    e.returnValue = true;
  }
};
