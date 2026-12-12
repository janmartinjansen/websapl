/*
 * ui_render.js -- renders the UI of a task (lib/ui.spp, lib/task.spp) in the DOM.
 * Design: docs/2026-11-28_top_orthogonal_design.md, §4-§6.
 *
 *   SaplUi.render(container, tree, send, layout)
 *   SaplUi.parseBlock(content)   // a @@ui block -> { tree, layout }
 *
 * `tree` is the parsed JSON of a Ui tree (a `@@ui` block). `send(field, value)`
 * is called for every input: field "<task id>:<path>" with the text of a
 * field, or "!<task id>" with the label of a button. The renderer has no state
 * of its own: every step renders the whole tree again, but elements are reused
 * by key (task id, field path), so focus, cursor and scroll position survive.
 * An element is only moved when its position changes.
 *
 * Editors are derived from the shape of the value: text inputs for Int, Float,
 * String and Char, a checkbox for Bool, a fieldset for a record, a select for
 * the constructor of a sum type (plus the fields of that constructor). An
 * input is committed on `change` (blur, Enter), not per keystroke.
 *
 * Styling: classes only (top-edit, top-view, top-step, top-actions, top-all,
 * top-any, top-field-<name>, top-type-<Type>, plus a Class hint of the
 * layout); a default stylesheet is added once and can be overridden by the
 * page. Layout (§6): `layout` is the JSON of a U.Layout (rules by task id,
 * field, type or action label, with hints such as horizontal, columns,
 * hideLabel, order, hidden, width, hideDisabled, class); the kernel never
 * sees it.
 */
