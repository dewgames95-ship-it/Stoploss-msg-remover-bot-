/* Money Game: the owner's real screen recording of a full race (countdown -> race -> finish -> YOU WON), 15 s, played as is.
   The phone frame is cut to the video's own shape (540 x 1172), so the video fills the whole screen with a rounded border around it.
   Sound: plays with sound at 70 % volume (NTS.vol). Browsers only autoplay muted video, so it starts muted when it must and is
   un-muted automatically on the visitor's first touch / key / scroll anywhere on the page (see sfx.js). No button, no icon. */
{
const vol = () => (window.NTS ? window.NTS.vol : .7);
function loud(v){
  if (!v || !window.NTS || !window.NTS.on) return;
  v.volume = vol(); v.muted = false;
  if (v.paused){ const p = v.play(); p && p.catch && p.catch(() => { v.muted = true; const q = v.play(); q && q.catch && q.catch(() => {}); }); }
}
/* the moment sound is allowed: un-mute the video that is playing now (later loops start loud by themselves) */
if (window.NTS) window.NTS.onUnlock(() => document.querySelectorAll(".rc-vid").forEach(loud));
NT.def("racer", {
  title: "Money Game", keep: true,
  dur: 15100,
  html: () => `<div class="rc-box"><video class="rc-vid" poster="racer-poster.jpg" muted playsinline preload="auto"><source src="racer.webm" type="video/webm"><source src="racer.mp4" type="video/mp4"></video></div>`,
  async run(S){
    const v = S.q(".rc-vid"); if (!v) return;
    v.volume = vol(); v.muted = !(window.NTS && window.NTS.on);
    try { v.currentTime = 0; } catch {}
    const p = v.play(); if (p && p.catch) p.catch(() => { v.muted = true; const q = v.play(); q && q.catch && q.catch(() => {}); });
  }
});
}
