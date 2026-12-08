#!/usr/bin/env node
/* NovaTrade Cloudflare helper. Needs Node 18+ and a Cloudflare login:
     either `npx wrangler login` (opens the browser) or the env var CLOUDFLARE_API_TOKEN (+ CLOUDFLARE_ACCOUNT_ID).

   node scripts/cf.js setup [worker-name]   create/reuse the D1 database, write its id into wrangler.toml,
                                            create the tables, load backend/defaults.json, build and deploy
   node scripts/cf.js admin <email>         make an existing account admin (sign up on the site first)
   node scripts/cf.js export                save the current admin settings as backend/defaults.json
                                            (the defaults a fresh install starts with; the AI key is never exported)
   node scripts/cf.js deploy                build and deploy only
   setup also creates the Worker secret SEED_KEY (random, never printed) used to encrypt the HD wallet seed on the server. */
const {execFileSync} = require("child_process");
const fs = require("fs"), path = require("path"), zlib = require("zlib");
const ROOT = path.join(__dirname, ".."), TOML = path.join(ROOT, "wrangler.toml"), DEF = path.join(ROOT, "backend", "defaults.json");
const DB = "novatrade-db";
const CFG_KEYS = ["nt_admin", "nt_brand", "nt_banners", "nt_adm_fin", "nt_adm_rw", "nt_adm_ref", "nt_aistats", "nt_airoi", "nt_at", "nt_at_chmeta", "nt_at_chpic"];   /* nt_at_wl (the owner's own withdraw addresses) is never exported */

