/* ===== Shareable PnL card: UI.sharePnl({...}) — poster drawn on a 2D canvas (preview + PNG export) ===== */
(function(){
const {esc, ic, store, toast} = U;
const W = 760, H = 940;   // ratio 0.81 (same as the reference card)
const SETS = {
  up: {
    bg: ["#04120D", "#06231A", "#050D0B"], glow: "46,230,166", G: "#2EE6A6",
    designs: [{src: "assets/share/p1.webp", ah: 300, dx: 30, fade: .5, top: .06}, {src: "assets/share/p2.webp", ah: 295, dx: 10, fade: .55, top: .06}, {src: "assets/share/p3.webp", ah: 310, dx: 20, fade: .5, top: .05}]
  },
  down: {
    bg: ["#150506", "#2A090C", "#0D0506"], glow: "255,92,112", G: "#FF5C70",
    designs: [{src: "assets/share/l1.webp", ah: 300, dx: 80, fade: .5, top: .06}, {src: "assets/share/l2.webp", ah: 295, dx: 10, fade: .55, top: .06}, {src: "assets/share/l3.webp", ah: 310, dx: 20, fade: .5, top: .05}]
  }
};
const IMGS = {};
const loadImg = src => IMGS[src] || (IMGS[src] = new Promise(res => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; }));
const rr = (c, x, y, w, h, r) => { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); };
const num = (v, d = 2) => Number(v).toLocaleString("en-US", {minimumFractionDigits: d, maximumFractionDigits: d});
const px = v => { v = Number(v); if (!isFinite(v)) return "-"; return num(v, v >= 1000 ? 2 : v >= 10 ? 3 : v >= 1 ? 4 : 6); };
const FONT = '"Manrope", system-ui, -apple-system, "Segoe UI", sans-serif';
const inviteCode = () => (store.s.profile && store.s.profile.ref) || "";
const inviteUrl = () => location.origin + location.pathname + "#/referral?ref=" + inviteCode();
const isUp = d => (isFinite(Number(d.roi)) && Number(d.roi) !== 0) ? Number(d.roi) > 0 : Number(d.pnl) >= 0;

function qrMatrix(text){
  try { if (typeof window.qrcode !== "function") return null; const q = window.qrcode(0, "M"); q.addData(text); q.make(); const n = q.getModuleCount(), m = [];
    for (let r = 0; r < n; r++){ m.push([]); for (let c = 0; c < n; c++) m[r].push(q.isDark(r, c)); } return m; } catch { return null; }
}
function logo(c, x, y, s){
  const g = c.createLinearGradient(x, y, x + s, y + s); g.addColorStop(0, "#2E6BFF"); g.addColorStop(1, "#5AA9FF");
  rr(c, x, y, s, s, s * .28); c.fillStyle = g; c.fill();
  c.strokeStyle = "#fff"; c.lineWidth = s * .095; c.lineCap = c.lineJoin = "round"; c.beginPath();
  c.moveTo(x + s * .234, y + s * .656); c.lineTo(x + s * .39, y + s * .484); c.lineTo(x + s * .516, y + s * .594); c.lineTo(x + s * .75, y + s * .328); c.stroke();
  c.beginPath(); c.arc(x + s * .75, y + s * .312, s * .078, 0, 7); c.fillStyle = "#fff"; c.fill();
}
// character art, bottom-right, faded into the card on its left (and top) edge
function artLayer(c, img, cfg){
  if (!img) return;
  const ah = cfg.ah, aw = img.width * ah / img.height, x = W - aw + cfg.dx, y = H - ah;
  const rim = c.createRadialGradient(x + aw * .55, y + ah * .45, 20, x + aw * .55, y + ah * .45, Math.max(aw, ah) * .8); rim.addColorStop(0, "rgba(0,0,0,.55)"); rim.addColorStop(1, "rgba(0,0,0,0)"); c.fillStyle = rim; c.fillRect(0, 0, W, H);
    const t = document.createElement("canvas"); t.width = W; t.height = H; const k = t.getContext("2d");
  k.drawImage(img, x, y, aw, ah);
  k.globalCompositeOperation = "destination-in";
  const g = k.createLinearGradient(x, 0, x + aw * cfg.fade, 0); g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(0,0,0,1)"); k.fillStyle = g; k.fillRect(0, 0, W, H);
  if (cfg.top){ k.globalCompositeOperation = "destination-in"; const v = k.createLinearGradient(0, y, 0, y + ah * cfg.top * 4); v.addColorStop(0, "rgba(0,0,0,0)"); v.addColorStop(1, "rgba(0,0,0,1)"); k.fillStyle = v; k.fillRect(0, 0, W, H); }
  c.drawImage(t, 0, 0);
}