(function (global) {
  "use strict";

  // Theme-neutral: colours are inherited or translucent, so the same sheet
  // works on a light and a dark page.
  const DEFAULT_CSS = `
.top-ui { font: inherit; color: inherit; display: flex; flex-direction: column; gap: .6em; }
.top-ui .top-label { font-weight: 600; margin-bottom: .2em; }
.top-ui .top-edit, .top-ui .top-view { display: flex; flex-direction: column; }
.top-ui .top-edit > input, .top-ui .top-edit > select { align-self: flex-start; }
.top-ui .top-map { position: relative; z-index: 0; height: 420px; min-width: 280px; border-radius: 6px; border: 1px solid rgba(127,127,127,.45); }
.top-ui table.top-list { border-collapse: collapse; font-size: .92em; }
.top-ui table.top-list th, .top-ui table.top-list td { padding: .15em .6em; border-bottom: 1px solid rgba(127,127,127,.3); text-align: left; }
.top-map-label { font-size: 11px; padding: 0 4px; }
.top-ui fieldset { border: 1px solid rgba(127,127,127,.45); border-radius: 6px; padding: .4em .7em .6em; margin: 0; min-width: 0; }
.top-ui .top-fields { display: flex; flex-direction: column; gap: .35em; }
.top-ui .top-rec.top-horizontal > .top-fields, .top-ui .top-sum.top-horizontal { flex-direction: row; flex-wrap: wrap; gap: .35em 1.2em; }
.top-ui .top-rec.top-columns > .top-fields { display: grid; gap: .35em 1.2em; }
.top-ui .top-all.top-horizontal, .top-ui .top-any.top-horizontal, .top-ui .top-step.top-horizontal { flex-direction: row; flex-wrap: wrap; align-items: flex-start; }
.top-ui .top-all.top-columns, .top-ui .top-any.top-columns, .top-ui .top-step.top-columns { display: grid; }
.top-ui .top-field.top-nolabel { grid-template-columns: 1fr; }
.top-ui legend { font-size: .85em; opacity: .7; padding: 0 .3em; }
.top-ui .top-field { display: grid; grid-template-columns: 9em 1fr; align-items: start; gap: .5em; }
.top-ui .top-field > .top-name { opacity: .8; padding-top: .25em; }
.top-ui input[type=text], .top-ui select { font: inherit; color: inherit; background: rgba(127,127,127,.12); padding: .2em .4em; border: 1px solid rgba(127,127,127,.55); border-radius: 4px; min-width: 10em; max-width: 24em; }
.top-ui select option { color: initial; }
.top-ui .top-sum { display: flex; flex-direction: column; gap: .35em; align-items: flex-start; }
.top-ui .top-value { white-space: pre-wrap; }
.top-ui .top-choices { display: flex; flex-direction: column; gap: .15em; }
.top-ui .top-choices label { display: flex; gap: .4em; align-items: center; }
.top-ui .top-msg { color: #e5534b; font-size: .9em; margin-top: .2em; }
.top-ui .top-msg:empty { display: none; }
.top-ui .top-actions { display: flex; gap: .5em; flex-wrap: wrap; }
.top-ui .top-actions:empty { display: none; }
.top-ui button { font: inherit; color: inherit; padding: .25em .9em; border-radius: 5px; border: 1px solid rgba(127,127,127,.7); background: rgba(127,127,127,.18); cursor: pointer; }
.top-ui button:hover:not(:disabled) { background: rgba(127,127,127,.32); }
.top-ui button:disabled { opacity: .4; cursor: default; }
.top-ui .top-all, .top-ui .top-any, .top-ui .top-step, .top-ui .top-pool { display: flex; flex-direction: column; gap: .6em; }
.top-ui .top-pool > .top-step { border-left: 3px solid rgba(127,127,127,.35); padding-left: .6em; }
`;

  function ensureStyle(doc) {
    if (doc.getElementById("top-ui-default-style")) return;
    const st = doc.createElement("style");
    st.id = "top-ui-default-style";
    st.textContent = DEFAULT_CSS;
    doc.head.insertBefore(st, doc.head.firstChild);
  }

  // A class name from a name in the program (letters, digits, _ and -).
  const cls = (s) => String(s).replace(/[^A-Za-z0-9_-]/g, "_");

  // The content of a `@@ui` block: the tree, and optionally on a second line
  // the layout (lib/ui.spp, U.withLayout).
  function parseBlock(content) {
    const lines = String(content).split("\n").filter((l) => l.trim() !== "");
    return { tree: JSON.parse(lines[0]), layout: lines[1] ? JSON.parse(lines[1]) : null };
  }

  function render(container, tree, send, layout) {
    const doc = container.ownerDocument;
    ensureStyle(doc);
    const old = container.__topUi || { byKey: new Map() };
    const ctx = { doc, send, old: old.byKey, now: new Map(), rules: (layout && layout.rules) || [] };
    let root = container.querySelector(":scope > .top-ui");
    if (!root) { root = doc.createElement("div"); root.className = "top-ui"; container.appendChild(root); }
    placeChildren(root, [node(ctx, tree)]);
    container.__topUi = { byKey: ctx.now };
  }

  // The hints of the layout for a node. q: { id, fieldKey, field, type, action }
  // (what the node is). Rules are applied from least to most specific, so a
  // more specific rule wins: type < action < field < id.
  const RANK = { type: 0, action: 1, field: 2, id: 3 };
  function hints(ctx, q) {
    const h = {};
    const hit = (r) =>
      r.on === "type" ? q.type !== undefined && r.key === q.type
      : r.on === "action" ? q.action !== undefined && r.key === q.action
      : r.on === "field" ? q.field !== undefined && r.key === q.field
      : r.on === "id" ? (q.id !== undefined && r.key === q.id) || (q.fieldKey !== undefined && r.key === q.fieldKey)
      : false;
    ctx.rules.filter(hit).sort((x, y) => RANK[x.on] - RANK[y.on]).forEach((r) => Object.assign(h, r.hints));
    return h;
  }

  // Classes and grid columns from the hints, on a box of children.
  function boxClass(e, base, h, grid) {
    e.className = base + (h.horizontal ? " top-horizontal" : "") + (h.columns ? " top-columns" : "") + (h.class ? " " + cls(h.class) : "");
    (grid || e).style.gridTemplateColumns = h.columns ? `repeat(${h.columns}, minmax(0, 1fr))` : "";
  }

  // Put exactly these children in parent, in order, moving only what is out
  // of place (moving a focused element would blur it).
  function placeChildren(parent, kids) {
    kids = kids.filter(Boolean);
    kids.forEach((k, i) => {
      const at = parent.childNodes[i];
      if (at !== k) parent.insertBefore(k, at || null);
    });
    while (parent.childNodes.length > kids.length) parent.removeChild(parent.lastChild);
  }

  // The element for a key: the old one if it has the same signature, else new.
  function el(ctx, key, sig, make) {
    let e = ctx.old.get(key);
    if (!e || e.__sig !== sig) { e = make(); e.__sig = sig; }
    e.dataset.key = key;
    ctx.now.set(key, e);
    return e;
  }

  function div(ctx, key, className) {
    return el(ctx, key, "div." + className, () => { const d = ctx.doc.createElement("div"); d.className = className; return d; });
  }

  function text(e, s) { if (e.textContent !== s) e.textContent = s; return e; }

  // The type name of a form (records and sum types), for ForType.
  const typeOf = (f) => (f && (f.t === "rec" || f.t === "sum") ? f.name : undefined);

  function node(ctx, n) {
    switch (n.k) {
      case "edit": return editNode(ctx, n, false);
      case "view": return editNode(ctx, n, true);
      case "step": {
        const h = hints(ctx, { id: n.id });
        if (h.hidden) return null;
        const d = div(ctx, "step:" + n.id, "top-step");
        boxClass(d, "top-step", h);
        const acts = div(ctx, "actions:" + n.id, "top-actions");
        const shown = n.actions.filter((a) => a.enabled || !h.hideDisabled);
        placeChildren(acts, shown.map((a) => button(ctx, n.id, a)));
        placeChildren(d, [node(ctx, n.body), acts]);
        return d;
      }
      case "all": case "any": case "pool": {   // pool: a list the user adds to (K5)
        const h = hints(ctx, { id: n.id });
        if (h.hidden) return null;
        const d = div(ctx, n.k + ":" + n.id, "top-" + n.k);
        boxClass(d, "top-" + n.k, h);
        placeChildren(d, n.items.map((it) => node(ctx, it)));
        return d;
      }
      default: return null;   // empty
    }
  }

  function button(ctx, id, a) {
    const h = hints(ctx, { action: a.label });
    if (h.hidden) return null;
    const b = el(ctx, "action:" + id + ":" + a.label, "button", () => {
      const b = ctx.doc.createElement("button");
      b.type = "button";
      b.addEventListener("click", () => b.__send("!" + b.__id, b.__label));
      return b;
    });
    b.__send = ctx.send; b.__id = id; b.__label = a.label;
    b.className = h.class ? cls(h.class) : "";
    text(b, a.label);
    b.disabled = !a.enabled;
    return b;
  }

  function editNode(ctx, n, readOnly) {
    const kind = readOnly ? "view" : "edit";
    const h = hints(ctx, { id: n.id, type: typeOf(n.form) });
    if (h.hidden) return null;
    const k = readOnly ? stableId(n.id) : n.id;   // a view has no input to lose
    const d = div(ctx, kind + ":" + k, "top-" + kind);
    boxClass(d, "top-" + kind, { class: h.class });
    const label = text(div(ctx, kind + "-label:" + k, "top-label"), n.label || "");
    const body = h.map ? mapView(ctx, n.id, h.map, n.form) : form(ctx, n.id, "", null, n.form, readOnly);
    const parts = [n.label && !h.hideLabel ? label : null, body];
    if (!readOnly) parts.push(text(div(ctx, "msg:" + n.id, "top-msg"), n.msg || ""));
    placeChildren(d, parts);
    return d;
  }

  // The widget(s) for a form at a path. name: the field name (null at the top).
  function form(ctx, id, path, name, f, readOnly) {
    const key = (readOnly ? "v:" : "f:") + id + ":" + path;
    const h = hints(ctx, { fieldKey: id + ":" + path, field: name === null ? undefined : name });
    if (h.hidden) return null;
    let w;
    switch (f.t) {
      case "rec": w = recordForm(ctx, key, id, path, f, readOnly); break;
      case "sum": w = sumForm(ctx, key, id, path, f, readOnly); break;
      case "bool": w = readOnly ? valueText(ctx, key, f.v === null ? "" : f.v ? "True" : "False") : checkbox(ctx, key, id, path, f.v); break;
      case "text": w = valueText(ctx, key, f.v); break;
      case "list": w = listForm(ctx, key, f); break;
      case "choice": w = readOnly ? valueText(ctx, key, f.v < 0 ? "" : f.opts[f.v]) : choiceSelect(ctx, key, id, path, f); break;
      case "choices": w = readOnly ? valueText(ctx, key, f.v.map((k) => f.opts[k]).join(", ")) : choiceBoxes(ctx, key, id, path, f); break;
      default: w = readOnly ? valueText(ctx, key, f.v) : textInput(ctx, key, id, path, f.t, f.v);
    }
    if (w.tagName === "INPUT" || w.tagName === "SELECT") { w.style.width = h.width || ""; w.style.minWidth = h.width ? "0" : ""; }
    if (name === null) return w;
    const row = div(ctx, "row:" + key, "top-field");
    row.className = "top-field top-field-" + cls(name) + (h.hideLabel ? " top-nolabel" : "") + (h.class ? " " + cls(h.class) : "");
    const lab = el(ctx, "name:" + key, "span.name", () => { const s = ctx.doc.createElement("span"); s.className = "top-name"; return s; });
    text(lab, name);
    placeChildren(row, [h.hideLabel ? null : lab, w]);
    return row;
  }

  const sub = (path, name) => (path === "" ? name : path + "/" + name);

  // The text of a form, for a table cell or a popup.
  function formText(f) {
    switch (f.t) {
      case "bool": return f.v === null ? "" : f.v ? "True" : "False";
      case "choice": return f.v < 0 ? "" : f.opts[f.v];
      case "choices": return f.v.map((k) => f.opts[k]).join(", ");
      case "rec": return f.name + " {" + f.fields.map((x) => x.n + " = " + formText(x.f)).join(", ") + "}";
      case "sum": return [f.con].concat(f.fields.map((x) => formText(x.f))).join(" ");
      case "list": return "[" + f.items.map(formText).join(", ") + "]";
      default: return f.v === undefined || f.v === null ? "" : String(f.v);
    }
  }

  // A task made again for every version of a share (K.withShared) has the
  // version in its id ("0/1#259/2"). Parts that are only shown (a map, a
  // table) keep their element across versions by the id without it, so a map
  // keeps its pan and zoom and nothing flickers.
  const stableId = (id) => id.replace(/#\d+/g, "");

  // A list (only shown): a table when the elements are records, else text.
  function listForm(ctx, key, f) {
    key = stableId(key);
    const recs = f.items.length > 0 && f.items.every((x) => x.t === "rec");
    if (!recs) return valueText(ctx, key, f.items.map(formText).join(", "));
    const names = f.items[0].fields.map((x) => x.n);
    const sig = "table:" + names.join(",");
    const t = el(ctx, key, sig, () => {
      const t = ctx.doc.createElement("table");
      t.className = "top-list";
      const tr = t.createTHead().insertRow();
      names.forEach((n) => { const th = ctx.doc.createElement("th"); th.textContent = n; tr.appendChild(th); });
      t.createTBody();
      return t;
    });
    const body = t.tBodies[0];
    while (body.rows.length > f.items.length) body.deleteRow(-1);
    f.items.forEach((it, r) => {
      const row = body.rows[r] || body.insertRow();
      it.fields.forEach((x, c) => { const cell = row.cells[c] || row.insertCell(); const v = formText(x.f); if (cell.textContent !== v) cell.textContent = v; });
    });
    return t;
  }

  // == Maps (the Map hint) =====================================================
  //
  // Every record in the value with fields `lat` and `lng` is a point (label:
  // `name`; a field `rangeKm` above 0 makes it a circle). One Leaflet map per task id,
  // kept across renders; the view is set only the first time, so the user's
  // pan and zoom survive a new value. Points are matched by `id` (else
  // `name`) and moved in place.
  const LEAFLET = "https://unpkg.com/leaflet@1.9.4/dist/leaflet";
  let leafletPromise = null;
  function loadLeaflet(doc) {
    const win = doc.defaultView || global;
    if (win.L && typeof win.L.map === "function") return Promise.resolve(win.L);
    if (leafletPromise) return leafletPromise;
    leafletPromise = new Promise((resolve) => {
      const link = doc.createElement("link");
      link.rel = "stylesheet"; link.href = LEAFLET + ".css";
      doc.head.appendChild(link);
      const sc = doc.createElement("script");
      sc.src = LEAFLET + ".js"; sc.async = true;
      sc.onload = () => resolve(win.L && typeof win.L.map === "function" ? win.L : null);
      sc.onerror = () => resolve(null);
      doc.head.appendChild(sc);
    });
    return leafletPromise;
  }

  function points(f, out) {
    if (!f) return out;
    if (f.t === "list") f.items.forEach((x) => points(x, out));
    else if (f.t === "rec" || f.t === "sum") {
      const by = {};
      f.fields.forEach((x) => { by[x.n] = x.f; });
      if (by.lat && by.lng) {
        const lat = parseFloat(by.lat.v), lng = parseFloat(by.lng.v);
        if (isFinite(lat) && isFinite(lng)) {
          const name = by.name ? formText(by.name) : "";
          const id = by.id ? formText(by.id) : name;
          const range = by.rangeKm ? parseFloat(by.rangeKm.v) : NaN;
          const info = f.fields.filter((x) => x.n !== "lat" && x.n !== "lng").map((x) => x.n + ": " + formText(x.f)).join("<br>");
          out.push({ key: f.name + ":" + id, lat, lng, name, range, info, type: f.name });
        }
      }
      f.fields.forEach((x) => { if (x.f.t === "list" || x.f.t === "rec" || x.f.t === "sum") points(x.f, out); });
    }
    return out;
  }

  function mapView(ctx, id, m, f) {
    const box = el(ctx, "map:" + stableId(id), "div.top-map", () => {
      const d = ctx.doc.createElement("div");
      d.className = "top-map";
      d.__layers = new Map();
      return d;
    });
    box.__points = points(f, []);
    box.__view = m;
    loadLeaflet(ctx.doc).then((L) => {
      if (!L) { box.textContent = box.__points.map((p) => `${p.name} (${p.lat.toFixed(4)}, ${p.lng.toFixed(4)})`).join(", "); return; }
      if (!box.__map) {
        box.__map = L.map(box, { zoomControl: true }).setView([+m.lat, +m.lng], +m.zoom);
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: "&copy; OpenStreetMap" }).addTo(box.__map);
        setTimeout(() => box.__map && box.__map.invalidateSize(), 0);
      }
      const seen = new Set();
      box.__points.forEach((p) => {
        seen.add(p.key);
        let lay = box.__layers.get(p.key);
        const circle = isFinite(p.range) && p.range > 0;
        if (lay && lay.__circle !== circle) { lay.remove(); lay = null; }
        if (!lay) {
          lay = circle
            ? L.circle([p.lat, p.lng], { radius: p.range * 1000, weight: 1, fillOpacity: 0.06 })
            : L.circleMarker([p.lat, p.lng], { radius: 6, weight: 2, fillOpacity: 0.8 });
          lay.__circle = circle;
          lay.bindTooltip("", { permanent: !circle, direction: "right", offset: [6, 0], className: "top-map-label" });
          lay.bindPopup("");
          lay.addTo(box.__map);
          box.__layers.set(p.key, lay);
        } else lay.setLatLng([p.lat, p.lng]);
        if (circle) lay.setRadius(p.range * 1000);
        lay.setTooltipContent(p.name);
        lay.setPopupContent("<b>" + p.name + "</b><br>" + p.info);
      });
      box.__layers.forEach((lay, k) => { if (!seen.has(k)) { lay.remove(); box.__layers.delete(k); } });
    });
    return box;
  }

  // Fields in the order of the layout: the named ones first, then the rest.
  function ordered(fields, order) {
    if (!order) return fields;
    const rank = (x) => { const i = order.indexOf(x.n); return i < 0 ? order.length : i; };
    return fields.map((x, i) => [x, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map((p) => p[0]);
  }

  function recordForm(ctx, key, id, path, f, readOnly) {
    // the record of the whole value also takes the rules for the task id
    const h = hints(ctx, { id: path === "" ? id : undefined, fieldKey: id + ":" + path, type: f.name });
    const fs = el(ctx, key, "fieldset", () => {
      const e = ctx.doc.createElement("fieldset");
      e.appendChild(ctx.doc.createElement("legend"));
      const box = ctx.doc.createElement("div"); box.className = "top-fields";
      e.appendChild(box);
      return e;
    });
    const [legend, box] = [fs.children[0], fs.children[1]];
    boxClass(fs, "top-rec top-type-" + cls(f.name), h, box);
    text(legend, f.name);
    legend.style.display = h.hideLabel ? "none" : "";
    placeChildren(box, ordered(f.fields, h.order).map((x) => form(ctx, id, sub(path, x.n), x.n, x.f, readOnly)));
    return fs;
  }

  function sumForm(ctx, key, id, path, f, readOnly) {
    const h = hints(ctx, { id: path === "" ? id : undefined, fieldKey: id + ":" + path, type: f.name });
    const box = el(ctx, key, "div.sum", () => ctx.doc.createElement("div"));
    boxClass(box, "top-sum top-type-" + cls(f.name), h);
    let head;
    if (readOnly) head = valueText(ctx, "con:" + key, f.con);
    else {
      head = el(ctx, "con:" + key, "select", () => {
        const s = ctx.doc.createElement("select");
        s.addEventListener("change", () => s.__send(s.__field, s.value));
        return s;
      });
      head.__send = ctx.send; head.__field = id + ":" + path;
      const opts = (f.con === "" ? ["—"] : []).concat(f.alts);
      const sig = opts.join("\u0001");
      if (head.__opts !== sig) {
        head.innerHTML = "";
        for (const o of opts) { const op = ctx.doc.createElement("option"); op.value = o === "—" ? "" : o; op.textContent = o; op.disabled = o === "—"; head.appendChild(op); }
        head.__opts = sig;
      }
      if (ctx.doc.activeElement !== head) head.value = f.con;
    }
    placeChildren(box, [head, ...ordered(f.fields, h.order).map((x) => form(ctx, id, sub(path, x.n), x.n, x.f, readOnly))]);
    return box;
  }

  function textInput(ctx, key, id, path, type, value) {
    const inp = el(ctx, key, "input.text", () => {
      const i = ctx.doc.createElement("input");
      i.type = "text";
      // Enter also fires `change` when the text changed.
      i.addEventListener("change", () => i.__send(i.__field, i.value));
      return i;
    });
    inp.__send = ctx.send; inp.__field = id + ":" + path;
    inp.inputMode = type === "int" ? "numeric" : type === "float" ? "decimal" : "text";
    inp.className = "top-input top-" + type;
    // A field the user is typing in keeps its text (also invalid text: the
    // message says what is wrong); others show the value of the model.
    if (ctx.doc.activeElement !== inp && inp.value !== value) inp.value = value;
    return inp;
  }

  // Choose one of a list (K.choose): a select; the event is the index.
  function choiceSelect(ctx, key, id, path, f) {
    const s = el(ctx, key, "select.choice", () => {
      const x = ctx.doc.createElement("select");
      x.addEventListener("change", () => x.__send(x.__field, x.value));
      return x;
    });
    s.__send = ctx.send; s.__field = id + ":" + path;
    s.className = "top-input top-choice";
    const sig = (f.v < 0 ? "-\u0001" : "") + f.opts.join("\u0001");
    if (s.__opts !== sig) {
      s.innerHTML = "";
      if (f.v < 0) { const op = ctx.doc.createElement("option"); op.value = ""; op.textContent = "—"; op.disabled = true; s.appendChild(op); }
      f.opts.forEach((o, k) => { const op = ctx.doc.createElement("option"); op.value = String(k); op.textContent = o; s.appendChild(op); });
      s.__opts = sig;
    }
    if (ctx.doc.activeElement !== s) s.value = f.v < 0 ? "" : String(f.v);
    return s;
  }

  // Choose several (K.chooseMany): a checkbox per option; the event is the
  // list of checked indices, comma-separated.
  function choiceBoxes(ctx, key, id, path, f) {
    const box = el(ctx, key, "div.choices", () => { const x = ctx.doc.createElement("div"); x.className = "top-choices"; return x; });
    const items = f.opts.map((o, k) => {
      const lab = el(ctx, key + ":" + k, "label.choice", () => {
        const l = ctx.doc.createElement("label");
        const c = ctx.doc.createElement("input"); c.type = "checkbox";
        c.addEventListener("change", () => {
          const all = [...l.parentNode.querySelectorAll("input[type=checkbox]")];
          l.__send(l.__field, all.map((b, j) => (b.checked ? String(j) : null)).filter((x) => x !== null).join(","));
        });
        l.appendChild(c); l.appendChild(ctx.doc.createElement("span"));
        return l;
      });
      lab.__send = ctx.send; lab.__field = id + ":" + path;
      lab.firstChild.checked = f.v.includes(k);
      text(lab.lastChild, o);
      return lab;
    });
    placeChildren(box, items);
    return box;
  }

  function checkbox(ctx, key, id, path, v) {
    const c = el(ctx, key, "input.checkbox", () => {
      const i = ctx.doc.createElement("input");
      i.type = "checkbox";
      i.addEventListener("change", () => i.__send(i.__field, i.checked ? "True" : "False"));
      return i;
    });
    c.__send = ctx.send; c.__field = id + ":" + path;
    c.indeterminate = v === null;
    c.checked = v === true;
    return c;
  }

  function valueText(ctx, key, s) {
    const e = el(ctx, key, "span.value", () => { const x = ctx.doc.createElement("span"); x.className = "top-value"; return x; });
    return text(e, s);
  }

  global.SaplUi = { render, parseBlock };
  if (typeof module !== "undefined" && module.exports) module.exports = { render, parseBlock };
})(typeof window !== "undefined" ? window : globalThis);