const wr = (args, opt = {}) => execFileSync(process.platform === "win32" ? "npx.cmd" : "npx", ["wrangler", ...args], {cwd: ROOT, encoding: "utf8", stdio: opt.inherit ? "inherit" : ["ignore", "pipe", "pipe"], maxBuffer: 64 << 20});
const json = out => JSON.parse(out.slice(out.indexOf(out.trimStart().startsWith("{") ? "{" : "[")));
const sql = q => json(wr(["d1", "execute", DB, "--remote", "--json", "--command", q]))[0].results;
const esc = s => "'" + String(s).replace(/'/g, "''") + "'";
const log = m => console.log("\n> " + m);

function setDbId(id){
  let t = fs.readFileSync(TOML, "utf8");
  t = t.replace(/database_id = "[^"]*"/, `database_id = "${id}"`);
  fs.writeFileSync(TOML, t);
}
/* v9.2 media storage: Workers KV namespace (free, 1 GB) bound as MEDIA_KV */
function mediaKv(){
  log("Checking the media storage (Workers KV)");
  const want = "novatrade-media";
  let ns = null;
  try { ns = json(wr(["kv", "namespace", "list"])).find(x => x.title === want || x.title.endsWith("-" + want)); } catch {}
  if (!ns){
    const out = wr(["kv", "namespace", "create", want]);
    const m = out.match(/id\s*=\s*"([0-9a-f]{32})"/) || out.match(/"id":\s*"([0-9a-f]{32})"/);
    if (!m) throw new Error("Could not read the new KV namespace id:\n" + out);
    ns = {id: m[1]};
  }
  let t = fs.readFileSync(TOML, "utf8");
  t = t.replace(/(binding = "MEDIA_KV"\s*\nid = ")[^"]*"/, `$1${ns.id}"`);
  fs.writeFileSync(TOML, t);
}
function setName(n){
  let t = fs.readFileSync(TOML, "utf8");
  t = t.replace(/^name = "[^"]*"/m, `name = "${n}"`);
  fs.writeFileSync(TOML, t);
}

function deploy(){
  log("Building the site");
  execFileSync(process.execPath, [path.join(ROOT, "scripts", "build.js")], {cwd: ROOT, stdio: "inherit"});
  log("Deploying to Cloudflare");
  wr(["deploy"], {inherit: true});
}

/* Background notifications (backend/pushn.js): VAPID key pair. The private key (JWK) is a Worker secret; the public key is derived from it by the Worker. */
function vapid(){
  let have = [];
  try { have = json(wr(["secret", "list"])).map(x => x.name); } catch {}
  if (have.includes("VAPID_PRIVATE")){ console.log("VAPID_PRIVATE already set."); return; }
  log("Creating the VAPID key for background notifications");
  const {privateKey} = require("crypto").generateKeyPairSync("ec", {namedCurve: "prime256v1"});
  const jwk = JSON.stringify(privateKey.export({format: "jwk"}));
  execFileSync(process.platform === "win32" ? "npx.cmd" : "npx", ["wrangler", "secret", "put", "VAPID_PRIVATE"], {cwd: ROOT, input: jwk, stdio: ["pipe", "inherit", "inherit"]});
}

function setup(name){
  if (name){ if (!/^[a-z0-9-]{1,50}$/.test(name)) throw new Error("Worker name: lowercase letters, numbers and - only"); setName(name); }
  log("Checking the D1 database");
  const list = json(wr(["d1", "list", "--json"]));
  let db = list.find(d => d.name === DB);
  if (!db){
    log("Creating D1 database " + DB);
    const out = wr(["d1", "create", DB]);
    const m = out.match(/database_id\s*=\s*"([0-9a-f-]{36})"/) || out.match(/"database_id":\s*"([0-9a-f-]{36})"/);
    if (!m) throw new Error("Could not read the new database id:\n" + out);
    db = {uuid: m[1]};
  }
  setDbId(db.uuid);
  try { mediaKv(); } catch (e){
    console.log("Could not set up media storage (" + String(e.message).split("\n")[0] + "). Admin -> Media will say it is not set up.");
    /* drop the MEDIA_KV block so the deploy does not point at another account's namespace */
    const t = fs.readFileSync(TOML, "utf8").replace(/\n(#[^\n]*\n)?\[\[kv_namespaces\]\]\s*\nbinding = "MEDIA_KV"\s*\nid = "[^"]*"\s*\n?/, "\n");
    fs.writeFileSync(TOML, t);
  }
  log("Creating tables");
  for (const f of fs.readdirSync(path.join(ROOT, "backend")).filter(x => /^schema.*\.sql$/.test(x)).sort()) wr(["d1", "execute", DB, "--remote", "--file", "backend/" + f], {inherit: true});
  if (fs.existsSync(DEF)){
    log("Loading default admin settings (backend/defaults.json)");
    const d = JSON.parse(fs.readFileSync(DEF, "utf8")), t = Date.now(), q = [];
    for (const [k, v] of Object.entries(d.cfg || {})) if (CFG_KEYS.includes(k)) q.push(`INSERT OR IGNORE INTO gcfg (k, v, t) VALUES (${esc(k)}, ${esc(JSON.stringify(v))}, ${t})`);
    if (d.ai) q.push(`INSERT OR IGNORE INTO secrets (k, v, t) VALUES ('ai', ${esc(JSON.stringify(Object.assign({}, d.ai, {key: ""})))}, ${t})`);
    if (d.hdw) q.push(`INSERT OR IGNORE INTO secrets (k, v, t) VALUES ('hdw', ${esc(JSON.stringify(hdwDefaults(d.hdw)))}, ${t})`);
    if (q.length) wr(["d1", "execute", DB, "--remote", "--command", q.join("; ")], {inherit: true});
  }
  deploy();
  seedKey();
  try { vapid(); } catch (e){ console.log("Could not set VAPID_PRIVATE (" + String(e.message).split("\n")[0] + "). Run later:  node scripts/cf.js vapid"); }
  console.log("\nDone. Open your site, sign up, then run:  node scripts/cf.js admin <your-email>");
}

/* HD wallet: the Worker secret SEED_KEY encrypts the seed stored on the server. Created once with a random value (never printed).
   Keep it: if it changes, the admin must enter the seed phrase again in Admin -> HD Wallet. */
function seedKey(){
  let names = [];
  try { names = json(wr(["secret", "list", "--format", "json"])).map(x => x.name); } catch { try { names = json(wr(["secret", "list"])).map(x => x.name); } catch {} }
  if (names.includes("SEED_KEY")){ log("SEED_KEY secret is already set (kept)"); return; }
  log("Creating the SEED_KEY secret (random, not shown)");
  const key = require("crypto").randomBytes(32).toString("hex");
  execFileSync(process.platform === "win32" ? "npx.cmd" : "npx", ["wrangler", "secret", "put", "SEED_KEY"], {cwd: ROOT, input: key + "\n", stdio: ["pipe", "ignore", "inherit"]});
}
/* wallet-specific fields (xpub, hot wallets, destinations, own RPC URLs that may hold API keys) are never exported */
const hdwDefaults = c => { const o = {}; for (const k of ["nets", "coins", "custom", "auto", "tronFeeLimit"]) if (c[k] !== undefined) o[k] = c[k]; return o; };

function admin(email){
  if (!/^[^\s@']+@[^\s@']+\.[^\s@']+$/.test(email || "")) throw new Error("Usage: node scripts/cf.js admin <email>");
  const r = sql(`UPDATE users SET role='admin', updated=${Date.now()} WHERE email=${esc(email.toLowerCase())} RETURNING name`);
  console.log(r.length ? `${r[0].name} (${email}) is now admin. Log out and log in again.` : "No account with that email. Sign up on the site first.");
}

function unz(v){
  if (v == null) return null;
  if (!String(v).startsWith("z:")) return String(v);
  return zlib.gunzipSync(Buffer.from(String(v).slice(2), "base64")).toString("utf8");
}
function exportDefaults(){
  const out = {note: "Default admin settings for a fresh install (node scripts/cf.js setup loads them). Exported " + new Date().toISOString().slice(0, 10), cfg: {}};
  for (const r of sql("SELECT k, v FROM gcfg")) if (CFG_KEYS.includes(r.k)) { try { out.cfg[r.k] = JSON.parse(unz(r.v)); } catch {} }
  const ai = sql("SELECT v FROM secrets WHERE k = 'ai'")[0];
  if (ai){ try { const c = JSON.parse(ai.v); delete c.key; out.ai = c; } catch {} }
  const hd = sql("SELECT v FROM secrets WHERE k = 'hdw'")[0];
  if (hd){ try { out.hdw = hdwDefaults(JSON.parse(hd.v)); } catch {} }
  fs.writeFileSync(DEF, JSON.stringify(out, null, 2) + "\n");
  console.log("Saved " + path.relative(ROOT, DEF) + " (" + Object.keys(out.cfg).length + " settings" + (out.ai ? " + AI settings" : "") + ")");
}

const [cmd, arg] = process.argv.slice(2);
try {
  if (cmd === "setup") setup(arg);
  else if (cmd === "admin") admin(arg);
  else if (cmd === "export") exportDefaults();
  else if (cmd === "deploy") deploy();
  else if (cmd === "vapid") vapid();
  else if (cmd === "seedkey") seedKey();
  else console.log("Usage: node scripts/cf.js setup [worker-name] | admin <email> | export | deploy | vapid | seedkey");
} catch (e) { console.error("\nError: " + (e.stderr || e.message || e)); process.exit(1); }
