// main.js - CEP panel controller.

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
    requiredFns: ["asp_ping", "asp_scanDocument", "asp_renderStack", "asp_exportPreviewPNG"]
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
    applyViewToControls(currentStack.view);
    renderStack(currentStack);
    renderShapeDiagnostics(null);
    setActionsEnabled(true);
    setStatus("Scanned " + currentStack.layerCount + " " + currentStack.source + ".", "success");
  }

  function applyViewToControls(view) {
    if (!view) { return; }
    $("#viewMode").value = view.mode || "isometric";
    $("#viewAngle").value = view.angle;
    $("#viewTilt").value = view.tilt;
    $("#render3d").checked = view.render3d !== false;
  }

  function syncViewFromControls() {
    if (!currentStack) { return; }
    currentStack.view = {
      mode: $("#viewMode").value,
      angle: parseFloat($("#viewAngle").value) || 0,
      tilt: parseFloat($("#viewTilt").value) || 0,
      render3d: $("#render3d").checked
    };
    currentStack.showInfoBox = $("#infoBox").checked;
  }

  function handleRender() {
    if (!currentStack) {
      setStatus("Scan the document before rendering.", "error");
      return;
    }

    syncViewFromControls();
    withHost(function () {
      setBusyActions(true);
      setStatus("Rendering preview artboard...");
      cs.evalScript("asp_renderStack(" + quoteScriptString(JSON.stringify(currentStack)) + ")", function (reply) {
        setBusyActions(false);
        receiveRender(reply);
      });
    });
  }

  function receiveRender(reply) {
    var data;

    if (!reply || reply === "EvalScript error.") {
      setStatus("Render bridge error: " + String(reply), "error");
      return;
    }

    try {
      data = JSON.parse(reply);
    } catch (e) {
      setStatus("Render returned invalid JSON.", "error");
      return;
    }

    if (!data.ok) {
      setStatus(data.error || "Render failed.", "error");
      return;
    }

    renderShapeDiagnostics(data.shapes);
    renderPreflight(data.preflight);
    setStatus("Rendered artboard " + data.artboardIndex + ": " + data.artboardName + ". " + shapeSummary(data.shapes), "success");
  }

  function renderPreflight(preflight) {
    ASPPreflightView.render($("#preflightList"), $("#preflightSummary"), preflight);
  }

  function shapeSummary(shapes) {
    var cut = 0;
    var largest = 0;
    var rect = 0;
    var i;

    if (!shapes || !shapes.length) { return ""; }

    for (i = 0; i < shapes.length; i += 1) {
      if (shapes[i].shape === "cutline") { cut += 1; }
      else if (shapes[i].shape === "largest") { largest += 1; }
      else { rect += 1; }
    }

    return "Shapes: " + cut + " cutline, " + largest + " largest-path, " + rect + " rectangle.";
  }

  function renderShapeDiagnostics(shapes) {
    var box = $("#shapeDiag");
    var i;
    var d;
    var row;
    var label;
    var status;

    if (!box) { return; }

    box.innerHTML = "";

    if (!shapes || !shapes.length) {
      box.className = "shape-diag empty";
      box.textContent = "No shape diagnostics yet.";
      return;
    }

    box.className = "shape-diag";

    for (i = 0; i < shapes.length; i += 1) {
      d = shapes[i];
      row = document.createElement("div");
      row.className = "shape-row shape-" + (d.shape || "rectangle");

      label = document.createElement("span");
      label.className = "shape-name";
      label.textContent = d.index + ". " + (d.name || "");

      status = document.createElement("span");
      status.className = "shape-status";
      if (d.shape === "cutline") {
        status.textContent = "cutline ✓ " + (d.via || "");
      } else if (d.shape === "largest") {
        status.textContent = "largest closed path — " + (d.reason || "");
      } else {
        status.textContent = "rectangle — " + (d.reason || "");
      }

      row.appendChild(label);
      row.appendChild(status);

      if (d.fingerprint) {
        var fp = document.createElement("span");
        fp.className = "shape-status";
        fp.textContent = "geom: " + d.fingerprint;
        row.appendChild(fp);
      }

      box.appendChild(row);
    }
  }

  function handleExport() {
    if (!currentStack) {
      setStatus("Scan the document before exporting.", "error");
      return;
    }

    syncViewFromControls();
    withHost(function () {
      setBusyActions(true);
      setStatus("Exporting preview PNG...");
      cs.evalScript("asp_exportPreviewPNG(" + quoteScriptString(JSON.stringify(currentStack)) + ")", function (reply) {
        setBusyActions(false);
        receiveExport(reply);
      });
    });
  }

  function receiveExport(reply) {
    var data;

    if (!reply || reply === "EvalScript error.") {
      setStatus("Export bridge error: " + String(reply), "error");
      return;
    }

    try {
      data = JSON.parse(reply);
    } catch (e) {
      setStatus("Export returned invalid JSON.", "error");
      return;
    }

    if (!data.ok) {
      setStatus(data.error || "Export failed.", "error");
      return;
    }

    setStatus("Exported PNG: " + data.path, "success");
  }

  function setActionsEnabled(enabled) {
    $("#renderBtn").disabled = !enabled;
    $("#exportBtn").disabled = !enabled;
  }

  function setBusyActions(busy) {
    $("#scanBtn").disabled = busy;
    $("#renderBtn").disabled = busy || !currentStack;
    $("#exportBtn").disabled = busy || !currentStack;
  }

  function renderError(text) {
    var list = $("#stackList");
    list.className = "stack-list empty";
    list.textContent = text;
    setStackMeta("No stack");
    currentStack = null;
    setActionsEnabled(false);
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
    $("#renderBtn").addEventListener("click", handleRender);
    $("#exportBtn").addEventListener("click", handleExport);
    $("#stackList").addEventListener("change", handleStackChange);
    $("#viewMode").addEventListener("change", syncViewFromControls);
    $("#viewAngle").addEventListener("change", syncViewFromControls);
    $("#viewTilt").addEventListener("change", syncViewFromControls);
    $("#infoBox").addEventListener("change", syncViewFromControls);
    if (cs) {
      setStatus("Panel loaded. Loading host script...");
      loadHostScript(null);
    } else {
      setStatus("Open this panel from Illustrator.", "error");
    }
  });
})();
