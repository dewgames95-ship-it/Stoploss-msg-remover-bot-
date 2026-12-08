/* v6.6 auth: local accounts, login/sign-up, admin panel (demo, localStorage only, no backend yet) */
(function(){
const {$, esc, ic, store, toast, bus} = U;
const S = () => store.s;
const KA = "nt_accounts", KS = "nt_session", KM = "nt_admin";
const rd = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch { return d; } };
const wr = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const accounts = () => rd(KA, []);
const saveAcc = a => wr(KA, a);
const norm = e => String(e || "").trim().toLowerCase();

async function hash(email, pass){
  const s = "nt1:" + norm(email) + ":" + pass;
  try {
    const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
    return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
  } catch { let h = 5381; for (const c of s) h = ((h << 5) + h + c.charCodeAt(0)) >>> 0; return "f" + h.toString(16); }
}
/* v7.7: no built-in admin account any more. Admin = an account with role "admin" on the server (Cloud), set in the database. */
const ready = Promise.resolve();
const CL = () => window.Cloud && Cloud.on;

/* ---------- session ---------- */
const sess = () => rd(KS, null);
function me(){ const s = sess(); if (!s) return null; const a = accounts().find(x => x.id === s.id); return a && !a.blocked ? a : null; }
const isAdmin = () => me()?.role === "admin";
/* automation (webdriver) bypasses the gate so other test scripts keep working, unless nt_authtest is set */
const bypass = () => navigator.webdriver && !localStorage.getItem("nt_authtest");

/* ---------- admin settings (canonical in localStorage, mirrored to U.store.s.admin) ---------- */
const defRacer = () => ({enabled:true, minBet:1, maxBet:1000, odds2:1.9, odds3:2.5, playerWinPct:null});
const defPredict = () => ({enabled:true, maxBet:5000, feePct:0, perpMaxLev:10});
const defAdmin = () => ({maxBet:5000, payout:{crypto:null, forex:null, stocks:null}, banner:"", announce:"", updated:0, racer:defRacer(), predict:defPredict()});
function adm(){ const st = rd(KM, {}), a = Object.assign(defAdmin(), st); a.racer = Object.assign(defRacer(), st.racer || {}); a.predict = Object.assign(defPredict(), st.predict || {}); a.payout = Object.assign({crypto:null, forex:null, stocks:null}, st.payout || {}); return a; }
function saveAdm(a){ a.updated = Date.now(); wr(KM, a); S().admin = a; store.save(); bus.emit("admin"); banner(); }
function mirror(){ S().admin = adm(); }

/* ---------- login history (v6.7): time + short device name, kept on this device ---------- */
const KL = "nt_logins";
function devName(){
  const u = navigator.userAgent || "", b = /Edg\//.test(u) ? "Edge" : /OPR\//.test(u) ? "Opera" : /Firefox\//.test(u) ? "Firefox" : /Chrome\//.test(u) ? "Chrome" : /Safari\//.test(u) ? "Safari" : "Browser";
  const o = /Android/.test(u) ? "Android" : /iPhone|iPad|iPod/.test(u) ? "iOS" : /Windows/.test(u) ? "Windows" : /Mac OS/.test(u) ? "macOS" : /Linux/.test(u) ? "Linux" : "";
  return b + (o ? " on " + o : "");
}
function recLogin(acc, how){
  const l = rd(KL, []); l.unshift({t:Date.now(), dev:devName(), uid:acc && acc.id, how:how || "Password", cur:true});
  l.slice(1).forEach(x => x.cur = false); wr(KL, l.slice(0, 50));
}
const logins = () => rd(KL, []);

/* ---------- v8.8 domain: "Home" button back to the landing site + shared logged-in hint cookie ----------
   /domain.json (generated at build from domain.json) says which host is the app. Only on app.<domain> / admin.<domain> in a browser (never in the APK).
   Cookie nt_li=1 (not a secret, just a hint) lets the landing page send logged-in visitors straight to the app. */
const DOMI = (async () => {
  try {
    if (window.IS_APP) return null;
    const r = await fetch("/domain.json", {cache: "no-cache"}); if (!r.ok) return null;
    const j = await r.json(), d = String(j.domain || "").toLowerCase(), h = location.hostname.toLowerCase(), hs = j.hosts || {};
    if (!/^[a-z0-9.-]+$/.test(d)) return null;
    const app = h === (hs.app || "app") + "." + d, adm = h === (hs.admin || "admin") + "." + d;
    return app || adm ? {domain: d, app, adm} : null;
  } catch { return null; }
})();
DOMI.then(di => {
  if (!di) return;
  try { document.cookie = "nt_li=" + (me() ? "1" : "") + "; Domain=." + di.domain + "; Path=/; Max-Age=" + (me() ? 31536000 : 0) + "; Secure; SameSite=Lax"; } catch {}
});
function fromSec(){
  let s = ""; try { s = sessionStorage.getItem("nt_from") || ""; } catch {}
  const m = (location.hash + "&" + location.search).match(/[?&]from=([A-Za-z0-9-]{1,30})/);
  if (m){ s = m[1].toLowerCase(); try { sessionStorage.setItem("nt_from", s); } catch {} }
  return /^[a-z0-9-]{1,30}$/.test(s) && s !== "top" ? s : "";
}

/* ---------- routing gate ---------- */
const pub = n => n === "login" || n === "register" || n === "welcome" || n === "landing";
const legalPg = n => n === "terms" || n === "privacy" || n === "risk";   /* v8.4: legal pages readable without an account (landing footer) */
/* guest = browsing in Demo without an account (v7.1) */
const isGuest = () => { try { return localStorage.getItem("nt_guest") === "1" && !me(); } catch { return false; } };
const setGuest = on => { try { on ? localStorage.setItem("nt_guest", "1") : localStorage.removeItem("nt_guest"); } catch {} guestUI(); };
const RET = "nt_ret";
const setRet = h => { try { sessionStorage.setItem(RET, h); } catch {} };
const takeRet = () => { let h = ""; try { h = sessionStorage.getItem(RET) || ""; sessionStorage.removeItem(RET); } catch {} return h && !/^#\/(login|register|admin)/.test(h) ? h : ""; };
const realGuest = () => isGuest() && window.ACCT && ACCT.isReal();
function guestUI(){ document.body.classList.toggle("guest-real", !!realGuest()); document.body.classList.toggle("is-guest", isGuest()); }
function needAcct(){ setRet(location.hash || "#/home"); U.buzz && U.buzz(10); location.hash = "#/login"; }
function gate(){
  if (bypass()) return;
  const name = (location.hash.replace(/^#\/?/, "") || "home").split("?")[0].split("/")[0];
  const u = me();
  let to = null;
  if (!u && !pub(name) && !legalPg(name) && !isGuest()) to = "#/login";   /* v8.4: landing page (#/welcome) is built but not linked yet; owner connects it after review */
  else if (u && pub(name)) to = u.role === "admin" ? "#/admin" : "#/home";
  else if (name === "admin" && u?.role !== "admin") to = "#/home";
  if (to) history.replaceState(null, "", to);
}
gate();
addEventListener("hashchange", () => { gate(); banner(); guestUI(); relabel(); }, true);

/* ---------- icons ---------- */
const SV = {
  eye: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  eyeoff: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M17.9 17.9A10.9 10.9 0 0 1 12 19C5.6 19 2 12 2 12a18 18 0 0 1 5.1-5.9M9.9 5.2A9.7 9.7 0 0 1 12 5c6.4 0 10 7 10 7a18 18 0 0 1-2.2 3.2M1 1l22 22M14.1 14.1a3 3 0 1 1-4.2-4.2"/></svg>',
  google: '<svg width="20" height="20" viewBox="0 0 24 24"><path fill="#4285F4" d="M22.6 12.2c0-.8-.1-1.5-.2-2.2H12v4.2h5.9a5 5 0 0 1-2.2 3.3v2.7h3.5c2.1-1.9 3.4-4.7 3.4-8z"/><path fill="#34A853" d="M12 23c3 0 5.5-1 7.3-2.7l-3.5-2.7c-1 .7-2.2 1.1-3.8 1.1-2.9 0-5.4-2-6.3-4.6H2v2.8A11 11 0 0 0 12 23z"/><path fill="#FBBC05" d="M5.7 14.1a6.6 6.6 0 0 1 0-4.2V7.1H2a11 11 0 0 0 0 9.8z"/><path fill="#EA4335" d="M12 5.4c1.6 0 3.1.6 4.3 1.7l3.1-3.1A11 11 0 0 0 2 7.1l3.7 2.8C6.6 7.400 9.100 5.400 12 5.400z"/></svg>',
  wallet: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 7H5a2 2 0 0 1 0-4h13v4z"/><path d="M3 5v14a2 2 0 0 0 2 2h15V7"/><circle cx="16.500" cy="14" r="1.200" fill="currentColor"/></svg>',
  mail: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="m3.5 7 8.5 6 8.5-6"/></svg>',
  lock: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4.5" y="10.5" width="15" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/></svg>',
  user: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="3.8"/><path d="M4.5 20c.9-3.6 3.9-5.5 7.5-5.5s6.6 1.9 7.5 5.5"/></svg>',
  chev: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>',
  x: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  out: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/></svg>'
};
const logo = (n=44) => `<img src="favicon.svg" alt="" width="${n}" height="${n}" class="au-logo">`;

/* ---------- helpers ---------- */
function setBody(on){ document.body.classList.toggle("auth-mode", !!on); }
/* v8.6 password + email rules (same as the server, backend/api.js passErr) */
const PRULES = [["len", "8+ chars", p => p.length >= 8 && p.length <= 128], ["let", "Letter", p => /[A-Za-z]/.test(p)], ["num", "Number", p => /\d/.test(p)], ["sym", "Symbol @#$", p => /[^A-Za-z0-9]/.test(p)]];
const passErr = p => { const r = PRULES.find(x => !x[2](String(p || ""))); return r ? "Password needs: " + r[1].toLowerCase() : ""; };
const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;
const emailOk = e => { e = String(e || "").trim(); return e.length <= 120 && EMAIL_RE.test(e) && !/\.\./.test(e) && !/^\./.test(e) && !/\.@/.test(e); };
window.PASS_ERR = passErr; window.EMAIL_OK = emailOk;
const rulesHtml = () => `<ul class="au-rules" id="auRl" aria-live="polite">${PRULES.map(([k, t]) => `<li data-r="${k}">${t}</li>`).join("")}</ul>`;
function strength(p){
  let s = 0; if (p.length >= 8) s++; if (p.length >= 12) s++; if (/[a-z]/.test(p) && /[A-Z]/.test(p)) s++; if (/\d/.test(p)) s++; if (/[^A-Za-z0-9]/.test(p)) s++;
  return Math.min(4, Math.max(p ? 1 : 0, s - (p.length < 8 ? 1 : 0)));
}
const SLAB = ["", "Weak", "Fair", "Good", "Strong"];
/* v8.0: forgot password on a server account = recovery code (created in Security). No email needed. */
function forgotSheet(emailEl){
  const fi = (id, ph, type) => `<input class="pm-in" id="${id}" type="${type}" placeholder="${ph}" aria-label="${ph}" autocomplete="off" style="margin-bottom:10px">`;
  U.sheet("Forgot password?", `<p class="pm-s" style="font-size:13px;line-height:1.6;margin:0 0 12px">Enter your email and your <b>backup code</b> (Profile → Security → Backup code). You can then set a new password. The backup code works once: after a reset you get a new one, so save it. No backup code? Contact Support from the app's Help page.</p>
    ${fi("fgE", "Email", "email")}${fi("fgC", "Backup code (XXXX-XXXX-XXXX-XXXX)", "text")}${fi("fgP", "New password (min 8 characters)", "password")}<div class="pm-err" id="fgX"></div>
    <button class="btn btn-primary au-btn" data-ok>Reset password</button>`, el => {
    const v = id => el.querySelector(id).value, er = el.querySelector("#fgX"), b = el.querySelector("[data-ok]");
    el.querySelector("#fgE").value = (emailEl && emailEl.value) || "";
    b.onclick = async () => {
      if (passErr(v("#fgP"))) return er.textContent = passErr(v("#fgP")) + ".";
      b.disabled = true;
      try {
        const em = v("#fgE").trim(), np = v("#fgP");
        const rr = await Cloud.call("auth/recover", {email: em, code: v("#fgC"), pass: np}); U.closeLayer(); if (emailEl) emailEl.value = em;
        /* v8.9.2 owner: the backup code signs you straight in with the new password */
        const go = async () => { toast("Password reset. Signing you in…", "ok");
          try { setGuest(false); await Cloud.login(em, np, takeRet() || "#/home"); } catch { toast("Password reset. Log in with your new password.", "ok"); } };
        /* v9.3: the used code stops working; show the new one once */
        if (rr && rr.code) U.sheet("Your new backup code", `<p class="pm-s" style="font-size:13px;line-height:1.6;margin:0 0 12px">Your old backup code no longer works. Save this new code somewhere safe. It works once.</p>
          <div style="font:600 18px/1.4 monospace;letter-spacing:1px;text-align:center;padding:12px;border-radius:10px;background:var(--bg2,rgba(127,127,127,.1));user-select:all">${esc(rr.code)}</div>
          <button class="btn btn-ghost btn-block" data-cp style="margin-top:12px">Copy</button><button class="btn btn-primary btn-block" data-go style="margin-top:8px">I saved it, continue</button>`, el => {
            el.querySelector("[data-cp]").onclick = () => { try { navigator.clipboard.writeText(rr.code); toast("Copied", "ok"); } catch {} };
            el.querySelector("[data-go]").onclick = () => { U.closeLayer(); go(); };
          });
        else go();
      }
      catch (e){ er.textContent = e.message || "Could not reset the password"; b.disabled = false; }
    };
  });
}
function setErr(f, msg){
  const w = f.closest(".au-field"); if (!w) return;
  w.classList.toggle("err", !!msg); const e = w.querySelector(".au-err"); if (e) e.textContent = msg || "";
}
function demoSheet(what){
  U.sheet(what, `<div class="au-demo"><div class="au-demo-i">${what === "Google login" ? SV.google : SV.wallet}</div><p>${esc(what)} will be enabled when the server is connected.</p><button class="btn btn-primary au-btn" data-close2>Got it</button></div>`, el => { el.querySelector("[data-close2]").onclick = U.closeLayer; });
}

/* ---------- login / register page ---------- */
function authPage(mode){
  const reg = mode === "register";
  const pw = (id, ph, ac) => `<div class="au-input"><span class="au-ic">${SV.lock}</span><input id="${id}" type="password" placeholder="${ph}" autocomplete="${ac}" aria-label="${ph}"><button type="button" class="au-eye" data-eye aria-label="Show password">${SV.eye}</button></div>`;
  const nm = esc((window.CONFIG && CONFIG.APP_NAME) || "NovaTrade");
  const side = `<aside class="au-side" aria-hidden="true"><div class="au-side-in"><div class="au-sb">${logo(44)}<b>${nm}</b></div><h2>Trade smarter with ${nm}</h2><p>Everything in one app, simple enough for your first trade.</p><ul><li>Demo and Real in one tap</li><li>0% trading fee</li><li>Live Binance prices</li><li>Every Real trade is checked by our server</li></ul></div><div class="au-ph"><div class="au-pb"><img class="au-shot" alt="" width="360" height="560" decoding="async"></div></div></aside>`;
  const html = `<div class="au-split">${side}<div class="au-wrap"><div class="au-tools"><button type="button" class="au-tb" data-au-lang aria-label="Change language">${ic("globe", 19, 1.8)}</button><button type="button" class="au-tb" data-au-theme aria-label="Switch theme">${ic(document.documentElement.dataset.theme === "dark" ? "sun" : "moon", 19, 1.8)}</button></div><button type="button" class="au-x" data-guest aria-label="Close and continue as guest">${SV.x}</button><div class="au-brand">${logo(60)}<h1>Welcome to NovaTrade</h1><p>${reg ? "Create your account to start trading" : "Log in to continue trading"}</p></div><div class="au-card">
    <div class="au-tabs" role="tablist"><a href="#/login" class="${reg ? "" : "on"}" role="tab">Log In</a><a href="#/register" class="${reg ? "on" : ""}" role="tab">Sign Up</a></div>
    <form id="auF" novalidate autocomplete="on">
      ${reg ? `<div class="au-field"><label for="auN">Nickname</label><div class="au-input"><span class="au-ic">${SV.user}</span><input id="auN" maxlength="20" placeholder="Your name" autocomplete="nickname"></div><div class="au-err"></div></div>` : ""}
      <div class="au-field"><label for="auE">Email</label><div class="au-input"><span class="au-ic">${SV.mail}</span><input id="auE" type="email" inputmode="email" placeholder="you@example.com" autocomplete="email" autocapitalize="off"></div><div class="au-err"></div></div>
      <div class="au-field"><label for="auP">Password</label>${pw("auP", reg ? "Letters, numbers and a symbol" : "Password", reg ? "new-password" : "current-password")}${reg ? `<div class="au-str" id="auS"><i></i><i></i><i></i><i></i><span></span></div>` + rulesHtml() : ""}<div class="au-err"></div></div>
      ${reg ? `<div class="au-field"><label for="auC">Confirm password</label>${pw("auC", "Re-enter password", "new-password")}<div class="au-err"></div></div>
      <div class="au-ref" id="auRef"><button type="button" class="au-reft" data-ref>Referral ID (Optional) <span>${SV.chev}</span></button><div class="au-refb"><div class="au-input"><input id="auR" maxlength="16" placeholder="Enter referral code" autocapitalize="characters"></div></div></div>
      <div class="au-field au-agree"><label class="au-chk"><input type="checkbox" id="auA"><i></i><span>I agree to the <a href="#/about" data-terms>Terms of Use</a> &amp; <a href="#/about" data-terms>Privacy Notice</a></span></label><div class="au-err"></div></div>` : `<div class="au-forgot"><button type="button" data-forgot>Forgot password?</button></div>`}
      <input class="au-hp" id="auHp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
      <div class="au-err au-form-err" id="auFE" role="alert"></div>
      <button class="btn btn-primary au-btn au-main" type="submit"><span>${reg ? "Create Account" : "Log In"}</span></button>
    </form>
    <div class="au-or"><span>or</span></div>
    <button class="au-alt" data-w>${SV.wallet}<span>Connect Wallet</span></button>
    <button type="button" class="au-guest" data-guest>Continue as guest</button>
    <p class="au-sw">${reg ? 'Already have an account? <a href="#/login">Log In</a>' : 'New to NovaTrade? <a href="#/register">Create an account</a>'}</p>
  </div><p class="au-foot">${CL() ? "Your account is saved securely on our server." : "Account data is stored on this device."} Trading involves risk.</p></div></div>`;
  return {html, title: reg ? "Sign Up" : "Log In", mount(r){
    setBody(true);
    /* v8.8: "Home" = back to the landing site (only on app.<domain> in a browser) */
    DOMI.then(di => { const w = r.querySelector(".au-wrap"); if (!di || !di.app || !w || w.querySelector(".au-home")) return; const k = fromSec();
      const a = document.createElement("a"); a.className = "au-home"; a.href = "https://" + di.domain + "/" + (k ? "#" + k : ""); a.setAttribute("aria-label", "Back to home");
      a.innerHTML = ic("back", 15, 2.2) + "<span>Go to home page</span>"; w.appendChild(a); });
    const f = r.querySelector("#auF"), q = s => r.querySelector(s);
    /* v8.9: desktop split screen (>= 1024px): real app screenshot in the user's language + theme in the brand panel (landing/shots, like js/onboard.js); never loaded on phones */
    const shot = q(".au-shot"), mq = window.matchMedia ? matchMedia("(min-width:1024px)") : null;
    const setShot = () => { if (!shot || !r.isConnected || !mq || !mq.matches) return; const th = document.documentElement.dataset.theme === "dark" ? "dark" : "light"; let lg = "en"; try { lg = (window.I18N && I18N.lang) || "en"; } catch {}
      const want = "landing/shots/" + lg + "/" + th + "-home.webp"; if (shot.dataset.k === want) return; shot.dataset.k = want; shot.dataset.t = "0"; shot.src = want; };
    if (shot){ shot.addEventListener("error", () => { if (shot.dataset.t === "0" && shot.dataset.k.indexOf("/en/") < 0){ shot.dataset.t = "1"; shot.src = shot.dataset.k.replace(/shots\/[^/]+\//, "shots/en/"); } }); setShot(); if (mq && mq.addEventListener) mq.addEventListener("change", setShot); new MutationObserver(setShot).observe(document.documentElement, {attributes: true, attributeFilter: ["data-theme", "lang", "dir"]}); }
    /* v7.6.5: language (shared LangPicker) and light / dark theme (the app's own setting), top-right of Log in and Sign up */
    q("[data-au-lang]").onclick = () => { U.buzz && U.buzz(8); window.LangPicker ? LangPicker.open() : toast("Language options are loading", "info"); };
    const thb = q("[data-au-theme]"), syncTh = () => { const dk = document.documentElement.dataset.theme === "dark"; thb.innerHTML = ic(dk ? "sun" : "moon", 19, 1.8); thb.setAttribute("aria-label", dk ? "Switch to light theme" : "Switch to dark theme"); };
    thb.onclick = () => { U.buzz && U.buzz(8); const dk = document.documentElement.dataset.theme === "dark"; if (window.App && App.setTheme) App.setTheme(dk ? "light" : "dark"); else { document.documentElement.dataset.theme = dk ? "light" : "dark"; S().settings.theme = dk ? "light" : "dark"; store.save(); } syncTh(); };
    syncTh();
    r.querySelectorAll("[data-eye]").forEach(b => b.onclick = () => { const i = b.parentNode.querySelector("input"), sh = i.type === "password"; i.type = sh ? "text" : "password"; b.innerHTML = sh ? SV.eyeoff : SV.eye; b.setAttribute("aria-label", sh ? "Hide password" : "Show password"); });
    r.querySelectorAll("[data-guest]").forEach(b => b.onclick = () => { setGuest(true); U.buzz && U.buzz(10); location.hash = takeRet() || "#/home"; });
    r.querySelector("[data-w]").onclick = () => demoSheet("Wallet connect");
    r.querySelectorAll("[data-terms]").forEach(a => a.onclick = e => { e.preventDefault(); U.sheet("Terms & Privacy", `<p class="au-p">Your account has a <b>Demo</b> balance and a <b>Real</b> balance (real funds you deposit and withdraw). Trading involves risk and you can lose money in the Real account.</p><div class="a2-btns" style="display:grid;gap:8px;margin-top:12px"><a class="btn pm-cta" href="#/terms">Terms of Use</a><a class="btn pm-cta" href="#/privacy">Privacy Notice</a><a class="btn pm-cta" href="#/risk">Risk Disclosure</a></div>`, el => el.querySelectorAll("a").forEach(x => x.addEventListener("click", () => U.closeLayer()))); });   /* v8.0: real legal pages (js/legal.js) */
    const fg = q("[data-forgot]"); if (fg) fg.addEventListener("mousedown", e => e.preventDefault());   /* v8.0: keep focus in the email field, so its error text does not push this link down mid-tap */
    if (fg) fg.onclick = () => CL() ? forgotSheet(q("#auE")) : U.sheet("Forgot password?", `<div class="au-demo"><div class="au-demo-i">${ic("lock", 22)}</div><p>Password reset will be available soon.</p><button class="btn btn-primary au-btn" data-c>OK</button></div>`, el => el.querySelector("[data-c]").onclick = U.closeLayer);
    const ids = {n:q("#auN"), e:q("#auE"), p:q("#auP"), c:q("#auC"), a:q("#auA"), r:q("#auR")};
    const V = {
      n: () => { const v = ids.n.value.trim(); return v.length < 2 ? "Enter a nickname (2-20 characters)" : ""; },
      e: () => emailOk(ids.e.value) ? "" : "Enter a valid email address",
      p: () => !ids.p.value ? "Enter your password" : reg ? passErr(ids.p.value) : "",
      c: () => ids.c.value !== ids.p.value ? "Passwords do not match" : "",
      a: () => ids.a.checked ? "" : "Please accept the Terms of Use & Privacy Notice"
    };
    const keys = reg ? ["n", "e", "p", "c", "a"] : ["e", "p"];
    keys.forEach(k => { const el = ids[k]; const ev = k === "a" ? "change" : "blur"; el.addEventListener(ev, () => setErr(el, V[k]())); el.addEventListener("input", () => { if (el.closest(".au-field").classList.contains("err")) setErr(el, V[k]()); q("#auFE").textContent = ""; }); });
    if (reg){
      const rl = () => { const v = ids.p.value; q("#auRl").querySelectorAll("[data-r]").forEach(li => { const r = PRULES.find(x => x[0] === li.dataset.r); li.className = !v ? "" : r[2](v) ? "ok" : "no"; }); };
      ids.p.addEventListener("input", rl);
      /* live email check: green when valid, red when it can't be an email */
      ids.e.addEventListener("input", () => { const v = ids.e.value.trim(), f = ids.e.closest(".au-field"); f.classList.toggle("eok", !!v && emailOk(v)); if (v.includes("@") && v.length > 5) setErr(ids.e, emailOk(v) ? "" : "Enter a valid email address"); });
      ids.p.addEventListener("input", () => { const s = strength(ids.p.value), b = q("#auS"); b.dataset.s = ids.p.value ? s : 0; b.querySelector("span").textContent = ids.p.value ? SLAB[s] : ""; if (ids.c.value) setErr(ids.c, V.c()); });
      q("[data-ref]").onclick = () => q("#auRef").classList.toggle("open");
      const m = (location.hash.match(/ref=([\w-]+)/) || [])[1] || sessionStorage.getItem("ntRef"); if (m){ ids.r.value = m.toUpperCase(); q("#auRef").classList.add("open"); }
    }
    const t0 = Date.now();
    f.onsubmit = async e => {
      e.preventDefault(); let bad = null;
      keys.forEach(k => { const m = V[k](); setErr(ids[k], m); if (m && !bad) bad = ids[k]; });
      if (bad){ bad.focus?.(); U.buzz?.("err"); return; }
      /* v8.3.1 anti-spam: bots fill the hidden field or submit the sign-up form instantly */
      if (reg && ((q("#auHp") && q("#auHp").value) || Date.now() - t0 < 1500)){ q("#auFE").textContent = "Please wait a moment and try again."; return; }
      const btn = q(".au-main"); btn.disabled = true; btn.classList.add("busy");
      await ready; const email = norm(ids.e.value), fe = q("#auFE");
      const fail = (m, el) => { btn.disabled = false; btn.classList.remove("busy"); if (el) setErr(el, m); else fe.textContent = m; U.buzz?.("err"); };
      if (CL()){
        try { setGuest(false); if (reg) await Cloud.register(ids.n.value.trim(), email, ids.p.value, (ids.r.value || "").trim().toUpperCase(), takeRet() || "#/home"); else await Cloud.login(email, ids.p.value, takeRet() || "#/home"); }
        catch (er) { const m = er.message || "Something went wrong. Please try again."; return fail(m, /email/i.test(m) ? ids.e : /password/i.test(m) && !reg ? ids.p : null); }
        return;
      }
      const list = accounts(), ph = await hash(email, ids.p.value);
      if (reg){
        if (list.some(x => norm(x.email) === email)) return fail("An account with this email already exists. Log in instead.", ids.e);
        const acc = {id:"u_" + U.uid(), name:ids.n.value.trim(), email, passHash:ph, ref:(ids.r.value || "").trim().toUpperCase(), createdAt:Date.now(), role:"user"};
        list.push(acc); saveAcc(list); wr(KS, {id:acc.id, t:Date.now()}); recLogin(acc, "Sign up");
        const p = S().profile; p.name = acc.name; p.email = acc.email; p.joined = acc.createdAt; if (acc.ref) p.refBy = acc.ref; store.saveNow();
        toast("Welcome to NovaTrade, " + acc.name, "ok");
        setGuest(false); location.hash = takeRet() || "#/home";
      } else {
        const acc = list.find(x => norm(x.email) === email);
        if (!acc) return fail("No account found with this email.", ids.e);
        if (acc.passHash !== ph) return fail("Incorrect password. Please try again.", ids.p);
        if (acc.blocked) return fail("This account has been suspended. Please contact support.");
        wr(KS, {id:acc.id, t:Date.now()}); recLogin(acc);
        if (acc.role !== "admin"){ S().profile.name = acc.name; S().profile.email = acc.email; store.saveNow(); }
        setGuest(false); location.hash = acc.role === "admin" ? "#/admin" : (takeRet() || "#/home");
      }
    };
    setTimeout(() => (ids.n || ids.e).focus?.({preventScroll:true}), 250);
  }, unmount(){ setBody(false); }};
}
Pages.login = () => authPage("login");
Pages.register = () => authPage("register");

/* ---------- guest in Real: account-needed actions become Log in / Sign up ---------- */
const LI = `<a class="gl-btn pri" href="#/login" data-gl>Log in</a><a class="gl-btn" href="#/register" data-gl>Sign up</a>`;
/* v7.9: any guest (Demo or Real): every Deposit button reads "Sign up" and opens sign up */
function depToSignup(root){
  root.querySelectorAll("a[href^='#/deposit']:not([data-gs])").forEach(a => {
    a.setAttribute("data-gs", ""); a.setAttribute("data-gl", ""); a.setAttribute("href", "#/register");
    const w = document.createTreeWalker(a, NodeFilter.SHOW_TEXT); let n, last = null; while ((n = w.nextNode())) if (/deposit/i.test(n.nodeValue)) last = n;
    if (last) last.nodeValue = last.nodeValue.replace(/deposit/i, "Sign up");
  });
}
function relabel(){
  if (!isGuest()) return;
  const v = document.getElementById("view"); if (!v) return;
  depToSignup(v);
  if (!realGuest()) return;
  v.querySelectorAll(".px-acts:not([data-glx]), .cs-acts:not([data-glx])").forEach(a => { a.setAttribute("data-glx", ""); a.classList.add("gl-acts"); a.innerHTML = LI; });
  v.querySelectorAll("[data-xfer]:not([data-gl]), [data-xf]:not([data-gl])").forEach(b => { b.setAttribute("data-gl", ""); if (/^transfer$/i.test(b.textContent.trim())) b.textContent = "Log in to transfer"; });
}
document.addEventListener("click", e => {
  if (isGuest()){ const d = e.target.closest("a[href^='#/deposit'], a[href^='#/withdraw']"); if (d){   /* v8.7 Deposit AND Withdraw open the sign up window for any guest */ e.preventDefault(); e.stopImmediatePropagation(); setRet(location.hash || "#/home"); U.buzz && U.buzz(10); location.hash = "#/register"; return; } }
  if (!realGuest()) return;
  const t = e.target.closest("[data-gl], a[href^='#/deposit'], a[href^='#/withdraw'], [data-xfer], [data-xf]");
  if (!t) return;
  const h = t.getAttribute("href");
  if (h === "#/login" || h === "#/register"){ setRet(location.hash || "#/home"); U.buzz && U.buzz(10); return; }
  e.preventDefault(); e.stopImmediatePropagation();
  needAcct();
}, true);
{ const v = document.getElementById("view"); if (v) new MutationObserver(relabel).observe(v, {childList:true, subtree:true}); else addEventListener("DOMContentLoaded", () => { const w = document.getElementById("view"); if (w) new MutationObserver(relabel).observe(w, {childList:true, subtree:true}); guestUI(); relabel(); }); }
guestUI();
/* deposit/withdraw routes themselves */
addEventListener("hashchange", () => { if (isGuest() && /^#\/(deposit|withdraw)/.test(location.hash)){ history.replaceState(null, "", "#/home"); setRet("#/home"); location.hash = "#/register"; return; }
  if (realGuest() && /^#\/(deposit|withdraw)/.test(location.hash)){ history.replaceState(null, "", "#/home"); needAcctRoute(); } }, true);
function needAcctRoute(){ setRet("#/home"); location.hash = "#/login"; }

/* ---------- logout ---------- */
async function logout(){
  if (!await U.confirmBox("Log out?", CL() ? "You will need to log in again. Your data is saved to your account." : "You will need to log in again. Your data stays on this device.", "Log out", true)) return;
  if (CL()) return Cloud.logout();
  try { localStorage.removeItem(KS); } catch {}
  store.saveNow(); location.hash = "#/login"; banner();
}
document.addEventListener("click", e => { if (e.target.closest("[data-nt-logout]")){ e.preventDefault(); logout(); } });
const row = `<section class="pm-sec"><button class="pm-row tap" data-nt-logout><span class="pm-main"><span class="pm-t pm-danger">Log out</span><span class="pm-s" style="display:block">Signed in as <span class="au-who"></span></span></span><span class="chev">${ic("chev", 16)}</span></button></section>`;
const _set = Pages.settings;
if (_set) Pages.settings = (...a) => { const p = _set(...a); const u = me(); p.html = p.html.replace('<div class="pm-foot">', row.replace('<span class="au-who"></span>', esc(u ? u.email : "guest")) + '<div class="pm-foot">'); return p; };
const _prof = Pages.profile;
if (_prof) Pages.profile = (...a) => { const p = _prof(...a); p.html = p.html.replace('<button class="pf-sw" data-switch>Switch Account</button>', '<button class="pf-sw" data-switch>Switch Account</button><button class="pf-sw au-lo" data-nt-logout>Log out</button>'); return p; };

/* ---------- maintenance banner ---------- */
function banner(){
  let b = document.getElementById("ntBanner"); const t = (adm().banner || "").trim(), name = (location.hash.replace(/^#\/?/, "") || "").split("/")[0];
  if (!t || pub(name) || name === "admin"){ b?.remove(); return; }
  if (!b){ b = document.createElement("div"); b.id = "ntBanner"; b.className = "au-banner"; b.setAttribute("role", "status"); document.body.insertBefore(b, document.body.firstChild); }
  if (b.dataset.t !== t){ b.dataset.t = t; b.innerHTML = `${ic("info", 14)}<span>${esc(t)}</span>`; }
}

/* ---------- wire admin settings into the engine (wrap, no edits to engine.js) ---------- */
const GRP = {crypto:"crypto", forex:"forex", metal:"forex", stock:"stocks", index:"stocks", commodity:"forex"};
function ovr(sym){ const p = M.get(sym); const g = p && GRP[p.type]; const v = g && adm().payout[g]; return v > 0 ? v / 100 : null; }
if (window.E){
  const place0 = E.place, pay0 = E.payoutOf, val0 = E.validate;
  E.place = function(sym, dir, amount, ...r){
    const mx = +adm().maxBet || 5000;
    if (amount > mx) return {err:`Maximum trade amount is ${mx.toLocaleString("en-US")} USDT.`};
    const out = place0.call(this, sym, dir, amount, ...r);
    const o = out && out.pos && ovr(sym); if (o){ out.pos.payout = o; store.save(); }
    return out;
  };
  E.payoutOf = function(sym, ...r){ return ovr(sym) ?? pay0.call(this, sym, ...r); };
  E.validate = function(sym, amount, ...r){ const mx = +adm().maxBet || 5000; if (amount > mx) return `Maximum trade amount is ${mx.toLocaleString("en-US")} USDT.`; return val0.call(this, sym, amount, ...r); };
}
mirror(); banner();

/* admin panel: moved to js/admin2.js + js/admin3.js (v7.1); the old duplicate Pages.admin that used to live here was overridden by admin2.js and has been removed. */
/* v8.4 landing: browse as guest in the Demo account, then open a market */
function startGuest(h){
  h = h || "#/home"; setGuest(true);
  try { if (window.ACCT && ACCT.isReal()){ history.replaceState(null, "", h); ACCT.setMode("demo", false); return; } } catch {}
  location.hash = h;
}
window.Auth = {startGuest, isGuest, needAcct, logins, devName, me, isAdmin, logout, accounts, adminSettings: adm, saveAdmin: saveAdm, saveAccounts: saveAcc, hash, bypass, banner, recLogin};
})();
