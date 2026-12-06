/* set the page theme before first paint: saved choice, else LIGHT (the system setting is ignored) */
(function(){var t=null;try{t=localStorage.getItem("nt-lp-theme");}catch(e){}
if(t!=="light"&&t!=="dark")t="light";
document.documentElement.setAttribute("data-theme",t);})();
