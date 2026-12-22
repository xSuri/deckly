(function () {
  if (window.DECKLY_LANG) document.documentElement.lang = window.DECKLY_LANG.lang;
  try {
    for (var k = localStorage.length - 1; k >= 0; k--) {
      var key = localStorage.key(k);
      if (!key || key.indexOf("sd-") !== 0) continue;
      var to = "deckly-" + key.slice(3);
      if (localStorage.getItem(to) === null) localStorage.setItem(to, localStorage.getItem(key));
      localStorage.removeItem(key);
    }
  } catch (e) {}
  try {
    var p = JSON.parse(localStorage.getItem("deckly-prefs") || "{}");
    var r = document.documentElement;
    var dark = window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches;
    var t = p.theme === "auto" ? (dark ? "dark" : "light") : p.theme || "dark";
    r.dataset.theme = t;
    if (p.accent) r.dataset.accent = p.accent;
    if (p.density) r.dataset.density = p.density;
    if (p.labels === false) r.dataset.labels = "off";
    if (p.motion && p.motion !== "full") r.dataset.motion = p.motion;
    if (p.glow && p.glow !== "normal") r.dataset.glow = p.glow;
    if (p.sideMini) r.dataset.side = "mini";
    r.dataset.icons = p.iconStyle === "glyph" ? "glyph" : p.iconStyle === "plate" && p.iconsV >= 2 ? "plate" : "neon";
    if (p.bgImage === false) r.dataset.bgimg = "off";
    var col = function (x) { return x === "light" ? "#eef2fb" : "#08090d"; };
    var ms = document.querySelectorAll('meta[name="theme-color"]');
    for (var i = 0; i < ms.length; i++) {
      var md = ms[i].getAttribute("media") || "";
      ms[i].content = p.theme === "auto" ? col(md.indexOf("light") >= 0 ? "light" : "dark") : col(t);
    }
  } catch (e) {
  }
})();
