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
      "asp_selectSpotUsers", "asp_usageReport", "asp_renderAlignmentOverlay",
      "asp_releaseAllClipMasks", "asp_fixOverprint", "asp_exportPerSheet",
      "asp_removeDuplicatePaths", "asp_closeOpenCutPaths", "asp_addRegistrationMarks",
      "asp_createWhiteUnderbase", "asp_exportCutFile",
      "asp_createClearLayer", "asp_createLayerFiles",
      "asp_createProductionLayers", "asp_createLaserDocument",
      "asp_copySpotToNewArtboard", "asp_separateLayers",
      "asp_promptMimakiJob", "asp_generateMimakiReport",
      "asp_activeDocumentPdfSourceInfo", "asp_renameArtboardsFromNames",
      "asp_renameArtboardsFromPlacedPDFs", "asp_groupEachArtboard"
    ]
  });
  var cs = bridge.cs;

  function quoteScriptString(value) { return bridge.quote(value); }
  function loadHostScript(done) { bridge.loadHost(done); }
  function withHost(fn) { bridge.withHost(fn); }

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
    setStatus("Scanned " + currentStack.layerCount + " " + currentStack.source + ".", "success");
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

        // Spot colors are clickable: click selects every object using that spot;
        // the "→ AB" button copies this sheet's spot objects to a new artboard.
        if (col.type === "spot" && col.name) {
          chip.classList.add("clickable");
          chip.title = "Click to select objects using '" + col.name + "'";
          (function (spotName) {
            chip.addEventListener("click", function () { handleSelectSpot(spotName); });
          })(col.name);

          var copyBtn = document.createElement("button");
          copyBtn.className = "chip-copy";
          copyBtn.textContent = "→ AB";
          copyBtn.title = "Copy this sheet's '" + col.name + "' objects to a new artboard";
          (function (spotName, rect) {
            copyBtn.addEventListener("click", function (ev) {
              ev.stopPropagation();
              handleCopySpotToArtboard(spotName, rect);
            });
          })(col.name, sheet.boundsRect);
          chip.appendChild(copyBtn);
        }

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
    } else if (fix.action === "setOverprint") {
      expr = "asp_fixOverprint(" + quoteScriptString(fix.target) + "," + quoteScriptString(fix.which) + ")";
    } else if (fix.action === "removeDuplicates") {
      expr = "asp_removeDuplicatePaths()";
    } else if (fix.action === "closeCutPaths") {
      expr = "asp_closeOpenCutPaths()";
    } else {
      return;
    }
    setStatus("Applying fix...");
    hostCall(expr, function (data, reply) {
      if (!data || !data.ok) {
        setStatus("Fix failed: " + ((data && data.error) || String(reply)), "error");
        return;
      }
      if (fix.action === "closeCutPaths" && data.flagged > 0) {
        setStatus("Closed " + (data.closed || 0) + " cut path(s); " + data.flagged +
          " left open (gap too large — close by hand). Re-running preflight...", "error");
      } else if (fix.action === "renameSpot" && fix.to === "CutContour" && data.styled > 0) {
        setStatus("Renamed to CutContour; applied 0.25 pt magenta stroke to " + data.styled + " path(s). Re-running preflight...", "success");
      } else {
        setStatus("Fixed. Re-running preflight...", "success");
      }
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

  function handleSelectSpot(name) {
    setStatus("Selecting objects using '" + name + "'...");
    hostCall("asp_selectSpotUsers(" + quoteScriptString(name) + ")", function (data, reply) {
      if (!data || !data.ok) {
        setStatus("Select failed: " + ((data && data.error) || String(reply)), "error");
        return;
      }
      setStatus(data.count > 0 ?
        ("Selected " + data.count + " object(s) using '" + name + "'.") :
        ("No objects use '" + name + "' (it may be an unused swatch)."),
        data.count > 0 ? "success" : "");
    });
  }

  function handleCopySpotToArtboard(name, rect) {
    if (!rect || rect.length < 4) {
      setStatus("Copy failed: missing sheet bounds — re-scan first.", "error");
      return;
    }
    setStatus("Copying '" + name + "' to a new artboard...");
    var expr = "asp_copySpotToNewArtboard(" + quoteScriptString(name) + "," +
      Number(rect[0]) + "," + Number(rect[1]) + "," + Number(rect[2]) + "," + Number(rect[3]) + ")";
    hostCall(expr, function (data, reply) {
      if (!data || !data.ok) {
        setStatus("Copy failed: " + ((data && data.error) || String(reply)), "error");
        return;
      }
      setStatus("Copied " + data.count + " object(s) to new artboard '" + data.artboardName + "'.", "success");
    });
  }

  function handleExportCut() {
    setStatus("Exporting cut file...");
    hostCall("asp_exportCutFile()", function (data, reply) {
      if (!data || !data.ok) {
        if (data && data.cancelled) { setStatus("Cut file export cancelled."); return; }
        setStatus("Cut file export failed: " + ((data && data.error) || String(reply)), "error");
        return;
      }
      setStatus("Cut file saved (" + data.count + " object(s)): " + data.path, "success");
    });
  }

  function handleCreateLaserDocument() {
    setStatus("Creating laser document from the active document...");
    hostCall("asp_createLaserDocument()", function (data, reply) {
      if (!data || !data.ok) {
        setStatus("Laser document failed: " + ((data && data.error) || String(reply)), "error");
        return;
      }
      setStatus("Created laser document with " + data.registerCount + " black mark(s) and " +
        data.cutCount + " CutContour object(s). Black marks are hidden in the print document.", "success");
    });
  }

  function handleExportSheets() {
    setStatus("Exporting per-sheet PDFs...");
    hostCall("asp_exportPerSheet()", function (data, reply) {
      if (!data || !data.ok) {
        setStatus("Export failed: " + ((data && data.error) || String(reply)), "error");
        return;
      }
      setStatus("Exported " + data.count + " PDF(s) to: " + data.folder, "success");
    });
  }

  function handleClearLayer() {
    setStatus("Creating clear layer...");
    hostCall("asp_createClearLayer()", function (data, reply) {
      if (!data || !data.ok) {
        setStatus("Clear layer failed: " + ((data && data.error) || String(reply)), "error");
        return;
      }
      var msg = "Clear layer created from " + data.count + " object(s).";
      if (data.offsetApplied === false) { msg += " (Offset couldn't be applied — check the shape.)"; }
      setStatus(msg, data.offsetApplied === false ? "error" : "success");
    });
  }

  function handleCreateLayerFiles() {
    var baseName = ($("#layerFileBaseName").value || "").trim();
    setStatus("Exporting print-pass files...");
    hostCall("asp_createLayerFiles(" + quoteScriptString(baseName) + ")", function (data, reply) {
      if (!data || !data.ok) {
        setStatus("Pass export failed: " + ((data && data.error) || String(reply)), "error");
        return;
      }
      setStatus("Exported " + data.created.length + " pass file(s) in print order to: " + data.folder, "success");
    });
  }

  function handleMimakiReport() {
    setStatus("Opening job details...");
    hostCall("asp_promptMimakiJob()", function (details, reply) {
      if (!details || !details.ok) {
        if (details && details.cancelled) { setStatus("Mimaki report cancelled."); return; }
        setStatus("Job details failed: " + ((details && details.error) || String(reply)), "error");
        return;
      }
      setStatus("Generating Mimaki job report...");
      hostCall("asp_generateMimakiReport(" + quoteScriptString(JSON.stringify(details.job)) + ")", function (data, reportReply) {
        if (!data || !data.ok) {
          setStatus("Mimaki report failed: " + ((data && data.error) || String(reportReply)), "error");
          return;
        }
        setStatus("Created two-page Mimaki report: " + data.path, "success");
      });
    });
  }

  function handleSeparateLayers() {
    setStatus("Separating into print layers...");
    hostCall("asp_separateLayers()", function (data, reply) {
      if (!data || !data.ok) {
        setStatus("Separation failed: " + ((data && data.error) || String(reply)), "error");
        return;
      }
      var L = data.layers || {};
      var parts = [];
      if (L.white) { parts.push("White " + L.white); }
      if (L.clearBase) { parts.push("Clear base " + L.clearBase); }
      if (L.color) { parts.push("Color " + L.color); }
      if (L.clearTop) { parts.push("Clear top " + L.clearTop); }
      var made = parts.length;
      var msg = "Separated " + data.considered + " object(s) into " + made +
        " artboard(s): " + (parts.join(", ") || "none") + ".";
      if (data.images > 0) {
        msg += " " + data.images + " image(s) replaced with bounding boxes — review those areas.";
      }
      setStatus(msg, "success");
    });
  }

  function handleWhiteUnderbase() {
    setStatus("Creating white underbase...");
    hostCall("asp_createWhiteUnderbase()", function (data, reply) {
      if (!data || !data.ok) {
        setStatus("White underbase failed: " + ((data && data.error) || String(reply)), "error");
        return;
      }
      var msg = "White underbase created from " + data.count + " object(s).";
      if (data.offsetApplied === false) { msg += " (Offset couldn't be applied — check the shape.)"; }
      setStatus(msg, data.offsetApplied === false ? "error" : "success");
    });
  }

  function handleRegMarks() {
    var mode = ($("#regMarksMode").value || "both");
    setStatus("Adding registration marks...");
    hostCall("asp_addRegistrationMarks(" + quoteScriptString(mode) + ")", function (data, reply) {
      if (!data || !data.ok) {
        setStatus("Registration marks failed: " + ((data && data.error) || String(reply)), "error");
        return;
      }
      setStatus("Added " + data.count + " " + data.modeLabel + " around " +
        data.artWidthIn + " x " + data.artHeightIn + " in artwork on artboard " + data.artboard + ".", "success");
    });
  }

  function handleCreateProductionLayers() {
    setStatus("Creating CutContour and White layers...");
    hostCall("asp_createProductionLayers()", function (data, reply) {
      if (!data || !data.ok) {
        setStatus("Layer creation failed: " + ((data && data.error) || String(reply)), "error");
        return;
      }
      setStatus(data.created > 0 ?
        ("Created " + data.created + " layer(s); CutContour is in front and White is behind.") :
        "CutContour and White layers already exist.", "success");
    });
  }

  function handleCheckDuplicates() {
    setStatus("Checking for duplicate paths...");
    hostCall("asp_removeDuplicatePaths()", function (data, reply) {
      if (!data || !data.ok) {
        setStatus("Duplicate check failed: " + ((data && data.error) || String(reply)), "error");
        return;
      }
      setStatus(data.removed > 0 ?
        ("Removed " + data.removed + " duplicate path(s). Undo with Cmd+Z.") :
        "No duplicate paths found.", data.removed > 0 ? "success" : "");
    });
  }

  function handleReleaseMasks() {
    setStatus("Releasing clipping masks...");
    hostCall("asp_releaseAllClipMasks()", function (data, reply) {
      if (!data || !data.ok) {
        setStatus("Release failed: " + ((data && data.error) || String(reply)), "error");
        return;
      }
      var msg = "Released " + data.released + " clipping mask(s).";
      if (data.remaining > 0) {
        msg = "Released " + data.released + ", but " + data.remaining +
          " remain (locked/hidden items or nested too deep).";
      }
      setStatus(msg, data.remaining > 0 ? "error" : "success");
    });
  }

  function handleAlign() {
    var cutOnly = $("#alignCutOnly").checked;
    setStatus("Stacking artboards into alignment overlay...");
    hostCall("asp_renderAlignmentOverlay(" + (cutOnly ? "true" : "false") + ")", function (data, reply) {
      if (!data || !data.ok) {
        setStatus("Alignment overlay failed: " + ((data && data.error) || String(reply)), "error");
        return;
      }
      if (data.paths === 0) {
        setStatus("Stacked " + data.layers + " layer(s) but found 0 " +
          (data.cutOnly ? "cut paths (no CutContour spots?)" : "vector paths") + ".", "error");
        return;
      }
      setStatus("Stacked " + data.layers + " layer(s), " + data.paths + " path(s) onto '" +
        data.artboardName + "'.", "success");
    });
  }

  function handleRenameResult(data, reply, fallbackLabel) {
    if (!data || !data.ok) {
      setStatus("Rename failed: " + ((data && data.error) || String(reply)), "error");
      return;
    }

    if (data.renamed === 0) {
      setStatus(fallbackLabel || "No artboards renamed. The combined PDF did not expose source file names.", "error");
      return;
    }

    var msg = "Renamed " + data.renamed + " artboard" + (data.renamed === 1 ? "" : "s") + ".";
    if (data.skipped > 0) {
      msg += " Skipped " + data.skipped + ".";
    }
    setStatus(msg, "success");
  }

  function handleRenameFromPlacedPdfs(fallbackLabel) {
    hostCall("asp_renameArtboardsFromPlacedPDFs()", function (data, reply) {
      handleRenameResult(data, reply, fallbackLabel);
    });
  }

  function handleRenameArtboards() {
    setStatus("Reading combined PDF source names...");
    hostCall("asp_activeDocumentPdfSourceInfo()", function (info, infoReply) {
      var names = [];
      var fallback = "No PDF source names found. If the combined PDF has no bookmark/source titles, JPlak cannot recover the original file names after Illustrator embeds the pages.";

      if (!info || !info.ok) {
        setStatus("Could not read active document info: " + ((info && info.error) || String(infoReply)), "error");
        return;
      }

      if (info.path && /\.pdf$/i.test(info.path)) {
        names = readCombinedPdfNames(info.path, info.artboards || 0, info.name || "");
      }

      if (!names.length) {
        setStatus("No source names found in the combined PDF; trying linked PDF fallback...");
        handleRenameFromPlacedPdfs(fallback);
        return;
      }

      setStatus("Renaming artboards from combined PDF names...");
      hostCall("asp_renameArtboardsFromNames(" + quoteScriptString(JSON.stringify(names)) + ")", function (data, reply) {
        handleRenameResult(data, reply, null);
      });
    });
  }

  function handleGroupArtboards() {
    setStatus("Grouping artwork on each artboard...");
    hostCall("asp_groupEachArtboard()", function (data, reply) {
      if (!data || !data.ok) {
        setStatus("Grouping failed: " + ((data && data.error) || String(reply)), "error");
        return;
      }

      var handled = data.grouped + data.alreadyGrouped;
      if (handled === 0) {
        setStatus("No visible, unlocked artwork was found on any artboard.", "error");
        return;
      }

      var msg = "Grouped " + data.grouped + " artboard" + (data.grouped === 1 ? "" : "s") + ".";
      if (data.alreadyGrouped > 0) {
        msg += " " + data.alreadyGrouped + " already " +
          (data.alreadyGrouped === 1 ? "had one group." : "had a single group.");
      }
      if (data.skipped > 0) {
        msg += " " + data.skipped + " empty or locked.";
      }
      setStatus(msg, "success");
    });
  }

  function readCombinedPdfNames(pdfPath, limit, docName) {
    var fs;
    var text;
    try {
      if (typeof require !== "function") { return []; }
      fs = require("fs");
      text = fs.readFileSync(pdfPath).toString("binary");
    } catch (e) {
      return [];
    }

    var out = extractPdfTitles(text);
    var docBase = cleanPdfSourceName(docName || pdfPath);
    if (docBase) {
      out = out.filter(function (name) { return name !== docBase; });
    }
    if (limit > 1 && out.length <= 1) {
      return [];
    }
    if (limit && out.length > limit) {
      out = out.slice(0, limit);
    }
    return out;
  }

  function extractPdfTitles(text) {
    var names = [];
    var seen = {};
    var re = /\/Title\s*(\((?:\\.|[^\\)])*\)|<([0-9A-Fa-f\s]+)>)/g;
    var m;
    while ((m = re.exec(text)) !== null) {
      var decoded = m[2] ? decodePdfHexString(m[2]) : decodePdfLiteralString(m[1]);
      var clean = cleanPdfSourceName(decoded);
      if (!clean || seen[clean]) { continue; }
      seen[clean] = true;
      names.push(clean);
    }
    return names;
  }

  function cleanPdfSourceName(name) {
    var clean = String(name || "").replace(/^\s+|\s+$/g, "");
    if (!clean) { return ""; }
    clean = clean.replace(/\\/g, "/");
    clean = clean.substring(clean.lastIndexOf("/") + 1);
    clean = clean.replace(/\.pdf$/i, "");
    clean = clean.replace(/[\r\n\t]/g, " ").replace(/\s+/g, " ").replace(/^\s+|\s+$/g, "");
    return clean;
  }

  function decodePdfLiteralString(raw) {
    var s = String(raw || "");
    var bytes = [];
    var i = 1; // skip opening (
    var end = Math.max(1, s.length - 1);
    while (i < end) {
      var ch = s.charAt(i);
      if (ch === "\\") {
        i += 1;
        if (i >= end) { break; }
        ch = s.charAt(i);
        if (ch === "n") { bytes.push(10); }
        else if (ch === "r") { bytes.push(13); }
        else if (ch === "t") { bytes.push(9); }
        else if (ch === "b") { bytes.push(8); }
        else if (ch === "f") { bytes.push(12); }
        else if (/[0-7]/.test(ch)) {
          var oct = ch;
          var k;
          for (k = 0; k < 2 && i + 1 < end && /[0-7]/.test(s.charAt(i + 1)); k += 1) {
            i += 1;
            oct += s.charAt(i);
          }
          bytes.push(parseInt(oct, 8));
        } else if (ch === "\r" || ch === "\n") {
          if (ch === "\r" && i + 1 < end && s.charAt(i + 1) === "\n") { i += 1; }
        } else {
          bytes.push(ch.charCodeAt(0) & 255);
        }
      } else {
        bytes.push(ch.charCodeAt(0) & 255);
      }
      i += 1;
    }
    return bytesToString(bytes);
  }

  function decodePdfHexString(hex) {
    var clean = String(hex || "").replace(/\s+/g, "");
    var bytes = [];
    var i;
    if (clean.length % 2 === 1) { clean += "0"; }
    for (i = 0; i < clean.length; i += 2) {
      bytes.push(parseInt(clean.substr(i, 2), 16));
    }
    return bytesToString(bytes);
  }

  function bytesToString(bytes) {
    var i;
    if (bytes.length >= 2 && bytes[0] === 254 && bytes[1] === 255) {
      var chars = [];
      for (i = 2; i + 1 < bytes.length; i += 2) {
        chars.push(String.fromCharCode((bytes[i] << 8) + bytes[i + 1]));
      }
      return chars.join("");
    }
    try {
      if (typeof Buffer !== "undefined") {
        return Buffer.from(bytes).toString("utf8");
      }
    } catch (e) {}

    var out = "";
    for (i = 0; i < bytes.length; i += 1) {
      out += String.fromCharCode(bytes[i]);
    }
    return out;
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

  // --- Nesting (rectangle bin-packing, MaxRects BSSF with optional rotation) ---

  function nestIntersects(a, b) {
    return !(b.x >= a.x + a.w || b.x + b.w <= a.x || b.y >= a.y + a.h || b.y + b.h <= a.y);
  }

  function nestSplit(fr, u) {
    if (!nestIntersects(fr, u)) { return [fr]; }
    var res = [];
    if (u.x > fr.x) { res.push({ x: fr.x, y: fr.y, w: u.x - fr.x, h: fr.h }); }
    if (u.x + u.w < fr.x + fr.w) { res.push({ x: u.x + u.w, y: fr.y, w: (fr.x + fr.w) - (u.x + u.w), h: fr.h }); }
    if (u.y > fr.y) { res.push({ x: fr.x, y: fr.y, w: fr.w, h: u.y - fr.y }); }
    if (u.y + u.h < fr.y + fr.h) { res.push({ x: fr.x, y: u.y + u.h, w: fr.w, h: (fr.y + fr.h) - (u.y + u.h) }); }
    return res;
  }

  function nestPrune(list) {
    var out = [];
    var i;
    var j;
    for (i = 0; i < list.length; i += 1) {
      var a = list[i];
      if (a.w <= 1e-6 || a.h <= 1e-6) { continue; }
      var contained = false;
      for (j = 0; j < list.length; j += 1) {
        if (i === j) { continue; }
        var b = list[j];
        if (a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h) {
          if (!(a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h) || i > j) { contained = true; break; }
        }
      }
      if (!contained) { out.push(a); }
    }
    return out;
  }

  // Fill ONE bin. parts are taken in the given order (caller pre-sorts); each
  // is placed into its best-fit free rect (MaxRects BSSF), and any that don't
  // fit are returned in `remaining` for the next bin.
  function packBin(parts, W, H, rot) {
    var free = [{ x: 0, y: 0, w: W, h: H }];
    var placed = [];
    var remaining = [];
    var i;
    var f;
    var s;
    for (i = 0; i < parts.length; i += 1) {
      var p = parts[i];
      var bestF = -1;
      var b1 = Infinity;
      var b2 = Infinity;
      var brot = false;
      for (f = 0; f < free.length; f += 1) {
        var fr = free[f];
        if (p.w <= fr.w && p.h <= fr.h) {
          var s1 = Math.min(fr.w - p.w, fr.h - p.h);
          var s2 = Math.max(fr.w - p.w, fr.h - p.h);
          if (s1 < b1 || (s1 === b1 && s2 < b2)) { b1 = s1; b2 = s2; bestF = f; brot = false; }
        }
        if (rot && p.h <= fr.w && p.w <= fr.h) {
          var r1 = Math.min(fr.w - p.h, fr.h - p.w);
          var r2 = Math.max(fr.w - p.h, fr.h - p.w);
          if (r1 < b1 || (r1 === b1 && r2 < b2)) { b1 = r1; b2 = r2; bestF = f; brot = true; }
        }
      }
      if (bestF < 0) { remaining.push(p); continue; }
      var sel = free[bestF];
      var node = { x: sel.x, y: sel.y, w: brot ? p.h : p.w, h: brot ? p.w : p.h };
      placed.push(node);
      var nf = [];
      for (f = 0; f < free.length; f += 1) {
        var sp = nestSplit(free[f], node);
        for (s = 0; s < sp.length; s += 1) { nf.push(sp[s]); }
      }
      free = nestPrune(nf);
    }
    return { placed: placed, remaining: remaining };
  }

  function nestParts(parts, W, H, rot) {
    var pool = [];
    var oversized = 0;
    var i;
    for (i = 0; i < parts.length; i += 1) {
      var p = parts[i];
      var fits = (p.w <= W && p.h <= H) || (rot && p.h <= W && p.w <= H);
      if (fits) { pool.push(p); } else { oversized += 1; }
    }
    // Largest-first improves packing quality.
    pool.sort(function (a, b) { return (b.w * b.h) - (a.w * a.h); });
    var sheets = 0;
    var guard = 0;
    var layouts = [];
    var LAYOUT_CAP = 24; // collect placements for at most this many sheets (drawing)
    while (pool.length && guard < 100000) {
      guard += 1;
      var r = packBin(pool, W, H, rot);
      if (r.placed.length === 0) { break; }
      sheets += 1;
      if (layouts.length < LAYOUT_CAP) { layouts.push(r.placed); }
      pool = r.remaining;
    }
    return { sheets: sheets, oversized: oversized, layouts: layouts };
  }

  // Build a scaled SVG diagram of one stock sheet's packed parts.
  function nestingSvg(placements, W, H, gap, scale) {
    var ns = "http://www.w3.org/2000/svg";
    var svg = document.createElementNS(ns, "svg");
    svg.setAttribute("class", "nest-svg");
    svg.setAttribute("width", String(Math.round(W * scale)));
    svg.setAttribute("height", String(Math.round(H * scale)));
    svg.setAttribute("viewBox", "0 0 " + W + " " + H);

    var bg = document.createElementNS(ns, "rect");
    bg.setAttribute("x", "0");
    bg.setAttribute("y", "0");
    bg.setAttribute("width", String(W));
    bg.setAttribute("height", String(H));
    bg.setAttribute("class", "nest-sheet");
    svg.appendChild(bg);

    var i;
    for (i = 0; i < placements.length; i += 1) {
      var p = placements[i];
      var rw = Math.max(0, p.w - gap);
      var rh = Math.max(0, p.h - gap);
      var r = document.createElementNS(ns, "rect");
      r.setAttribute("x", String(p.x));
      r.setAttribute("y", String(p.y));
      r.setAttribute("width", String(rw));
      r.setAttribute("height", String(rh));
      r.setAttribute("class", "nest-part");
      svg.appendChild(r);
    }
    return svg;
  }

  function handleNesting() {
    var W = parseFloat($("#stockW").value) || 0;
    var H = parseFloat($("#stockH").value) || 0;
    var gap = parseFloat($("#nestGap").value) || 0;
    var qty = parseInt($("#nestQty").value, 10) || 1;
    var rot = $("#nestRotate").checked;
    if (W <= 0 || H <= 0) {
      setStatus("Enter a valid stock sheet size.", "error");
      return;
    }
    if (qty < 1) { qty = 1; }
    setStatus("Calculating nesting...");
    hostCall("asp_usageReport(\"auto\")", function (data, reply) {
      if (!data || !data.ok) {
        setStatus("Nesting failed: " + ((data && data.error) || String(reply)), "error");
        return;
      }
      renderNesting(data, W, H, gap, qty, rot);
    });
  }

  function renderNesting(data, W, H, gap, qty, rot) {
    var body = $("#nestingBody");
    var sum = $("#nestingSummary");
    body.innerHTML = "";
    body.className = "report-body";

    // Single material: pool every part (repeated by quantity) onto one stock.
    var parts = [];
    var areaSum = 0;
    var i;
    var q;
    for (i = 0; i < data.sheets.length; i += 1) {
      var s = data.sheets[i];
      for (q = 0; q < qty; q += 1) {
        parts.push({ w: s.widthIn + gap, h: s.heightIn + gap, areaIn: s.areaIn });
        areaSum += s.areaIn;
      }
    }

    var res = nestParts(parts, W, H, rot);
    var util = res.sheets > 0 ? Math.round((areaSum / (res.sheets * W * H)) * 100) : 0;

    var tbl = document.createElement("table");
    tbl.className = "report-table";
    tbl.appendChild(reportRow(["Parts", "Sheets needed", "Util %", "Oversized"], true));
    tbl.appendChild(reportRow([parts.length, res.sheets, util + "%", res.oversized || ""], false));
    body.appendChild(tbl);

    var note = document.createElement("div");
    note.className = "report-subhead";
    note.textContent = "Stock " + W + " x " + H + " in, gap " + gap + " in, qty " + qty +
      (rot ? ", rotation on" : "") +
      (res.oversized ? (" — " + res.oversized + " part(s) too big for stock") : "");
    body.appendChild(note);

    // Visual layouts. Scale so the sheet width fills ~the panel width.
    if (res.layouts && res.layouts.length) {
      var scale = 260 / W;
      var vis = document.createElement("div");
      vis.className = "nest-vis";
      var k;
      for (k = 0; k < res.layouts.length; k += 1) {
        var cell = document.createElement("div");
        cell.className = "nest-cell";
        var lbl = document.createElement("div");
        lbl.className = "nest-sheet-label";
        lbl.textContent = "Sheet " + (k + 1);
        cell.appendChild(lbl);
        cell.appendChild(nestingSvg(res.layouts[k], W, H, gap, scale));
        vis.appendChild(cell);
      }
      body.appendChild(vis);
      if (res.sheets > res.layouts.length) {
        var more = document.createElement("div");
        more.className = "report-subhead";
        more.textContent = "Showing first " + res.layouts.length + " of " + res.sheets + " sheets.";
        body.appendChild(more);
      }
    }

    if (sum) {
      sum.textContent = res.sheets + " sheet(s)";
      sum.className = "hint-inline" + (res.oversized ? " pf-sum-fail" : "");
    }
    setStatus("Nesting: " + res.sheets + " stock sheet(s) for " + parts.length + " part(s)" +
      (res.oversized ? (", " + res.oversized + " oversized") : "") + ".",
      res.oversized ? "error" : "success");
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
    meta.textContent = layer.sourceType + " " + layer.sourceRef;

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

    // Tooltip: show data-tooltip text in floating tip div on button hover.
    var tip = document.getElementById("jplakTip");
    if (tip) {
      document.addEventListener("mouseover", function (e) {
        var el = e.target;
        while (el && el !== document.body) {
          if (el.getAttribute && el.getAttribute("data-tooltip")) {
            tip.textContent = el.getAttribute("data-tooltip");
            tip.classList.add("visible");
            return;
          }
          el = el.parentElement;
        }
        tip.classList.remove("visible");
      });
      document.addEventListener("mouseout", function (e) {
        var to = e.relatedTarget;
        while (to && to !== document.body) {
          if (to.getAttribute && to.getAttribute("data-tooltip")) { return; }
          to = to.parentElement;
        }
        tip.classList.remove("visible");
      });
    }

    $("#scanBtn").addEventListener("click", handleScan);
    $("#preflightBtn").addEventListener("click", function () {
      setStatus("Running preflight...");
      runPreflight();
    });
    $("#exportSheetsBtn").addEventListener("click", handleExportSheets);
    $("#exportCutBtn").addEventListener("click", handleExportCut);
    $("#createLaserDocumentBtn").addEventListener("click", handleCreateLaserDocument);
    $("#releaseMasksBtn").addEventListener("click", handleReleaseMasks);
    $("#checkDuplicatesBtn").addEventListener("click", handleCheckDuplicates);
    $("#whiteUnderbaseBtn").addEventListener("click", handleWhiteUnderbase);
    $("#clearLayerBtn").addEventListener("click", handleClearLayer);
    $("#separateLayersBtn").addEventListener("click", handleSeparateLayers);
    $("#createLayerFilesBtn").addEventListener("click", handleCreateLayerFiles);
    $("#mimakiReportBtn").addEventListener("click", handleMimakiReport);
    $("#regMarksBtn").addEventListener("click", handleRegMarks);
    $("#createProductionLayersBtn").addEventListener("click", handleCreateProductionLayers);
    $("#alignBtn").addEventListener("click", handleAlign);
    $("#renameArtboardsBtn").addEventListener("click", handleRenameArtboards);
    $("#groupArtboardsBtn").addEventListener("click", handleGroupArtboards);
    $("#installSwatchesBtn").addEventListener("click", handleInstallSwatches);
    $("#reportBtn").addEventListener("click", handleReport);
    $("#copyReportBtn").addEventListener("click", handleCopyReport);
    $("#nestBtn").addEventListener("click", handleNesting);
    if (cs) {
      setStatus("Panel loaded. Loading host script...");
      loadHostScript(null);
    } else {
      setStatus("Open this panel from Illustrator.", "error");
    }
  });
})();
