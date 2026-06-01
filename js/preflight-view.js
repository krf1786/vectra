// preflight-view.js - shared renderer for preflight results, used by both the
// Preview panel and the dedicated Preflight panel. ES5-only (CEP CEF).
//
// Renders a grouped, collapsible report: one section per sheet (plus a
// Document section), each with a status chip; groups with errors/warnings open
// by default, clean groups collapsed.

(function (global) {
  "use strict";

  // Optional { onFix(fix), onLocate(locate) } supplied by the host panel.
  var handlers = null;

  function setSummary(summaryEl, summary) {
    if (!summaryEl) { return; }
    if (summary.errors > 0) {
      summaryEl.textContent = summary.errors + " error" + (summary.errors === 1 ? "" : "s") +
        ", " + summary.warnings + " warning" + (summary.warnings === 1 ? "" : "s");
      summaryEl.className = "hint-inline pf-sum-fail";
    } else if (summary.warnings > 0) {
      summaryEl.textContent = summary.warnings + " warning" + (summary.warnings === 1 ? "" : "s");
      summaryEl.className = "hint-inline pf-sum-warn";
    } else {
      summaryEl.textContent = "Passed";
      summaryEl.className = "hint-inline pf-sum-ok";
    }
  }

  function tagText(level) {
    return level === "fail" ? "ERROR" :
      level === "warn" ? "WARN" :
      level === "ok" ? "OK" : "INFO";
  }

  function actionButton(label, cls, onClick) {
    var btn = document.createElement("button");
    btn.className = "pf-action " + cls;
    btn.textContent = label;
    btn.addEventListener("click", function (e) {
      e.preventDefault();
      e.stopPropagation();
      onClick();
    });
    return btn;
  }

  function buildRow(it) {
    var row = document.createElement("div");
    row.className = "pf-row pf-" + (it.level || "info");

    var tag = document.createElement("span");
    tag.className = "pf-tag";
    tag.textContent = tagText(it.level);

    var text = document.createElement("span");
    text.className = "pf-msg";
    text.textContent = it.msg;

    row.appendChild(tag);
    row.appendChild(text);

    if (handlers && (it.fix || it.locate)) {
      var actions = document.createElement("span");
      actions.className = "pf-actions";
      if (it.locate && handlers.onLocate) {
        actions.appendChild(actionButton("Select", "pf-select", function () {
          handlers.onLocate(it.locate);
        }));
      }
      if (it.fix && handlers.onFix) {
        actions.appendChild(actionButton(it.fixLabel || "Fix", "pf-fix", function () {
          handlers.onFix(it.fix);
        }));
      }
      row.appendChild(actions);
    }

    return row;
  }

  function chip(errors, warnings) {
    var span = document.createElement("span");
    if (errors > 0) {
      span.className = "pf-chip pf-chip-fail";
      span.textContent = errors + " error" + (errors === 1 ? "" : "s") +
        (warnings > 0 ? (", " + warnings + " warn") : "");
    } else if (warnings > 0) {
      span.className = "pf-chip pf-chip-warn";
      span.textContent = warnings + " warning" + (warnings === 1 ? "" : "s");
    } else {
      span.className = "pf-chip pf-chip-ok";
      span.textContent = "OK";
    }
    return span;
  }

  function render(boxEl, summaryEl, preflight, actionHandlers) {
    handlers = actionHandlers || null;
    var items = (preflight && preflight.items) ? preflight.items : [];
    var summary = (preflight && preflight.summary) ? preflight.summary : { errors: 0, warnings: 0 };
    var sheets = (preflight && preflight.sheets) ? preflight.sheets : [];
    var i;

    setSummary(summaryEl, summary);

    if (!boxEl) { return; }
    boxEl.innerHTML = "";

    if (!items.length) {
      boxEl.className = "preflight-list empty";
      boxEl.textContent = "No preflight results yet.";
      return;
    }

    boxEl.className = "preflight-list";

    // Sheet number -> display name.
    var nameOf = {};
    for (i = 0; i < sheets.length; i += 1) {
      nameOf[sheets[i].number] = sheets[i].name;
    }

    // Group items by sheet number, preserving first-seen order.
    var groups = {};
    var order = [];
    for (i = 0; i < items.length; i += 1) {
      var key = items[i].sheet || 0;
      if (!groups[key]) { groups[key] = []; order.push(key); }
      groups[key].push(items[i]);
    }
    order.sort(function (a, b) { return a - b; });

    var g;
    for (g = 0; g < order.length; g += 1) {
      var sheetNo = order[g];
      var groupItems = groups[sheetNo];
      var errors = 0;
      var warnings = 0;
      var j;
      for (j = 0; j < groupItems.length; j += 1) {
        if (groupItems[j].level === "fail") { errors += 1; }
        else if (groupItems[j].level === "warn") { warnings += 1; }
      }

      var details = document.createElement("details");
      details.className = "pf-group";
      details.open = (errors > 0 || warnings > 0);

      var head = document.createElement("summary");
      head.className = "pf-group-head";

      var label = document.createElement("span");
      label.className = "pf-group-name";
      if (sheetNo > 0) {
        label.textContent = "Sheet " + sheetNo + (nameOf[sheetNo] ? (" — " + nameOf[sheetNo]) : "");
      } else {
        label.textContent = "Document";
      }

      head.appendChild(label);
      head.appendChild(chip(errors, warnings));
      details.appendChild(head);

      for (j = 0; j < groupItems.length; j += 1) {
        details.appendChild(buildRow(groupItems[j]));
      }

      boxEl.appendChild(details);
    }
  }

  global.ASPPreflightView = { render: render };
})(this);
