/* v7.6.5 one-tap AI key setup: opening the app as  …/#aikey=<key>  saves the key on THIS device only (localStorage
   "nt_ai_cfg", the same place Admin → AI settings uses) and immediately removes it from the address bar / history.
   The key is never in the source code. */
(function(){
  try {
    const m = /[#&?]aikey=([^&#]+)/.exec(location.hash || "");
    if (!m) return;
    const key = decodeURIComponent(m[1]).trim();
    if (/^[A-Za-z0-9._\-]{20,200}$/.test(key)){
      let c = {}; try { c = JSON.parse(localStorage.getItem("nt_ai_cfg") || "{}") || {}; } catch {}
      c.key = key; if (!c.model) c.model = "gemini-3.5-flash-lite";
      localStorage.setItem("nt_ai_cfg", JSON.stringify(c));
      sessionStorage.setItem("nt_aikey_saved", "1");
    }
    history.replaceState(null, "", location.pathname + location.search + "#/home");
  } catch {}
})();
