/* HD wallet crypto helpers (pure, no I/O): seed -> keys, EVM + TRON addresses, AES-GCM sealing with the SEED_KEY Worker secret,
   EVM transaction signing (EIP-1559 type 2 and legacy EIP-155) and TRON transaction building/signing (protobuf, sha256 txID).
   Tested against ethers v6 and TronWeb vectors in tests/hdw.test.mjs. Never log keys. */
import {HDKey} from "@scure/bip32";
import {validateMnemonic} from "@scure/bip39";
import {wordlist} from "@scure/bip39/wordlists/english";
import {keccak_256} from "@noble/hashes/sha3";
import {sha256} from "@noble/hashes/sha256";
import {secp256k1} from "@noble/curves/secp256k1";
import {base58check as b58c, base58 as B58S} from "@scure/base";
import {ed25519} from "@noble/curves/ed25519";
import {hmac} from "@noble/hashes/hmac";
import {sha512} from "@noble/hashes/sha512";

const B58 = b58c(sha256);
/* warm the secp256k1 precompute tables at module load (startup budget, not per-request CPU) */
try { secp256k1.getPublicKey(new Uint8Array(32).fill(1)); } catch {}

export const hex = u => [...u].map(x => x.toString(16).padStart(2, "0")).join("");
export const unhex = h => { h = String(h).replace(/^0x/i, ""); if (h.length % 2) h = "0" + h; const o = new Uint8Array(h.length / 2); for (let i = 0; i < o.length; i++) o[i] = parseInt(h.substr(i * 2, 2), 16); return o; };
const cat = (...a) => { const n = a.reduce((s, x) => s + x.length, 0), o = new Uint8Array(n); let p = 0; for (const x of a){ o.set(x, p); p += x.length; } return o; };
const utf8 = s => new TextEncoder().encode(s);

export const PATH = {evm: "m/44'/60'/0'", tron: "m/44'/195'/0'", evmHot: "m/44'/60'/1'/0/0", tronHot: "m/44'/195'/1'/0/0"};

/* ---------- mnemonic ---------- */
export const cleanMnemonic = s => String(s || "").normalize("NFKD").toLowerCase().trim().split(/\s+/).join(" ");
export function checkMnemonic(m){
  const w = m.split(" ").length;
  if (![12, 15, 18, 21, 24].includes(w)) throw new Error("The seed phrase must have 12 or 24 words");
  if (!validateMnemonic(m, wordlist)) throw new Error("Invalid seed phrase (check the words and their order)");
}
/* BIP39 seed with WebCrypto PBKDF2 (native, fast) */
export async function mnemonicSeed(m, pass = ""){
  const k = await crypto.subtle.importKey("raw", utf8(m), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({name: "PBKDF2", hash: "SHA-512", salt: utf8("mnemonic" + String(pass).normalize("NFKD")), iterations: 2048}, k, 512));
}
/* everything the server keeps from a seed: public account xpubs + private change-level xprvs + hot wallet keys */
export function keysFromSeed(seed){
  const root = HDKey.fromMasterSeed(seed);
  const ea = root.derive(PATH.evm), ta = root.derive(PATH.tron);
  const eh = root.derive(PATH.evmHot), th = root.derive(PATH.tronHot);
  return {
    xpub: ea.publicExtendedKey, xpubTron: ta.publicExtendedKey,
    evmX: ea.deriveChild(0).privateExtendedKey, tronX: ta.deriveChild(0).privateExtendedKey,
    evmHot: hex(eh.privateKey), tronHot: hex(th.privateKey),
    hot: {evm: evmAddrOfPriv(eh.privateKey), tron: tronAddrOfPriv(th.privateKey)}
  };
}

