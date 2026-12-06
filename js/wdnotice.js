/* ===== v8.6 Withdrawal notice from the admin (backend/eng_acct.js auth/wdstate + auth/wdimg) =====
   When the admin stops withdrawals for this user (Admin -> user -> Withdrawals), a small popup shows the admin's title, message and
   optional banner: on Home once per app start (cold start) and whenever the user taps Withdraw. "Complete" opens Deposit, "Later" closes it. */
(function(){
if (!window.U) return;
const {esc} = U;
const on = () => { try { return !!(window.Cloud && Cloud.on && Cloud.token && Cloud.token()); } catch { return false; } };
let IMG = null;
async function show(ws){
  try {
    if (!ws) ws = await Cloud.call("auth/wdstate", {});
    if (!ws || !ws.stop) return false;
    if (ws.img && IMG == null) IMG = (await Cloud.call("auth/wdimg", {}).catch(() => ({}))).img || "";
    const img = ws.img && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(IMG || "") ? IMG : "";
    U.modal(`<div class="wdn">${img ? `<img class="wdn-img" src="${img}" alt="">` : ""}
      <div class="title" style="margin:${img ? "12px" : "0"} 0 6px">${esc(ws.title || "Action needed")}</div>
      <p class="sub wdn-msg">${esc(ws.msg || "")}</p>
      <div class="row" style="gap:10px;margin-top:16px"><button class="btn btn-ghost grow" data-later>Later</button><button class="btn btn-primary grow" data-go>Complete</button></div></div>`, el => {
      el.querySelector("[data-later]").onclick = () => U.closeLayer();
      el.querySelector("[data-go]").onclick = () => { U.closeLayer(); location.hash = "#/deposit"; };
    });
    return true;
  } catch { return false; }
}
window.WD_NOTICE = show;
/* once per app start, on Home */
let done = false; try { done = sessionStorage.getItem("nt_wdn") === "1"; } catch {}
const tryHome = () => {
  if (done || !on() || !/^#\/?(home)?$/.test(location.hash || "")) return;
  done = true; try { sessionStorage.setItem("nt_wdn", "1"); } catch {}
  /* wait while the first-run tour is on screen, so the two never overlap */
  let n = 0; const go = () => { if (document.querySelector(".tr-ov") && n++ < 200) return setTimeout(go, 1500); if (/^#\/?(home)?$/.test(location.hash || "")) show(); else done = false; };
  setTimeout(go, 1800);
};
window.addEventListener("hashchange", tryHome); setTimeout(tryHome, 2500);
})();
