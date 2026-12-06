/* NovaTrade landing: text lookup used by every other script.
   NTT("key", {n: 3}) -> text of the current language (i18n/<code>.js fills NTL[code]); missing keys fall back to English, then to the key itself.
   {name} placeholders are replaced from the second argument. site.js changes NTT.lang and re-renders the page. */
(() => {
const NTL = window.NTL = window.NTL || {};
const NTT = window.NTT = (k, v) => {
  let s = (NTL[NTT.lang] && NTL[NTT.lang][k]) || (NTL.en && NTL.en[k]);
  if (s == null) return k;
  return v ? s.replace(/\{(\w+)\}/g, (m, n) => v[n] != null ? v[n] : m) : s;
};
NTT.lang = "en";
/* HTML-escaped version for text that is put into innerHTML */
NTT.h = (k, v) => NTT(k, v).replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"}[c]));
})();
