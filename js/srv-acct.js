/* ===== v8.0 Account security on the server (js side of backend/eng_acct.js) =====
   Active only for a signed-in server account (Cloud on + token). Guest / local accounts keep the old Security page as it was.
   - Security page: Google Authenticator (real TOTP), Password change, Recovery code (forgot password without email),
     Trusted devices = real signed-in devices (sign out one / all others), Account activities = real login history, Lock account = sign out everywhere.
   - window.ASK_OTP: js/cloud.js calls it when the server answers 428 (2FA code needed for login, withdraw, password ...).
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
const KIND = {login: "Login", signup: "Account created", password: "Password changed", recovered: "Password reset with backup code", recovery_code: "Backup code created",
  "2fa_on": "Google Authenticator turned on", "2fa_off": "Google Authenticator turned off", "2fa_off_admin": "Google Authenticator turned off by support", signout_device: "Device signed out"};
const inp = (id, ph, type = "password", extra = "") => `<input class="pm-in" id="${id}" type="${type}" placeholder="${esc(ph)}" aria-label="${esc(ph)}" autocomplete="off" ${extra} style="margin-bottom:10px">`;
const note = t => `<p class="pm-s" style="font-size:13px;line-height:1.6;margin:0 0 12px">${t}</p>`;
const busy = (b, v) => { b.disabled = v; b.classList.toggle("busy", v); };

/* ---------- 2FA code prompt (login, withdraw, password ...) ---------- */
window.ASK_OTP = msg => new Promise(res => {
  let done = false; const fin = v => { if (done) return; done = true; res(v); };
  U.sheet("Verification code", note(esc(msg || "Enter the 6-digit code from Google Authenticator.")) + inp("otpIn", "6-digit code", "text", 'inputmode="numeric" maxlength="6" autocomplete="one-time-code"') +
    `<button class="btn btn-primary pm-cta" data-ok>Verify</button>`, el => {
    const i = el.querySelector("#otpIn"), b = el.querySelector("[data-ok]");
    const go = () => { const v = i.value.replace(/\D/g, ""); if (v.length !== 6){ i.focus(); U.buzz && U.buzz("err"); return; } fin(v); U.closeLayer(); };
    b.onclick = go; i.addEventListener("keydown", e => { if (e.key === "Enter") go(); }); i.addEventListener("input", () => { if (i.value.replace(/\D/g, "").length === 6) go(); });
    setTimeout(() => i.focus(), 250);
  }, () => fin(null));
});

