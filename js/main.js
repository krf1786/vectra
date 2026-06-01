// main.js - CEP panel controller.
// Scope: Scan the document (stack data: colors, substrate, thickness, sizes)
// and run Preflight. The 3D acrylic render/export/view feature was pulled out
// of this panel; a snapshot to restore it lives in /_stashed-render.

(function () {
  "use strict";

  var currentStack = null;

  function $(sel) { return document.querySelector(sel); }

  function setStatus(msg, type) {
    var el = $("#statusMsg");
    if (el) {
      el.textContent = msg;
      el.className = type || "";
    }
  }

  function setStackMeta(text) {
    var el = $("#stackMeta");
    if (el) { el.textContent = text; }
  }

  var bridge = ASPBridge.create({
    onStatus: setStatus,
    requiredFns: [
      "asp_ping", "asp_scanDocument", "asp_preflightDocument", "asp_sheetColorData",
      "asp_installMaterialSwatches", "asp_renameSpot", "asp_setSpotCmyk",
      "asp_selectSpotUsers", "asp_usageReport"
    ]
  });
  var cs = bridge.cs;

  function quoteScriptString(value) { return bridge.quote(value); }
  function loadHostScript(done) { bridge.loadHost(done); }
  function withHost(fn) { bridge.withHost(fn); }

  function handlePing() {
    withHost(function () {
      setStatus("Pinging...");
      cs.evalScript("asp_ping()", function (result) {
        var parts;

        if (!result || result === "EvalScript error.") {
          setStatus("Bridge error: " + String(result), "error");
          return;
        }

        parts = result.split("|");
        if (parts[0] !== "ok") {
          setStatus("Ping failed: " + result, "error");
          return;
        }

        setStatus("Bridge OK: " + parts[1] + " " + parts[2], "success");
      });
    });
  }

  function handleScan() {
    withHost(function () {
      var mode = "auto";  // source dropdown removed; always auto-detect
      var scanBtn = $("#scanBtn");

      scanBtn.disabled = true;
      setStatus("Scanning document...");
      setStackMeta("Scanning");

      cs.evalScript("asp_scanDocument(" + quoteScriptString(mode) + ")", function (reply) {
        scanBtn.disabled = false;
        receiveScan(reply);
      });
    });
  }

  function receiveScan(reply) {
    var data;

    if (!reply || reply === "EvalScript error.") {
      setStatus("Scan bridge error: " + String(reply), "error");
      return;
    }

    try {
      data = JSON.parse(reply);
    } catch (e) {
      setStatus("Scan returned invalid JSON.", "error");
      renderError("Invalid JSON from ExtendScript:\n" + reply);
      return;
    }

    if (!data.ok) {
      setStatus(data.error || "Scan failed.", "error");
      renderError(data.error || "Scan failed.");
      return;
    }

    currentStack = data.stack;
    renderStack(currentStack);
    setStatus("Scanned " + currentStack.layerCount + " " + currentStack.source + ". Running preflight...");
    runPreflight();
    runColorData();
  }

  function runColorData() {
    var mode = "auto";  // source dropdown removed; always auto-detect
    withHost(function () {
      cs.evalScript("asp_sheetColorData(" + quoteScriptString(mode) + ")", receiveColorData);
    });
  }

  function receiveColorData(reply) {
    var data;

    if (!reply || reply === "EvalScript error.") { return; }
    try {
      data = JSON.parse(reply);
    } catch (e) { return; }
    if (!data.ok || !data.sheets) { return; }

    var i;
    for (i = 0; i < data.sheets.length; i += 1) {
      var sheet = data.sheets[i];
      var row = document.querySelector('.layer-row[data-index="' + (sheet.index - 1) + '"]');
      if (row) { attachSheetColors(row, sheet); }
    }
  }

  // CMYK (0-100) -> "#rrggbb" for an HTML swatch (approximate, for display).
  function cmykToHex(c, m, y, k) {
    var f = function (v) {
      var x = Math.round(255 * (1 - v / 100) * (1 - k / 100));
      if (x < 0) { x = 0; } else if (x > 255) { x = 255; }
      var s = x.toString(16);
      return s.length === 1 ? "0" + s : s;
    };
    return "#" + f(c) + f(m) + f(y);
  }

  function attachSheetColors(row, sheet) {
    var old = row.querySelector(".sheet-colors");
    if (old) { row.removeChild(old); }

    var box = document.createElement("div");
    box.className = "sheet-colors";

    var size = document.createElement("div");
    size.className = "sheet-size";
    size.textContent = sheet.widthIn + " x " + sheet.heightIn + " in (" +
      sheet.widthMm + " x " + sheet.heightMm + " mm)" +
      (sheet.cutLengthIn > 0 ? "  ·  cut: " + sheet.cutLengthIn + " in" : "");
    box.appendChild(size);

    if (!sheet.colors || sheet.colors.length === 0) {
      var none = document.createElement("div");
      none.className = "swatch-none";
      none.textContent = "No spot/process colors detected.";
      box.appendChild(none);
    } else {
      var i;
      for (i = 0; i < sheet.colors.length; i += 1) {
        var col = sheet.colors[i];
        var chip = document.createElement("div");
        chip.className = "swatch-chip" + (col.isCut ? " is-cut" : "");

        var sw = document.createElement("span");
        sw.className = "swatch";
        sw.style.backgroundColor = cmykToHex(col.c, col.m, col.y, col.k);

        var label = document.createElement("span");
        label.className = "swatch-label";
        var cmyk = "C" + col.c + " M" + col.m + " Y" + col.y + " K" + col.k;
        var name = col.type === "spot" ? (col.name || "Spot") : "CMYK";
        label.textContent = name + "  " + cmyk + (col.isCut ? "  — CUT LINE" : "");

        chip.appendChild(sw);
        chip.appendChild(label);
        box.appendChild(chip);
      }
    }

    row.appendChild(box);
  }

  function runPreflight() {
    var mode = "auto";  // source dropdown removed; always auto-detect
    withHost(function () {
      cs.evalScript("asp_preflightDocument(" + quoteScriptString(mode) + ")", receivePreflight);
    });
  }

  function receivePreflight(reply) {
    var data;

    if (!reply || reply === "EvalScript error.") {
      setStatus("Preflight bridge error: " + String(reply), "error");
      return;
    }

    try {
      data = JSON.parse(reply);
    } catch (e) {
      setStatus("Preflight returned invalid JSON.", "error");
      return;
    }

    if (!data.ok) {
      setStatus(data.error || "Preflight failed.", "error");
      return;
    }

    ASPPreflightView.render($("#preflightList"), $("#preflightSummary"), data.preflight, {
      onFix: handleFix,
      onLocate: handleLocate
    });

    var summary = (data.preflight && data.preflight.summary) ? data.preflight.summary : { errors: 0, warnings: 0 };
    var msg = "Scanned " + data.layerCount + " " + data.source + " sheet(s). " +
      (summary.errors > 0 ? (summary.errors + " error(s), " + summary.warnings + " warning(s).") :
        (summary.warnings > 0 ? (summary.warnings + " warning(s).") : "Preflight passed."));
    setStatus(msg, summary.errors > 0 ? "error" : "success");
  }

  // --- Preflight fix / locate actions ---

  function hostCall(expr, onResult) {
    withHost(function () {
      cs.evalScript(expr, function (reply) {
        var data = null;
        if (reply && reply !== "EvalScript error.") {
          try { data = JSON.parse(reply); } catch (e) { data = null; }
        }
        onResult(data, reply);
      });
    });
  }

  function handleFix(fix) {
    var expr;
    if (fix.action === "renameSpot") {
      expr = "asp_renameSpot(" + quoteScriptString(fix.from) + "," + quoteScriptString(fix.to) + ")";
    } else if (fix.action === "setSpotCmyk") {
      expr = "asp_setSpotCmyk(" + quoteScriptString(fix.name) + "," +
        fix.c + "," + fix.m + "," + fix.y + "," + fix.k + ")";
    } else {
      return;
    }
    setStatus("Applying fix...");
    hostCall(expr, function (data, reply) {
      if (!data || !data.ok) {
        setStatus("Fix failed: " + ((data && data.error) || String(reply)), "error");
        return;
      }
      setStatus("Fixed. Re-running preflight...", "success");
      runPreflight();
    });
  }

  function handleLocate(locate) {
    if (locate.kind !== "spot") { return; }
    setStatus("Selecting objects using '" + locate.name + "'...");
    hostCall("asp_selectSpotUsers(" + quoteScriptString(locate.name) + ")", function (data, reply) {
      if (!data || !data.ok) {
        setStatus("Select failed: " + ((data && data.error) || String(reply)), "error");
        return;
      }
      setStatus(data.count > 0 ?
        ("Selected " + data.count + " object(s) using '" + locate.name + "'.") :
        ("No objects use '" + locate.name + "' (it may be an unused swatch)."),
        data.count > 0 ? "success" : "");
    });
  }

  function handleInstallSwatches() {
    setStatus("Installing material swatches...");
    hostCall("asp_installMaterialSwatches()", function (data, reply) {
      if (!data || !data.ok) {
        setStatus("Install failed: " + ((data && data.error) || String(reply)), "error");
        return;
      }
      setStatus("Swatches: " + data.added + " added, " + data.updated + " corrected. Re-running preflight...", "success");
      runPreflight();
    });
  }

  // --- Usage report ---

  var lastReportCsv = "";

  function handleReport() {
    setStatus("Building usage report...");
    hostCall("asp_usageReport(\"auto\")", function (data, reply) {
      if (!data || !data.ok) {
        setStatus("Report failed: " + ((data && data.error) || String(reply)), "error");
        return;
      }
      renderReport(data);
      setStatus("Usage report built.", "success");
    });
  }

  function renderReport(data) {
    var body = $("#reportBody");
    var sum = $("#reportSummary");
    body.innerHTML = "";
    body.className = "report-body";

    var sheets = data.sheets || [];
    var totals = data.totals || [];
    var i;

    var tbl = document.createElement("table");
    tbl.className = "report-table";
    tbl.appendChild(reportRow(["#", "Sheet", "W in", "H in", "Area in²", "Cut in", "Material"], true));
    for (i = 0; i < sheets.length; i += 1) {
      var s = sheets[i];
      tbl.appendChild(reportRow([s.index, s.name, s.widthIn, s.heightIn, s.areaIn, s.cutLengthIn, s.material], false));
    }
    body.appendChild(tbl);

    if (totals.length) {
      var h = document.createElement("div");
      h.className = "report-subhead";
      h.textContent = "Totals by material";
      body.appendChild(h);

      var tt = document.createElement("table");
      tt.className = "report-table";
      tt.appendChild(reportRow(["Material", "Sheets", "Area in²"], true));
      for (i = 0; i < totals.length; i += 1) {
        tt.appendChild(reportRow([totals[i].material, totals[i].sheets, totals[i].areaIn], false));
      }
      body.appendChild(tt);
    }

    lastReportCsv = buildReportCsv(data);
    $("#copyReportBtn").disabled = false;
    if (sum) { sum.textContent = sheets.length + " sheet(s)"; sum.className = "hint-inline"; }
  }

  function reportRow(cells, head) {
    var tr = document.createElement("tr");
    var i;
    for (i = 0; i < cells.length; i += 1) {
      var cell = document.createElement(head ? "th" : "td");
      cell.textContent = String(cells[i]);
      tr.appendChild(cell);
    }
    return tr;
  }

  function csvCell(v) {
    var s = String(v);
    if (s.indexOf(",") >= 0 || s.indexOf("\"") >= 0) {
      s = "\"" + s.replace(/"/g, "\"\"") + "\"";
    }
    return s;
  }

  function buildReportCsv(data) {
    var lines = [];
    var i;
    lines.push("# Usage report — " + (data.docName || ""));
    lines.push(["Sheet #", "Name", "Width in", "Height in", "Area in2", "Cut length in", "Material"].map(csvCell).join(","));
    for (i = 0; i < data.sheets.length; i += 1) {
      var s = data.sheets[i];
      lines.push([s.index, s.name, s.widthIn, s.heightIn, s.areaIn, s.cutLengthIn, s.material].map(csvCell).join(","));
    }
    lines.push("");
    lines.push(["Material", "Sheets", "Total area in2"].map(csvCell).join(","));
    for (i = 0; i < data.totals.length; i += 1) {
      var t = data.totals[i];
      lines.push([t.material, t.sheets, t.areaIn].map(csvCell).join(","));
    }
    return lines.join("\n");
  }

  function handleCopyReport() {
    if (!lastReportCsv) { return; }
    var ta = document.createElement("textarea");
    ta.value = lastReportCsv;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
    document.body.removeChild(ta);
    setStatus(ok ? "Report CSV copied to clipboard." : "Copy failed — select the table manually.", ok ? "success" : "error");
  }

  function renderError(text) {
    var list = $("#stackList");
    list.className = "stack-list empty";
    list.textContent = text;
    setStackMeta("No stack");
    currentStack = null;
  }

  function renderStack(stack) {
    var list = $("#stackList");
    var i;

    list.innerHTML = "";
    list.className = "stack-list";

    setStackMeta(stack.docName + " / " + stack.source + " / " + stack.layerCount);

    if (!stack.layers || stack.layers.length === 0) {
      list.className = "stack-list empty";
      list.textContent = "No stack layers found.";
      return;
    }

    for (i = 0; i < stack.layers.length; i += 1) {
      list.appendChild(renderLayerRow(stack.layers[i], i));
    }
  }

  function renderLayerRow(layer, index) {
    var row = document.createElement("div");
    var title = document.createElement("div");
    var source = document.createElement("span");
    var name = document.createElement("strong");
    var meta = document.createElement("span");

    row.className = "layer-row";
    row.setAttribute("data-index", String(index));

    title.className = "layer-title";
    source.className = "layer-source";
    source.textContent = String(index + 1);
    name.textContent = layer.name || ("Layer " + String(index + 1));
    meta.className = "layer-meta";
    meta.textContent = layer.sourceType + " " + layer.sourceRef + " / " + layer.itemCount + " items";

    title.appendChild(source);
    title.appendChild(name);
    title.appendChild(meta);

    row.appendChild(title);

    return row;
  }

  document.addEventListener("DOMContentLoaded", function () {
    if (typeof CSInterface === "function") {
      cs = new CSInterface();
    }

    $("#pingBtn").addEventListener("click", handlePing);
    $("#scanBtn").addEventListener("click", handleScan);
    $("#installSwatchesBtn").addEventListener("click", handleInstallSwatches);
    $("#reportBtn").addEventListener("click", handleReport);
    $("#copyReportBtn").addEventListener("click", handleCopyReport);
    if (cs) {
      setStatus("Panel loaded. Loading host script...");
      loadHostScript(null);
    } else {
      setStatus("Open this panel from Illustrator.", "error");
    }
  });
})();
