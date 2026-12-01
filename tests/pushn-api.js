/* API test for backend/pushn.js against a local `wrangler dev`.  Usage: node tests/pushn-api.js [port=8794]
   (needs the local D1 with backend/schema*.sql applied and VAPID_PRIVATE in .dev.vars) */
const {execFileSync} = require("child_process"), nc = require("crypto");
const port = process.argv[2] || 8794, B = `http://localhost:${port}/api/`;
let ok = 0, bad = 0;
const t = (n, c, x) => { if (c){ ok++; console.log("PASS " + n); } else { bad++; console.log("FAIL " + n, x === undefined ? "" : JSON.stringify(x)); } };
const api = async (p, b = {}, tok) => { const r = await fetch(B + p, {method: "POST", headers: {"content-type": "application/json", ...(tok ? {authorization: "Bearer " + tok} : {})}, body: JSON.stringify(b)}); return {s: r.status, ...(await r.json().catch(() => ({})))}; };
const sql = q => execFileSync("npx", ["wrangler", "d1", "execute", "novatrade-db", "--local", "--command", q], {encoding: "utf8", stdio: ["ignore", "pipe", "pipe"]});
const rnd = nc.randomBytes(3).toString("hex");
const fakeSub = () => { const e = nc.createECDH("prime256v1"); e.generateKeys(); return {endpoint: "https://fcm.googleapis.com/fcm/send/" + nc.randomBytes(8).toString("hex"), keys: {p256dh: e.getPublicKey().toString("base64url"), auth: nc.randomBytes(16).toString("base64url")}}; };

(async () => {
  sql("DELETE FROM attempts");
  const u = await api("auth/register", {name: "U" + rnd, email: `u${rnd}@t.co`, pass: "Passw0rd!x"});
  const a = await api("auth/register", {name: "A" + rnd, email: `a${rnd}@t.co`, pass: "Passw0rd!x"});
  sql(`UPDATE users SET role='admin', updated=${Date.now()} WHERE email='a${rnd}@t.co'`);
  const al = await api("auth/login", {email: `a${rnd}@t.co`, pass: "Passw0rd!x"});
  const ut = u.token, at = al.token;

  const k = await api("pushn/key", {}, ut);
  t("pushn/key returns a 65-byte VAPID public key", k.key && Buffer.from(k.key, "base64url").length === 65 && Buffer.from(k.key, "base64url")[0] === 4, k);
  t("pushn/key needs a login", (await api("pushn/key", {})).s === 401);

  const bad1 = await api("pushn/register", {kind: "web", sub: {endpoint: "https://evil.example.com/x", keys: fakeSub().keys}}, ut);
  t("register rejects a non-push-service endpoint", bad1.s === 400, bad1);
  const uw = await api("pushn/register", {kind: "web", sub: fakeSub(), name: "Chrome"}, ut);
  t("user web device registered (token returned)", /^[0-9a-f]{64}$/.test(uw.dev || ""), uw);
  const uw2 = await api("pushn/register", {kind: "web", dev: uw.dev, sub: fakeSub(), name: "Chrome"}, ut);
  t("re-register with the same token keeps the token", uw2.dev === uw.dev || uw2.dev === "", uw2);
  const ua = await api("pushn/register", {kind: "apk", name: "Android app"}, ut);
  const aa = await api("pushn/register", {kind: "apk", name: "Admin phone"}, at);
  const aw = await api("pushn/register", {kind: "web", sub: fakeSub(), name: "Admin Chrome"}, at);
  t("apk devices registered", /^[0-9a-f]{64}$/.test(ua.dev) && /^[0-9a-f]{64}$/.test(aa.dev));

  const dv = await api("pushn/devices", {}, at);
  t("admin sees only admin devices (2)", dv.devices && dv.devices.filter(d => d.user === "A" + rnd).length === 2 && dv.devices.every(d => d.admin) && dv.devices.some(d => d.kind === "apk"), dv);
  t("non-admin cannot list or remove devices", (await api("pushn/devices", {}, ut)).s === 403 && (await api("pushn/remove", {h: "0".repeat(64)}, ut)).s === 403);

  /* admin test alert -> admin apk device gets an inbox row, user apk does not */
  await api("pushn/test", {}, at);
  const i1 = await api("pushn/inbox", {dev: aa.dev});
  t("admin apk inbox has the test alert with a deep link", i1.items && i1.items.length === 1 && i1.items[0].link === "#/home" && /test/i.test(i1.items[0].title), i1);
  const iu = await api("pushn/inbox", {dev: ua.dev});
  t("user apk inbox is empty (admin alert not leaked)", iu.items && iu.items.length === 0, iu);
  const i2 = await api("pushn/inbox", {dev: aa.dev, ack: i1.items[0].id});
  t("ack deletes delivered rows", i2.items.length === 0, i2);
  t("inbox: wrong or malformed token refused", (await api("pushn/inbox", {dev: "f".repeat(64)})).s === 404 && (await api("pushn/inbox", {dev: "x"})).s === 400);

  /* user alert via the module (test route for a normal user) -> only that user's devices */
  await api("pushn/test", {}, ut);
  const i3 = await api("pushn/inbox", {dev: ua.dev});
  t("user test alert lands in the user's apk inbox", i3.items.length === 1, i3);
  const i4 = await api("pushn/inbox", {dev: aa.dev});
  t("...and not in the admin's", i4.items.length === 0, i4);

  /* logout: admin device stays and keeps getting admin alerts, user device is removed */
  const lo1 = await api("pushn/logout", {dev: aa.dev}, at);
  t("admin device kept after logout", lo1.kept === true);
  await api("auth/logout", {}, at);
  await api("pushn/test", {}, (await api("auth/login", {email: `a${rnd}@t.co`, pass: "Passw0rd!x"})).token);
  const i5 = await api("pushn/inbox", {dev: aa.dev});
  t("logged-out admin device still receives admin alerts", i5.items && i5.items.length >= 1, i5);
  await api("pushn/logout", {dev: ua.dev}, ut);
  t("user device is deleted on logout", (await api("pushn/inbox", {dev: ua.dev})).s === 404);

  /* admin removes a device */
  const dv2 = await api("pushn/devices", {}, (await api("auth/login", {email: `a${rnd}@t.co`, pass: "Passw0rd!x"})).token);
  t("dead web endpoint (push service answered 404/410 to the fake subscription) was pruned", !dv2.devices.some(d => d.kind === "web"), dv2);
  const web = dv2.devices.find(d => d.kind === "apk");
  const at2 = (await api("auth/login", {email: `a${rnd}@t.co`, pass: "Passw0rd!x"})).token;
  await api("pushn/remove", {h: web.h}, at2);
  t("admin can remove a device", !(await api("pushn/devices", {}, at2)).devices.some(d => d.h === web.h));

  /* rate limit on register (30 / hour / user) */
  let lim = 0; for (let i = 0; i < 35; i++){ const r = await api("pushn/register", {kind: "apk", dev: ua.dev || ""}, ut); if (r.s === 429) lim++; if (r.s === 401) break; }
  const ut2 = (await api("auth/login", {email: `u${rnd}@t.co`, pass: "Passw0rd!x"})).token;
  for (let i = 0; i < 35; i++){ const r = await api("pushn/register", {kind: "apk"}, ut2); if (r.s === 429){ lim++; break; } }
  t("register is rate limited (429)", lim > 0);

  /* cron cleanup runs without error */
  const c = await fetch(`http://localhost:${port}/__scheduled?cron=*+*+*+*+*`); t("scheduled cron endpoint ok", c.status === 200);
  console.log(`\n${ok} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
