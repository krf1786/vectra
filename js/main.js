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
    requiredFns: ["asp_ping", "asp_scanDocument", "asp_preflightDocument", "asp_sheetColorData"]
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
      var mode = $("#sourceMode").value || "auto";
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
    var mode = $("#sourceMode").value || "auto";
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
    var mode = $("#sourceMode").value || "auto";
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

    ASPPreflightView.render($("#preflightList"), $("#preflightSummary"), data.preflight);

    var summary = (data.preflight && data.preflight.summary) ? data.preflight.summary : { errors: 0, warnings: 0 };
    var msg = "Scanned " + data.layerCount + " " + data.source + " sheet(s). " +
      (summary.errors > 0 ? (summary.errors + " error(s), " + summary.warnings + " warning(s).") :
        (summary.warnings > 0 ? (summary.warnings + " warning(s).") : "Preflight passed."));
    setStatus(msg, summary.errors > 0 ? "error" : "success");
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
    var controls = document.createElement("div");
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

    controls.className = "layer-controls";
    controls.appendChild(makeSelect("Thickness", "thickness", [
      ["0.0625", "1/16\""],
      ["0.125", "1/8\""],
      ["0.25", "1/4\""],
      ["0.5", "1/2\""],
      ["custom", "Custom"]
    ], String(layer.thickness)));
    controls.appendChild(makeNumber("Inches", "customThickness", layer.thickness));
    controls.appendChild(makeSelect("Substrate", "substrate", [
      ["clear", "Clear"],
      ["frosted", "Frosted"],
      ["white", "White"],
      ["black", "Black"],
      ["mirror", "Mirror"]
    ], layer.substrate));

    row.appendChild(title);
    row.appendChild(controls);
    refreshLayerControls(row, layer);

    return row;
  }

  function makeSelect(label, field, options, value) {
    var wrap = document.createElement("label");
    var text = document.createElement("span");
    var select = document.createElement("select");
    var i;

    wrap.className = "field";
    text.textContent = label;
    select.setAttribute("data-field", field);

    for (i = 0; i < options.length; i += 1) {
      var opt = document.createElement("option");
      opt.value = options[i][0];
      opt.textContent = options[i][1];
      select.appendChild(opt);
    }

    select.value = hasOption(select, value) ? value : "custom";
    wrap.appendChild(text);
    wrap.appendChild(select);
    return wrap;
  }

  function makeNumber(label, field, value) {
    var wrap = document.createElement("label");
    var text = document.createElement("span");
    var input = document.createElement("input");

    wrap.className = "field custom-thickness";
    text.textContent = label;
    input.type = "number";
    input.min = "0.01";
    input.step = "0.01";
    input.value = String(value || 0.125);
    input.setAttribute("data-field", field);
    wrap.appendChild(text);
    wrap.appendChild(input);
    return wrap;
  }

  function hasOption(select, value) {
    var i;
    for (i = 0; i < select.options.length; i += 1) {
      if (select.options[i].value === String(value)) {
        return true;
      }
    }
    return false;
  }

  function handleStackChange(evt) {
    var fieldEl = evt.target;
    var row = closest(fieldEl, "layer-row");
    var index;
    var layer;
    var field;

    if (!currentStack || !row || !fieldEl.getAttribute("data-field")) {
      return;
    }

    index = parseInt(row.getAttribute("data-index"), 10);
    layer = currentStack.layers[index];
    field = fieldEl.getAttribute("data-field");

    if (!layer) { return; }

    if (field === "thickness") {
      if (fieldEl.value !== "custom") {
        layer.thickness = parseFloat(fieldEl.value);
        row.querySelector('[data-field="customThickness"]').value = String(layer.thickness);
      }
    } else if (field === "customThickness") {
      layer.thickness = parseFloat(fieldEl.value) || layer.thickness;
      row.querySelector('[data-field="thickness"]').value = "custom";
    } else {
      layer[field] = fieldEl.value;
    }

    refreshLayerControls(row, layer);
    setStatus("Stack settings updated.");
  }

  function refreshLayerControls(row, layer) {
    var thicknessSelect = row.querySelector('[data-field="thickness"]');
    var customWrap = row.querySelector(".custom-thickness");

    if (thicknessSelect && customWrap) {
      customWrap.style.display = thicknessSelect.value === "custom" ? "" : "none";
    }
  }

  function closest(el, className) {
    while (el && el !== document) {
      if ((" " + el.className + " ").indexOf(" " + className + " ") >= 0) {
        return el;
      }
      el = el.parentNode;
    }
    return null;
  }

  document.addEventListener("DOMContentLoaded", function () {
    if (typeof CSInterface === "function") {
      cs = new CSInterface();
    }

    $("#pingBtn").addEventListener("click", handlePing);
    $("#scanBtn").addEventListener("click", handleScan);
    $("#stackList").addEventListener("change", handleStackChange);
    if (cs) {
      setStatus("Panel loaded. Loading host script...");
      loadHostScript(null);
    } else {
      setStatus("Open this panel from Illustrator.", "error");
    }
  });
})();
