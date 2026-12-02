/*
 * itasks_ui_render.js -- Browser renderer for the Sapl+ iTasks UI implementation
 * (experiments/itasks_ui/ui.spp, editor.spp, generic_editor.spp, layout.spp).
 *
 * Exports window.ITasksUi = { isITasksUi, render, registerWidget }.
 */
(function (global) {
  "use strict";

  let nextDomUid = 1;
  const customWidgets = new Map();

  const DEFAULT_CSS = `
.itasks-ui {
  --itasks-accent: #38bdf8;
  --itasks-error: #e5534b;
  --itasks-border: rgba(127, 127, 127, 0.4);
  --itasks-surface: rgba(127, 127, 127, 0.08);
  --itasks-surface-strong: rgba(127, 127, 127, 0.16);
  font: inherit;
  color: inherit;
  display: flex;
  flex-direction: column;
  gap: 0.7em;
}
.itasks-ui .itasks-panel {
  border: 1px solid var(--itasks-border);
  border-radius: 8px;
  padding: 0.8em 1em;
  background: var(--itasks-surface);
  display: flex;
  flex-direction: column;
  gap: 0.7em;
}
.itasks-ui .itasks-panel-title {
  font-weight: 700;
  font-size: 1.02em;
  border-bottom: 1px solid var(--itasks-border);
  padding-bottom: 0.35em;
}
.itasks-ui fieldset.itasks-rec {
  border: 1px solid var(--itasks-border);
  border-radius: 6px;
  padding: 0.55em 0.85em 0.75em;
  margin: 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 0.5em;
}
.itasks-ui fieldset.itasks-rec > legend {
  font-size: 0.88em;
  font-weight: 600;
  opacity: 0.85;
  padding: 0 0.35em;
}
.itasks-ui .itasks-container {
  display: flex;
  flex-direction: column;
  gap: 0.55em;
}
.itasks-ui .itasks-container.itasks-horizontal,
.itasks-ui .itasks-panel.itasks-horizontal,
.itasks-ui fieldset.itasks-rec.itasks-horizontal {
  flex-direction: row;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 0.7em 1.2em;
}
.itasks-ui .itasks-container-label {
  font-weight: 600;
  font-size: 0.92em;
  opacity: 0.85;
}
.itasks-ui .itasks-field {
  display: grid;
  grid-template-columns: minmax(7.5em, 11em) minmax(0, 1fr);
  align-items: start;
  gap: 0.3em 0.7em;
}
.itasks-ui .itasks-field.itasks-nolabel {
  grid-template-columns: minmax(0, 1fr);
}
.itasks-ui .itasks-field-label {
  padding-top: 0.28em;
  opacity: 0.88;
  font-size: 0.94em;
}
.itasks-ui .itasks-field-ctrl {
  display: flex;
  flex-direction: column;
  gap: 0.22em;
  min-width: 0;
}
.itasks-ui .itasks-hint {
  font-size: 0.82em;
  opacity: 0.68;
}
.itasks-ui .itasks-err {
  color: var(--itasks-error);
  font-size: 0.86em;
  font-weight: 500;
}
.itasks-ui .itasks-err:empty {
  display: none;
}
.itasks-ui input[type="text"],
.itasks-ui input[type="date"],
.itasks-ui textarea,
.itasks-ui select {
  font: inherit;
  color: inherit;
  background: var(--itasks-surface-strong);
  border: 1px solid var(--itasks-border);
  border-radius: 5px;
  padding: 0.28em 0.5em;
  min-width: 11em;
  max-width: 26em;
}
.itasks-ui textarea {
  min-height: 4.5em;
  resize: vertical;
}
.itasks-ui select option {
  color: initial;
}
.itasks-ui input[aria-invalid="true"],
.itasks-ui textarea[aria-invalid="true"],
.itasks-ui select[aria-invalid="true"] {
  border-color: var(--itasks-error);
  outline: 1px solid var(--itasks-error);
}
.itasks-ui .itasks-btnbar,
.itasks-ui .itasks-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5em;
  padding-top: 0.2em;
}
.itasks-ui button {
  font: inherit;
  color: inherit;
  background: var(--itasks-surface-strong);
  border: 1px solid var(--itasks-border);
  border-radius: 5px;
  padding: 0.3em 0.85em;
  cursor: pointer;
}
.itasks-ui button:hover:not(:disabled) {
  border-color: var(--itasks-accent);
}
.itasks-ui button:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.itasks-ui .itasks-btn-sm {
  padding: 0.18em 0.55em;
  font-size: 0.86em;
}
.itasks-ui .itasks-list {
  border: 1px solid var(--itasks-border);
  border-radius: 6px;
  padding: 0.5em 0.7em;
  display: flex;
  flex-direction: column;
  gap: 0.5em;
}
.itasks-ui .itasks-list-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.6em;
}
.itasks-ui .itasks-list-count {
  font-size: 0.88em;
  opacity: 0.78;
}
.itasks-ui .itasks-list-rows {
  display: flex;
  flex-direction: column;
  gap: 0.45em;
}
.itasks-ui .itasks-list-row {
  display: flex;
  align-items: flex-start;
  gap: 0.5em;
  border-left: 3px solid var(--itasks-border);
  padding-left: 0.55em;
}
.itasks-ui .itasks-list-item {
  flex: 1 1 auto;
  min-width: 0;
}
.itasks-ui .itasks-list-ops {
  display: flex;
  gap: 0.25em;
  flex: none;
}
.itasks-ui .itasks-choose,
.itasks-ui .itasks-optional,
.itasks-ui .itasks-pair {
  display: flex;
  flex-direction: column;
  gap: 0.45em;
}
.itasks-ui .itasks-opt-toggle {
  display: inline-flex;
  align-items: center;
  gap: 0.45em;
  font-size: 0.92em;
}
.itasks-ui .itasks-slider-row {
  display: flex;
  align-items: center;
  gap: 0.6em;
}
.itasks-ui .itasks-slider-val {
  font-variant-numeric: tabular-nums;
  min-width: 2.5em;
}
.itasks-ui .itasks-checkgroup {
  display: flex;
  flex-wrap: wrap;
  gap: 0.45em 0.9em;
}
.itasks-ui .itasks-checkgroup label {
  display: inline-flex;
  align-items: center;
  gap: 0.35em;
}
.itasks-ui .itasks-grid {
  border-collapse: collapse;
  width: 100%;
  max-width: 34em;
}
.itasks-ui .itasks-grid th,
.itasks-ui .itasks-grid td {
  border: 1px solid var(--itasks-border);
  padding: 0.3em 0.6em;
  text-align: left;
}
.itasks-ui .itasks-grid tbody tr {
  cursor: pointer;
}
.itasks-ui .itasks-grid tbody tr:hover {
  background: var(--itasks-surface-strong);
}
.itasks-ui .itasks-grid tbody tr[aria-selected="true"] {
  outline: 2px solid var(--itasks-accent);
  background: rgba(56, 189, 248, 0.16);
}
.itasks-ui .itasks-view {
  padding: 0.2em 0;
  white-space: pre-wrap;
}
.itasks-ui .itasks-tablist {
  display: flex;
  overflow-x: auto;
  border-bottom: 1px solid var(--itasks-border);
  gap: 0.25em;
}
.itasks-ui [role="tab"] {
  position: relative;
  flex: none;
  background: transparent;
  border: none;
  border-radius: 5px 5px 0 0;
  padding: 0.45em 0.9em;
}
.itasks-ui [role="tab"][aria-selected="true"] {
  color: var(--itasks-accent);
}
.itasks-ui [role="tab"][aria-selected="true"]::after {
  content: "";
  position: absolute;
  inset: auto 0 0;
  border-block-end: 3px solid var(--itasks-accent);
}
.itasks-ui .itasks-tabpanels {
  display: block;
}
.itasks-ui [role="tabpanel"][hidden] {
  pointer-events: none;
}
.itasks-ui .itasks-tab-body {
  padding: 0.7em 0.3em 0.2em;
}
.itasks-ui .itasks-pikaday {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.45em;
}
.itasks-ui .itasks-mappin-wrap {
  display: flex;
  flex-direction: column;
  gap: 0.4em;
  align-items: flex-start;
}
.itasks-ui .itasks-mappin-grid {
  display: grid;
  grid-template-columns: repeat(10, 1.55em);
  gap: 2px;
}
.itasks-ui .itasks-mappin-cell {
  width: 1.55em;
  height: 1.55em;
  padding: 0;
  font-size: 0.8em;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.itasks-ui .itasks-mappin-cell[aria-pressed="true"] {
  border-color: var(--itasks-accent);
  background: rgba(56, 189, 248, 0.25);
}
.itasks-ui:has(.itasks-app-shell) {
  inline-size: 100%;
  block-size: min(760px, 84dvh);
}
body.appmode .itasks-ui:has(.itasks-app-shell) {
  block-size: 100dvh;
}
.itasks-ui .itasks-app-shell {
  display: flex;
  flex-direction: column;
  inline-size: 100%;
  block-size: 100%;
  min-inline-size: 0;
  min-block-size: 0;
}
.itasks-ui .itasks-app-shell > .itasks-container {
  flex: 1 1 auto;
  min-inline-size: 0;
  min-block-size: 0;
}
.itasks-ui .itasks-split-host {
  display: flex;
  flex-direction: column;
  inline-size: 100%;
  block-size: 100%;
  min-inline-size: 0;
  min-block-size: 0;
}
.itasks-ui .itasks-container.itasks-split-h,
.itasks-ui .itasks-container.itasks-split-v,
.itasks-ui .itasks-panel.itasks-split-h > .itasks-container,
.itasks-ui .itasks-panel.itasks-split-v > .itasks-container {
  display: grid;
  flex: 1 1 auto;
  inline-size: 100%;
  block-size: 100%;
  min-inline-size: 0;
  min-block-size: 0;
  gap: 0.55rem;
}
.itasks-ui .itasks-split-h > *,
.itasks-ui .itasks-split-v > * {
  min-inline-size: 0;
  min-block-size: 0;
  overflow: auto;
  overscroll-behavior: contain;
  scrollbar-gutter: stable;
}
@media (max-width: 860px) {
  .itasks-ui .itasks-split-h {
    grid-template-columns: 1fr !important;
    block-size: auto;
  }
}
.itasks-ui .itasks-panel.itasks-compact {
  padding: 0.5rem 0.65rem;
  gap: 0.45rem;
  min-block-size: 0;
}
.itasks-ui .itasks-panel.itasks-compact > .itasks-panel-title {
  font-size: 0.94em;
  padding-bottom: 0.25rem;
  flex: none;
}
.itasks-ui .itasks-panel.itasks-compact > .itasks-container {
  flex: 1 1 auto;
  min-block-size: 0;
  overflow: auto;
  overscroll-behavior: contain;
}
.itasks-ui .itasks-panel.itasks-compact:has(.itasks-leaflet) > .itasks-container {
  display: flex;
  flex-direction: column;
  overflow: clip;
}
.itasks-ui .itasks-panel.itasks-compact .itasks-grid {
  max-inline-size: 100%;
  font-size: 0.88em;
}
.itasks-ui .itasks-toolbar.itasks-app-toolbar {
  display: flex;
  align-items: safe center;
  flex-wrap: wrap;
  gap: 0.55rem;
  padding: 0.45rem 0.75rem;
  background: var(--itasks-surface);
  border: 1px solid var(--itasks-border);
  border-radius: 8px;
  overflow: visible;
}
.itasks-ui .itasks-app-toolbar > .itasks-container {
  flex-direction: row;
  flex-wrap: wrap;
  align-items: safe center;
  gap: 0.55rem;
  flex: 1 1 auto;
}
.itasks-ui button.itasks-btn-primary {
  background: rgba(56, 189, 248, 0.2);
  border-color: var(--itasks-accent);
  font-weight: 600;
}
.itasks-ui button.itasks-btn-danger {
  border-color: var(--itasks-error);
  color: #ffb4ae;
}
.itasks-ui button.itasks-btn-subtle {
  background: transparent;
}
dialog.itasks-window {
  border: 1px solid var(--itasks-border);
  border-radius: 10px;
  padding: 0.95rem 1.15rem;
  background: var(--bg, #161b22);
  color: inherit;
  inline-size: min(560px, 92dvw);
  max-block-size: 88dvh;
  overflow: auto;
  box-shadow: 0 20px 52px rgba(0, 0, 0, 0.48);
}
dialog.itasks-window[open] {
  display: flex;
  flex-direction: column;
  gap: 0.65rem;
}
dialog.itasks-window:modal {
  overscroll-behavior: contain;
}
dialog.itasks-window::backdrop {
  background: rgba(8, 12, 18, 0.62);
  overflow: hidden;
  overscroll-behavior: contain;
}
.itasks-window-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  border-bottom: 1px solid var(--itasks-border);
  padding-bottom: 0.45rem;
}
.itasks-window-title {
  margin: 0;
  font-size: 1.08em;
  font-weight: 700;
}
.itasks-window-body {
  display: flex;
  flex-direction: column;
  gap: 0.55rem;
}
.itasks-ui .itasks-leaflet {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  inline-size: 100%;
  block-size: 100%;
  min-block-size: 300px;
  border: 1px solid var(--itasks-border);
  border-radius: 6px;
  overflow: hidden;
}
.itasks-ui .itasks-leaflet-canvas {
  flex: 1 1 auto;
  min-block-size: 250px;
  position: relative;
  background: #0d1d2c;
  cursor: crosshair;
}
.itasks-ui .itasks-leaflet-canvas .leaflet-container {
  inline-size: 100%;
  block-size: 100%;
  font: inherit;
}
.itasks-ui .itasks-leaflet-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: safe center;
  justify-content: space-between;
  gap: 0.35rem 0.65rem;
  padding: 0.32rem 0.55rem;
  font-size: 0.82em;
  background: var(--itasks-surface);
  border-top: 1px solid var(--itasks-border);
}
.itasks-ui .itasks-leaflet-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 0.3rem;
}
.itasks-ui .itasks-leaflet-chip {
  font-size: 0.88em;
  padding: 0.14rem 0.45rem;
  border-radius: 999px;
}
.itasks-ui .itasks-leaflet-chip[aria-pressed="true"] {
  border-color: var(--itasks-accent);
  background: rgba(56, 189, 248, 0.24);
  font-weight: 600;
}
.itasks-osm-marker-wrap {
  background: transparent;
  border: none;
}
.itasks-osm-pin {
  padding: 2px 6px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
  white-space: nowrap;
  color: #fff;
  background: #0284c7;
  border: 2px solid #fff;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.45);
  transform: translate(-50%, -50%);
}
.itasks-osm-pin-incident { background: #d97706; }
.itasks-osm-pin-urgent { background: #dc2626; }
.itasks-osm-pin-closed { background: #64748b; }
.itasks-osm-pin-vessel { background: #0d9488; }
.itasks-osm-pin-assigned { background: #2563eb; }
.itasks-osm-pin-selected { outline: 3px solid #facc15; transform: translate(-50%, -50%) scale(1.12); }
`;

  function ensureStyle(doc) {
    if (doc.getElementById("itasks-ui-default-style")) return;
    const st = doc.createElement("style");
    st.id = "itasks-ui-default-style";
    st.textContent = DEFAULT_CSS;
    doc.head.insertBefore(st, doc.head.firstChild);
  }

  function isITasksUi(obj) {
    return Boolean(obj && typeof obj.type === "string" && obj.attributes && typeof obj.attributes === "object" && !obj.k);
  }

  function registerWidget(kind, fn) {
    customWidgets.set(String(kind), fn);
  }

  function clsList(attrs) {
    if (!attrs || !Array.isArray(attrs.class)) return [];
    return attrs.class.map((c) => String(c).replace(/[^A-Za-z0-9_-]/g, "_"));
  }

  function render(container, tree, send) {
    const doc = container.ownerDocument;
    ensureStyle(doc);
    if (!container.__itasksState) {
      container.__itasksState = { byKey: new Map(), tabs: new Map(), pendingFocusEid: null };
    }
    const state = container.__itasksState;
    const ctx = {
      doc,
      send,
      old: state.byKey,
      now: new Map(),
      tabs: state.tabs,
      postRender: []
    };

    let root = container.querySelector(":scope > .itasks-ui");
    if (!root) {
      root = doc.createElement("div");
      root.className = "itasks-ui";
      container.appendChild(root);
    }
    const rendered = renderNode(ctx, tree, "0");
    replaceChildren(root, rendered ? [rendered] : []);
    state.byKey = ctx.now;
    for (const fn of ctx.postRender) fn();
  }

  function replaceChildren(parent, kids) {
    const clean = kids.filter(Boolean);
    clean.forEach((k, i) => {
      const at = parent.childNodes[i];
      if (at !== k) parent.insertBefore(k, at || null);
    });
    while (parent.childNodes.length > clean.length) {
      parent.removeChild(parent.lastChild);
    }
  }

  function reuseEl(ctx, key, sig, make) {
    let el = ctx.old.get(key);
    if (!el || el.__itasksSig !== sig) {
      el = make();
      el.__itasksSig = sig;
    }
    ctx.now.set(key, el);
    return el;
  }

  function setErrorState(ctx, inputEl, errEl, errMsg) {
    if (errMsg) {
      if (!errEl.id) errEl.id = "itasks-err-" + nextDomUid++;
      inputEl.setAttribute("aria-invalid", "true");
      inputEl.setAttribute("aria-describedby", errEl.id);
      if (errEl.textContent !== errMsg) errEl.textContent = errMsg;
    } else {
      inputEl.setAttribute("aria-invalid", "false");
      inputEl.removeAttribute("aria-describedby");
      if (errEl.textContent !== "") errEl.textContent = "";
    }
  }

  function wrapField(ctx, key, attrs, ctrlNode, inputEl, errEl) {
    const label = attrs.label ? String(attrs.label) : "";
    const hint = attrs.hint ? String(attrs.hint) : "";
    const row = reuseEl(ctx, "fld:" + key, "field", () => {
      const d = ctx.doc.createElement("div");
      const lbl = ctx.doc.createElement("label");
      lbl.className = "itasks-field-label";
      const right = ctx.doc.createElement("div");
      right.className = "itasks-field-ctrl";
      const h = ctx.doc.createElement("div");
      h.className = "itasks-hint";
      d._lbl = lbl;
      d._right = right;
      d._hint = h;
      d.append(lbl, right);
      return d;
    });
    row.className = "itasks-field" + (label ? "" : " itasks-nolabel");
    row._lbl.style.display = label ? "" : "none";
    if (label && row._lbl.textContent !== label) row._lbl.textContent = label;
    if (inputEl) {
      if (!inputEl.id) inputEl.id = "itasks-inp-" + nextDomUid++;
      row._lbl.htmlFor = inputEl.id;
    }
    row._hint.style.display = hint ? "" : "none";
    if (hint && row._hint.textContent !== hint) row._hint.textContent = hint;
    const kids = [ctrlNode, hint ? row._hint : null, errEl];
    replaceChildren(row._right, kids);
    return row;
  }

  function applySplitGrid(gridEl, classes, attrs) {
    const track = (s) => {
      if (!s || typeof s !== "object") return "minmax(0, 1fr)";
      if (s.kind === "exact") return Number(s.px || 260) + "px";
      if (s.kind === "wrap") return "auto";
      return `minmax(0, ${Number(s.weight || 1)}fr)`;
    };
    const sizes = Array.isArray(attrs.sizes) ? attrs.sizes : [];
    if (classes.includes("split-h")) {
      gridEl.style.gridTemplateColumns = sizes.length ? sizes.map(track).join(" ") : "repeat(auto-fit, minmax(260px, 1fr))";
      gridEl.style.gridTemplateRows = "";
    } else if (classes.includes("split-v")) {
      gridEl.style.gridTemplateRows = sizes.length ? sizes.map(track).join(" ") : "auto minmax(0, 1fr)";
      gridEl.style.gridTemplateColumns = "";
    } else {
      gridEl.style.gridTemplateColumns = "";
      gridEl.style.gridTemplateRows = "";
    }
  }

  function renderNode(ctx, node, path) {
    if (!node || typeof node !== "object") return null;
    const t = node.type;
    const attrs = node.attributes || {};
    const children = Array.isArray(node.children) ? node.children : [];
    const classes = clsList(attrs);
    const eid = attrs.editorId !== undefined ? attrs.editorId : null;
    const key = eid !== null ? "eid:" + eid : "path:" + path;

    if (t === "Empty") return null;

    if (t === "Panel") {
      const el = reuseEl(ctx, key, "panel", () => {
        const d = ctx.doc.createElement("div");
        const ttl = ctx.doc.createElement("div");
        ttl.className = "itasks-panel-title";
        const body = ctx.doc.createElement("div");
        body.className = "itasks-container";
        d._ttl = ttl;
        d._body = body;
        d.append(ttl, body);
        return d;
      });
      el.className = "itasks-panel" + (classes.includes("horizontal") ? " itasks-horizontal" : "") + (classes.length ? " " + classes.map((c) => "itasks-" + c).join(" ") : "");
      const title = attrs.title ? String(attrs.title) : "";
      el._ttl.style.display = title ? "" : "none";
      if (title && el._ttl.textContent !== title) el._ttl.textContent = title;
      el._body.className = "itasks-container" + (classes.includes("horizontal") ? " itasks-horizontal" : "") + (classes.includes("split-h") ? " itasks-split-h" : "") + (classes.includes("split-v") ? " itasks-split-v" : "");
      applySplitGrid(el._body, classes, attrs);
      replaceChildren(el._body, children.map((c, i) => renderNode(ctx, c, path + "/" + i)));
      return el;
    }

    if (t === "TabSet") {
      return renderTabSet(ctx, key, children, path);
    }

    if (t === "Window") {
      return renderWindow(ctx, key, attrs, children, path);
    }

    if (t === "Container") {
      if (classes.includes("record")) {
        const fs = reuseEl(ctx, key, "fieldset", () => {
          const f = ctx.doc.createElement("fieldset");
          const lg = ctx.doc.createElement("legend");
          f._lg = lg;
          f.appendChild(lg);
          return f;
        });
        fs.className = "itasks-rec" + (classes.includes("horizontal") ? " itasks-horizontal" : "");
        const lbl = attrs.label ? String(attrs.label) : "";
        fs._lg.style.display = lbl ? "" : "none";
        if (lbl && fs._lg.textContent !== lbl) fs._lg.textContent = lbl;
        const kids = children.map((c, i) => renderNode(ctx, c, path + "/" + i)).filter(Boolean);
        replaceChildren(fs, [lbl ? fs._lg : null, ...kids]);
        return fs;
      }
      const box = reuseEl(ctx, key, "container", () => {
        const d = ctx.doc.createElement("div");
        const lbl = ctx.doc.createElement("div");
        lbl.className = "itasks-container-label";
        const body = ctx.doc.createElement("div");
        d._lbl = lbl;
        d._body = body;
        d.append(lbl, body);
        return d;
      });
      const isSplit = classes.includes("split-h") || classes.includes("split-v");
      const boxClasses = classes.filter((c) => c !== "split-h" && c !== "split-v");
      box.className = "itasks-container" + (isSplit ? " itasks-split-host" : "") + boxClasses.map((c) => " itasks-" + c).join("");
      const lbl = attrs.label ? String(attrs.label) : "";
      box._lbl.style.display = lbl ? "" : "none";
      if (lbl && box._lbl.textContent !== lbl) box._lbl.textContent = lbl;
      box._body.className = "itasks-container" + (classes.includes("horizontal") ? " itasks-horizontal" : "") + (classes.includes("split-h") ? " itasks-split-h" : "") + (classes.includes("split-v") ? " itasks-split-v" : "");
      applySplitGrid(box._body, classes, attrs);
      const bodyKids = children.map((c, i) => renderNode(ctx, c, path + "/" + i));
      replaceChildren(box._body, bodyKids);
      return box;
    }

    if (t === "ButtonBar" || t === "ToolBar") {
      const bar = reuseEl(ctx, key, t, () => ctx.doc.createElement("div"));
      const baseCls = t === "ButtonBar" ? "itasks-btnbar" : "itasks-toolbar";
      bar.className = baseCls + classes.map((c) => " itasks-" + c).join("");
      replaceChildren(bar, children.map((c, i) => renderNode(ctx, c, path + "/" + i)));
      return bar;
    }

    if (t === "Action" || t === "Button") {
      const label = attrs.label !== undefined ? String(attrs.label) : (attrs.text !== undefined ? String(attrs.text) : "Ok");
      const actScope = attrs.taskId ? String(attrs.taskId) : "";
      const btn = reuseEl(ctx, key + ":" + actScope + ":" + label, "btn", () => {
        const b = ctx.doc.createElement("button");
        b.type = "button";
        return b;
      });
      if (btn.textContent !== label) btn.textContent = label;
      const v = attrs.variant ? String(attrs.variant) : "";
      btn.className = v && v !== "default" ? "itasks-btn-" + v.replace(/[^A-Za-z0-9_-]/g, "") : "";
      btn.disabled = attrs.enabled === false;
      const actField = actScope ? "!action:" + actScope : "!action";
      btn.onclick = () => ctx.send(actField, label);
      return btn;
    }

    if (t === "List") {
      return renderList(ctx, key, eid, attrs, children, path);
    }

    if (t === "TextField" || t === "IntegerField" || t === "DecimalField" || t === "CharField" || t === "TextArea") {
      return renderTextInput(ctx, key, eid, t, attrs);
    }

    if (t === "CheckBox") {
      return renderCheckBox(ctx, key, eid, attrs);
    }

    if (t === "Slider") {
      return renderSlider(ctx, key, eid, attrs);
    }

    if (t === "Dropdown") {
      return renderDropdown(ctx, key, eid, attrs);
    }

    if (t === "CheckGroup") {
      return renderCheckGroup(ctx, key, eid, attrs);
    }

    if (t === "Grid") {
      return renderGrid(ctx, key, eid, attrs);
    }

    if (t === "TextView" || t === "Label" || t === "HtmlView") {
      const val = attrs.value !== undefined ? attrs.value : (attrs.text !== undefined ? attrs.text : "");
      const txt = typeof val === "string" ? val : JSON.stringify(val);
      const vEl = reuseEl(ctx, key, "view", () => {
        const s = ctx.doc.createElement("div");
        s.className = "itasks-view";
        return s;
      });
      if (vEl.textContent !== txt) vEl.textContent = txt;
      return attrs.label ? wrapField(ctx, key, attrs, vEl, null, ctx.doc.createElement("div")) : vEl;
    }

    if (t === "ProgressBar") {
      const p = reuseEl(ctx, key, "progress", () => ctx.doc.createElement("progress"));
      p.max = attrs.max !== undefined ? Number(attrs.max) : 100;
      p.value = attrs.value !== undefined ? Number(attrs.value) : 0;
      return p;
    }

    if (typeof t === "string" && t.startsWith("Custom:")) {
      const kind = t.slice(7);
      return renderCustom(ctx, key, eid, kind, attrs);
    }

    const fallback = reuseEl(ctx, key, "fallback", () => ctx.doc.createElement("pre"));
    fallback.textContent = JSON.stringify(node);
    return fallback;
  }

  function renderTabSet(ctx, key, children, path) {
    const el = reuseEl(ctx, key, "tabset", () => {
      const wrap = ctx.doc.createElement("div");
      wrap.className = "itasks-tabs";
      const list = ctx.doc.createElement("div");
      list.setAttribute("role", "tablist");
      list.className = "itasks-tablist";
      const panels = ctx.doc.createElement("div");
      panels.className = "itasks-tabpanels";
      wrap._list = list;
      wrap._panels = panels;
      wrap.append(list, panels);
      return wrap;
    });

    const n = children.length;
    let activeIdx = ctx.tabs.get(key) || 0;
    if (activeIdx >= n) activeIdx = 0;

    const tabBtns = [];
    const tabPanels = [];

    const selectTab = (nextIdx, moveFocus) => {
      ctx.tabs.set(key, nextIdx);
      tabBtns.forEach((b, idx) => {
        const sel = idx === nextIdx;
        b.setAttribute("aria-selected", sel ? "true" : "false");
        b.tabIndex = sel ? 0 : -1;
        if (sel && moveFocus) b.focus();
      });
      tabPanels.forEach((p, idx) => {
        const sel = idx === nextIdx;
        p.hidden = sel ? false : "until-found";
        if (sel) p.tabIndex = 0;
        else p.removeAttribute("tabindex");
      });
    };

    children.forEach((child, i) => {
      const cAttrs = child.attributes || {};
      const title = cAttrs.title ? String(cAttrs.title) : "Tab " + (i + 1);
      const tabKey = key + ":tab:" + i;
      const btn = reuseEl(ctx, tabKey, "tabbtn", () => {
        const b = ctx.doc.createElement("button");
        b.type = "button";
        b.setAttribute("role", "tab");
        b.id = "itasks-tab-" + nextDomUid++;
        return b;
      });
      if (btn.textContent !== title) btn.textContent = title;
      btn.setAttribute("aria-selected", i === activeIdx ? "true" : "false");
      btn.tabIndex = i === activeIdx ? 0 : -1;
      btn.onclick = () => selectTab(i, false);
      btn.onkeydown = (e) => {
        let next = null;
        if (e.key === "ArrowRight") next = (i + 1) % n;
        else if (e.key === "ArrowLeft") next = (i - 1 + n) % n;
        else if (e.key === "Home") next = 0;
        else if (e.key === "End") next = n - 1;
        if (next !== null) {
          e.preventDefault();
          selectTab(next, true);
        }
      };
      tabBtns.push(btn);

      const panel = reuseEl(ctx, key + ":panel:" + i, "tabpanel", () => {
        const p = ctx.doc.createElement("div");
        p.setAttribute("role", "tabpanel");
        const body = ctx.doc.createElement("div");
        body.className = "itasks-tab-body";
        p._body = body;
        p.appendChild(body);
        return p;
      });
      panel.setAttribute("aria-labelledby", btn.id);
      panel.hidden = i === activeIdx ? false : "until-found";
      if (i === activeIdx) panel.tabIndex = 0;
      else panel.removeAttribute("tabindex");
      panel.onbeforematch = () => selectTab(i, false);

      const innerKids = (child.children || []).map((gc, j) => renderNode(ctx, gc, path + "/" + i + "/" + j));
      replaceChildren(panel._body, innerKids);
      tabPanels.push(panel);
    });

    replaceChildren(el._list, tabBtns);
    replaceChildren(el._panels, tabPanels);
    return el;
  }

  function renderList(ctx, key, eid, attrs, children, path) {
    const box = reuseEl(ctx, key, "list", () => {
      const d = ctx.doc.createElement("div");
      d.className = "itasks-list";
      const head = ctx.doc.createElement("div");
      head.className = "itasks-list-head";
      const count = ctx.doc.createElement("span");
      count.className = "itasks-list-count";
      const addBtn = ctx.doc.createElement("button");
      addBtn.type = "button";
      addBtn.className = "itasks-btn-sm";
      addBtn.textContent = "+ Toevoegen";
      const rows = ctx.doc.createElement("div");
      rows.className = "itasks-list-rows";
      head.append(count, addBtn);
      d._count = count;
      d._addBtn = addBtn;
      d._rows = rows;
      d.append(head, rows);
      return d;
    });
    const n = attrs.count !== undefined ? Number(attrs.count) : children.length;
    box._count.textContent = n + (n === 1 ? " item" : " items");
    box._addBtn.onclick = () => {
      if (eid !== null) ctx.send(String(eid), JSON.stringify({ op: "add" }));
    };

    const rowEls = children.map((c, i) => {
      const childEid = c.attributes && c.attributes.editorId !== undefined ? "le:" + c.attributes.editorId : key + ":r:" + i;
      const row = reuseEl(ctx, childEid, "listrow", () => {
        const r = ctx.doc.createElement("div");
        r.className = "itasks-list-row";
        const itemSlot = ctx.doc.createElement("div");
        itemSlot.className = "itasks-list-item";
        const ops = ctx.doc.createElement("div");
        ops.className = "itasks-list-ops";
        const up = ctx.doc.createElement("button");
        up.type = "button"; up.className = "itasks-btn-sm"; up.textContent = "↑"; up.title = "Omhoog";
        const down = ctx.doc.createElement("button");
        down.type = "button"; down.className = "itasks-btn-sm"; down.textContent = "↓"; down.title = "Omlaag";
        const del = ctx.doc.createElement("button");
        del.type = "button"; del.className = "itasks-btn-sm"; del.textContent = "✕"; del.title = "Verwijder";
        ops.append(up, down, del);
        r._item = itemSlot;
        r._up = up;
        r._down = down;
        r._del = del;
        r.append(itemSlot, ops);
        return r;
      });
      row._up.disabled = i === 0;
      row._down.disabled = i === children.length - 1;
      row._up.onclick = () => eid !== null && ctx.send(String(eid), JSON.stringify({ op: "move", from: i, to: i - 1 }));
      row._down.onclick = () => eid !== null && ctx.send(String(eid), JSON.stringify({ op: "move", from: i, to: i + 1 }));
      row._del.onclick = () => eid !== null && ctx.send(String(eid), JSON.stringify({ op: "remove", index: i }));
      const rendered = renderNode(ctx, c, path + "/" + i);
      replaceChildren(row._item, rendered ? [rendered] : []);
      return row;
    });
    replaceChildren(box._rows, rowEls);
    return attrs.label ? wrapField(ctx, key, attrs, box, null, ctx.doc.createElement("div")) : box;
  }

  function renderTextInput(ctx, key, eid, t, attrs) {
    const isArea = t === "TextArea";
    const ctrl = reuseEl(ctx, key, t, () => {
      const inp = ctx.doc.createElement(isArea ? "textarea" : "input");
      if (!isArea) {
        inp.type = "text";
        if (t === "IntegerField") inp.inputMode = "numeric";
        if (t === "DecimalField") inp.inputMode = "decimal";
      }
      inp.setAttribute("aria-invalid", "false");
      if (eid !== null) inp.dataset.itasksEid = String(eid);
      return inp;
    });
    const errEl = reuseEl(ctx, "err:" + key, "err", () => {
      const e = ctx.doc.createElement("div");
      e.className = "itasks-err";
      return e;
    });

    const nextVal = attrs.value !== undefined && attrs.value !== null ? String(attrs.value) : "";
    const isFocused = ctx.doc.activeElement === ctrl;
    if (!isFocused || ctrl.dataset.lastSent === nextVal) {
      if (ctrl.value !== nextVal) ctrl.value = nextVal;
    }

    setErrorState(ctx, ctrl, errEl, attrs.error ? String(attrs.error) : "");

    const commit = () => {
      if (eid === null) return;
      ctrl.dataset.lastSent = ctrl.value;
      ctx.send(String(eid), JSON.stringify(ctrl.value));
    };
    ctrl.onchange = () => {
      if (ctrl._skipNextChange) {
        ctrl._skipNextChange = false;
        if (ctrl.value === ctrl.dataset.lastSent) return;
      }
      commit();
    };
    if (!isArea) {
      ctrl.onkeydown = (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          ctrl._skipNextChange = true;
          commit();
        }
      };
    }

    return wrapField(ctx, key, attrs, ctrl, ctrl, errEl);
  }

  function renderCheckBox(ctx, key, eid, attrs) {
    const cb = reuseEl(ctx, key, "checkbox", () => {
      const c = ctx.doc.createElement("input");
      c.type = "checkbox";
      c.setAttribute("aria-invalid", "false");
      if (eid !== null) c.dataset.itasksEid = String(eid);
      return c;
    });
    const errEl = reuseEl(ctx, "err:" + key, "err", () => {
      const e = ctx.doc.createElement("div");
      e.className = "itasks-err";
      return e;
    });
    cb.checked = Boolean(attrs.value);
    setErrorState(ctx, cb, errEl, attrs.error ? String(attrs.error) : "");
    cb.onchange = () => {
      if (eid !== null) ctx.send(String(eid), JSON.stringify(Boolean(cb.checked)));
    };
    if (attrs.optional && !attrs.label) {
      const lbl = reuseEl(ctx, "optlbl:" + key, "optlbl", () => {
        const l = ctx.doc.createElement("label");
        l.className = "itasks-opt-toggle";
        const sp = ctx.doc.createElement("span");
        sp.textContent = "Ingeschakeld";
        l._sp = sp;
        l.append(cb, sp);
        return l;
      });
      replaceChildren(lbl, [cb, lbl._sp]);
      return lbl;
    }
    return wrapField(ctx, key, attrs, cb, cb, errEl);
  }

  function renderSlider(ctx, key, eid, attrs) {
    const min = attrs.min !== undefined ? Number(attrs.min) : 0;
    const max = attrs.max !== undefined ? Number(attrs.max) : 100;
    const hasVal = attrs.value !== undefined && attrs.value !== null;
    const val = hasVal ? Number(attrs.value) : min;
    const wrap = reuseEl(ctx, key, "slider", () => {
      const d = ctx.doc.createElement("div");
      d.className = "itasks-slider-row";
      const inp = ctx.doc.createElement("input");
      inp.type = "range";
      inp.setAttribute("aria-invalid", "false");
      if (eid !== null) inp.dataset.itasksEid = String(eid);
      const badge = ctx.doc.createElement("span");
      badge.className = "itasks-slider-val";
      d._inp = inp;
      d._badge = badge;
      d.append(inp, badge);
      return d;
    });
    const errEl = reuseEl(ctx, "err:" + key, "err", () => {
      const e = ctx.doc.createElement("div");
      e.className = "itasks-err";
      return e;
    });
    wrap._inp.min = String(min);
    wrap._inp.max = String(max);
    wrap._inp.value = String(val);
    wrap._badge.textContent = hasVal ? String(val) : "—";
    setErrorState(ctx, wrap._inp, errEl, attrs.error ? String(attrs.error) : "");
    wrap._inp.oninput = () => { wrap._badge.textContent = wrap._inp.value; };
    wrap._inp.onchange = () => {
      if (eid !== null) ctx.send(String(eid), String(Number(wrap._inp.value)));
    };
    return wrapField(ctx, key, attrs, wrap, wrap._inp, errEl);
  }

  function renderDropdown(ctx, key, eid, attrs) {
    const opts = Array.isArray(attrs.options) ? attrs.options : [];
    const sig = "dropdown:" + opts.join("\u0001");
    const sel = reuseEl(ctx, key, sig, () => {
      const s = ctx.doc.createElement("select");
      s.setAttribute("aria-invalid", "false");
      if (eid !== null) s.dataset.itasksEid = String(eid);
      const emptyOpt = ctx.doc.createElement("option");
      emptyOpt.value = "-1";
      emptyOpt.textContent = "— kies —";
      s.appendChild(emptyOpt);
      opts.forEach((o, i) => {
        const opt = ctx.doc.createElement("option");
        opt.value = String(i);
        opt.textContent = String(o);
        s.appendChild(opt);
      });
      return s;
    });
    const errEl = reuseEl(ctx, "err:" + key, "err", () => {
      const e = ctx.doc.createElement("div");
      e.className = "itasks-err";
      return e;
    });
    const idx = attrs.value !== undefined && attrs.value !== null ? Number(attrs.value) : -1;
    sel.value = String(idx >= 0 && idx < opts.length ? idx : -1);
    setErrorState(ctx, sel, errEl, attrs.error ? String(attrs.error) : "");
    sel.onchange = () => {
      if (eid === null) return;
      const v = Number(sel.value);
      ctx.send(String(eid), v < 0 ? "null" : String(v));
    };
    return wrapField(ctx, key, attrs, sel, sel, errEl);
  }

  function renderCheckGroup(ctx, key, eid, attrs) {
    const opts = Array.isArray(attrs.options) ? attrs.options : [];
    const selected = new Set(Array.isArray(attrs.value) ? attrs.value.map(Number) : []);
    const box = reuseEl(ctx, key, "checkgroup:" + opts.join("\u0001"), () => {
      const d = ctx.doc.createElement("div");
      d.className = "itasks-checkgroup";
      d._cbs = opts.map((o, i) => {
        const lbl = ctx.doc.createElement("label");
        const cb = ctx.doc.createElement("input");
        cb.type = "checkbox";
        cb.value = String(i);
        const sp = ctx.doc.createElement("span");
        sp.textContent = String(o);
        lbl.append(cb, sp);
        d.appendChild(lbl);
        return cb;
      });
      return d;
    });
    const errEl = reuseEl(ctx, "err:" + key, "err", () => {
      const e = ctx.doc.createElement("div");
      e.className = "itasks-err";
      return e;
    });
    box._cbs.forEach((cb, i) => {
      cb.checked = selected.has(i);
      cb.onchange = () => {
        if (eid === null) return;
        const next = box._cbs.filter((x) => x.checked).map((x) => Number(x.value));
        ctx.send(String(eid), JSON.stringify(next));
      };
    });
    return wrapField(ctx, key, attrs, box, null, errEl);
  }

  function renderGrid(ctx, key, eid, attrs) {
    const cols = Array.isArray(attrs.columns) ? attrs.columns : [];
    const rows = Array.isArray(attrs.rows) ? attrs.rows : [];
    const selIdx = attrs.value !== undefined && attrs.value !== null ? Number(attrs.value) : -1;
    const tbl = reuseEl(ctx, key, "grid", () => {
      const t = ctx.doc.createElement("table");
      t.className = "itasks-grid";
      const thead = ctx.doc.createElement("thead");
      const tbody = ctx.doc.createElement("tbody");
      t._thead = thead;
      t._tbody = tbody;
      t.append(thead, tbody);
      return t;
    });
    const errEl = reuseEl(ctx, "err:" + key, "err", () => {
      const e = ctx.doc.createElement("div");
      e.className = "itasks-err";
      return e;
    });
    const headRow = ctx.doc.createElement("tr");
    cols.forEach((c) => {
      const th = ctx.doc.createElement("th");
      th.textContent = String(c);
      headRow.appendChild(th);
    });
    replaceChildren(tbl._thead, [headRow]);

    const bodyRows = rows.map((r, i) => {
      const tr = ctx.doc.createElement("tr");
      tr.tabIndex = 0;
      tr.setAttribute("aria-selected", i === selIdx ? "true" : "false");
      (Array.isArray(r) ? r : []).forEach((cell) => {
        const td = ctx.doc.createElement("td");
        td.textContent = String(cell);
        tr.appendChild(td);
      });
      const pick = () => {
        if (eid !== null) ctx.send(String(eid), String(i));
      };
      tr.onclick = pick;
      tr.onkeydown = (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          pick();
        }
      };
      return tr;
    });
    replaceChildren(tbl._tbody, bodyRows);
    return wrapField(ctx, key, attrs, tbl, null, errEl);
  }

  function renderWindow(ctx, key, attrs, children, path) {
    const dlg = reuseEl(ctx, key, "window", () => {
      const d = ctx.doc.createElement("dialog");
      d.className = "itasks-window";
      const head = ctx.doc.createElement("div");
      head.className = "itasks-window-head";
      const ttl = ctx.doc.createElement("h1");
      ttl.className = "itasks-window-title";
      ttl.id = "itasks-win-ttl-" + nextDomUid++;
      const closeBtn = ctx.doc.createElement("button");
      closeBtn.type = "button";
      closeBtn.className = "itasks-btn-sm";
      closeBtn.setAttribute("aria-label", "Sluiten");
      closeBtn.textContent = "✕";
      head.append(ttl, closeBtn);
      const body = ctx.doc.createElement("div");
      body.className = "itasks-window-body";
      d.setAttribute("aria-labelledby", ttl.id);
      d._ttl = ttl;
      d._closeBtn = closeBtn;
      d._body = body;
      d.append(head, body);
      return d;
    });
    const title = attrs.title ? String(attrs.title) : "Venster";
    if (dlg._ttl.textContent !== title) dlg._ttl.textContent = title;
    const tid = attrs.taskId ? String(attrs.taskId) : "";
    const reqClose = () => {
      if (tid) ctx.send("!window-close:" + tid, "__close__");
      else if (dlg.open) dlg.close();
    };
    dlg._closeBtn.onclick = reqClose;
    dlg.oncancel = (e) => {
      e.preventDefault();
      reqClose();
    };
    replaceChildren(dlg._body, children.map((c, i) => renderNode(ctx, c, path + "/" + i)));
    const isFloating = attrs.windowMode === "floating";
    ctx.postRender.push(() => {
      if (!dlg.isConnected || dlg.open) return;
      if (isFloating) dlg.show();
      else dlg.showModal();
    });
    return dlg;
  }

  function renderCustom(ctx, key, eid, kind, attrs) {
    const errEl = reuseEl(ctx, "err:" + key, "err", () => {
      const e = ctx.doc.createElement("div");
      e.className = "itasks-err";
      return e;
    });
    const fn = customWidgets.get(kind);
    if (fn) {
      const host = fn(ctx, key, eid, attrs, errEl);
      if (host && host._fullBleed && !attrs.label && !attrs.hint && !attrs.error) return host;
      return wrapField(ctx, key, attrs, host, host._focusTarget || null, errEl);
    }
    const fallback = reuseEl(ctx, key, "custom:" + kind, () => ctx.doc.createElement("div"));
    fallback.textContent = `Custom widget (${kind}): ${JSON.stringify(attrs.value)}`;
    return wrapField(ctx, key, attrs, fallback, null, errEl);
  }

  // Built-in custom widget: "pikaday" (native date picker + presets + free text input for validator testing)
  registerWidget("pikaday", (ctx, key, eid, attrs, errEl) => {
    const wrap = reuseEl(ctx, key, "pikaday", () => {
      const d = ctx.doc.createElement("div");
      d.className = "itasks-pikaday";
      const dateInp = ctx.doc.createElement("input");
      dateInp.type = "date";
      dateInp.setAttribute("aria-label", "Datumkiezer");
      const txtInp = ctx.doc.createElement("input");
      txtInp.type = "text";
      txtInp.placeholder = "YYYY-MM-DD";
      txtInp.setAttribute("aria-invalid", "false");
      const todayBtn = ctx.doc.createElement("button");
      todayBtn.type = "button"; todayBtn.className = "itasks-btn-sm"; todayBtn.textContent = "Vandaag";
      const xmasBtn = ctx.doc.createElement("button");
      xmasBtn.type = "button"; xmasBtn.className = "itasks-btn-sm"; xmasBtn.textContent = "Kerst 2026";
      d._date = dateInp;
      d._txt = txtInp;
      d._today = todayBtn;
      d._xmas = xmasBtn;
      d._focusTarget = txtInp;
      d.append(dateInp, txtInp, todayBtn, xmasBtn);
      return d;
    });
    const val = typeof attrs.value === "string" ? attrs.value : "";
    const isoRe = /^\d{4}-\d{2}-\d{2}$/;
    wrap._date.value = isoRe.test(val) ? val : "";
    if (ctx.doc.activeElement !== wrap._txt || wrap._txt.dataset.lastSent === val) {
      if (wrap._txt.value !== val) wrap._txt.value = val;
    }
    setErrorState(ctx, wrap._txt, errEl, attrs.error ? String(attrs.error) : "");

    const sendVal = (s) => {
      if (eid === null) return;
      wrap._txt.dataset.lastSent = s;
      ctx.send(String(eid), JSON.stringify(s));
    };
    wrap._date.onchange = () => { if (wrap._date.value) sendVal(wrap._date.value); };
    wrap._txt.onchange = () => sendVal(wrap._txt.value);
    wrap._txt.onkeydown = (e) => {
      if (e.key === "Enter") { e.preventDefault(); sendVal(wrap._txt.value); }
    };
    wrap._today.onclick = () => sendVal("2026-12-02");
    wrap._xmas.onclick = () => sendVal("2026-12-25");
    return wrap;
  });

  // Built-in custom widget: "map-pin" (10x10 clickable coordinate grid)
  registerWidget("map-pin", (ctx, key, eid, attrs, errEl) => {
    const wrap = reuseEl(ctx, key, "mappin", () => {
      const d = ctx.doc.createElement("div");
      d.className = "itasks-mappin-wrap";
      const grid = ctx.doc.createElement("div");
      grid.className = "itasks-mappin-grid";
      const cells = [];
      for (let y = 0; y < 10; y++) {
        for (let x = 0; x < 10; x++) {
          const b = ctx.doc.createElement("button");
          b.type = "button";
          b.className = "itasks-mappin-cell";
          b.dataset.x = String(x);
          b.dataset.y = String(y);
          b.setAttribute("aria-label", `Vak ${x},${y}`);
          grid.appendChild(b);
          cells.push(b);
        }
      }
      const info = ctx.doc.createElement("div");
      info.className = "itasks-hint";
      d._grid = grid;
      d._cells = cells;
      d._info = info;
      d.append(grid, info);
      return d;
    });
    const pt = Array.isArray(attrs.value) && attrs.value.length === 2 ? attrs.value.map(Number) : null;
    wrap._info.textContent = pt ? `Geselecteerd: [${pt[0]}, ${pt[1]}]` : "Klik op een vak op de kaart";
    wrap._cells.forEach((b) => {
      const x = Number(b.dataset.x);
      const y = Number(b.dataset.y);
      const active = pt && pt[0] === x && pt[1] === y;
      b.setAttribute("aria-pressed", active ? "true" : "false");
      b.textContent = active ? "📍" : "·";
      b.onclick = () => {
        if (eid !== null) ctx.send(String(eid), JSON.stringify([x, y]));
      };
    });
    setErrorState(ctx, wrap, errEl, attrs.error ? String(attrs.error) : "");
    return wrap;
  });

  // Lazy OpenStreetMap / Leaflet loader (with SVG interactive fallback if offline)
  const leafletPromises = new WeakMap();
  function loadLeaflet(doc) {
    const win = doc.defaultView || global;
    if (win.L && typeof win.L.map === "function") return Promise.resolve(win.L);
    if (leafletPromises.has(doc)) return leafletPromises.get(doc);
    const p = new Promise((resolve) => {
      if (!doc.getElementById("itasks-leaflet-css")) {
        const link = doc.createElement("link");
        link.id = "itasks-leaflet-css";
        link.rel = "stylesheet";
        link.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
        doc.head.appendChild(link);
      }
      const trySrc = (urls, idx) => {
        if (win.L && typeof win.L.map === "function") { resolve(win.L); return; }
        if (idx >= urls.length) { resolve(null); return; }
        const sc = doc.createElement("script");
        let done = false;
        const finish = (val) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          if (val) resolve(val);
          else trySrc(urls, idx + 1);
        };
        const timer = setTimeout(() => finish(null), 4500);
        sc.src = urls[idx];
        sc.async = true;
        sc.onload = () => finish(win.L && typeof win.L.map === "function" ? win.L : null);
        sc.onerror = () => finish(null);
        doc.head.appendChild(sc);
      };
      trySrc([
        "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js",
        "https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js"
      ], 0);
    });
    leafletPromises.set(doc, p);
    return p;
  }

  function renderSvgFallback(doc, canvas, data, interactive, sendEvent) {
    const SVG_NS = "http://www.w3.org/2000/svg";
    let svg = canvas.querySelector(":scope > svg.itasks-osm-svg");
    if (!svg) {
      svg = doc.createElementNS(SVG_NS, "svg");
      svg.setAttribute("class", "itasks-osm-svg");
      svg.setAttribute("viewBox", "0 0 600 360");
      svg.style.cssText = "width:100%;height:100%;display:block;background:#0c2238;";
      canvas.appendChild(svg);
    }
    const cLat = data.center ? Number(data.center.lat) : 52.7;
    const cLng = data.center ? Number(data.center.lng) : 4.65;
    const z = Number(data.zoom || 9);
    const spanLng = 3.2 * Math.pow(2, 8 - z);
    const spanLat = spanLng * 0.56;
    const minLng = cLng - spanLng / 2, maxLng = cLng + spanLng / 2;
    const minLat = cLat - spanLat / 2, maxLat = cLat + spanLat / 2;
    const proj = (la, lo) => ({
      x: ((lo - minLng) / (maxLng - minLng)) * 600,
      y: (1 - (la - minLat) / (maxLat - minLat)) * 360
    });
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    // Reference graticule & stylized Dutch North Sea coastline
    for (let i = 1; i < 6; i++) {
      const gx = (i * 600) / 6;
      const gy = (i * 360) / 6;
      const vl = doc.createElementNS(SVG_NS, "line");
      vl.setAttribute("x1", gx); vl.setAttribute("y1", 0); vl.setAttribute("x2", gx); vl.setAttribute("y2", 360);
      vl.setAttribute("stroke", "rgba(148,163,184,0.14)");
      svg.appendChild(vl);
      const hl = doc.createElementNS(SVG_NS, "line");
      hl.setAttribute("x1", 0); hl.setAttribute("y1", gy); hl.setAttribute("x2", 600); hl.setAttribute("y2", gy);
      hl.setAttribute("stroke", "rgba(148,163,184,0.14)");
      svg.appendChild(hl);
    }
    const coastPts = [[51.4,3.5],[51.98,4.08],[52.47,4.55],[52.96,4.76],[53.15,4.88],[53.4,5.7],[53.5,6.8],[51.4,6.8]];
    const poly = doc.createElementNS(SVG_NS, "polygon");
    poly.setAttribute("points", coastPts.map(([la, lo]) => { const p = proj(la, lo); return `${p.x.toFixed(1)},${p.y.toFixed(1)}`; }).join(" "));
    poly.setAttribute("fill", "rgba(30, 58, 46, 0.55)");
    poly.setAttribute("stroke", "rgba(110, 231, 183, 0.35)");
    poly.setAttribute("stroke-width", "1.5");
    svg.appendChild(poly);

    (data.circles || []).forEach((c) => {
      const p = proj(c.lat, c.lng);
      const rPx = Math.max(8, Math.min(180, (Number(c.radius || 1000) / 111000) / spanLat * 360));
      const elC = doc.createElementNS(SVG_NS, "circle");
      elC.setAttribute("cx", p.x); elC.setAttribute("cy", p.y); elC.setAttribute("r", rPx);
      elC.setAttribute("fill", c.color || "#38bdf8"); elC.setAttribute("fill-opacity", "0.18");
      elC.setAttribute("stroke", c.color || "#38bdf8"); elC.setAttribute("stroke-width", "2");
      svg.appendChild(elC);
    });
    (data.lines || []).forEach((ln) => {
      const pl = doc.createElementNS(SVG_NS, "polyline");
      pl.setAttribute("points", (ln.points || []).map((pt) => { const p = proj(pt.lat, pt.lng); return `${p.x.toFixed(1)},${p.y.toFixed(1)}`; }).join(" "));
      pl.setAttribute("fill", "none");
      pl.setAttribute("stroke", ln.color || "#38bdf8");
      pl.setAttribute("stroke-width", "2.5");
      pl.setAttribute("stroke-dasharray", "6 4");
      svg.appendChild(pl);
    });
    (data.markers || []).forEach((m) => {
      const p = proj(m.lat, m.lng);
      const g = doc.createElementNS(SVG_NS, "g");
      g.setAttribute("data-marker-id", m.id);
      g.style.cursor = interactive ? "pointer" : "default";
      const isSel = data.selectedId === m.id;
      const fill = m.kind === "urgent" ? "#dc2626" : m.kind === "incident" ? "#d97706" : m.kind === "vessel" ? "#0d9488" : m.kind === "assigned" ? "#2563eb" : m.kind === "closed" ? "#64748b" : "#0284c7";
      const cEl = doc.createElementNS(SVG_NS, "circle");
      cEl.setAttribute("cx", p.x); cEl.setAttribute("cy", p.y); cEl.setAttribute("r", isSel ? 9 : 7);
      cEl.setAttribute("fill", fill);
      cEl.setAttribute("stroke", isSel ? "#facc15" : "#fff");
      cEl.setAttribute("stroke-width", isSel ? 3 : 2);
      const tEl = doc.createElementNS(SVG_NS, "text");
      tEl.setAttribute("x", p.x + 11); tEl.setAttribute("y", p.y + 4);
      tEl.setAttribute("fill", "#f8fafc");
      tEl.setAttribute("font-size", "11");
      tEl.setAttribute("font-weight", "600");
      tEl.textContent = m.label || m.id;
      g.append(cEl, tEl);
      if (interactive) {
        g.onclick = (e) => { e.stopPropagation(); sendEvent({ op: "select", id: m.id }); };
      }
      svg.appendChild(g);
    });
    if (data.lastClick) {
      const p = proj(data.lastClick.lat, data.lastClick.lng);
      const mk = doc.createElementNS(SVG_NS, "circle");
      mk.setAttribute("cx", p.x); mk.setAttribute("cy", p.y); mk.setAttribute("r", 4);
      mk.setAttribute("fill", "#facc15");
      svg.appendChild(mk);
    }
    svg.onclick = interactive ? (e) => {
      const rect = svg.getBoundingClientRect();
      const nx = (e.clientX - rect.left) / Math.max(1, rect.width);
      const ny = (e.clientY - rect.top) / Math.max(1, rect.height);
      const lat = Number((minLat + (1 - ny) * (maxLat - minLat)).toFixed(5));
      const lng = Number((minLng + nx * (maxLng - minLng)).toFixed(5));
      sendEvent({ op: "click", lat, lng });
    } : null;
  }

  function syncLeafletWidget(wrap) {
    const doc = wrap._doc;
    const data = wrap._latestData || {};
    const interactive = wrap._interactive !== false;
    const win = doc.defaultView || global;
    const L = win.L;

    if (!L || typeof L.map !== "function") {
      renderSvgFallback(doc, wrap._canvas, data, interactive, (ev) => wrap._sendEvent(ev));
      return;
    }

    if (!wrap._lMap) {
      const oldSvg = wrap._canvas.querySelector(":scope > svg.itasks-osm-svg");
      if (oldSvg) oldSvg.remove();
      const cLat = data.center ? Number(data.center.lat) : 52.7;
      const cLng = data.center ? Number(data.center.lng) : 4.65;
      const z = Number(data.zoom || 9);
      const map = L.map(wrap._canvas, {
        zoomControl: true,
        attributionControl: true
      }).setView([cLat, cLng], z);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 18,
        attribution: "&copy; OpenStreetMap"
      }).addTo(map);
      wrap._layerGroup = L.layerGroup().addTo(map);
      wrap._lMap = map;
      wrap._lastCenterKey = `${cLat.toFixed(4)},${cLng.toFixed(4)},${z}`;
      map.on("click", (e) => {
        if (!wrap._interactive) return;
        wrap._sendEvent({
          op: "click",
          lat: Number(e.latlng.lat.toFixed(5)),
          lng: Number(e.latlng.lng.toFixed(5))
        });
      });
      if (typeof ResizeObserver !== "undefined") {
        const ro = new ResizeObserver(() => map.invalidateSize({ animate: false }));
        ro.observe(wrap._canvas);
        wrap._ro = ro;
      }
    }

    const map = wrap._lMap;
    const cKey = data.center ? `${Number(data.center.lat).toFixed(4)},${Number(data.center.lng).toFixed(4)},${Number(data.zoom || 9)}` : "";
    if (cKey && cKey !== wrap._lastCenterKey) {
      wrap._lastCenterKey = cKey;
      map.setView([Number(data.center.lat), Number(data.center.lng)], Number(data.zoom || 9));
    }

    const lg = wrap._layerGroup;
    lg.clearLayers();
    (data.circles || []).forEach((c) => {
      L.circle([Number(c.lat), Number(c.lng)], {
        radius: Number(c.radius || 500),
        color: c.color || "#38bdf8",
        fillColor: c.color || "#38bdf8",
        fillOpacity: 0.16,
        weight: 2,
        interactive: false
      }).addTo(lg);
    });
    (data.lines || []).forEach((ln) => {
      const pts = (ln.points || []).map((p) => [Number(p.lat), Number(p.lng)]);
      if (pts.length >= 2) {
        L.polyline(pts, {
          color: ln.color || "#38bdf8",
          weight: 3,
          dashArray: "6 5",
          interactive: false
        }).addTo(lg);
      }
    });
    (data.markers || []).forEach((m) => {
      const isSel = data.selectedId === m.id;
      const kindCls = m.kind ? "itasks-osm-pin-" + String(m.kind).replace(/[^a-z0-9_-]/gi, "") : "";
      const safeLbl = String(m.label || m.id).replace(/&/g, "&amp;").replace(/</g, "&lt;");
      const safeId = String(m.id).replace(/"/g, "&quot;");
      const icon = L.divIcon({
        className: "itasks-osm-marker-wrap",
        iconSize: [0, 0],
        html: `<div class="itasks-osm-pin ${kindCls} ${isSel ? "itasks-osm-pin-selected" : ""}" data-marker-id="${safeId}" title="${safeLbl}">${safeLbl}</div>`
      });
      const mk = L.marker([Number(m.lat), Number(m.lng)], { icon, keyboard: true });
      if (m.info) mk.bindTooltip(String(m.info), { direction: "top" });
      mk.on("click", (e) => {
        L.DomEvent.stopPropagation(e);
        if (wrap._interactive) wrap._sendEvent({ op: "select", id: m.id });
      });
      mk.addTo(lg);
    });
    if (data.lastClick) {
      L.circleMarker([Number(data.lastClick.lat), Number(data.lastClick.lng)], {
        radius: 5,
        color: "#facc15",
        fillColor: "#facc15",
        fillOpacity: 0.9,
        interactive: false
      }).addTo(lg);
    }
    requestAnimationFrame(() => { if (wrap._lMap) wrap._lMap.invalidateSize({ animate: false }); });
  }

  // Built-in custom widget: "leaflet" (OpenStreetMap via Leaflet.js with offline SVG fallback)
  registerWidget("leaflet", (ctx, key, eid, attrs, errEl) => {
    const wrap = reuseEl(ctx, key, "leaflet", () => {
      const d = ctx.doc.createElement("div");
      d.className = "itasks-leaflet";
      d._fullBleed = true;
      const canvas = ctx.doc.createElement("div");
      canvas.className = "itasks-leaflet-canvas";
      const bar = ctx.doc.createElement("div");
      bar.className = "itasks-leaflet-bar";
      const info = ctx.doc.createElement("span");
      info.className = "itasks-leaflet-info";
      const chips = ctx.doc.createElement("div");
      chips.className = "itasks-leaflet-chips";
      bar.append(chips, info);
      d._canvas = canvas;
      d._bar = bar;
      d._info = info;
      d._chips = chips;
      d._doc = ctx.doc;
      d.append(canvas, bar);
      return d;
    });
    const data = attrs.value && typeof attrs.value === "object" ? attrs.value : {};
    const interactive = attrs.interactive !== false;
    wrap._latestData = data;
    wrap._interactive = interactive;
    wrap._doc = ctx.doc;
    wrap._sendEvent = (ev) => {
      if (eid !== null && interactive) ctx.send(String(eid), JSON.stringify(ev));
    };

    const markers = Array.isArray(data.markers) ? data.markers : [];
    const chipBtns = markers.map((m) => {
      const b = ctx.doc.createElement("button");
      b.type = "button";
      b.className = "itasks-btn-sm itasks-leaflet-chip";
      b.dataset.markerId = String(m.id);
      b.setAttribute("aria-pressed", data.selectedId === m.id ? "true" : "false");
      b.textContent = String(m.label || m.id);
      b.disabled = !interactive;
      b.onclick = () => wrap._sendEvent({ op: "select", id: m.id });
      return b;
    });
    replaceChildren(wrap._chips, chipBtns);
    const lc = data.lastClick ? ` · klik: ${Number(data.lastClick.lat).toFixed(4)}, ${Number(data.lastClick.lng).toFixed(4)}` : "";
    wrap._info.textContent = `${markers.length} markers${data.selectedId ? " · gekozen: " + data.selectedId : ""}${lc}`;

    syncLeafletWidget(wrap);
    if (!wrap._lLoading) {
      wrap._lLoading = true;
      loadLeaflet(ctx.doc).then((L) => {
        if (L && wrap.isConnected) syncLeafletWidget(wrap);
      });
    }
    setErrorState(ctx, wrap, errEl, attrs.error ? String(attrs.error) : "");
    return wrap;
  });

  global.ITasksUi = { isITasksUi, render, registerWidget };
})(typeof window !== "undefined" ? window : globalThis);
