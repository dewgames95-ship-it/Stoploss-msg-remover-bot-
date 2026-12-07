/* Money Game: the owner's real screen recording of a full race (countdown -> race -> finish -> YOU WON), 15 s, played as is.
   Shown whole (its own app strip and bottom bar included) inside the phone frame; the phone stays dark in both themes like the recording.
   Browsers only autoplay muted video, so a "Tap for sound" button turns the sound on at 50 % volume. */
{
let soundOn = false;
const SPK = on => `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H2v6h4l5 4z"/>${on ? '<path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/>' : '<path d="m22 9-6 6M16 9l6 6"/>'}</svg>`;
function soundBtn(v){
  const ph = v.closest(".nt-phone"); if (!ph) return;
  let b = ph.querySelector(".rc-snd");
  if (!b){
    b = document.createElement("button"); b.type = "button"; b.className = "rc-snd";
    b.addEventListener("click", e => {
      e.stopPropagation(); soundOn = !soundOn;
      const vid = ph.querySelector(".rc-vid"); if (vid){ vid.muted = !soundOn; vid.volume = .5; if (soundOn && vid.paused){ const p = vid.play(); p && p.catch && p.catch(() => {}); } }
      paint();
    });
    ph.appendChild(b);
  }
  const paint = () => { b.innerHTML = SPK(soundOn) + `<span>${NTT.h(soundOn ? "rc.on" : "rc.tap")}</span>`; b.setAttribute("aria-pressed", String(soundOn)); b.setAttribute("aria-label", NTT(soundOn ? "rc.off.aria" : "rc.on.aria")); };
  b.__paint = paint;
  paint();
}
document.addEventListener("nt-lang", () => document.querySelectorAll(".rc-snd").forEach(b => b.__paint && b.__paint()));
NT.def("racer", {
  title: "Money Game", keep: true,
  dur: 15100,
  html: () => `<div class="rc-box"><video class="rc-vid" poster="racer-poster.jpg" muted playsinline preload="auto"><source src="racer.webm" type="video/webm"><source src="racer.mp4" type="video/mp4"></video></div>`,
  async run(S){
    const v = S.q(".rc-vid"); if (!v) return;
    v.volume = .5; v.muted = !soundOn;
    soundBtn(v);
    try { v.currentTime = 0; } catch {}
    const p = v.play(); if (p && p.catch) p.catch(() => { v.muted = true; soundOn = false; const q = v.play(); q && q.catch && q.catch(() => {}); });
  }
});
}
