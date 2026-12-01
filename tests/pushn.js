/* Unit tests for backend/pushn.js crypto: RFC 8291 test vector (appendix A), round trip decrypt, VAPID ES256 JWT. Run: node tests/pushn.js */
const {webcrypto: crypto} = require("crypto");
if (!globalThis.crypto) globalThis.crypto = crypto;
let ok = 0, bad = 0;
const t = (n, c) => { if (c){ ok++; console.log("PASS " + n); } else { bad++; console.log("FAIL " + n); } };
const u = s => { s = s.replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "="; return new Uint8Array(Buffer.from(s, "base64")); };
const b = x => Buffer.from(x).toString("base64url");

(async () => {
  const P = await import("../backend/pushn.js");
  /* RFC 8291 appendix A */
  const asPub = u("BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8");
  const jwk = {kty: "EC", crv: "P-256", d: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw", x: b(asPub.slice(1, 33)), y: b(asPub.slice(33))};
  const uaPub = "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4";
  const body = await P.encryptPayload("When I grow up, I want to be a watermelon", uaPub, "BTBZMqHH6r4Tts7J_aSIgg", {asPrivJwk: jwk, salt: u("DGv6ra1nlYgDCS1FRnbzlw")});
  const want = "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN";
  const got = b(body);
  t("RFC 8291 vector: header (salt, rs, keyid)", got.slice(0, 110) === want.slice(0, 110));
  t("RFC 8291 vector: full body", got === want);
  console.log("  got :", got); console.log("  want:", want);

  /* independent decrypt with the user-agent private key (RFC 8291 section 3.4) using node:crypto primitives */
  const nc = require("crypto");
  const uaPubB = u(uaPub), uaPriv = u("q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94"), auth = u("BTBZMqHH6r4Tts7J_aSIgg");
  async function decrypt(buf, uaPrivRaw, uaPubRaw){
    const salt = buf.slice(0, 16), idlen = buf[20], as = buf.slice(21, 21 + idlen), ct = buf.slice(21 + idlen);
    const ecdh = nc.createECDH("prime256v1"); ecdh.setPrivateKey(Buffer.from(uaPrivRaw));
    const sec = ecdh.computeSecret(Buffer.from(as));
    const ikm = Buffer.from(nc.hkdfSync("sha256", sec, auth, Buffer.concat([Buffer.from("WebPush: info\0"), Buffer.from(uaPubRaw), Buffer.from(as)]), 32));
    const cek = Buffer.from(nc.hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
    const nonce = Buffer.from(nc.hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));
    const d = nc.createDecipheriv("aes-128-gcm", cek, nonce); d.setAuthTag(Buffer.from(ct.slice(-16)));
    const pt = Buffer.concat([d.update(Buffer.from(ct.slice(0, -16))), d.final()]);
    return pt.slice(0, pt.lastIndexOf(2)).toString();
  }
  t("RFC vector body decrypts to the plaintext (independent decrypt)", await decrypt(body, uaPriv, uaPubB) === "When I grow up, I want to be a watermelon");
  const rfcBody = new Uint8Array(Buffer.from(want.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - want.length % 4) % 4), "base64"));
  try { t("RFC published ciphertext decrypts", await decrypt(rfcBody, uaPriv, uaPubB) === "When I grow up, I want to be a watermelon"); } catch { t("RFC published ciphertext decrypts", false); }

  /* random ephemeral key round trip */
  const kp = nc.createECDH("prime256v1"); kp.generateKeys();
  const p = JSON.stringify({title: "Deposit credited", body: "+25.00 USDT", link: "#/wallet?sec=txs"});
  const rb = await P.encryptPayload(p, new Uint8Array(kp.getPublicKey()), new Uint8Array(nc.randomBytes(16)).fill(7));
  t("random-key payload has aes128gcm header (rs 4096, keyid 65)", rb[16] === 0 && rb[17] === 0 && rb[18] === 16 && rb[19] === 0 && rb[20] === 65);
  try { await P.encryptPayload("x", new Uint8Array(10), new Uint8Array(16)); t("rejects a bad p256dh", false); } catch { t("rejects a bad p256dh", true); }

  /* VAPID JWT */
  const kpair = await crypto.subtle.generateKey({name: "ECDSA", namedCurve: "P-256"}, true, ["sign", "verify"]);
  const K = {priv: kpair.privateKey};
  const jwt = await P.vapidJwt(K, "https://fcm.googleapis.com", 1700000000000, "mailto:a@b.co");
  const [h, pl, sg] = jwt.split(".");
  t("JWT header ES256", JSON.parse(Buffer.from(h, "base64url")).alg === "ES256");
  const pj = JSON.parse(Buffer.from(pl, "base64url"));
  t("JWT aud / exp (12h) / sub", pj.aud === "https://fcm.googleapis.com" && pj.exp === 1700000000 + 43200 && pj.sub === "mailto:a@b.co");
  t("JWT signature is 64 bytes r||s and verifies", Buffer.from(sg, "base64url").length === 64 && await crypto.subtle.verify({name: "ECDSA", hash: "SHA-256"}, kpair.publicKey, Buffer.from(sg, "base64url"), Buffer.from(h + "." + pl)));

  /* endpoint allow-list (SSRF guard) */
  t("endpoint FCM ok", P.okEndpoint("https://fcm.googleapis.com/fcm/send/abc"));
  t("endpoint Mozilla ok", P.okEndpoint("https://updates.push.services.mozilla.com/wpush/v2/abc"));
  t("endpoint Apple ok", P.okEndpoint("https://web.push.apple.com/abc"));
  t("endpoint evil/http/internal rejected", !P.okEndpoint("https://evil.example.com/x") && !P.okEndpoint("http://fcm.googleapis.com/x") && !P.okEndpoint("https://127.0.0.1/x") && !P.okEndpoint("https://fcm.googleapis.com.evil.com/x"));
  console.log(`\n${ok} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
