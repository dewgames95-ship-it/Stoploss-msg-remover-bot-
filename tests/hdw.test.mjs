/* Offline checks for backend/hdw_crypto.js (run: npm run test:hdw). Vectors were produced with ethers v6.13.4 and TronWeb 6.0.0 from the
   public BIP39 test mnemonic "abandon x11 about" (never use it for real funds). Signatures are deterministic (RFC 6979), so raw bytes must match. */
import * as K from "../backend/hdw_crypto.js";
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL", m); } };
const M = "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
const V = {
  addrs: {0: {evm: "0x9858EfFD232B4033E47d90003D41EC34EcaEda94", tron: "TUEZSdKsoDHQMeZwihtdoBiN46zxhGWYdH"}, 1: {evm: "0x6Fac4D18c912343BF86fa7049364Dd4E424Ab9C0", tron: "TSeJkUh4Qv67VNFwY8LaAxERygNdy6NQZK"}, 7: {evm: "0x593814d3309e2dF31D112824F0bb5aa7Cb0D7d47", tron: "TFj86XAQYBPvwUknt9yxmbc4k3zwUC7iVW"}},
  hot: {evm: "0x78839F6054d7ed13918bAe0473BA31b1Ca9D7265", tron: "TLrpNTBuCpGMrB9TyVwgEhNVRhtWEQPHh4"},
  xpub: "xpub6DCoCpSuQZB2jawqnGMEPS63ePKWkwWPH4TU45Q7LPXWuNd8TMtVxRrgjtEshuqpK3mdhaWHPFsBngh5GFZaM6si3yZdUsT8ddYM3PwnATt",
  s1: "0xf8a90784b2d05e0082fde89455d398326f99059ff775485246999027b319795580b844a9059cbb0000000000000000000000009858effd232b4033e47d90003d41ec34ecaeda94000000000000000000000000000000000000000000000006b14e9f7e4f5a50008193a0befa83351f7b8ab6097657aebf5b5ed014438443ba266280a44921dfe6c3a68da005c16d29b537d7786d9c8384d9a14804c3d61f6f239afe5e27c6c354e7b78032",
  s2: "0x02f87201808459682f008506fc23ac00825208949858effd232b4033e47d90003d41ec34ecaeda9487038d7ea4c6800080c080a00b8ecf5859d0d6cbdf0e9ffafcd1d030ae26d33f061a440a1a80f28ed92d39e8a0709cdee943c750864490e2506b6fde8b6e86a71829a9f6f3bbc4ce01fa2131a2",
  tronTransfer: "0a02feae22080db0f016c7d7886d40a089dcfca2345a67080112630a2d747970652e676f6f676c65617069732e636f6d2f70726f746f636f6c2e5472616e73666572436f6e747261637412320a1541b6e708a39781c96bd399c7657780ff9fe9f052a8121541c8599111f29c1e1e061265b4af93ea1f274ad78a1887ad4b70e0b9b7fca234",
  tronTransferId: "f2fdc0f2deb28d38df6238c3bbb9d12d0d3980e5db8ae846e9a3c08ad0a0a89b",
  tronTrigger: "0a02feae22080db0f016c7d7886d40a089dcfca2345aae01081f12a9010a31747970652e676f6f676c65617069732e636f6d2f70726f746f636f6c2e54726967676572536d617274436f6e747261637412740a1541b6e708a39781c96bd399c7657780ff9fe9f052a8121541a614f803b6fd780986a42c78ec9c7f77e6ded13c2244a9059cbb000000000000000000000000c8599111f29c1e1e061265b4af93ea1f274ad78a00000000000000000000000000000000000000000000000000000000004c4b4070e0b9b7fca23490018087a70e",
  tronSig: "5d7f741a6b330feab55db299c5ee528e193d726a79ddf53886ae1d3295e7d0a01bdcacd1c223de16b233017d1a61e318e0c6f400f1da91ea5149774f29d6e35b1c"
};
const k = K.keysFromSeed(await K.mnemonicSeed(M));
ok(k.xpub === V.xpub, "account xpub m/44'/60'/0' (same as ethers neuter)");
for (const [i, a] of Object.entries(V.addrs)){
  ok(K.evmAddrAt(k.xpub, +i) === a.evm, "EVM address " + i);
  ok(K.tronAddrAt(k.xpubTron, +i) === a.tron, "TRON address " + i);
  ok(K.evmAddrOfPriv(K.privAt(k.evmX, +i)) === a.evm, "EVM key " + i);
  ok(K.tronAddrOfPriv(K.privAt(k.tronX, +i)) === a.tron, "TRON key " + i);
}
ok(k.hot.evm === V.hot.evm && k.hot.tron === V.hot.tron, "hot wallets m/44'/60'/1'/0/0 and m/44'/195'/1'/0/0");
ok(K.evmAddrAt(K.changeNode(k.xpub).publicExtendedKey, 1) === V.addrs[1].evm, "change-level xpub (depth 4) gives the same addresses");
const p1 = K.privAt(k.evmX, 1);
ok(K.signEvm({chainId: 56, nonce: 7, to: "0x55d398326f99059fF775485246999027B3197955", value: 0, data: K.erc20Transfer(V.addrs[0].evm, 123456789n * 10n ** 12n), gas: 65000, gasPrice: 3000000000n}, p1).raw === V.s1, "legacy EIP-155 BEP20 transfer = ethers");
ok(K.signEvm({chainId: 1, nonce: 0, to: V.addrs[0].evm, value: 10n ** 15n, data: "0x", gas: 21000, maxFee: 30000000000n, tip: 1500000000n}, p1).raw === V.s2, "EIP-1559 ETH transfer = ethers");
const tp = K.privAt(k.tronX, 1), from = K.tronAddrOfPriv(tp), ref = {number: 88473262, id: "000000000545feae0db0f016c7d7886d7fdf1f56a49ef0363e0b2414f5903f3b", timestamp: 1796094156000};
const t1 = K.tronRaw(ref, {type: "transfer", from, to: V.addrs[0].tron, amount: 1234567});
ok(t1.rawHex === V.tronTransfer && t1.txID === V.tronTransferId, "TRON TransferContract raw + txID = TronWeb");
const t2 = K.tronRaw(ref, {type: "trigger", from, contract: "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t", data: K.TRC20_TRANSFER + K.trc20Data(V.addrs[0].tron, 5000000n)}, 30000000);
ok(t2.rawHex === V.tronTrigger, "TRON TriggerSmartContract (TRC20 transfer) raw = TronWeb");
ok(K.signTron(t2, tp).sig === V.tronSig, "TRON signature = TronWeb ECKeySign");
/* validation + units */
ok(K.isEvmAddr(V.addrs[0].evm) && K.isEvmAddr(V.addrs[0].evm.toLowerCase()) && !K.isEvmAddr("0x9858EfFD232B4033E47d90003D41EC34EcaEdA94"), "EIP-55 checksum check");
ok(K.isTronAddr(V.addrs[0].tron) && !K.isTronAddr("TUEZSdKsoDHQMeZwihtdoBiN46zxhGWYdJ"), "TRON base58check");
ok(K.parseUnits("1.5", 6) === 1500000n && K.parseUnits("0.000000000000000001", 18) === 1n && K.formatUnits(1500000n, 6) === "1.5" && K.formatUnits(10n ** 18n, 18) === "1", "units");
let threw = false; try { K.checkMnemonic(M.replace("about", "abandon")); } catch { threw = true; } ok(threw, "bad mnemonic checksum refused");
/* sealing */
const S = "a".repeat(64), blob = await K.seal(S, "evmX", k.evmX);
ok(!blob.includes("xprv") && (await K.unseal(S, "evmX", blob)) === k.evmX, "AES-GCM seal / unseal");
threw = false; try { await K.unseal(S, "tronX", blob); } catch { threw = true; } ok(threw, "label (AAD) bound: a blob can not be read as another key");
threw = false; try { await K.unseal("b".repeat(64), "evmX", blob); } catch { threw = true; } ok(threw, "wrong SEED_KEY refused");
threw = false; try { await K.seal("", "x", "y"); } catch { threw = true; } ok(threw, "missing SEED_KEY refused");
console.log(`hdw: ${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
