/* ===== v9.2 admin part 11 (admin-only bundle): Media manager
   Admin > Media: one withdraw video and API Trade images per language, stored in R2 (/media/<key>) and described in the public setting nt_media:
     {wd:{<lang>:{url,w,h,dur}}, atConn:{<lang>:{url,w,h}}, atImgs:{<lang>:[{url,w,h,cap}]}}
   Upload = admin/media/start -> POST admin/media/part (10 MB parts) -> admin/media/done; replacing or removing deletes the old file (admin/media/del)
   unless another language still uses it. Videos 1-10 minutes (read in the browser first); images are shrunk to 1600 px before upload. */
(function(){
const reg = fn => { if (typeof window.onAdmin === "function") window.onAdmin(fn); else if (window.Admin2) fn(window.Admin2); };
reg(X => {
if (!X || !window.U || !(window.Cloud && Cloud.on)) return;
const {V, I, P, esc, card, secH} = X;
const {toast} = U;
const KEY = "nt_media", PART = 10 * 1024 * 1024, VMAX = 500 * 1024 * 1024, IMAX = 30 * 1024 * 1024;
P.play = P.play || '<path d="M8 5v14l11-7z"/>';
P.upload = P.upload || '<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>';
P.trash = P.trash || '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>';
P.copy = P.copy || '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>';
X.addSec({k: "media", t: "Media", i: "image", d: "Withdraw video, API Trade images"});

const LANGS = () => { const l = (window.I18N && I18N.LANGS) || []; const a = l.map(x => ({c: x[0], f: x[1], n: x[3] || x[2] || x[0]})); const i = a.findIndex(x => x.c === "en"); if (i > 0) a.unshift(a.splice(i, 1)[0]); return a.length ? a : [{c: "en", f: "us", n: "English"}]; };
const CAP = 200;
const read = () => { try { const v = JSON.parse(localStorage.getItem(KEY)); if (v && typeof v === "object") return v; } catch {} return {}; };
const write = v => { v.t = Date.now(); try { localStorage.setItem(KEY, JSON.stringify(v)); return true; } catch { return false; } };
const imgs = (M, l) => Array.isArray((M.atImgs || {})[l]) ? M.atImgs[l].filter(Boolean) : [];
const has = (M, l) => !!((M.wd || {})[l] || (M.atConn || {})[l] || imgs(M, l).length);
const keyOf = u => String(u || "").startsWith("/media/") ? String(u).slice(7) : "";
const urlsOf = M => { const o = []; for (const k of ["wd", "atConn"]) Object.values(M[k] || {}).forEach(x => x && x.url && o.push(x.url)); Object.values(M.atImgs || {}).forEach(a => (a || []).forEach(x => x && x.url && o.push(x.url))); return o; };
const fsz = n => n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB";
const fdur = s => { s = Math.round(s || 0); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };

const css = document.getElementById("a11-css") || Object.assign(document.createElement("style"), {id: "a11-css"});
css.textContent = `.a11-strip{display:flex;gap:8px;overflow-x:auto;padding:2px 0 10px;margin:0 -2px;scrollbar-width:none}.a11-strip::-webkit-scrollbar{display:none}
.a11-lg{flex:none;display:inline-flex;align-items:center;gap:7px;height:38px;padding:0 12px;border-radius:19px;border:1px solid var(--line);background:var(--input);color:var(--text);font:inherit;font-size:13px;font-weight:600;cursor:pointer;position:relative}
.a11-lg.on{background:var(--a2-soft);border-color:var(--a2);color:var(--a2)}
.a11-lg img{width:20px;height:15px;border-radius:2px;object-fit:cover;flex:none}
.a11-lg i{width:7px;height:7px;border-radius:50%;background:var(--up);flex:none}
.a11-pv{position:relative;border-radius:16px;overflow:hidden;background:#0b0f17;border:1px solid var(--line);margin:6px 0 10px;display:grid;place-items:center;max-height:60vh}
.a11-pv video,.a11-pv img{display:block;width:100%;height:100%;max-height:60vh;object-fit:contain;background:#0b0f17}
.a11-em{display:grid;place-items:center;gap:6px;padding:26px 12px;margin:6px 0 10px;border:1.5px dashed var(--line);border-radius:16px;color:var(--muted);font-size:12.5px;text-align:center}
.a11-m{font-size:12px;color:var(--muted);margin:0 0 8px;overflow-wrap:anywhere}
.a11-bar{height:8px;border-radius:4px;background:var(--input);overflow:hidden;margin:4px 0 4px}.a11-bar>i{display:block;height:100%;width:0;background:var(--a2);transition:width .2s}
.a11-pt{font-size:12px;color:var(--text-2);margin:0 0 8px;font-variant-numeric:tabular-nums}
.a11-row{display:flex;gap:8px;flex-wrap:wrap}.a11-row .a2-b{flex:1 1 120px;width:auto}
.a11-it{padding:10px 0;border-top:1px solid var(--line)}.a11-it:first-of-type{border-top:0}
.a11-it h3{margin:0 0 4px;font-size:13px}
.a11-cn{float:right;font-size:11px;color:var(--muted);font-variant-numeric:tabular-nums}
.a11-u{font-size:12px;color:var(--text-2);margin:0 0 8px}.a11-u .a11-bar{height:5px;margin:4px 0 0}.a11-in{position:absolute;width:1px;height:1px;opacity:0;pointer-events:none}`;
if (!css.parentNode) document.head.appendChild(css);

/* ---------- reading a file in the browser ---------- */
const vidMeta = file => new Promise((res, rej) => {
  const u = URL.createObjectURL(file), v = document.createElement("video"); v.preload = "metadata"; v.muted = true;
  const done = (f, a) => { URL.revokeObjectURL(u); f(a); };
  v.onloadedmetadata = () => done(res, {w: v.videoWidth, h: v.videoHeight, dur: v.duration});
  v.onerror = () => done(rej, new Error("This video can't be read. Use MP4 (H.264), WebM or MOV."));
  v.src = u;
});
const shrink = file => new Promise((res, rej) => {
  const u = URL.createObjectURL(file), im = new Image();
  im.onload = () => {
    URL.revokeObjectURL(u);
    const sc = Math.min(1, 1600 / im.naturalWidth), w = Math.max(1, Math.round(im.naturalWidth * sc)), h = Math.max(1, Math.round(im.naturalHeight * sc));
    const c = document.createElement("canvas"); c.width = w; c.height = h; c.getContext("2d").drawImage(im, 0, 0, w, h);
    c.toBlob(b => {
      if (b && b.type === "image/webp") return res({blob: b, w, h, type: "image/webp"});
      c.toBlob(j => j ? res({blob: j, w, h, type: "image/jpeg"}) : rej(new Error("Could not process this image")), "image/jpeg", .85);
    }, "image/webp", .85);
  };
  im.onerror = () => { URL.revokeObjectURL(u); rej(new Error("This image can't be read. Use PNG, JPG or WebP.")); };
  im.src = u;
});

/* ---------- upload (start -> parts -> done) ---------- */
function sendPart(key, up, n, blob, onBytes){
  return new Promise((res, rej) => {
    const x = new XMLHttpRequest();
    x.open("POST", "/api/admin/media/part?key=" + encodeURIComponent(key) + "&up=" + encodeURIComponent(up) + "&n=" + n);
    x.withCredentials = true; x.setRequestHeader("content-type", "application/octet-stream");
    try { const t = window.Cloud && Cloud.token && Cloud.token(); if (t) x.setRequestHeader("authorization", "Bearer " + t); } catch {}
    x.upload.onprogress = e => { if (e.lengthComputable) onBytes(e.loaded); };
    x.onerror = () => rej(new Error("Network error"));
    x.onload = () => { let j = {}; try { j = JSON.parse(x.responseText); } catch {} x.status >= 200 && x.status < 300 && j.etag ? res(j.etag) : rej(new Error(j.error || "Upload failed (" + x.status + ")")); };
    x.send(blob);
  });
}
async function upload(blob, name, type, onProg){
  let st; try { st = await Cloud.call("admin/media/start", {name, type, size: blob.size}); } catch (e) { throw new Error(e.message || "Could not start the upload"); }
  const parts = [], N = Math.max(1, Math.ceil(blob.size / PART));
  let sent = 0;
  for (let n = 1; n <= N; n++){
    const sl = blob.slice((n - 1) * PART, Math.min(blob.size, n * PART)); let etag = "", err = null;
    for (let t = 0; t < 3 && !etag; t++){
      try { etag = await sendPart(st.key, st.up, n, sl, b => onProg(sent + b, blob.size)); } catch (e) { err = e; await new Promise(r => setTimeout(r, 600 * (t + 1))); }
    }
    if (!etag) throw err || new Error("Upload failed");
    sent += sl.size; onProg(sent, blob.size); parts.push({n, etag});
  }
  const d = await Cloud.call("admin/media/done", {key: st.key, up: st.up, parts});
  return d.url;
}
const delFile = async (M, url) => { const k = keyOf(url); if (k && !urlsOf(M).includes(url)) { try { await Cloud.call("admin/media/del", {key: k}); } catch {} } };

/* ---------- page ---------- */
let LG = "en";
V.media = () => {
  const html = card(secH(I("image", 18), "Media"), `<div class="a11-strip" id="a11s" role="tablist"></div><div id="a11u" class="a11-u" hidden></div><p class="a2-hint" style="margin:0">Languages with nothing set show the English one, or nothing.</p>`) + `<div id="a11c"></div>`;
  return {title: "Media", noMode: true, layout: "c2", html, mount(r){
    const q = s => r.querySelector(s), busy = {};
    const pick = (accept, cb) => { const i = document.createElement("input"); i.type = "file"; i.accept = accept; i.className = "a11-in"; document.body.appendChild(i); i.onchange = () => { const f = i.files[0]; i.remove(); if (f) cb(f); }; i.click(); setTimeout(() => { if (!i.files.length) i.remove(); }, 120000); };
    const strip = () => {
      const M = read();
      q("#a11s").innerHTML = LANGS().map(l => `<button type="button" role="tab" aria-selected="${l.c === LG}" class="a11-lg ${l.c === LG ? "on" : ""}" data-l="${esc(l.c)}"><img src="assets/flags/l/${esc(l.f)}.svg" alt="" data-oe="rm">${esc(l.n)}${has(M, l.c) ? "<i title=\"Something is set\"></i>" : ""}</button>`).join("");
      q("#a11s").querySelectorAll("[data-l]").forEach(b => b.onclick = () => { LG = b.dataset.l; strip(); cards(); });
    };
    const usage = () => Cloud.call("admin/media/usage", {}).then(j => {
      const u = q("#a11u"); if (!u || !j) return; const used = +j.used || 0, cap = +j.cap || 0;
      u.hidden = false; u.innerHTML = `Storage: ${fsz(used)}${cap ? " of " + fsz(cap) + " used" : " used"}${cap ? `<div class="a11-bar"><i style="width:${Math.min(100, Math.round(used / cap * 100))}%"></i></div>` : ""}`;
    }).catch(() => {});
    const setBusy = (k, on) => { busy[k] = on; };
    const prog = (k, p, t) => { const b = q(`[data-bar="${k}"]`); if (!b) return; b.hidden = false; b.firstElementChild.style.width = Math.round(p / t * 100) + "%"; const l = q(`[data-pt="${k}"]`); if (l){ l.hidden = false; l.textContent = "Uploading " + fsz(p) + " of " + fsz(t) + " (" + Math.round(p / t * 100) + "%)"; } };
    const lgName = c => (LANGS().find(x => x.c === c) || {}).n || c;

    /* upload one file for a slot (card kind + index) */
    async function doUpload(kind, idx, file){
      const k = kind + idx; if (busy[k]) return;
      const isV = kind === "wd";
      try {
        if (isV){
          if (!/^video\/(mp4|webm|quicktime)$/.test(file.type)) throw new Error("Use an MP4, WebM or MOV video");
          if (file.size > VMAX) throw new Error("Video is too big (max 500 MB)");
        } else if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error("Use a PNG, JPG or WebP image");
        else if (file.size > IMAX) throw new Error("Image is too big");
        setBusy(k, true); cards();
        let blob = file, type = file.type, w, h, dur;
        if (isV){ const m = await vidMeta(file); w = m.w; h = m.h; dur = Math.round(m.dur); if (!(m.dur >= 60 && m.dur <= 600)) throw new Error("Video must be 1 to 10 minutes"); if (!w || !h) throw new Error("This video can't be read"); }
        else { const s = await shrink(file); blob = s.blob; type = s.type; w = s.w; h = s.h; }
        prog(k, 0, blob.size);
        const url = await upload(blob, file.name || (isV ? "video" : "image"), type, (p, t) => prog(k, p, t));
        const M = read(), l = LG; let old = "";
        if (kind === "wd"){ M.wd = M.wd || {}; old = (M.wd[l] || {}).url; M.wd[l] = {url, w, h, dur}; }
        else if (kind === "atConn"){ M.atConn = M.atConn || {}; old = (M.atConn[l] || {}).url; M.atConn[l] = {url, w, h}; }
        else { M.atImgs = M.atImgs || {}; const a = imgs(M, l).slice(); old = (a[idx] || {}).url; a[idx] = {url, w, h, cap: (a[idx] || {}).cap || ""}; M.atImgs[l] = a.filter(Boolean); }
        if (!write(M)) throw new Error("Could not save. Try again.");
        if (old && old !== url) await delFile(M, old);
        toast(old ? "File replaced" : "File uploaded", "ok");
      } catch (e) { toast(e.message || "Upload failed", "err"); }
      setBusy(k, false); strip(); cards(); usage();
    }
    async function remove(kind, idx){
      const M0 = read(), l = LG; const it = kind === "atImgs" ? imgs(M0, l)[idx] : (M0[kind] || {})[l]; if (!it) return;
      if (!(await U.confirmBox("Remove this file?", "Users with this language will no longer see it (they fall back to English, if set).", "Remove", true))) return;
      const M = read();
      if (kind === "atImgs"){ const a = imgs(M, l).slice(); a.splice(idx, 1); M.atImgs[l] = a; if (!a.length) delete M.atImgs[l]; }
      else { delete M[kind][l]; }
      if (!write(M)) return toast("Could not save", "err");
      await delFile(M, it.url); toast("Removed", "ok"); strip(); cards(); usage();
    }
    async function copyAll(kind){
      const M = read(), l = LG; let src = kind === "atImgs" ? imgs(M, l) : (M[kind] || {})[l]; if (!src || (Array.isArray(src) && !src.length)) return toast("Nothing to copy yet", "err");
      let n = 0;
      LANGS().forEach(x => {
        if (x.c === l) return;
        if (kind === "atImgs"){ if (!imgs(M, x.c).length){ M.atImgs[x.c] = JSON.parse(JSON.stringify(src)); n++; } }
        else { M[kind] = M[kind] || {}; if (!M[kind][x.c]){ M[kind][x.c] = Object.assign({}, src); n++; } }
      });
      if (!n) return toast("Every language already has one", "ok");
      if (!write(M)) return toast("Could not save", "err");
      toast("Copied to " + n + " language" + (n > 1 ? "s" : ""), "ok"); strip();
    }

    const bars = k => `<div class="a11-bar" data-bar="${k}" hidden><i></i></div><p class="a11-pt" data-pt="${k}" hidden></p>`;
    const acts = (kind, idx, it, note) => `<div class="a11-row"><button class="a2-b pri" data-up="${kind}:${idx}" ${busy[kind + idx] ? "disabled" : ""}>${I("upload", 16)} ${busy[kind + idx] ? "Uploading…" : it ? "Replace" : "Upload"}</button>${it && !busy[kind + idx] ? `<button class="a2-b dng" data-rm="${kind}:${idx}">${I("trash", 16)} Remove</button>` : ""}</div>${note || ""}`;
    const vid = it => `<div class="a11-pv" style="aspect-ratio:${it.w || 16}/${it.h || 9}"><video src="${esc(it.url)}" controls playsinline preload="metadata" controlsList="nodownload"></video></div><p class="a11-m">${it.w}×${it.h} · ${fdur(it.dur)}</p>`;
    const pic = it => `<div class="a11-pv" style="aspect-ratio:${it.w || 4}/${it.h || 3}"><img src="${esc(it.url)}" alt="" loading="lazy" decoding="async" data-oe="rm"></div><p class="a11-m">${it.w}×${it.h}</p>`;
    const empty = t => `<div class="a11-em">${I("image", 26)}<span>${t}</span></div>`;
    const cpy = (kind, show) => show ? `<button class="a2-b" data-cp="${kind}" style="margin-top:8px">${I("copy", 16)} Copy to all languages</button>` : "";

    function cards(){
      const M = read(), l = LG, w = (M.wd || {})[l], c = (M.atConn || {})[l], a = imgs(M, l), keep = {};
      /* keep unsaved captions while the cards repaint */
      q("#a11c").querySelectorAll("[data-cap]").forEach(t => keep[t.dataset.cap] = t.value);
      const slot = i => { const it = a[i]; return `<div class="a11-it"><h3>Image ${i + 1}</h3>${it ? pic(it) : empty("No image " + (i + 1))}
        ${it ? `<label class="a2-f"><span>Caption <i class="a11-cn" data-cc="${i}">0/${CAP}</i></span><textarea rows="2" maxlength="${CAP}" data-cap="${i}" placeholder="Shown under the image">${esc(keep[i] != null ? keep[i] : it.cap || "")}</textarea></label>` : ""}${bars("atImgs" + i)}${acts("atImgs", i, it)}</div>`; };
      q("#a11c").innerHTML =
        card(secH(I("play", 18), "Withdraw video"), `<p class="a2-hint" style="margin:0 0 4px">Shown under the Withdraw screen (Real and Demo) in ${esc(lgName(l))}. MP4, WebM or MOV, 1 to 10 minutes, max 500 MB.</p>${w ? vid(w) : empty("No video for " + esc(lgName(l)))}${bars("wd0")}${acts("wd", 0, w)}${cpy("wd", w)}`)
        + card(secH(I("image", 18), "API Trade: connect image"), `<p class="a2-hint" style="margin:0 0 4px">Shown at the bottom of API Trade &rsaquo; Exchange.</p>${c ? pic(c) : empty("No image for " + esc(lgName(l)))}${bars("atConn0")}${acts("atConn", 0, c)}${cpy("atConn", c)}`)
        + card(secH(I("image", 18), "API Trade: images (max 2)"), `<p class="a2-hint" style="margin:0 0 4px">Shown at the top of API Trade &rsaquo; Exchange, each with its caption.</p>${slot(0)}${slot(1)}${a.length ? `<button class="a2-b pri" data-sc style="margin-top:8px">Save captions</button>` : ""}${cpy("atImgs", a.length)}`);
      const cn = t => { const e = q(`[data-cc="${t.dataset.cap}"]`); if (e) e.textContent = t.value.length + "/" + CAP; };
      q("#a11c").querySelectorAll("[data-cap]").forEach(t => { cn(t); t.oninput = () => cn(t); });
      q("#a11c").querySelectorAll("[data-up]").forEach(b => b.onclick = () => { const [k, i] = b.dataset.up.split(":"); pick(k === "wd" ? "video/mp4,video/webm,video/quicktime" : "image/png,image/jpeg,image/webp", f => doUpload(k, +i, f)); });
      q("#a11c").querySelectorAll("[data-rm]").forEach(b => b.onclick = () => { const [k, i] = b.dataset.rm.split(":"); remove(k, +i); });
      q("#a11c").querySelectorAll("[data-cp]").forEach(b => b.onclick = () => copyAll(b.dataset.cp));
      const sc = q("[data-sc]"); if (sc) sc.onclick = () => {
        const M2 = read(), arr = imgs(M2, LG).slice();
        q("#a11c").querySelectorAll("[data-cap]").forEach(t => { const i = +t.dataset.cap; if (arr[i]) arr[i] = Object.assign({}, arr[i], {cap: t.value.trim().slice(0, CAP)}); });
        M2.atImgs[LG] = arr; const ok = write(M2); toast(ok ? "Captions saved" : "Could not save", ok ? "ok" : "err");
      };
    }
    strip(); cards(); usage();
  }};
};
});
})();