/* generated market scene: crashing (loss) or pumping (profit) candles, glow, grid, streaks. No outside art. */
function scene(c, up, di, set){
  let seed = (up ? 7 : 19) + di * 31; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const bg = c.createLinearGradient(0, 0, W * .4, H); bg.addColorStop(0, set.bg[0]); bg.addColorStop(.55, set.bg[1]); bg.addColorStop(1, set.bg[2]);
  c.fillStyle = bg; c.fillRect(0, 0, W, H);
  const gl = c.createRadialGradient(W * .8, up ? H * .3 : H * .62, 10, W * .8, up ? H * .3 : H * .62, 560); gl.addColorStop(0, `rgba(${set.glow},.45)`); gl.addColorStop(1, `rgba(${set.glow},0)`); c.fillStyle = gl; c.fillRect(0, 0, W, H);
  c.strokeStyle = "rgba(255,255,255,.04)"; c.lineWidth = 1;
  for (let x = 0; x <= W; x += 64){ c.beginPath(); c.moveTo(x, 0); c.lineTo(x, H); c.stroke(); }
  for (let y = 0; y <= H; y += 64){ c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); }
  const col = up ? "46,230,166" : "255,70,90", n = 14, cw = W / n, mid = H * .54, dir = up ? -1 : 1;
  let price = up ? H * .92 : H * .1; const cand = [];
  for (let i = 0; i < n; i++){
    const t = i / (n - 1), drift = (up ? -1 : 1) * (H * 1.0) / n * (0.6 + (up ? t : 1 - t) * .9), o = price, cl = o + drift + (rnd() - .5) * 70 * (rnd() < .2 ? -1.8 : 1);
    const hi = Math.min(o, cl) - rnd() * 46 - 8, lo = Math.max(o, cl) + rnd() * 46 + 8; cand.push({o, cl, hi, lo}); price = cl;
  }
  const shift = mid - (cand[0].o + cand[n - 1].cl) / 2; c.save(); c.translate(0, shift * .9);
  cand.forEach((k, i) => { const x = i * cw + cw / 2, green = k.cl < k.o, cc = up ? (green ? "46,230,166" : "255,92,112") : (green ? "46,230,166" : "255,70,90"), a = .5 + (up ? i / n : 1 - i / n) * .4;
    c.strokeStyle = `rgba(${cc},${a})`; c.lineWidth = 5; c.beginPath(); c.moveTo(x, k.hi); c.lineTo(x, k.lo); c.stroke();
    const g = c.createLinearGradient(0, Math.min(k.o, k.cl), 0, Math.max(k.o, k.cl)); g.addColorStop(0, `rgba(${cc},${a + .15})`); g.addColorStop(1, `rgba(${cc},${a * .5})`);
    c.fillStyle = g; c.shadowColor = `rgba(${cc},.6)`; c.shadowBlur = 30; c.fillRect(x - cw * .36, Math.min(k.o, k.cl), cw * .72, Math.max(10, Math.abs(k.cl - k.o))); c.shadowBlur = 0; });
  c.restore();
  // speed streaks (dump rain / pump rays)
  for (let i = 0; i < 30; i++){ const x = rnd() * W, y = rnd() * H, l = 90 + rnd() * 230, a = .14 + rnd() * .3, y2 = up ? y - l : y + l, g = c.createLinearGradient(0, y, 0, y2);
    g.addColorStop(0, `rgba(${col},0)`); g.addColorStop(1, `rgba(${col},${a})`); c.strokeStyle = g; c.lineWidth = 2.5 + rnd() * 3; c.lineCap = "round"; c.beginPath(); c.moveTo(x, y); c.lineTo(x, y2); c.stroke(); }
  // big arrow
  const ax = W * .18, ay = up ? H * .3 : H * .22; c.save(); c.globalAlpha = .2; c.fillStyle = `rgb(${col})`; c.beginPath();
  if (up){ c.moveTo(ax, ay - 90); c.lineTo(ax + 90, ay + 10); c.lineTo(ax + 34, ay + 10); c.lineTo(ax + 34, ay + 110); c.lineTo(ax - 34, ay + 110); c.lineTo(ax - 34, ay + 10); c.lineTo(ax - 90, ay + 10); }
  else { c.moveTo(ax, ay + 110); c.lineTo(ax + 90, ay + 10); c.lineTo(ax + 34, ay + 10); c.lineTo(ax + 34, ay - 90); c.lineTo(ax - 34, ay - 90); c.lineTo(ax - 34, ay + 10); c.lineTo(ax - 90, ay + 10); }
  c.closePath(); c.fill(); c.restore();
  // keep the text side calm: dark ramp from the left, vignette at the edges
  const sh = c.createLinearGradient(0, 0, W, 0); sh.addColorStop(0, "rgba(0,0,0,.42)"); sh.addColorStop(.5, "rgba(0,0,0,.12)"); sh.addColorStop(1, "rgba(0,0,0,0)"); c.fillStyle = sh; c.fillRect(0, 0, W, H);
  const vg = c.createRadialGradient(W / 2, H / 2, H * .35, W / 2, H / 2, H * .85); vg.addColorStop(0, "rgba(0,0,0,0)"); vg.addColorStop(1, "rgba(0,0,0,.4)"); c.fillStyle = vg; c.fillRect(0, 0, W, H);
}
function drawCard(cv, d, up, di, img){
  const set = SETS[up ? "up" : "down"], G = set.G, c = cv.getContext("2d"), short = d.side === "short" || d.side === "down";
  cv.width = W; cv.height = H; c.clearRect(0, 0, W, H);
  scene(c, up, di, set);
  artLayer(c, img, set.designs[di]);
  const sh = (col, blur) => { c.shadowColor = col; c.shadowBlur = blur; }, noSh = () => { c.shadowBlur = 0; c.shadowColor = "transparent"; };
  const track = px => { try { c.letterSpacing = px + "px"; } catch {} };
  const glass = (x, y, w, h, r) => { rr(c, x, y, w, h, r); const g = c.createLinearGradient(x, y, x, y + h); g.addColorStop(0, "rgba(255,255,255,.12)"); g.addColorStop(1, "rgba(255,255,255,.04)"); c.fillStyle = g; c.fill();
    c.lineWidth = 1.5; c.strokeStyle = "rgba(255,255,255,.16)"; c.stroke(); };
  c.textBaseline = "alphabetic"; c.textAlign = "left";
  // soft light sweep at the top + glow behind the ROI figure
  const sw = c.createLinearGradient(0, 0, W, 0); sw.addColorStop(0, "rgba(255,255,255,.07)"); sw.addColorStop(.6, "rgba(255,255,255,0)"); c.fillStyle = sw; c.fillRect(0, 0, W, 330);
  const rg = c.createRadialGradient(W * .36, 400, 20, W * .36, 400, 380); rg.addColorStop(0, `rgba(${set.glow},.20)`); rg.addColorStop(1, `rgba(${set.glow},0)`); c.fillStyle = rg; c.fillRect(0, 0, W, H);
  // inner frame: thin gradient edge
  rr(c, 10, 10, W - 20, H - 20, 34); const eg = c.createLinearGradient(0, 0, W, H); eg.addColorStop(0, G + "88"); eg.addColorStop(.5, "rgba(255,255,255,.08)"); eg.addColorStop(1, G + "55"); c.lineWidth = 2; c.strokeStyle = eg; c.stroke();
  const L = 56;
  // header: logo + app name + product
  logo(c, L, 50, 52); c.fillStyle = "#fff"; c.font = `800 30px ${FONT}`; c.fillText((window.CONFIG && CONFIG.APP_NAME) || "NovaTrade", L + 68, 84);
  c.fillStyle = "rgba(255,255,255,.55)"; c.font = `600 18px ${FONT}`; c.fillText(d.product && !/demo|simulated|virtual|paper/i.test(d.product) ? d.product + " PnL" : "PnL", L + 68, 108);
  // pair
  const label = d.label || d.sym || "-"; let pf = 52; c.font = `800 ${pf}px ${FONT}`; while (c.measureText(label).width > 440 && pf > 26){ pf -= 2; c.font = `800 ${pf}px ${FONT}`; }
  c.fillStyle = "#fff"; track(-.5); c.fillText(label, L, 188); track(0);
  // side + leverage + mode
  let x = L; const sideTxt = ({long:"Long", short:"Short", up:"Up", down:"Down"})[d.side] || "", sc = (d.side === "long" || d.side === "up") ? "#2EE6A6" : "#FF5C70";
  if (sideTxt){ c.font = `800 22px ${FONT}`; const tw = c.measureText(sideTxt).width + 30; rr(c, x, 210, tw, 42, 21); c.fillStyle = sc + "26"; c.fill(); c.strokeStyle = sc + "AA"; c.lineWidth = 1.5; c.stroke(); c.fillStyle = sc; c.fillText(sideTxt, x + 15, 239); x += tw + 14; }
  const meta = [d.lev ? d.lev + "x" : "", d.mode || ""].filter(Boolean).join("  |  ");
  if (meta){ c.font = `700 22px ${FONT}`; c.fillStyle = "rgba(255,255,255,.72)"; c.fillText(meta, x, 239); }
  // ROI hero
  c.fillStyle = "rgba(255,255,255,.62)"; c.font = `700 22px ${FONT}`; track(3); c.fillText((d.product === "Binary" || d.product === "Up / Down" || d.product === "Options" ? "Return" : "ROI").toUpperCase(), L, 322); track(0);
  const roiTxt = (Number(d.roi) >= 0 ? "+" : "") + num(d.roi, 2) + "%";
  let fs = 136; c.font = `800 ${fs}px ${FONT}`; while (c.measureText(roiTxt).width > W - 2 * L - 20 && fs > 60){ fs -= 6; c.font = `800 ${fs}px ${FONT}`; }
  const rw = c.measureText(roiTxt).width, ry = 322 + fs * .9, hg = c.createLinearGradient(0, ry - fs, 0, ry); hg.addColorStop(0, "#FFFFFF"); hg.addColorStop(.55, G); hg.addColorStop(1, G);
  track(-2); sh(G + "88", 42); c.fillStyle = hg; c.fillText(roiTxt, L - 3, ry); noSh(); track(0);
  // PnL chip
  const y0 = ry + 40, pnlTxt = (Number(d.pnl) >= 0 ? "+" : "") + num(d.pnl, 2);
  c.font = `600 22px ${FONT}`; const lw = c.measureText("PnL (USDT)").width; c.font = `800 44px ${FONT}`; const vw = c.measureText(pnlTxt).width, cwp = 26 + lw + 20 + vw + 26;
  rr(c, L, y0, cwp, 72, 36); const cg = c.createLinearGradient(L, y0, L + cwp, y0); cg.addColorStop(0, G + "30"); cg.addColorStop(1, G + "10"); c.fillStyle = cg; c.fill(); c.lineWidth = 1.5; c.strokeStyle = G + "66"; c.stroke();
  c.font = `600 22px ${FONT}`; c.fillStyle = "rgba(255,255,255,.7)"; c.fillText("PnL (USDT)", L + 26, y0 + 46);
  c.font = `800 44px ${FONT}`; c.fillStyle = G; sh(G + "55", 18); c.fillText(pnlTxt, L + 26 + lw + 20, y0 + 52); noSh();
  // entry / mark (or summary stats) in a glass panel
  const cols = d.stats || [["Entry price", px(d.entry)], ["Mark price", px(d.mark)]], cw = d.stats ? 156 : 214, py = y0 + 72 + 34, ph = 118;
  glass(L, py, cw * cols.length + 28, ph, 22);
  cols.forEach(([k, v], i) => { const cx = L + 24 + cw * i; if (i){ c.fillStyle = "rgba(255,255,255,.12)"; c.fillRect(cx - 16, py + 22, 1.5, ph - 44); }
    c.font = `600 20px ${FONT}`; c.fillStyle = "rgba(255,255,255,.62)"; c.fillText(k, cx, py + 40); let vf = 36; c.font = `800 ${vf}px ${FONT}`; while (c.measureText(String(v)).width > cw - 24 && vf > 20){ vf -= 2; c.font = `800 ${vf}px ${FONT}`; } c.fillStyle = "#fff"; c.fillText(String(v), cx, py + 88); });
  // footer: QR (real invite link) + referral code in a glass bar
  const code = inviteCode(), url = inviteUrl(), m = qrMatrix(url), cell = 3, n = m ? m.length : 0, box = m ? (n + 4) * cell : 0, fh = Math.max(box, 84) + 28, fy = H - 46 - fh;
  glass(L, fy, 400, fh, 24);
  if (m){ const qy = fy + (fh - box) / 2; rr(c, L + 14, qy, box, box, 10); c.fillStyle = "#fff"; c.fill(); c.fillStyle = "#000"; for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (m[r][k]) c.fillRect(L + 14 + (k + 2) * cell, qy + (r + 2) * cell, cell, cell); }
  const tx = L + 14 + (m ? box + 22 : 8);
  c.fillStyle = "rgba(255,255,255,.62)"; c.font = `600 20px ${FONT}`; c.fillText("Referral Code", tx, fy + fh / 2 - 8);
  c.fillStyle = "#fff"; c.font = `800 40px ${FONT}`; track(1.5); c.fillText(code || "-", tx, fy + fh / 2 + 36); track(0);
  return url;
}
function shareText(d){ if (d.summary){ const code = (store.s.profile && store.s.profile.ref) || ""; return `NovaTrade PnL (${d.mode}): ${Number(d.pnl) >= 0 ? "+" : ""}${num(d.pnl)} USDT (${Number(d.roi) >= 0 ? "+" : ""}${num(d.roi)}%) | ${d.stats.map(x => x[0] + " " + x[1]).join(" | ")}. Trade with me on NovaTrade, invite code ${code}: ${location.origin + location.pathname}#/referral?ref=${code}`; }
   const code = (store.s.profile && store.s.profile.ref) || ""; return `${d.label || d.sym} ${({long:"Long", short:"Short", up:"Up", down:"Down"})[d.side] || ""}${d.lev ? " " + d.lev + "x" : ""}: ROI ${Number(d.roi) >= 0 ? "+" : ""}${num(d.roi)}%, PnL ${Number(d.pnl) >= 0 ? "+" : ""}${num(d.pnl)} USDT. Entry ${px(d.entry)}, Mark ${px(d.mark)}. Trade with me on NovaTrade, invite code ${code}: ${location.origin + location.pathname}#/referral?ref=${code}`; }