/* ---------- addresses ---------- */
export function checksum(a){
  const l = String(a).toLowerCase().replace(/^0x/, ""), h = hex(keccak_256(utf8(l)));
  return "0x" + [...l].map((c, i) => parseInt(h[i], 16) >= 8 ? c.toUpperCase() : c).join("");
}
const pub64 = pub => secp256k1.ProjectivePoint.fromHex(pub).toRawBytes(false).slice(1);
export const evmAddrOfPub = pub => checksum("0x" + hex(keccak_256(pub64(pub)).slice(-20)));
export const evmAddrOfPriv = priv => evmAddrOfPub(secp256k1.getPublicKey(priv, true));
export const tronAddrOfPub = pub => B58.encode(cat(new Uint8Array([0x41]), keccak_256(pub64(pub)).slice(-20)));
export const tronAddrOfPriv = priv => tronAddrOfPub(secp256k1.getPublicKey(priv, true));
export const tronToHex = a => hex(B58.decode(a));            /* "41" + 20 bytes */
export const tronFromHex = h => B58.encode(unhex(h));
export function isEvmAddr(a){
  if (!/^0x[0-9a-fA-F]{40}$/.test(a)) return false;
  const b = a.slice(2); if (b === b.toLowerCase() || b === b.toUpperCase()) return true;
  return checksum(a) === a;                                    /* mixed case must match the EIP-55 checksum */
}
export function isTronAddr(a){ try { const b = B58.decode(a); return b.length === 21 && b[0] === 0x41; } catch { return false; } }

/* node at the change level (…/0) from an account xpub (depth 3) or change xpub (depth 4) */
export function changeNode(x){
  let n = HDKey.fromExtendedKey(x);
  if (n.depth === 3) n = n.deriveChild(0); else if (n.depth !== 4) throw new Error("Extended key must be at the account level (m/44'/coin'/0')");
  return n;
}
export const evmAddrAt = (xpub, i) => evmAddrOfPub(changeNode(xpub).deriveChild(i).publicKey);
export const tronAddrAt = (xpub, i) => tronAddrOfPub(changeNode(xpub).deriveChild(i).publicKey);
export const privAt = (xprv, i) => changeNode(xprv).deriveChild(i).privateKey;

/* ---------- AES-GCM sealing with the Worker secret SEED_KEY ---------- */
async function aesKey(secret){
  if (!secret || String(secret).length < 32) throw new Error("SEED_KEY is missing");
  const s = String(secret).trim(), raw = /^[0-9a-f]{64}$/i.test(s) ? unhex(s) : sha256(utf8(s));
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}
export const keyTag = secret => hex(sha256(utf8("nt-seedkey-tag:" + String(secret).trim()))).slice(0, 12);
export async function seal(secret, label, text){
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({name: "AES-GCM", iv, additionalData: utf8("nt-hdw:" + label)}, await aesKey(secret), utf8(text)));
  return hex(iv) + ":" + hex(ct);
}
export async function unseal(secret, label, blob){
  const [iv, ct] = String(blob || "").split(":");
  const pt = await crypto.subtle.decrypt({name: "AES-GCM", iv: unhex(iv), additionalData: utf8("nt-hdw:" + label)}, await aesKey(secret), unhex(ct));
  return new TextDecoder().decode(pt);
}

/* ---------- units ---------- */
export function parseUnits(v, dec){
  let s = typeof v === "number" ? v.toFixed(Math.min(dec, 18)) : String(v).trim();
  if (!/^\d+(\.\d+)?$/.test(s)) throw new Error("Bad amount");
  let [i, f = ""] = s.split("."); f = f.slice(0, dec).padEnd(dec, "0");
  return BigInt(i + f);
}
export function formatUnits(raw, dec){
  const n = BigInt(raw), neg = n < 0n, a = neg ? -n : n, b = 10n ** BigInt(dec);
  const i = a / b, f = (a % b).toString().padStart(dec, "0").replace(/0+$/, "");
  return (neg ? "-" : "") + i.toString() + (f ? "." + f : "");
}

