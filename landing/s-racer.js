/* Money Game: a real screen recording of the app's race (green circle countdown -> race -> finish -> YOU WON),
   cut to ~10 s with transitions. The clip fills the app area under the phone status bar, nothing is cropped off the frame. */
{
NT.def("racer", {
  title: "Money Game",
  dur: 10100,
  html: () => `<video class="rc-vid" poster="racer-poster.jpg" muted playsinline preload="auto" aria-hidden="true"><source src="racer.webm" type="video/webm"><source src="racer.mp4" type="video/mp4"></video>`,
  async run(S){
    const v = S.q(".rc-vid"); if (!v) return;
    try { v.currentTime = 0; } catch {}
    const p = v.play(); if (p && p.catch) p.catch(() => {});
  }
});
}
