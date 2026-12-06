/* set the page theme before first paint: saved choice, else the system setting */
(function(){var t=null;try{t=localStorage.getItem("nt-lp-theme");}catch(e){}
if(t!=="light"&&t!=="dark"){try{t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";}catch(e){t="light";}}
document.documentElement.setAttribute("data-theme",t);})();