/* ---------- RLP + EVM transactions ---------- */
const big2b = n => { n = BigInt(n); if (n === 0n) return new Uint8Array(0); let h = n.toString(16); return unhex(h); };
function rlp(x){
  if (Array.isArray(x)){ const b = cat(...x.map(rlp)); return cat(rlen(b.length, 0xc0), b); }
  const b = x instanceof Uint8Array ? x : big2b(x);
  if (b.length === 1 && b[0] < 0x80) return b;
  return cat(rlen(b.length, 0x80), b);
}
function rlen(n, off){ if (n < 56) return new Uint8Array([off + n]); const l = big2b(n); return cat(new Uint8Array([off + 55 + l.length]), l); }
export const erc20Transfer = (to, amount) => "0xa9059cbb" + to.toLowerCase().replace(/^0x/, "").padStart(64, "0") + BigInt(amount).toString(16).padStart(64, "0");
export const erc20BalanceOf = a => "0x70a08231" + a.toLowerCase().replace(/^0x/, "").padStart(64, "0");
/* tx = {chainId, nonce, to, value, data, gas, maxFee, tip} (EIP-1559) or {chainId, nonce, to, value, data, gas, gasPrice} (legacy EIP-155). Returns {raw, hash} */
export function signEvm(tx, priv){
  const to = unhex(tx.to), data = unhex(tx.data || "0x"), v = BigInt(tx.value || 0);
  if (to.length !== 20) throw new Error("bad to");
  if (tx.maxFee != null){
    const f = [BigInt(tx.chainId), BigInt(tx.nonce), BigInt(tx.tip), BigInt(tx.maxFee), BigInt(tx.gas), to, v, data, []];
    const h = keccak_256(cat(new Uint8Array([2]), rlp(f))), s = secp256k1.sign(h, priv);
    const raw = cat(new Uint8Array([2]), rlp([...f, BigInt(s.recovery), s.r, s.s]));
    return {raw: "0x" + hex(raw), hash: "0x" + hex(keccak_256(raw))};
  }
  const f = [BigInt(tx.nonce), BigInt(tx.gasPrice), BigInt(tx.gas), to, v, data];
  const h = keccak_256(rlp([...f, BigInt(tx.chainId), 0n, 0n])), s = secp256k1.sign(h, priv);
  const raw = rlp([...f, BigInt(s.recovery) + BigInt(tx.chainId) * 2n + 35n, s.r, s.s]);
  return {raw: "0x" + hex(raw), hash: "0x" + hex(keccak_256(raw))};
}

/* ---------- TRON protobuf transactions ---------- */
function varint(n){ n = BigInt(n); const o = []; do { let b = Number(n & 0x7fn); n >>= 7n; if (n) b |= 0x80; o.push(b); } while (n); return new Uint8Array(o); }
const fv = (f, n) => cat(varint((f << 3) | 0), varint(n));                       /* varint field */
const fb = (f, b) => cat(varint((f << 3) | 2), varint(b.length), b);            /* length-delimited field */
/* ref = {number, id(hex blockID), timestamp}; c = {type:"transfer", from, to, amount} | {type:"trigger", from, contract, data(hex), callValue}
   all addresses are base58 T...; returns {txID, rawHex, raw} */