/* ---------- Security page (server account) ---------- */
let SEC = null;
const loadSec = () => call("auth/sec").then(s => (SEC = s)).catch(() => SEC);
function paint(r){
  if (!SEC) return;
  const set = (f, onx, a, b) => { const s = r.querySelector(`[data-f="${f}"] .sc-st`); if (s){ s.textContent = onx ? a : b; s.classList.toggle("on", !!onx); } };
  set("ga", SEC.tfa, "Enabled", "Not set"); set("password", true, "Set", "Set"); set("recovery", SEC.rec, "Created", "Not set"); set("trusted", true, SEC.sessions + (SEC.sessions === 1 ? " device" : " devices"), "");
  const ts = r.querySelector('[data-f="trusted"] .pm-s'); if (ts) ts.textContent = "Devices signed in to your account";
  const n = r.querySelector("[data-wdlock]"); if (n) n.remove();
  if (SEC.wdLock){ const p = document.createElement("p"); p.className = "pm-note"; p.dataset.wdlock = 1; p.textContent = "Withdrawals are paused until " + fdt(SEC.wdLock) + " after a security change. This keeps your funds safe if someone else changed your account."; r.querySelector("#scBody")?.prepend(p); }
}
function addRows(r){
  const pw = r.querySelector('[data-f="password"]'); if (!pw || r.querySelector('[data-f="recovery"]')) return;
  const b = document.createElement("button"); b.className = "pm-row tap"; b.dataset.f = "recovery";
  b.innerHTML = `<div class="pm-main"><div class="pm-t">Backup code</div><div class="pm-s">Reset your password if you forget it</div></div><span class="sc-st">…</span><span class="pe-ch">${pw.querySelector(".pe-ch")?.innerHTML || ""}</span>`;
  pw.after(b);
}
const H = {
  async ga(r){
    await loadSec();
    if (SEC && SEC.tfa) return U.sheet("Google Authenticator", note("Google Authenticator is <b>on</b>. Login, password changes and withdrawals need a 6-digit code. Turning it off pauses withdrawals for 24 hours.") + inp("gaP", "Current password") + `<div class="pm-err" id="gaE"></div><button class="btn pm-cta" data-off style="margin-top:6px">Turn off</button>`, el => {
      const b = el.querySelector("[data-off]");
      b.onclick = async () => { busy(b, true); try { await call("auth/2fa/disable", {pass: el.querySelector("#gaP").value}); U.closeLayer(); toast("Google Authenticator turned off", "ok"); await loadSec(); paint(r); } catch (e){ if (!e.cancel) el.querySelector("#gaE").textContent = e.message; busy(b, false); } };
    });
    let s; try { s = await call("auth/2fa/setup"); } catch (e){ return toast(e.message || "Could not start setup", "bad"); }
    let qr = ""; try { const q = window.qrcode(0, "M"); q.addData(s.uri); q.make(); qr = q.createSvgTag({cellSize: 4, margin: 2}); } catch {}
    U.sheet("Google Authenticator", note("1. Install <b>Google Authenticator</b> (or any authenticator app).<br>2. Scan this QR code, or enter the key by hand.<br>3. Type the 6-digit code it shows.") +
      `${qr ? `<div style="display:grid;place-items:center;background:#fff;border-radius:12px;padding:8px;margin:0 auto 10px;width:max-content">${qr}</div>` : ""}
       <div class="pm-row"><div class="pm-main"><div class="pm-t mono" style="word-break:break-all;font-size:13px">${esc(s.secret)}</div><div class="pm-s">Setup key</div></div><button class="pm-btn" data-cp>Copy</button></div>
       ${inp("gaC", "6-digit code", "text", 'inputmode="numeric" maxlength="6"')}<div class="pm-err" id="gaE"></div><button class="btn btn-primary pm-cta" data-ok>Turn on</button>`, el => {
      el.querySelector("[data-cp]").onclick = () => U.copyText(s.secret, "Setup key copied");
      const b = el.querySelector("[data-ok]");
      b.onclick = async () => { busy(b, true); try { await call("auth/2fa/enable", {otp: el.querySelector("#gaC").value}); U.closeLayer(); toast("Google Authenticator is on", "ok"); U.fx && U.fx("claim"); await loadSec(); paint(r); } catch (e){ el.querySelector("#gaE").textContent = e.message; busy(b, false); } };
    });
  },
  password(r){
    U.sheet("Change password", note("Other devices are signed out and withdrawals pause for 24 hours after a change.") + inp("pwO", "Current password") + inp("pwN", "New password (min 8 characters)") + inp("pwC", "Confirm new password") +
      `<div class="pm-err" id="pwE"></div><button class="btn btn-primary pm-cta" data-ok>Change password</button>`, el => {
      const b = el.querySelector("[data-ok]"), v = id => el.querySelector(id).value, er = el.querySelector("#pwE");
      b.onclick = async () => {
        if (v("#pwN").length < 8) return er.textContent = "New password must be at least 8 characters.";
        if (v("#pwN") !== v("#pwC")) return er.textContent = "Passwords do not match.";
        busy(b, true); try { await call("auth/password", {old: v("#pwO"), pass: v("#pwN")}); U.closeLayer(); toast("Password changed", "ok"); await loadSec(); paint(r); } catch (e){ if (!e.cancel) er.textContent = e.message; busy(b, false); }
      };
    });
  },
  async recovery(r){
    /* v8.2 backup code: works every time you forget the password. Show = see the saved code again; New = replace it */
    const has = !!(SEC && SEC.rec);
    U.sheet("Backup code", note("If you forget your password, tap <b>Forgot password?</b> on the Log in page and enter your email + this backup code to set a new password. The code <b>works every time</b>; creating a new code replaces the old one.<br><b>Save it somewhere safe and never share it.</b>") + inp("rcP", "Current password") +
      `<div class="pm-err" id="rcE"></div>${has ? `<button class="btn btn-primary pm-cta" data-v>Show my backup code</button><button class="btn pm-cta" data-ok style="margin-top:8px">Create a new code</button>` : `<button class="btn btn-primary pm-cta" data-ok>Create backup code</button>`}`, el => {
      const go = async (b, view) => { busy(b, true);
        try { const j = await call("auth/recovery", {pass: el.querySelector("#rcP").value, view: !!view}); await loadSec(); paint(r);
          U.sheet("Your backup code", note(j.old ? "This is your saved backup code. It works every time." : "Write this down or save it in a password manager. You can see it again here with your password.") +
            `<div class="pm-row"><div class="pm-main"><div class="pm-t mono" style="font-size:18px;letter-spacing:1px">${esc(j.code)}</div></div><button class="pm-btn" data-cp>Copy</button></div><button class="btn btn-primary pm-cta" data-ok style="margin-top:12px">I saved it</button>`, e2 => {
            e2.querySelector("[data-cp]").onclick = () => U.copyText(j.code, "Backup code copied"); e2.querySelector("[data-ok]").onclick = U.closeLayer; });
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
    let j; try { j = await call("auth/activity"); } catch (e){ return toast(e.message || "Could not load activity", "bad"); }
    U.sheet("Account activities", j.list.length ? j.list.map(x => `<div class="pm-row"><div class="pm-main"><div class="pm-t">${esc(KIND[x.kind] || x.kind)}</div><div class="pm-s">${esc(devName(x.dev))}${x.cc ? " · " + esc(x.cc) : ""}${x.ip ? " · " + esc(x.ip) : ""}</div></div><span class="pm-s">${esc(fdt(x.t))}</span></div>`).join("") : note("No activity yet."));
  },
  async lock(){
    if (!(await U.confirmBox("Lock account?", "Every device, including this one, is signed out. Log in again with your password to unlock.", "Lock account", true))) return;
    try { await call("auth/revoke", {id: "others"}); } catch {}
    Cloud.logout();
  },
  async del(){ await U.confirmBox("Delete account", "To close an account with money in it, withdraw your funds first and then contact Support. We delete it after checking there is nothing pending.", "OK"); }
};
const base = window.Pages && Pages.security;
if (base) Pages.security = function(...a){
  const p = base.apply(this, a); if (!on() || !p || !p.html) return p;
  p.html = p.html.replace("No credentials leave this device.", "Your password, Google Authenticator and devices are protected on our server.");
  const m = p.mount;
  p.mount = function(r){
    r.addEventListener("click", e => { const b = e.target.closest("[data-f]"); if (!b || !H[b.dataset.f]) return; e.preventDefault(); e.stopImmediatePropagation(); H[b.dataset.f](r); }, true);
    const out = m && m.apply(this, arguments); addRows(r); paint(r); loadSec().then(() => { addRows(r); paint(r); });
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
    let tok = ""; try { tok = Cloud.token() || ""; } catch {}
    try { fetch("/api/log/err", {method: "POST", keepalive: true, headers: Object.assign({"content-type": "application/json"}, tok ? {authorization: "Bearer " + tok} : {}),
      body: JSON.stringify({msg, src: String(src || "").slice(0, 200), page: String(location.hash || "").replace(/~[\w-]+/g, "~").slice(0, 80), ver})}).catch(() => {}); } catch {}
  };
  addEventListener("error", e => { if (e && e.message) send(e.message, (e.filename || "").replace(location.origin, "") + ":" + (e.lineno || 0)); });
  addEventListener("unhandledrejection", e => { const r = e && e.reason; send(r && r.message ? r.message : String(r || ""), r && r.stack ? String(r.stack).split("\n")[1] : ""); });
})();
})();
