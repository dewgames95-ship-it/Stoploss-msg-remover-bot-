/* ===== Account security on the server (js side of backend/eng_acct.js) =====
   Active only for a signed-in server account (Cloud on + token). Guest / local accounts keep the simple Security page (js/page-more.js).
   - v8.6 Security page: Fund Password (6 digits), Change password, Your backup keys (forgot password without email), signed-in devices,
     Login history with IP + flag + city, Delete account (balance 0, two confirmations + type DELETE).
   - window.ASK_FP: js/cloud.js calls it when the server answers 428 (Fund Password needed: withdraw, Locked Earn early, admin money).
     "FP_SET:" = no Fund Password yet: the same sheet lets the user set one, then the action continues.
   - Real daily check-in is paid by the server (window.CI_SRV, used by js/rewards.js and js/page-extra.js).
   - App errors are reported to the server (Admin -> Logs). */
(function(){
if (!window.U) return;
const {toast, esc} = U;
const on = () => { try { return !!(window.Cloud && Cloud.on && Cloud.token && Cloud.token()); } catch { return false; } };
const call = (p, b) => Cloud.call(p, b || {});
const RC = () => { try { return !!(window.RW && RW.RC && RW.RC()); } catch { return false; } };
const fdt = t => { try { return new Date(t).toLocaleString(undefined, {day: "numeric", month: "short", hour: "2-digit", minute: "2-digit"}); } catch { return ""; } };
const devName = ua => { ua = String(ua || ""); const os = /Android/i.test(ua) ? "Android" : /iPhone|iPad/i.test(ua) ? "iPhone" : /Windows/i.test(ua) ? "Windows" : /Mac OS/i.test(ua) ? "Mac" : /Linux/i.test(ua) ? "Linux" : "Device";
  const app = /; wv\)|NovaTradeApp/i.test(ua) ? "NovaTrade app" : /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser"; return app + " · " + os; };
const KIND = {login: "Login", email_change: "Login email changed", signup: "Account created", password: "Password changed", recovered: "Password reset with backup keys", recovery_code: "Backup keys created",
  fundpass_set: "Fund Password set", fundpass_change: "Fund Password changed", fundpass_reset_admin: "Fund Password reset by support", signout_device: "Device signed out", deleted: "Account deleted", delete_request: "Account deletion requested", delete_cancel: "Account deletion cancelled"};
window.SEC_KIND = KIND; window.DEV_NAME = devName;
/* v8.6 account waiting for deletion (30 days): after login the user can keep it or log out */
setTimeout(async () => {
  if (!on()) return;
  try { const j = await call("auth/me"), u = j.user || {}; if (!(u.delUntil > Date.now())) return;
    const d = new Date(u.delUntil).toLocaleDateString(undefined, {day: "numeric", month: "long", year: "numeric"});
    U.modal(`<div class="title" style="margin-bottom:8px">Your account will be deleted</div><p class="sub" style="margin-bottom:18px">You asked to delete this account. It will be deleted on <b>${esc(d)}</b>. Tap Keep my account to cancel the deletion and use it as before.</p>
      <div class="row" style="gap:10px"><button class="btn btn-ghost grow" data-out>Log out</button><button class="btn btn-primary grow" data-keep>Keep my account</button></div>`, el => {
      el.querySelector("[data-out]").onclick = () => Cloud.logout();
      el.querySelector("[data-keep]").onclick = async () => { try { await call("auth/undelete"); U.closeLayer(); toast("Your account is kept. The deletion was cancelled.", "ok"); } catch (e){ toast(e.message, "bad"); } };
    });
  } catch {}
}, 1500);
/* one login-history row: what, device, flag + place, IP (also used by the admin user page and the support chat) */
window.LOGIN_ROW = x => `<div class="pm-row"><div class="pm-main"><div class="pm-t">${esc(KIND[x.kind] || x.kind)}</div><div class="pm-s">${esc(devName(x.dev))}</div><div class="pm-s">${window.FLAG_OF ? FLAG_OF(x.cc) : ""} ${esc(window.PLACE_OF ? PLACE_OF(x) : x.cc || "")}${x.ip ? ` · <span class="mono" style="user-select:all">${esc(x.ip)}</span>` : ""}</div></div><span class="pm-s" style="white-space:nowrap">${esc(fdt(x.t))}</span></div>`;
const inp = (id, ph, type = "password", extra = "") => `<input class="pm-in" id="${id}" type="${type}" placeholder="${esc(ph)}" aria-label="${esc(ph)}" autocomplete="off" ${extra} style="margin-bottom:10px">`;
const note = t => `<p class="pm-s" style="font-size:13px;line-height:1.6;margin:0 0 12px">${t}</p>`;
const busy = (b, v) => { b.disabled = v; b.classList.toggle("busy", v); };

/* ---------- Fund Password prompt (withdraw, Locked Earn early, admin money) ---------- */
const fpIn = (id, ph) => inp(id, ph, "password", 'inputmode="numeric" maxlength="6" pattern="[0-9]*"');
const easyFp = v => /^(\d)\1{5}$/.test(v) || "01234567890".includes(v) || "09876543210".includes(v);
/* set-up form: login password + new 6 digits twice. Resolves with the new Fund Password (or null). */
function setFundPass(msg, change){
  return new Promise(res => {
    let done = false; const fin = v => { if (done) return; done = true; res(v); };
    U.sheet(change ? "Change Fund Password" : "Set Fund Password", note(esc(msg || "Your Fund Password is 6 digits. You need it to withdraw and to cancel a Locked Earn early. Never share it.")) +
      inp("fpL", "Login password") + (change ? fpIn("fpO", "Current Fund Password") : "") + fpIn("fpN", "New 6-digit Fund Password") + fpIn("fpC", "Confirm Fund Password") +
      `<div class="pm-err" id="fpE"></div><button class="btn btn-primary pm-cta" data-ok>${change ? "Change" : "Set and continue"}</button>`, el => {
      const v = id => el.querySelector(id) ? el.querySelector(id).value : "", er = el.querySelector("#fpE"), b = el.querySelector("[data-ok]");
      b.onclick = async () => {
        const n = v("#fpN").replace(/\D/g, "");
        if (!v("#fpL")) return er.textContent = "Enter your login password.";
        if (n.length !== 6) return er.textContent = "Fund Password must be exactly 6 digits.";
        if (easyFp(n)) return er.textContent = "Too easy to guess. Choose another 6 digits.";
        if (n !== v("#fpC")) return er.textContent = "The two Fund Passwords do not match.";
        busy(b, true);
        try { await call("auth/fundpass", Object.assign({pass: v("#fpL"), fp: n}, change ? {fundpass: v("#fpO")} : {})); fin(n); U.closeLayer(); toast(change ? "Fund Password changed" : "Fund Password set", "ok"); }
        catch (e){ er.textContent = e.cancel ? "" : e.message; busy(b, false); }
      };
      setTimeout(() => el.querySelector("#fpL")?.focus(), 250);
    }, () => fin(null));
  });
}
window.SET_FP = setFundPass;
window.ASK_FP = msg => {
  msg = String(msg || "");
  if (msg.startsWith("FP_SET:")) return setFundPass(msg.slice(7) + ". You need it once; after that only these 6 digits are asked.");
  return new Promise(res => {
    let done = false; const fin = v => { if (done) return; done = true; res(v); };
    U.sheet("Fund Password", note(esc(msg || "Enter your 6-digit Fund Password.")) + fpIn("fpIn", "6-digit Fund Password") +
      `<button class="btn btn-primary pm-cta" data-ok>Confirm</button><p class="pm-s" style="font-size:12px;margin:10px 0 0;text-align:center">Forgot it? Contact Support, or reset your password with your backup keys.</p>`, el => {
      const i = el.querySelector("#fpIn"), b = el.querySelector("[data-ok]");
      const go = () => { const v = i.value.replace(/\D/g, ""); if (v.length !== 6){ i.focus(); U.buzz && U.buzz("err"); return; } fin(v); U.closeLayer(); };
      b.onclick = go; i.addEventListener("keydown", e => { if (e.key === "Enter") go(); }); i.addEventListener("input", () => { if (i.value.replace(/\D/g, "").length === 6) go(); });
      setTimeout(() => i.focus(), 250);
    }, () => fin(null));
  });
};

/* ---------- Security page (server account) ---------- */
let SEC = null;
const loadSec = () => call("auth/sec").then(s => (SEC = s)).catch(() => SEC);
function paint(r){
  if (!SEC) return;
  const set = (f, onx, a, b) => { const s = r.querySelector(`[data-f="${f}"] .sc-st`); if (s){ s.textContent = onx ? a : b; s.classList.toggle("on", !!onx); } };
  set("fund", SEC.fp, "Set", "Not set"); set("password", true, "Set", "Set"); set("recovery", SEC.rec, "Created", "Not set"); set("trusted", true, SEC.sessions + (SEC.sessions === 1 ? " device" : " devices"), "");
  const n = r.querySelector("[data-wdlock]"); if (n) n.remove();
  if (SEC.wdLock){ const p = document.createElement("p"); p.className = "pm-note"; p.dataset.wdlock = 1; p.textContent = "Withdrawals are paused until " + fdt(SEC.wdLock) + " after a security change. This keeps your funds safe if someone else changed your account."; r.querySelector("#scBody")?.prepend(p); }
}
/* v9.3 show a backup code (new after creating it, changing the password, or the saved one) */
function showCode(code, old){
  U.sheet("Your backup keys", note(old ? "This is your saved backup code. It works once: after you use it you get a new one." : "This is your new backup code. The old one no longer works. Write it down or save it in a password manager. It works once: after you use it (or change your password) you get a new one.") +
    `<div class="pm-row"><div class="pm-main"><div class="pm-t mono" style="font-size:18px;letter-spacing:1px">${esc(code)}</div></div><button class="pm-btn" data-cp>Copy</button></div><button class="btn btn-primary pm-cta" data-ok style="margin-top:12px">I saved it</button>`, e2 => {
    e2.querySelector("[data-cp]").onclick = () => U.copyText(code, "Backup code copied"); e2.querySelector("[data-ok]").onclick = U.closeLayer; });
}
const H = {
  async fund(r){
    await loadSec();
    if (await setFundPass("", !!(SEC && SEC.fp))) { await loadSec(); paint(r); }
  },
  password(r){
    U.sheet("Change password", note("Other devices are signed out and withdrawals pause for 24 hours after a change.") + inp("pwO", "Current password") + inp("pwN", "New password (letters, numbers, a symbol)") + inp("pwC", "Confirm new password") +
      `<div class="pm-err" id="pwE"></div><button class="btn btn-primary pm-cta" data-ok>Change password</button>`, el => {
      const b = el.querySelector("[data-ok]"), v = id => el.querySelector(id).value, er = el.querySelector("#pwE");
      b.onclick = async () => {
        if (window.PASS_ERR && PASS_ERR(v("#pwN"))) return er.textContent = PASS_ERR(v("#pwN")) + ".";
        if (v("#pwN") !== v("#pwC")) return er.textContent = "Passwords do not match.";
        busy(b, true); try { const j = await call("auth/password", {old: v("#pwO"), pass: v("#pwN")}); U.closeLayer(); toast("Password changed", "ok"); if (j && j.code) setTimeout(() => showCode(j.code, false), 300); await loadSec(); paint(r); } catch (e){ if (!e.cancel) er.textContent = e.message; busy(b, false); }
      };
    });
  },
  async recovery(r){
    /* v9.3 backup code: works once (a new code is made after it is used and after every password change). Show = see the saved code again; New = replace it.
       Both also ask the Fund Password when one is set (the server answers 428). */
    const has = !!(SEC && SEC.rec);
    U.sheet("Your backup keys", note("If you forget your password, tap <b>Forgot password?</b> on the Log in page and enter your email + this backup code to set a new password. The code <b>works once</b>: after you use it, or when you change your password, you get a new one. Creating a new code replaces the old one.<br><b>Save it somewhere safe and never share it.</b>") + inp("rcP", "Current password") +
      `<div class="pm-err" id="rcE"></div>${has ? `<button class="btn btn-primary pm-cta" data-v>Show my backup code</button><button class="btn pm-cta" data-ok style="margin-top:8px">Create a new code</button>` : `<button class="btn btn-primary pm-cta" data-ok>Create backup code</button>`}`, el => {
      const go = async (b, view) => { busy(b, true);
        try { const j = await call("auth/recovery", {pass: el.querySelector("#rcP").value, view: !!view}); await loadSec(); paint(r);
          showCode(j.code, !!j.old);
        } catch (e){ if (!e.cancel) el.querySelector("#rcE").textContent = e.message; busy(b, false); } };
      el.querySelector("[data-ok]").onclick = e => go(e.currentTarget, false);
      const v = el.querySelector("[data-v]"); if (v) v.onclick = e => go(e.currentTarget, true);
    });
  },
  async trusted(r){
    let j; try { j = await call("auth/sessions"); } catch (e){ return toast(e.message || "Could not load devices", "bad"); }
    const rows = j.list.map(s => `<div class="pm-row"><div class="pm-main"><div class="pm-t">${esc(devName(s.dev))}</div><div class="pm-s">Signed in ${esc(fdt(s.created))}</div></div>${s.cur ? `<b class="pm-s">This device</b>` : `<button class="pm-btn" data-so="${esc(s.id)}">Sign out</button>`}</div>`).join("");
    U.sheet("Signed-in devices", rows + (j.list.length > 1 ? `<button class="btn pm-cta" data-all style="margin-top:12px">Sign out all other devices</button>` : note("Only this device is signed in.")), el => {
      el.addEventListener("click", async e => { const so = e.target.closest("[data-so]"), all = e.target.closest("[data-all]"); if (!so && !all) return;
        try { await call("auth/revoke", {id: all ? "others" : so.dataset.so}); toast(all ? "Other devices signed out" : "Device signed out", "ok"); U.closeLayer(); await loadSec(); paint(r); } catch (er){ toast(er.message, "bad"); } });
    });
  },
  async acts(){
    let j; try { j = await call("auth/activity"); } catch (e){ return toast(e.message || "Could not load login history", "bad"); }
    U.sheet("Login history", j.list.length ? j.list.map(LOGIN_ROW).join("") : note("No logins yet."));
  },
  /* v8.6 delete: balance 0 (server checks too), confirm twice, then password + type DELETE */
  async del(){
    try { const w = await call("wallet/state", {}); const tot = Object.values(w.wallets || {}).reduce((a, v) => a + (+v || 0), 0); if (tot >= 0.01) return U.confirmBox("Delete account", `Your balance is ${tot.toFixed(2)} USDT. Withdraw or move everything first; only an account with 0 balance can be deleted.`, "OK"); } catch {}
    if (!(await U.confirmBox("Delete account?", "Your account will be deleted 30 days from now. Until then you can log in and cancel the deletion. After 30 days your profile and history are removed and this can't be undone.", "Continue", true))) return;
    if (!(await U.confirmBox("Are you sure?", "You will be logged out now. To keep your account, log in again within 30 days and tap Keep my account.", "Yes, delete", true))) return;
    U.sheet("Delete account", note("Enter your login password and type <b>DELETE</b> to confirm.") + inp("dlP", "Login password") + inp("dlC", "Type DELETE", "text", 'autocapitalize="characters"') +
      `<div class="pm-err" id="dlE"></div><button class="btn pm-cta pm-danger-btn" data-ok style="background:var(--down);color:#fff">Delete my account</button>`, el => {
      const b = el.querySelector("[data-ok]"), er = el.querySelector("#dlE");
      b.onclick = async () => {
        if (el.querySelector("#dlC").value.trim().toUpperCase() !== "DELETE") return er.textContent = "Type DELETE to confirm.";
        busy(b, true);
        try { await call("auth/delete", {pass: el.querySelector("#dlP").value, confirm: "DELETE"}); U.closeLayer(); toast("Your account will be deleted in 30 days", "ok"); setTimeout(() => Cloud.logout(), 900); }
        catch (e){ er.textContent = e.message; busy(b, false); }
      };
    });
  }
};
const base = window.Pages && Pages.security;
if (base) Pages.security = function(...a){
  const p = base.apply(this, a); if (!on() || !p || !p.html) return p;
  p.html = p.html.replace("No credentials leave this device.", "Your password, Fund Password and devices are protected on our server.");
  const m = p.mount;
  p.mount = function(r){
    r.addEventListener("click", e => { const b = e.target.closest("[data-f]"); if (!b || !H[b.dataset.f]) return; e.preventDefault(); e.stopImmediatePropagation(); H[b.dataset.f](r); }, true);
    const out = m && m.apply(this, arguments); paint(r); loadSec().then(() => paint(r));
    return out;
  };
  return p;
};

/* ---------- Real daily check-in (server pays; amounts from Admin -> Rewards) ---------- */
let CI = null, ciBusy = false;
window.CI_SRV = {
  on: RC,
  st: () => CI || {streak: 0, today: true, amt: [0, 0, 0, 0, 0, 0, 0]},   /* until rewards/state arrives the button stays off */
  set: c => { CI = c; },
  go(done){
    if (ciBusy) return; ciBusy = true;
    call("rewards/checkin").then(j => { CI = j.ci; toast(`Day ${j.day} check-in: +${j.amt} USDT${j.kind === "bonus" ? " Trading bonus (BTCUSDT, up to 5x, 24 h)" : ""}`, "ok"); try { U.fx("claim"); } catch {} try { RW.applyReal && Cloud.call("wallet/state", {}).then(w => RW.applyReal(w.wallets)).catch(() => {}); } catch {} U.bus && U.bus.emit("rewards"); done && done(); })
      .catch(e => toast(e.message || "Could not check in", "bad")).finally(() => { ciBusy = false; });
  }
};

/* ---------- app error reports (Admin -> Logs) ---------- */
(function(){
  let n = 0; const seen = new Set();
  const IGN = /ResizeObserver loop|Script error\.?$|Non-Error promise rejection|AbortError|NetworkError|Failed to fetch|Load failed|The user aborted|Cancelled/i;
  const send = (msg, src) => {
    msg = String(msg || "").slice(0, 300); if (!msg || IGN.test(msg) || n >= 8 || seen.has(msg)) return; seen.add(msg); n++;
    if (!(window.Cloud && Cloud.on) || navigator.webdriver) return;
    const ver = (document.querySelector('script[src*="app.min.js"],script[src*="update.js"]')?.src.match(/v=([\d.]+)/) || [])[1] || "";
    let tok = ""; try { tok = Cloud.token() || ""; } catch {} if (!/^[0-9a-f]{64}$/.test(tok)) tok = "";
    try { fetch("/api/log/err", {method: "POST", keepalive: true, headers: Object.assign({"content-type": "application/json"}, tok ? {authorization: "Bearer " + tok} : {}),
      body: JSON.stringify({msg, src: String(src || "").slice(0, 200), page: String(location.hash || "").replace(/~[\w-]+/g, "~").slice(0, 80), ver})}).catch(() => {}); } catch {}
  };
  addEventListener("error", e => { if (e && e.message) send(e.message, (e.filename || "").replace(location.origin, "") + ":" + (e.lineno || 0)); });
  addEventListener("unhandledrejection", e => { const r = e && e.reason; send(r && r.message ? r.message : String(r || ""), r && r.stack ? String(r.stack).split("\n")[1] : ""); });
})();
})();
