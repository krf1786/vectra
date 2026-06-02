// theme.js - match the panel to Illustrator's current UI brightness.
// Reads the host's panel background color via CSInterface and derives a
// coherent palette (works for Dark, Light, Lightest, etc.), then re-applies it
// whenever the user changes Illustrator's theme. ES5-only (CEP CEF).

(function (global) {
  "use strict";

  function clamp(n) { n = Math.round(n); return n < 0 ? 0 : (n > 255 ? 255 : n); }

  function hex2(n) {
    var s = clamp(n).toString(16);
    return s.length === 1 ? "0" + s : s;
  }

  function toHex(c) { return "#" + hex2(c.r) + hex2(c.g) + hex2(c.b); }

  // Shift a color toward white (amt > 0) or black (amt < 0); amt in -1..1.
  function shade(c, amt) {
    var d = amt * 255;
    return { r: c.r + d, g: c.g + d, b: c.b + d };
  }

  function applyHostTheme() {
    try {
      var cs = new CSInterface();
      var skin = cs.getHostEnvironment().appSkinInfo;
      var pc = skin.panelBackgroundColor.color;
      var bg = { r: pc.red, g: pc.green, b: pc.blue };
      var lum = bg.r * 0.299 + bg.g * 0.587 + bg.b * 0.114;
      var isLight = lum > 127;

      var s = document.documentElement.style;
      s.setProperty("--bg", toHex(bg));
      // Raised cards: slightly lighter than bg in both modes.
      s.setProperty("--panel", toHex(shade(bg, isLight ? 0.05 : 0.05)));
      s.setProperty("--panel-2", toHex(shade(bg, isLight ? 0.11 : 0.10)));
      // Inputs: white-ish on light themes, darker than bg on dark themes.
      s.setProperty("--field", isLight ? "#ffffff" : toHex(shade(bg, -0.06)));
      // Borders: contrast against bg.
      s.setProperty("--border", toHex(shade(bg, isLight ? -0.18 : 0.16)));
      // Text + muted: flip with brightness.
      s.setProperty("--text", isLight ? "#1f1f1f" : "#ededed");
      s.setProperty("--muted", isLight ? "#5c5c5c" : "#a8a8a8");

      // Use the host's highlight color for the accent when available.
      try {
        var hc = skin.systemHighlightColor;
        if (hc) {
          var accent = toHex({ r: hc.red, g: hc.green, b: hc.blue });
          s.setProperty("--accent", accent);
          s.setProperty("--accent-hover", toHex(shade({ r: hc.red, g: hc.green, b: hc.blue }, 0.08)));
        }
      } catch (eHi) {}
    } catch (e) {}
  }

  // Re-apply when Illustrator's theme changes.
  try {
    new CSInterface().addEventListener("com.adobe.csxs.events.ThemeColorChanged", applyHostTheme);
  } catch (e) {}

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", applyHostTheme);
  } else {
    applyHostTheme();
  }

  global.ASPApplyHostTheme = applyHostTheme;
})(this);
