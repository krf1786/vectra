// bridge.js - shared CEP <-> ExtendScript bridge for all Acrylic Stack panels.
// Loads host.jsx once, verifies required functions exist, and exposes a small
// call/withHost API. ES5-only (CEP CEF).

(function (global) {
  "use strict";

  function makeBridge(opts) {
    opts = opts || {};
    var onStatus = opts.onStatus || function () {};
    var requiredFns = opts.requiredFns || ["asp_ping"];
    var cs = (typeof CSInterface === "function") ? new CSInterface() : null;
    var hostLoaded = false;

    function esc(p) {
      return String(p).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
    }

    function quote(value) {
      return '"' + esc(value) + '"';
    }

    function loadHost(done) {
      if (!cs) {
        onStatus("CSInterface is unavailable. Open this panel from Illustrator.", "error");
        if (done) { done(false); }
        return;
      }

      var extRoot = cs.getSystemPath(SystemPath.EXTENSION);
      // getSystemPath can return a URI-encoded path (e.g. spaces as %20), which
      // $.evalFile then can't find -> "IOError: File or folder does not exist".
      // Decode it back to a real filesystem path.
      try { extRoot = decodeURIComponent(extRoot); } catch (decErr) {}
      var jsxPath = extRoot + "/jsx/host.jsx";
      onStatus("Loading host script...");

      var checks = [];
      var i;
      for (i = 0; i < requiredFns.length; i += 1) {
        checks.push('typeof ' + requiredFns[i] + ' === "function"');
      }
      var cond = checks.length ? checks.join(" && ") : "true";

      // The manifest's <ScriptPath> makes CEP auto-load host.jsx into the
      // ExtendScript engine on panel open, so the functions are usually already
      // defined. Trust that first; only fall back to $.evalFile (with a path
      // that can be finicky to resolve) when they're missing.
      var jsxDir = extRoot + "/jsx";

      // ExtendScript's File() constructor mis-handles the space in
      // "Application Support" and reports the file missing. Since this panel
      // runs with Node enabled, read json2.js with Node (which handles spaces
      // fine) and inject its source so JSON is defined in the ExtendScript
      // engine directly — no ExtendScript file lookup needed.
      var jsonPoly = "";
      try {
        if (typeof require === "function") {
          jsonPoly = require("fs").readFileSync(jsxDir + "/json2.js", "utf8") + "\n;";
        }
      } catch (fsErr) { jsonPoly = ""; }

      var loader =
        'try {' +
        '  ASP_JSX_DIR = "' + esc(jsxDir) + '";' +
        jsonPoly +
        '  if (' + cond + ') { "LOADED"; }' +
        '  else {' +
        '    var __f = new File("' + esc(jsxPath) + '");' +
        '    if (!__f.exists) { "NO_FILE:" + __f.fsName; }' +
        '    else {' +
        '      $.evalFile(__f);' +
        '      (' + cond + ') ? "LOADED" : "NO_FUNC";' +
        '    }' +
        '  }' +
        '} catch (e) { "LOAD_ERR:" + e.toString(); }';

      cs.evalScript(loader, function (res) {
        if (res === "LOADED") {
          hostLoaded = true;
          onStatus("Host script loaded.", "success");
          if (done) { done(true); }
          return;
        }

        hostLoaded = false;
        if (res === "NO_FUNC") {
          onStatus("host.jsx loaded, but required functions are missing.", "error");
        } else if (res && res.indexOf("NO_FILE:") === 0) {
          onStatus("Host script not found at: " + res.substring(8) + " — re-run install-macos.sh.", "error");
        } else if (res && res.indexOf("LOAD_ERR:") === 0) {
          onStatus("Host load error: " + res.substring(9), "error");
        } else {
          onStatus("Host load failed: " + String(res), "error");
        }
        if (done) { done(false); }
      });
    }

    function withHost(fn) {
      if (hostLoaded) { fn(); return; }
      loadHost(function (ok) { if (ok) { fn(); } });
    }

    function call(script, cb) {
      if (!cs) { if (cb) { cb("EvalScript error."); } return; }
      cs.evalScript(script, function (res) { if (cb) { cb(res); } });
    }

    return {
      cs: cs,
      available: !!cs,
      esc: esc,
      quote: quote,
      loadHost: loadHost,
      withHost: withHost,
      call: call
    };
  }

  global.ASPBridge = { create: makeBridge };
})(this);
