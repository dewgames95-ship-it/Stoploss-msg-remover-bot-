/* Landing sound: one shared place for the page's sound rules (no new audio files, no on/off icon).
   - NTS.vol = 0.7: every sound plays at 70 % of the normal volume (video volume = 1 * 0.7, beeps = 0.7 * their own level).
   - Browsers block sound before the visitor touches the page, so everything starts silent and is switched on by the first
     pointerdown / keydown / touchstart / click / touchend / wheel / scroll (the ones the browser accepts as a real gesture unlock it; the rest are retried).
   - NTS.play("open" | "close" | "win" | "lose") = a short WebAudio beep for a demo trade event; silent until unlocked.
   - NTS.onUnlock(fn): run fn when sound becomes allowed (or right away if it already is). */
(() => {
const NTS = window.NTS = window.NTS || {};
NTS.vol = .35; NTS.on = false;
let ctx = null; const subs = [];
const mk = () => { if (ctx) return ctx; try { const C = window.AudioContext || window.webkitAudioContext; if (C) ctx = new C(); } catch {} return ctx; };
NTS.onUnlock = fn => { if (NTS.on) fn(); else subs.push(fn); };
const EV = ["pointerdown", "keydown", "touchstart", "touchend", "click", "wheel", "scroll"];
function unlock(){
  const c = mk(); if (c && c.state === "suspended"){ try { const p = c.resume(); p && p.catch && p.catch(() => {}); } catch {} }
  /* a scroll or a touchstart is not always a "gesture" for the browser: keep listening until the audio engine really runs */
  const ok = !c || c.state === "running";
  if (ok && !NTS.on){ NTS.on = true; EV.forEach(e => removeEventListener(e, unlock, true)); subs.splice(0).forEach(fn => { try { fn(); } catch {} }); }
}
EV.forEach(e => addEventListener(e, () => { unlock(); if (ctx && ctx.state === "running") setTimeout(unlock, 0); else if (ctx) setTimeout(unlock, 60); }, {capture: true, passive: true}));
/* tone list per event: [frequency Hz, start s, length s, gain, wave] */
const SND = {
  open: [[660, 0, .08, .5, "sine"], [880, .07, .1, .45, "sine"]],
  close: [[880, 0, .08, .45, "sine"], [587, .07, .12, .45, "sine"]],
  win: [[523, 0, .09, .5, "triangle"], [659, .08, .09, .5, "triangle"], [784, .16, .09, .5, "triangle"], [1047, .24, .22, .55, "triangle"]],
  lose: [[330, 0, .14, .5, "sawtooth"], [247, .13, .22, .45, "sawtooth"]]
};
NTS.play = k => {
  if (!NTS.on || !ctx || ctx.state !== "running" || document.hidden) return;
  try { const t0 = ctx.currentTime + .01;
    (SND[k] || []).forEach(([f, s, d, g, w]) => { const o = ctx.createOscillator(), a = ctx.createGain(); o.type = w; o.frequency.value = f;
      const v = g * NTS.vol * .22; a.gain.setValueAtTime(0, t0 + s); a.gain.linearRampToValueAtTime(v, t0 + s + .012); a.gain.exponentialRampToValueAtTime(.0001, t0 + s + d);
      o.connect(a); a.connect(ctx.destination); o.start(t0 + s); o.stop(t0 + s + d + .03); }); } catch {}
};
})();
