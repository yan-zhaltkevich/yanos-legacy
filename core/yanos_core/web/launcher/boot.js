// Runs in <head> before the page paints: the splash plays once per session (not again after the admin, etc.).
(function () {
  try {
    if (sessionStorage.getItem("yanos-splash")) document.documentElement.classList.add("no-splash");
    else sessionStorage.setItem("yanos-splash", "1");
  } catch (e) { /* storage blocked: just show the splash */ }
})();
