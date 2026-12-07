/* NovaTrade landing: text lookup used by every other script.
   NTT("key", {n: 3}) -> text of the current language (i18n/<code>.js fills NTL[code]); missing keys fall back to English, then to the key itself.
   {name} placeholders are replaced from the second argument. site.js changes NTT.lang and re-renders the page.
   {brand} (and the plain word "NovaTrade" in older translations) becomes the app name set in Admin -> Branding (NTT.brand, filled from GET /api/site). */
(() => {
const NTL = window.NTL = window.NTL || {};
const NTT = window.NTT = (k, v) => {
  let s = (NTL[NTT.lang] && NTL[NTT.lang][k]) || (NTL.en && NTL.en[k]);
  if (s == null) return k;
  if (v) s = s.replace(/\{(\w+)\}/g, (m, n) => v[n] != null ? v[n] : m);
  return NTT.brandize(s);
};
NTT.lang = "en";
NTT.orig = "NovaTrade";
NTT.brand = NTT.orig;
NTT.brandize = s => { s = String(s).replace(/\{brand\}/g, () => NTT.brand); return NTT.brand === NTT.orig ? s : s.split(NTT.orig).join(NTT.brand); };
/* HTML-escaped version for text that is put into innerHTML */
NTT.h = (k, v) => NTT(k, v).replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"}[c]));
})();