export function tronRaw(ref, c, feeLimit = 0, ttlMs = 10 * 60e3){
  const own = unhex(tronToHex(c.from));
  let param, type, url;
  if (c.type === "transfer"){ type = 1; url = "type.googleapis.com/protocol.TransferContract"; param = cat(fb(1, own), fb(2, unhex(tronToHex(c.to))), fv(3, c.amount)); }
  else { type = 31; url = "type.googleapis.com/protocol.TriggerSmartContract"; param = cat(fb(1, own), fb(2, unhex(tronToHex(c.contract))), c.callValue ? fv(3, c.callValue) : new Uint8Array(0), fb(4, unhex(c.data))); }
  const contract = cat(fv(1, type), fb(2, cat(fb(1, utf8(url)), fb(2, param))));
  const id = unhex(ref.id), num = BigInt(ref.number);
  const rbb = new Uint8Array([Number((num >> 8n) & 0xffn), Number(num & 0xffn)]);
  const ts = BigInt(ref.timestamp);
  const raw = cat(fb(1, rbb), fb(4, id.slice(8, 16)), fv(8, ts + BigInt(ttlMs)), fb(11, contract), fv(14, ts), feeLimit ? fv(18, feeLimit) : new Uint8Array(0));
  return {raw, rawHex: hex(raw), txID: hex(sha256(raw)), expiration: Number(ts) + ttlMs};
}
export function signTron(t, priv){
  const s = secp256k1.sign(unhex(t.txID), priv);
  const sig = cat(unhex(s.r.toString(16).padStart(64, "0")), unhex(s.s.toString(16).padStart(64, "0")), new Uint8Array([s.recovery + 27]));
  const full = cat(fb(1, t.raw), fb(2, sig));
  return {txID: t.txID, hex: hex(full), sig: hex(sig)};
}
export const trc20Data = (to, amount) => tronToHex(to).slice(2).padStart(64, "0") + BigInt(amount).toString(16).padStart(64, "0");
export const TRC20_TRANSFER = "a9059cbb";

/* ---------- Solana (v8.2, deposit only): SLIP-0010 ed25519, path m/44'/501'/i'/0' (Phantom / Solflare), base58 address ---------- */
const H31 = 0x80000000;
function slipChild(k, c, i){ const d = new Uint8Array(37); d[0] = 0; d.set(k, 1); new DataView(d.buffer).setUint32(33, (i | H31) >>> 0); const I = hmac(sha512, c, d); return [I.slice(0, 32), I.slice(32)]; }
/* node at m/44'/501' (kept sealed on the server; user i = m/44'/501'/i'/0') */
export function solRootFromSeed(seed){ const I = hmac(sha512, utf8("ed25519 seed"), seed); let k = I.slice(0, 32), c = I.slice(32); [k, c] = slipChild(k, c, 44); [k, c] = slipChild(k, c, 501); return hex(k) + ":" + hex(c); }
export function solPrivAt(root, i){ const [kh, ch] = String(root).split(":"); let k = unhex(kh), c = unhex(ch); [k, c] = slipChild(k, c, i); [k] = slipChild(k, c, 0); return k; }
export const solAddrOfPriv = priv => B58S.encode(ed25519.getPublicKey(priv));
export const solAddrAt = (root, i) => solAddrOfPriv(solPrivAt(root, i));
/* v8.3: Phantom / Solflare "private key" format = base58(secret 32 bytes + public 32 bytes) */
export const solSecretB58 = priv => { const o = new Uint8Array(64); o.set(priv, 0); o.set(ed25519.getPublicKey(priv), 32); return B58S.encode(o); };
export function isSolAddr(a){ try { return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a) && B58S.decode(a).length === 32; } catch { return false; } }
const cu16 = n => { const o = []; for (;;){ let b = n & 0x7f; n >>= 7; if (n){ o.push(b | 0x80); } else { o.push(b); break; } } return new Uint8Array(o); };
/* signed legacy transaction: one SystemProgram transfer, the sender pays the fee. Returns {sig (base58), raw (base64)} */
export function solTransfer(priv, to, lamports, blockhash){
  const from = ed25519.getPublicKey(priv), toB = B58S.decode(to), sys = new Uint8Array(32), bh = B58S.decode(blockhash);
  const data = new Uint8Array(12); const dv = new DataView(data.buffer); dv.setUint32(0, 2, true); dv.setBigUint64(4, BigInt(lamports), true);
  const msg = cat(new Uint8Array([1, 0, 1]), cu16(3), from, toB, sys, bh, cu16(1), new Uint8Array([2]), cu16(2), new Uint8Array([0, 1]), cu16(12), data);
  const sig = ed25519.sign(msg, priv), tx = cat(cu16(1), sig, msg);
  let bin = ""; for (const b of tx) bin += String.fromCharCode(b);
  return {sig: B58S.encode(sig), raw: btoa(bin)};
}