const SVG = (p, s = 18) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const ICO = {
  save: SVG('<path d="M12 4v11"/><path d="m7.500 10.500 4.500 4.500 4.500-4.500"/><path d="M5 19.500h14"/>'),
  share: SVG('<circle cx="18" cy="5.500" r="2.500"/><circle cx="6" cy="12" r="2.500"/><circle cx="18" cy="18.500" r="2.500"/><path d="m8.200 10.800 7.600-4"/><path d="m8.200 13.200 7.600 4"/>'),
  link: SVG('<path d="M10 14a4.500 4.500 0 0 0 6.400 0l3-3a4.500 4.500 0 0 0-6.400-6.400l-1.200 1.200"/><path d="M14 10a4.500 4.500 0 0 0-6.400 0l-3 3a4.500 4.500 0 0 0 6.400 6.400l1.200-1.200"/>')
};
UI.sharePnl = function(d){
  d = d || {}; const up = isUp(d), set = SETS[up ? "up" : "down"]; let di = 0;
  const el = U.modal(`<div class="shr"><div class="shr-top"><b>Share your PnL</b><button class="icon-btn" data-close aria-label="Close">${ic("close",18)}</button></div>
    <div class="shr-cv" role="group" aria-label="Card designs, swipe to change">${set.designs.map((x, i) => `<canvas class="shr-c" data-i="${i}" aria-label="PnL share card ${i + 1}"></canvas>`).join("")}</div>
    <div class="shr-dots" role="tablist" aria-label="Card design">${set.designs.map((x, i) => `<button data-th="${i}" role="tab" aria-label="Design ${i + 1}" class="${i === 0 ? "on" : ""}"></button>`).join("")}</div>
    <div class="shr-act"><button class="shr-b" data-save>${ICO.save}<span>Save image</span></button><button class="shr-b pri" data-share>${ICO.share}<span>Share</span></button><button class="shr-b" data-copy>${ICO.link}<span>Copy link</span></button></div></div>`, el => {
    const wrap = el.querySelector(".shr-cv"), cvs = [...el.querySelectorAll(".shr-c")];
    const draw = i => loadImg(set.designs[i].src).then(img => { if (el.isConnected) drawCard(cvs[i], d, up, i, img); });
    const drawAll = () => cvs.forEach((cv, i) => { drawCard(cv, d, up, i, null); draw(i); });
    drawAll();
    (document.fonts && document.fonts.ready || Promise.resolve()).then(() => { if (el.isConnected) drawAll(); });
    const setDot = i => { di = i; el.querySelectorAll("[data-th]").forEach((x, k) => x.classList.toggle("on", k === i)); };
    let tmr = 0; wrap.addEventListener("scroll", () => { clearTimeout(tmr); tmr = setTimeout(() => { const i = Math.round(wrap.scrollLeft / Math.max(1, wrap.clientWidth)); if (i !== di) setDot(Math.max(0, Math.min(cvs.length - 1, i))); }, 60); }, {passive: true});
    el.querySelectorAll("[data-th]").forEach(b => b.onclick = () => { const i = +b.dataset.th; setDot(i); wrap.scrollTo({left: i * wrap.clientWidth, behavior: "smooth"}); });
    el.querySelector("[data-close]").onclick = () => U.closeLayer();
    el.querySelector("[data-copy]").onclick = () => U.copyText(inviteUrl(), "Invite link copied");
    const blobOf = () => new Promise(res => { const cv = cvs[di]; loadImg(set.designs[di].src).then(img => { drawCard(cv, d, up, di, img); cv.toBlob(b => res(b), "image/png"); }); });
    const dl = (blob, name) => { if (window.NativeApp && NativeApp.saveImage){ const r = new FileReader(); r.onload = () => { try { if (!NativeApp.saveImage(String(r.result).split(",")[1], name)) U.toast("Could not save image", "bad"); } catch { U.toast("Could not save image", "bad"); } }; r.readAsDataURL(blob); return; }   // APK: save to gallery
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); };
    const fname = () => `novatrade-pnl-${(d.sym || "card")}-${Date.now()}.png`;
    el.querySelector("[data-save]").onclick = async () => {
      const blob = await blobOf(); if (!blob){ toast("Could not create image", "bad"); return; }
      const name = fname(); UI._lastShare = {size: blob.size, name}; dl(blob, name); toast("Image downloaded", "ok");
    };
    el.querySelector("[data-share]").onclick = async () => {
      const blob = await blobOf(); if (!blob){ toast("Could not create image", "bad"); return; }
      const name = fname(), text = shareText(d), file = (typeof File === "function") ? new File([blob], name, {type:"image/png"}) : null; UI._lastShare = {size: blob.size, name};
      try { if (window.NativeApp && NativeApp.shareImage){ const r = new FileReader(); r.onload = () => { try { NativeApp.shareImage(String(r.result).split(",")[1], name, text); } catch { dl(blob, name); } }; r.readAsDataURL(blob); return; } } catch {}
      try { if (file && navigator.canShare && navigator.canShare({files:[file]})){ await navigator.share({files:[file], text, title: (window.CONFIG && CONFIG.APP_NAME) || "NovaTrade"}); return; } } catch (e) { if (e && e.name === "AbortError") return; }
      dl(blob, name); U.copyText(text, "Image downloaded, text copied");
    };
  });
  return el;
};
})();
