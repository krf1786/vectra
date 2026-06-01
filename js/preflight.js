// preflight.js - controller for the standalone Preflight panel.

(function () {
  "use strict";

  function $(sel) { return document.querySelector(sel); }

  function setStatus(msg, type) {
    var el = $("#statusMsg");
    if (el) {
      el.textContent = msg;
      el.className = type || "";
    }
  }

  var bridge = ASPBridge.create({
    onStatus: setStatus,
    requiredFns: ["asp_ping", "asp_scanDocument", "asp_preflightDocument"]
  });

  function handleCheck() {
    var mode = $("#sourceMode").value;
    bridge.withHost(function () {
      setStatus("Running preflight...");
      $("#checkBtn").disabled = true;
      bridge.call("asp_preflightDocument(" + bridge.quote(mode) + ")", function (reply) {
        $("#checkBtn").disabled = false;
        receive(reply);
      });
    });
  }

  function receive(reply) {
    var data;

    if (!reply || reply === "EvalScript error.") {
      setStatus("Bridge error: " + String(reply), "error");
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
    var msg = "Checked " + data.layerCount + " " + data.source + " sheet(s).";
    setStatus(msg, summary.errors > 0 ? "error" : "success");
  }

  document.addEventListener("DOMContentLoaded", function () {
    $("#checkBtn").addEventListener("click", handleCheck);
    if (bridge.available) {
      setStatus("Panel loaded. Loading host script...");
      bridge.loadHost(null);
    } else {
      setStatus("Open this panel from Illustrator.", "error");
    }
  });
})();
