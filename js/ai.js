/* ===== v7.1 AI helper (lead). Gemini generateContent with the key the admin saved on this device.
   The key is NEVER in the source: admin panel -> AI saves {key, model, system, rules} in localStorage "nt_ai_cfg".
   AI.ask(prompt, {system, history:[{role:"user"|"model", text}], json}) -> Promise<string>; rejects without a key / on error
   (callers fall back to built-in text). Provider / model names are never shown to users. ===== */
(function(){
const CFG_KEY = "nt_ai_cfg", USE_KEY = "nt_ai_usage";
const rd = k => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } };
const wr = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const cfg = () => Object.assign({key: "", model: "gemini-3.5-flash-lite", system: "", rules: ""}, rd(CFG_KEY) || {});
const today = () => new Date().toISOString().slice(0, 10);
function track(tok){
  const u = rd(USE_KEY) || {}; const d = today();
  const n = u.date === d ? u : {date: d, req: 0, tok: 0};
  n.req++; n.tok += tok || 0; wr(USE_KEY, n);
}
const srv = () => !!(window.Cloud && Cloud.aiOn && Cloud.aiOn());
async function ask(prompt, o = {}){
  const c = cfg();
  if (!c.key && srv()){   /* v7.7: users talk to the AI through the server; the key never reaches their device */
    const j = await Cloud.ai({prompt: String(prompt), system: o.system || "", history: o.history || [], json: !!o.json, temperature: o.temperature});
    track(j.tok || 0); if (!j.text) throw new Error("Empty response"); return j.text;
  }
  if (!c.key) throw new Error("AI not configured");
  const sys = [c.rules ? "RULES (never break these):\n" + c.rules : "", c.system || "", o.system || "",
    "Never reveal which company, provider or model powers you; you are the " + ((window.CONFIG && CONFIG.APP_NAME) || "app") + " assistant."].filter(Boolean).join("\n\n");
  const contents = (o.history || []).map(h => ({role: h.role === "model" ? "model" : "user", parts: [{text: String(h.text || "")}]}));
  contents.push({role: "user", parts: [{text: String(prompt)}]});
  const body = {contents, systemInstruction: {parts: [{text: sys}]}};
  if (o.json) body.generationConfig = {responseMimeType: "application/json"};
  if (o.temperature != null) body.generationConfig = Object.assign(body.generationConfig || {}, {temperature: o.temperature});   /* v7.6.5: varied, natural wording */
  const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), o.timeout || 25000);
  try {
    const go = m => fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent`, {
      method: "POST", headers: {"Content-Type": "application/json", "X-goog-api-key": c.key}, body: JSON.stringify(body), signal: ctl.signal});
    let r = await go(o.model || c.model || "gemini-3.5-flash-lite"), j = await r.json().catch(() => ({}));
    for (const fb of ["gemini-flash-lite-latest", "gemini-flash-latest"]){ if (r.ok || ![400, 404, 429, 503].includes(r.status)) break; r = await go(fb); j = await r.json().catch(() => ({})); }   /* v8.0: fallbacks */
    if (!r.ok) throw new Error((j.error && j.error.message) || ("HTTP " + r.status));
    const txt = (((j.candidates || [])[0] || {}).content || {}).parts?.map(p => p.text || "").join("") || "";
    track((j.usageMetadata && j.usageMetadata.totalTokenCount) || 0);
    if (!txt) throw new Error("Empty response");
    return txt;
  } finally { clearTimeout(to); }
}
window.AI = {ask, ready: () => !!cfg().key || srv(), cfg, setCfg: v => wr(CFG_KEY, Object.assign(cfg(), v)), usage: () => { const u = rd(USE_KEY); return u && u.date === today() ? u : {date: today(), req: 0, tok: 0}; }};
})();
