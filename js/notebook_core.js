/**
 * notebook_core.js -- the logic of the Sapl notebook, apart from the page
 * (26 September 2026). Used by notebook.html; it also loads in Node for
 * tests.
 *
 * File format: an ordinary .spp file with cell markers in comments
 * (jupytext "percent"):
 *
 *   //%% [markdown]
 *   // # Titel
 *   //%%
 *   import "lib/list.spp" as L
 *   //%%
 *   L.sum (L.range 1 10)
 *
 * A code cell is EITHER a block of definitions OR exactly one expression:
 *   - definition: a line in column 0 that starts with `::`, `#`, `import `
 *     or `module `, or an `=` at the top bracket level (not `==`, `<=`,
 *     `>=`, `!=`), unless the cell starts with `let`;
 *   - otherwise an expression; it may span several lines, as long as the
 *     continuation lines are indented.
 *
 * Running: the notebook mode of the REPL in Sapl (`:nb`, generateNbInput
 * and parseNbOutput below), with lib/notebook_glue.cfp as the output layer.
 *
 * Recomputing per cell: `dependents` finds, by name, which cells depend on
 * a changed cell. A run always takes all definition cells, but only the
 * chosen expression cells; the output of the other cells stays.
 *
 * Special cell kinds, as comments in the file (so it stays a valid Sapl+
 * file, like [markdown]):
 *   //%% [type]  -- every line an expression; shows its type (in notebook
 *                   mode, typed against the session);
 *   //%% [lc]    -- pure lambda calculus via lc_repl/lc_repl.jmvm; all lc
 *                   cells together form one session (lcInput/parseLcOutput).
 */
(function (root) {
  const MARK_RE = /^\/\/%%(.*)$/;

  // The notebook's settings (8 October 2026): a line
  // `//%% [instellingen] volgorde=boven-naar-beneden` (the file format keeps
  // its Dutch words). Only what differs from the default goes into the file
  // ("in any order" is the default), so existing notebooks do not change.
  const SETTINGS_RE = /^\/\/%% \[instellingen\](.*)$/;
  // The banner at the bottom in presentation mode: `//%% [banner] left | middle | right`,
  // with {dia} and {n} for the slide number and the number of slides.
  const BANNER_RE = /^\/\/%% \[banner\](.*)$/;

  /** { order: "any" | "top", values: true | false, hideCode?: true, engine?: "r2w" | "auto" } (`waarden=uit`: keep
   * no values across sessions; `code=verborgen`: show only text and output;
   * `stijl=path.css`: a stylesheet of its own, the path from websapl/; a line
   * `//%% [banner] ...`: the banner in presentation mode) */
  function parseSettings(text) {
    const settings = { order: "any", values: true };
    for (const line of text.replace(/\r\n/g, "\n").split("\n")) {
      const b = line.match(BANNER_RE);
      if (b && b[1].trim()) settings.banner = b[1].trim();
      const m = line.match(SETTINGS_RE);
      const st = m && m[1].match(/\bstijl=(\S+)/);
      if (st) settings.style = st[1];
      if (m && /\bvolgorde=boven-naar-beneden\b/.test(m[1])) settings.order = "top";
      if (m && /\bwaarden=uit\b/.test(m[1])) settings.values = false;
      if (m && /\bcode=verborgen\b/.test(m[1])) settings.hideCode = true;
      // engine=wasm|auto: the engine the notebook opens with (wasm: r2w, without the JMVM)
      const en = m && m[1].match(/\bengine=(wasm|auto)\b/);
      if (en) settings.engine = en[1] === "wasm" ? "r2w" : "auto";
    }
    return settings;
  }

  function parseNotebook(text) {
    const cells = [];
    let cur = { kind: "code", folded: false, lines: [] };
    let sawMarker = false;
    for (const line of text.replace(/\r\n/g, "\n").split("\n")) {
      if (SETTINGS_RE.test(line) || BANNER_RE.test(line)) continue;
      const m = line.match(MARK_RE);
      if (m) {
        if (sawMarker || cur.lines.some((l) => l.trim() !== "")) cells.push(cur);
        sawMarker = true;
        cur = { kind: markerKind(m[1]), folded: markerFolded(m[1]), lines: [] };
      } else {
        cur.lines.push(line);
      }
    }
    cells.push(cur);
    return cells.map((c) => {
      const res = {
        kind: c.kind,
        source: trimBlankEdges(COMMENTED.includes(c.kind) ? c.lines.map(unComment) : c.lines).join("\n"),
      };
      if (c.folded && c.kind !== "markdown") res.folded = true;
      return res;
    });
  }

  // Cell kinds that are comments in the file.
  const COMMENTED = ["markdown", "lc", "type", "hs", "stdin"];

  function markerKind(rest) {
    const m = rest.match(/\[(?:[^[\]]*\b)?(markdown|lc|type|hs|stdin)\b[^[\]]*\]/);
    return m ? m[1] : "code";
  }

  function markerFolded(rest) {
    return /\[[^[\]]*\bingeklapt\b[^[\]]*\]/.test(rest);
  }

  function unComment(line) {
    if (line.startsWith("// ")) return line.slice(3);
    if (line.startsWith("//")) return line.slice(2);
    return line;
  }

  function trimBlankEdges(lines) {
    let a = 0, b = lines.length;
    while (a < b && lines[a].trim() === "") a++;
    while (b > a && lines[b - 1].trim() === "") b--;
    return lines.slice(a, b);
  }

  function serializeNotebook(cells, settings) {
    const out = [];
    const set = [];
    if (settings && settings.order === "top") set.push("volgorde=boven-naar-beneden");
    if (settings && settings.values === false) set.push("waarden=uit");
    if (settings && settings.hideCode) set.push("code=verborgen");
    if (settings && settings.style) set.push("stijl=" + settings.style);
    if (settings && (settings.engine === "r2w" || settings.engine === "auto")) set.push("engine=" + (settings.engine === "r2w" ? "wasm" : "auto"));
    if (set.length) out.push("//%% [instellingen] " + set.join(" "));
    if (settings && settings.banner) out.push("//%% [banner] " + settings.banner);
    for (const c of cells) {
      const tags = [];
      if (c.kind !== "code") tags.push(c.kind);
      if (c.folded && c.kind !== "markdown") tags.push("ingeklapt");
      out.push(tags.length ? `//%% [${tags.join(", ")}]` : "//%%");
      const lines = c.source.split("\n");
      if (COMMENTED.includes(c.kind)) out.push(...lines.map((l) => (l === "" ? "//" : "// " + l)));
      else out.push(...lines);
    }
    return out.join("\n") + "\n";
  }

  /** A one-line summary for a folded cell. */
  function cellSummary(c) {
    const lines = codeLines(c.source || "");
    const total = (c.source || "").split("\n").length;
    if (c.kind === "code" && classifyCell(c.source || "").kind === "def") {
      const names = definedNames(c.source || "");
      for (const l of lines) {
        const tm = l.match(/^::([A-Za-z_][A-Za-z0-9_']*)/);
        if (tm && !names.includes(tm[1])) names.unshift(tm[1]);
      }
      const shown = names.slice(0, 6).join(", ") + (names.length > 6 ? ", …" : "");
      return shown ? `${shown} (${total} ${total === 1 ? "line" : "lines"})` : `definitions (${total} lines)`;
    }
    const first = (lines[0] || (c.source || "").split("\n")[0] || "").trim();
    return first.length > 72 ? first.slice(0, 69) + "…" : (first || "empty cell");
  }

  // Code without comment lines; `//` inside a line stays (the preprocessor
  // removes it itself, and it may be inside a string).
  function codeLines(source) {
    return source.split("\n").filter((l) => l.trim() !== "" && !l.trim().startsWith("//"));
  }

  function hasTopLevelEquals(text) {
    let depth = 0;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === '"') {
        i++;
        while (i < text.length && text[i] !== '"') { if (text[i] === "\\") i++; i++; }
      } else if (c === "'") {
        i++;
        while (i < text.length && text[i] !== "'") i++;
      } else if (c === "/" && text[i + 1] === "/") {
        while (i < text.length && text[i] !== "\n") i++;
      } else if (c === "(" || c === "[" || c === "{") depth++;
      else if (c === ")" || c === "]" || c === "}") depth--;
      else if (c === "=" && depth === 0) {
        const prev = text[i - 1], next = text[i + 1];
        if (!"=<>!".includes(prev) && next !== "=" && next !== ">") return true;
      }
    }
    return false;
  }

  /** { kind: "empty" | "def" | "expr", error?: string } */
  function classifyCell(source) {
    const lines = codeLines(source);
    if (lines.length === 0) return { kind: "empty" };
    const col0 = lines.filter((l) => !/^\s/.test(l));
    if (col0.some((l) => /^(::|#|import |module )/.test(l))) return checkDef(col0);
    const text = lines.join("\n");
    if (!/^let\b/.test(lines[0].trim()) && hasTopLevelEquals(text)) return checkDef(col0);
    if (/^\s/.test(lines[0])) return { kind: "expr", error: "An expression must start in column 0." };
    if (col0.length > 1) {
      return { kind: "expr", error: "One expression per cell (indent continuation lines), or only definitions." };
    }
    return { kind: "expr" };
  }

  function checkDef(col0) {
    if (col0.some((l) => /^start\b/.test(l))) {
      return { kind: "def", error: "`start` is reserved: the notebook makes it itself." };
    }
    return { kind: "def" };
  }

  const NO_MESSAGE = "The cell stopped without a message.";

  const VM_TRAILER_RE = /^(res: |Elapsed time|nr gc|instr executed|calls: |creates: )/;

  /**
   * Reads the output of a run: per cell number n
   *   { blocks: [{ kind, content }], ended: bool, error?: string }
   * kind is value/text/markdown/table/graphics, or "print" for output the
   * cell wrote itself with print/printString. A cell without @@end has
   * stopped; the text left over (the message of `error`) goes into
   * `error`.
   */
  function parseOutput(raw) {
    const lines = raw.split("\n");
    const startIdx = lines.findIndex((l) => l.startsWith("execution started"));
    const body = startIdx === -1 ? lines : lines.slice(startIdx + 1);
    const result = {};
    let cur = null;
    let block = null;
    let loose = [];
    for (const line of body) {
      const begin = line.match(/^@@begin (\d+)$/);
      const end = line.match(/^@@end (\d+)$/);
      const kind = line.match(/^@@(value|text|markdown|table|graphics|form|interactive|ui)$/);
      if (begin) {
        cur = { blocks: [], ended: false };
        result[+begin[1]] = cur;
        block = null;
      } else if (end && cur) {
        cur.ended = true;
        cur = null;
        block = null;
      } else if (kind && cur) {
        block = { kind: kind[1], lines: [] };
        cur.blocks.push(block);
      } else if (cur) {
        if (!block) { block = { kind: "print", lines: [] }; cur.blocks.push(block); }
        block.lines.push(line);
      } else if (line !== "" && !VM_TRAILER_RE.test(line) && line !== "stop") {
        loose.push(line);
      }
    }
    for (const n of Object.keys(result)) {
      const r = result[n];
      for (const b of r.blocks) {
        while (b.lines.length && b.lines[b.lines.length - 1] === "") b.lines.pop();
        b.content = b.lines.join("\n");
        delete b.lines;
      }
      if (!r.ended) {
        // The last lines hold the error message, with the VM's closing
        // lines (`stop`, statistics) after it.
        const text = r.blocks.map((b) => b.content).join("\n")
          .split("\n").filter((l) => !VM_TRAILER_RE.test(l)).join("\n")
          .replace(/stop\s*$/, "").trim();
        r.error = text || NO_MESSAGE;
        r.blocks = [];
      }
    }
    return { cells: result, loose: loose.join("\n") };
  }

  /** Names a definition cell defines in column 0 (functions, operators). */
  function definedNames(source) {
    const names = [];
    for (const l of codeLines(source)) {
      if (/^\s/.test(l) || /^(::|#|import |module )/.test(l)) continue;
      const m = l.match(/^\(([^)\s]+)\)/) || l.match(/^([A-Za-z_][A-Za-z0-9_']*)/);
      if (m && !names.includes(m[1])) names.push(m[1]);
    }
    return names;
  }

  /**
   * Names of definitions without arguments with `=` (not `=:`) whose body
   * is more than a bare number, string or character: every use computes it
   * again. The notebook shows a short hint to `=:` for them (a CAF, shared).
   * Only the first line of a definition counts; a continuation line starts
   * with a space.
   */
  function cafHintNames(source) {
    const names = [];
    for (const l of codeLines(source)) {
      if (/^\s/.test(l) || /^(::|#|import |module )/.test(l)) continue;
      const m = l.match(/^([a-z_][A-Za-z0-9_']*)\s*=(?![=:])(.*)$/);
      if (!m || m[1] === "start") continue;
      if (/^\s*(-?\d+(\.\d+)?|"[^"]*"|'.'|True|False)?\s*$/.test(m[2])) continue;
      // A constructor with only literal values (`golf = Golf 1.0 3 True`,
      // as a form writes them): nothing to compute either.
      if (isLiteralCon(m[2].replace(/\s*\/\/.*$/, ""))) continue;
      if (!names.includes(m[1])) names.push(m[1]);
    }
    return names;
  }

  const LITERAL_RE = /^(-?\d+(\.\d+)?|\((0|0\.0) - \d+(\.\d+)?\)|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])'|True|False)$/;

  function isLiteralCon(rhs) {
    const parts = splitArgs(rhs.trim());
    return parts.length > 1 && /^[A-Z]/.test(parts[0]) && parts.slice(1).every((p) => LITERAL_RE.test(p));
  }

  // == Dependencies ===========================================================

  const KEYWORDS = new Set(["let", "in", "case", "if", "then", "else", "import", "as", "module", "nomatch", "try", "throw", "otherwise"]);

  function stripLiterals(text) {
    return text.replace(/"(?:\\.|[^"\\])*"/g, " ").replace(/'(?:\\.|[^'\\])'/g, " ").replace(/\/\/.*$/gm, " ");
  }

  /** Names a cell uses; `L.map` counts as a use of `L`. */
  function referencedNames(source) {
    const refs = new Set();
    for (const m of stripLiterals(source).matchAll(/[A-Za-z_][A-Za-z0-9_']*/g)) {
      if (!KEYWORDS.has(m[0])) refs.add(m[0]);
    }
    return refs;
  }

  /**
   * What a definition cell provides: functions and operators, constructors
   * from `::` lines, and import aliases. A hook `render_X`/`show_X` counts as
   * providing `X`: whoever shows an X depends on that hook. `global`: the cell
   * has an `#import` (textual, contents unknown): everything depends on it.
   */
  function providedNames(source) {
    const names = new Set(definedNames(source));
    let global = false;
    for (const l of codeLines(source)) {
      if (/^#import\b/.test(l)) global = true;
      const imp = l.match(/^import\s+"[^"]*"\s+as\s+([A-Z][A-Za-z0-9_]*)/);
      if (imp) names.add(imp[1]);
      const rec = l.match(/^::\s*([A-Z][A-Za-z0-9_]*)\s*=\s*\{([^}]*)\}?/);
      if (rec) {
        // A record: the constructor (the type name) and per field a getter
        // and a setter (preprocess/records.cfp).
        names.add(rec[1]);
        for (const f of rec[2].split(",")) {
          const m = f.trim().match(/^!?\s*([a-z_][A-Za-z0-9_']*)/);
          if (m) { names.add(m[1]); names.add("set" + m[1][0].toUpperCase() + m[1].slice(1)); }
        }
      } else if (/^::/.test(l)) {
        const rhs = l.split("=").slice(1).join("=");
        for (const alt of rhs.split("|")) {
          const c = alt.trim().match(/^([A-Z][A-Za-z0-9_]*)/);
          if (c) names.add(c[1]);
        }
      }
    }
    for (const n of [...names]) {
      const h = n.match(/^(?:render|show)_(.+)$/);
      if (h) names.add(h[1]);
    }
    return { names, global };
  }

  /**
   * All cells that depend (through definitions, transitively) on cell
   * `start`, including `start` itself. Only code and type cells; lc cells
   * form their own session (see lcInput).
   */
  function dependents(cells, start) {
    const result = new Set([start]);
    const queue = [start];
    while (queue.length) {
      const d = queue.shift();
      const c = cells[d];
      if (!c || c.kind !== "code" || classifyCell(c.source).kind !== "def") continue;
      const { names, global } = providedNames(c.source);
      cells.forEach((other, i) => {
        if (result.has(i) || (other.kind !== "code" && other.kind !== "type")) return;
        const refs = referencedNames(other.source);
        if (global || [...names].some((n) => refs.has(n))) { result.add(i); queue.push(i); }
      });
    }
    return result;
  }

  // == lc cells ==============================================================

  /** All lines of all lc cells, in order: one lc_repl session. */
  function lcInput(cells) {
    const lines = [];
    cells.forEach((c, i) => {
      if (c.kind !== "lc") return;
      for (const l of c.source.split("\n")) {
        if (l.trim() !== "" && !l.trim().startsWith("--")) lines.push({ cell: i, text: l.trim() });
      }
    });
    return { lines, stdin: lines.map((l) => l.text).concat(["quit"]).join("\n") + "\n" };
  }

  /**
   * lc_repl writes "lc> " before every input line. The k-th prompt belongs
   * to line k; if lc_repl stops on an error (Sapl's `error` stops the VM),
   * the lines after it have no prompt.
   * { cellIndex: [{ line, output } | { line, error } | { line, notRun }] }
   */
  function parseLcOutput(raw, lines) {
    const startIdx = raw.indexOf("execution started");
    let body = startIdx === -1 ? raw : raw.slice(raw.indexOf("\n", startIdx) + 1);
    const chunks = body.split("lc> ");
    const out = {};
    let stopped = false;
    lines.forEach((l, k) => {
      let entry;
      const chunk = chunks[k + 1];
      if (stopped || chunk === undefined) entry = { line: l.text, notRun: true };
      else {
        const isLast = k + 1 === chunks.length - 1;
        let text = chunk.replace(/\n?(res: .*|Elapsed time.*|nr gc.*|instr executed.*|calls: .*|creates: .*)$/gm, "").replace(/stop\s*$/, "").trimEnd();
        if (isLast) { stopped = true; entry = { line: l.text, error: text || "lc_repl stopped on this line" }; }
        else entry = { line: l.text, output: text };
      }
      (out[l.cell] = out[l.cell] || []).push(entry);
    });
    return out;
  }

  // == Haskell cells (4 November 2026) =======================================
  // All hs cells together are one Haskell module (translated to the JMVM;
  // /api/notebook/hs in the Workbench). A cell is definitions (data, class,
  // instance, import, signatures, f x = ...) or one expression. An
  // expression becomes a definition nbCel<i> = ...; main prints a marker per
  // expression cell and then the value (print), or runs the action (an IO
  // expression: starts with do, putStrLn, print, mapM_, ...).
  const HS_ACTION = /^(do\b|putStr|putStrLn|print|mapM_|forM_|sequence_|when|unless|interact|getLine|getChar|getContents|readLn|isEOF)\b/;
  // An `=` right after an operator character belongs to an operator (`>>=`,
  // `<=`, `/=`), not to a definition (30 November 2026: `getLine >>= putStrLn`
  // was taken for a definition).
  const HS_DEF = /^(data|type|newtype|class|instance|import|infixl?|infixr|deriving)\b|^[a-z_][A-Za-z0-9_']*(\s+[^=]*?)?\s*((?<![!#$%&*+./<=>?@\\^|~:-])=(?![=>])|\|)|^\(?[^\s=]*\)?\s*::|^[a-z_][A-Za-z0-9_']*\s*,.*::/;

  function hsCellKind(source) {
    const lines = source.split("\n").filter((l) => l.trim() !== "" && !l.trim().startsWith("--"));
    if (!lines.length) return "empty";
    if (lines.some((l) => !/^\s/.test(l) && HS_DEF.test(hsWithoutBrackets(l)) && !/^(let|if|case)\b/.test(l))) return "def";
    return HS_ACTION.test(lines[0].trim()) ? "action" : "expr";
  }

  // A line without strings, characters and what is between [ ] or { }: the |
  // of a list comprehension (`table [..] [[..] | x <- xs]`) is no guard, and
  // an = in a string or a record (`p { px = 3 }`) no definition.
  function hsWithoutBrackets(l) {
    let t = l.replace(/"(\\.|[^"\\])*"/g, '""').replace(/'(\\.|[^'\\])'/g, "' '");
    for (let prev = null; prev !== t;) { prev = t; t = t.replace(/\[[^\[\]]*\]/g, "").replace(/\{[^{}]*\}/g, ""); }
    return t;
  }

  /** { source, lineCell: [cell index per line (1-based)], cells: [{cell, kind}] } */
  function hsProgram(cells) {
    const out = [], lineCell = [null];
    const push = (text, cell) => { out.push(text); lineCell.push(cell); };
    push("module Nb where", null);
    const hs = [];
    cells.forEach((c, i) => { if (c.kind === "hs") hs.push({ cell: i, kind: hsCellKind(c.source), source: c.source }); });
    // imports first (Haskell wants them at the top)
    for (const h of hs) for (const l of h.source.split("\n")) if (/^import\s/.test(l)) push(l, h.cell);
    for (const h of hs) {
      if (h.kind === "def") {
        for (const l of h.source.split("\n")) if (!/^import\s/.test(l)) push(l, h.cell);
      } else if (h.kind === "expr" || h.kind === "action") {
        push(`nbCel${h.cell} =`, h.cell);
        for (const l of h.source.split("\n")) push("  " + l, h.cell);
      }
    }
    // A cell that starts with do can be IO, or Maybe, a list, Either
    // (Haskell lite H4): nbRun runs an IO action and prints the rest.
    const isDo = (h) => h.kind === "action" && /^do\b/.test(h.source.trim());
    if (hs.some(isDo)) {
      for (const l of ["class NbRun a where", "  nbRun :: a -> IO ()", "instance NbRun (IO a) where", "  nbRun m = m >> return ()",
        "instance Show a => NbRun (Maybe a) where", "  nbRun x = print x", "instance Show a => NbRun [a] where", "  nbRun x = print x",
        "instance (Show a, Show b) => NbRun (Either a b) where", "  nbRun x = print x"]) push(l, null);
    }
    push("main :: IO ()", null);
    push("main = do", null);
    const runs = hs.filter((h) => h.kind === "expr" || h.kind === "action");
    if (!runs.length) push("  return ()", null);
    for (const h of runs) {
      push(`  putStrLn ("\\x01" ++ "${h.cell}")`, null);
      push(isDo(h) ? `  nbRun nbCel${h.cell}` : h.kind === "action" ? `  nbCel${h.cell}` : `  print nbCel${h.cell}`, null);
    }
    return { source: out.join("\n") + "\n", lineCell, cells: hs };
  }

  // == Haskell cells through the :nb session (30 November 2026) ==============
  // docs/2026-11-10_haskell_notebook_via_nb_plan.md, steps 2 and 4. The
  // Haskell cells are still one module, but with a line `-- @@cel K kind`
  // in front of each cell: hs2spp translates the whole module and prints the
  // result per cell (`@@hscel K def|expr|io`, `@@hsgen` for the copies per
  // type). The page puts those into the :nb input of the Sapl cells (one
  // session, incremental per cell), with the Prelude as a prebuilt module.
  const HS_PRELUDE_CELL = 900000, HS_GEN_CELL = 900001;
  const HS_PRELUDE_IMPORT = 'import "haskell_lite/hprelude.spp" as HP (..)';

  /** { source, lineCell, cells: [{cell, kind}] } like hsProgram, with cell markers. */
  function hsCellProgram(cells) {
    // lineInCell: per line of the module its line in the cell (0: a line the
    // page added), for messages (hsCellError)
    // lineIndent: the spaces the page put in front of a line of the cell (an
    // expression cell 2, a `do` body 6), for the column in a message
    const out = [], lineCell = [null], lineInCell = [0], lineIndent = [0];
    let inCell = 0;
    const push = (text, cell, own, indent) => { out.push(text); lineCell.push(cell); lineInCell.push(own ? ++inCell : 0); lineIndent.push(indent || 0); };
    const start = () => { inCell = 0; };
    push("module Nb where", null);
    const hs = [];
    cells.forEach((c, i) => { if (c.kind === "hs") hs.push({ cell: i, kind: hsCellKind(c.source), source: c.source }); });
    for (const h of hs) for (const l of h.source.split("\n")) if (/^import\s/.test(l)) push(l, h.cell);
    // A `do` cell can be IO, or Maybe, a list, Either: nbRun runs an IO
    // action and prints the rest (as in hsProgram); outside the cells.
    const isDo = (h) => h.kind === "action" && /^do\b/.test(h.source.trim());
    if (hs.some(isDo)) {
      for (const l of ["class NbRun a where", "  nbRun :: a -> IO ()", "instance NbRun (IO a) where", "  nbRun m = m >> return ()",
        "instance Show a => NbRun (Maybe a) where", "  nbRun x = print x", "instance Show a => NbRun [a] where", "  nbRun x = print x",
        "instance (Show a, Show b) => NbRun (Either a b) where", "  nbRun x = print x"]) push(l, null);
    }
    for (const h of hs) {
      start();
      if (h.kind === "def") {
        push(`-- @@cel ${h.cell} def`, h.cell);
        // an import line stays counted (it moved to the top)
        for (const l of h.source.split("\n")) { if (!/^import\s/.test(l)) push(l, h.cell, true); else inCell++; }
      } else if (h.kind === "expr") {
        push(`-- @@cel ${h.cell} expr`, h.cell);
        push(`nbCel${h.cell} =`, h.cell);
        for (const l of h.source.split("\n")) push("  " + l, h.cell, true, 2);
      } else if (h.kind === "action") {
        push(`-- @@cel ${h.cell} io`, h.cell);
        if (isDo(h)) {
          push(`nbCel${h.cell} = nbRun nbBody${h.cell}`, h.cell);
          push("  where", h.cell);
          push(`    nbBody${h.cell} =`, h.cell);
          for (const l of h.source.split("\n")) push("      " + l, h.cell, true, 6);
        } else {
          push(`nbCel${h.cell} =`, h.cell);
          for (const l of h.source.split("\n")) push("  " + l, h.cell, true, 2);
        }
      }
    }
    return { source: out.join("\n") + "\n", lineCell, lineInCell, lineIndent, cells: hs };
  }

  /** hsCompileError, with `(line N)` as the line within the cell. */
  function hsCellError(msg, prog) {
    const e = hsCompileError(msg, prog);
    // An unfinished last line of a cell is reported where the layout closes
    // it (`expected ), not ; (line N:1)`): on the next cell's marker or
    // after the module. Then it is the cell of the last line before.
    const m = (msg || "").match(/Nb\.hs:(\d+):/);
    if (m && /not [;}]/.test(msg) && !prog.lineInCell[+m[1]]) {
      for (let k = +m[1] - 1; k > 0; k--) if (prog.lineInCell[k]) { e.cell = prog.lineCell[k]; break; }
      e.text = e.text.replace(/\(line \d+(:\d+)?\)/, "(at the end of the cell)");
    }
    // `(line N)` or `(line N:C)` (since 18 December 2026 type errors have
    // a column too): the line within the cell, the column without the indent
    // the page added
    const text = e.text.replace(/\(line (\d+)(?::(\d+))?\)/g, (all, n, c) => {
      if (prog.lineCell[+n] !== e.cell) return all;
      // a line the page added (`nbCelK =`): the first line of the cell
      let k = prog.lineInCell[+n];
      if (k && c) return `(line ${k}:${Math.max(1, +c - ((prog.lineIndent && prog.lineIndent[+n]) || 0))})`;
      for (let j = +n + 1; !k && prog.lineCell[j] === e.cell; j++) k = prog.lineInCell[j];
      return k ? `(line ${k})` : all;
    });
    // `in nbCelK (line N)`: the name the page gave an expression cell
    return { cell: e.cell, text: text.replace(/ in nbCel\d+( \(line \d+(:\d+)?\))?/g, "") };
  }

  /**
   * The first position `(line L)` or `(line L:C)` in a cell's message:
   * { line, col (0: none), index, length } of that text, or null.
   */
  function hsErrorPos(text) {
    const m = /\(line (\d+)(?::(\d+))?\)/.exec(text || "");
    return m ? { line: +m[1], col: m[2] ? +m[2] : 0, index: m.index, length: m[0].length } : null;
  }

  /**
   * Input for a Haskell IO cell (30 November 2026): the text of the nearest
   * stdin cell (`//%% [stdin]`) above it, or "". Every IO cell runs as
   * `hp_runWithInput "<text>" (...)`, also without a stdin cell: otherwise
   * getLine would read the session's own input.
   */
  function hsStdinFor(cells, i) {
    for (let j = i - 1; j >= 0; j--) {
      if (cells[j].kind === "stdin") { const s = cells[j].source; return s === "" || s.endsWith("\n") ? s : s + "\n"; }
    }
    return "";
  }

  function hsWithInput(text, input, typed) {
    const lit = (t) => '"' + t.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n").replace(/\t/g, "\\t").replace(/\r/g, "") + '"';
    // Lines typed in the cell's input box (1 December 2026): after the
    // stdin cell, echoed in the output from there (a position in bytes, as
    // Sapl counts).
    if (typed && typed.length) {
      const extra = typed.map((l) => l + "\n").join("");
      return text.replace(/^hp_runMain \(/, `hp_runTyped ${lit(input + extra)} ${new TextEncoder().encode(input).length} (`);
    }
    return text.replace(/^hp_runMain \(/, `hp_runWithInput ${lit(input)} (`);
  }

  /** The lines typed in an IO cell's input box, while its source is unchanged. */
  function hsTyped(c) { return c && c.typed && c.typedFor === c.source ? c.typed : []; }

  /**
   * A Haskell cell that stopped at the end of its input: the session puts
   * its output and the message together (parseOutput makes it the error);
   * split them, so the output shows above the input box. Otherwise null.
   */
  function hsSplitEof(error) {
    const m = (error || "").match(/^([\s\S]*?)(Prelude\.get(?:Line|Char): end of file)\s*$/);
    if (!m) return null;
    const out = hsCellOutput([{ kind: "print", content: m[1].replace(/\s+$/, "") }], "io");
    return Object.assign(out, { error: m[2] });
  }

  /** An IO cell that stopped because getLine/getChar found no more input. */
  function hsNeedsInput(o) { return !!(o && o.error && /(getLine|getChar): end of file/.test(o.error)); }

  /** The cell mode output of hs2spp: { cells: { index: {kind, text} }, gen }. */
  function parseHsCells(text) {
    const cells = {}, gen = [], hover = [];
    let cur = null;
    for (const line of (text || "").split("\n")) {
      const m = line.match(/^@@hscel (\d+) (def|expr|io)$/);
      if (m) { cur = { kind: m[2], lines: [] }; cells[+m[1]] = cur; continue; }
      if (line === "@@hsgen") { cur = null; continue; }
      // `@@hshover` (first, 18 December 2026): "L C name :: type" lines up to
      // the first cell; they are not Sapl, so not in gen
      if (line === "@@hshover") { cur = { lines: hover }; continue; }
      (cur ? cur.lines : gen).push(line);
    }
    // `// @@hstype name :: type` (a definition cell): the definitions panel
    for (const k of Object.keys(cells)) {
      const types = cells[k].lines.map((l) => l.match(/^\/\/ @@hstype (\S+) :: (.*)$/)).filter(Boolean).map((m) => ({ name: m[1], type: m[2] }));
      cells[k] = { kind: cells[k].kind, text: cells[k].lines.join("\n").trim(), types };
    }
    return { cells, gen: gen.join("\n").trim(), hover };
  }

  // == Editor services: the type at the cursor (18 December 2026) ===========
  /**
   * The `@@hshover` lines (module line, column, name, type) per cell: { cell:
   * { "line:col": { name, type } } }, with the line and column within the
   * cell (prog from hsCellProgram). A line the page added (`nbCelK =`) has
   * none. The first line for a position wins (hs2spp prints the newest first).
   */
  function hsHoverMap(hover, prog) {
    const per = {};
    for (const l of hover || []) {
      const m = /^(\d+) (\d+) (\S+) :: (.*)$/.exec(l);
      if (!m) continue;
      const n = +m[1], cell = prog.lineCell[n], k = prog.lineInCell[n];
      if (cell === null || cell === undefined || !k) continue;
      const col = +m[2] - ((prog.lineIndent && prog.lineIndent[n]) || 0);
      if (col < 1) continue;
      const at = per[cell] || (per[cell] = {});
      const key = k + ":" + col;
      if (!(key in at)) at[key] = { name: m[3], type: m[4] };
    }
    return per;
  }

  const HS_TOKEN_RE = /[A-Za-z_][\w']*|[0-9][0-9a-fA-FxXoO.eE_]*|[!#$%&*+./<=>?@\\^|~:-]+/g;

  /**
   * The type of the name (or number) at offset `at` of a cell's source, from
   * that cell's hsHoverMap: { text, type } or null. The token under the
   * cursor, or the one that ends just before it.
   */
  function hsTypeAt(map, source, at) {
    if (!map) return null;
    const before = source.slice(0, at).split("\n");
    const line = before.length, col0 = before[line - 1].length;
    const text = source.split("\n")[line - 1] || "";
    let hit = null;
    HS_TOKEN_RE.lastIndex = 0;
    for (let m; (m = HS_TOKEN_RE.exec(text));) {
      const s = m.index, e = s + m[0].length;
      if (s <= col0 && col0 < e) { hit = m; break; }
      if (e === col0) hit = m;
      if (s > col0) break;
    }
    if (!hit) return null;
    const t = map[line + ":" + (hit.index + 1)];
    if (!t) return null;
    const name = t.name === "#lit" ? hit[0] : /^[A-Za-z_]/.test(t.name) ? t.name : "(" + t.name + ")";
    return { text: name, type: t.type };
  }

  /**
   * The output of a Haskell expression or IO cell from the :nb blocks: the
   * text the cell printed (an IO cell; its value, the 0 of hp_runMain, is
   * left out) or the text of `show e` (the value). A Display value prints the
   * @@ protocol, which parseOutput already split at `@@table` etc.: put it
   * back together and split it with hsBlocks (which knows `@@/`).
   */
  function hsCellOutput(blocks, kind) {
    const parts = [];
    for (const b of blocks || []) {
      if (b.kind === "value") { if (kind !== "io") parts.push(b.content); }
      else if (b.kind === "print") parts.push(b.content);
      else parts.push("@@" + b.kind + "\n" + b.content);
    }
    const text = parts.join("\n").replace(/\s+$/, "");
    const hb = hsBlocks(text);
    return hb ? { hs: text, hsBlocks: hb } : { hs: text };
  }

  /** The output per cell: { cellIndex: text }; the last cell with a marker gets a runtime error. */
  function parseHsOutput(output, stderr, prog) {
    const by = {};
    let cur = null;
    for (const line of (output || "").split("\n")) {
      const m = line.match(/^\x01(\d+)$/);
      if (m) { cur = Number(m[1]); by[cur] = []; continue; }
      if (cur !== null) by[cur].push(line);
    }
    const res = {};
    for (const h of prog.cells) {
      if (h.kind === "def") res[h.cell] = { defs: true };
      else if (by[h.cell]) {
        const text = by[h.cell].join("\n").replace(/\s+$/, "");
        res[h.cell] = { text };
        const blocks = hsBlocks(text);
        if (blocks) res[h.cell].blocks = blocks;
      }
      else res[h.cell] = { notRun: true };
    }
    if (stderr && stderr.trim()) {
      const last = prog.cells.filter((h) => by[h.cell]).pop();
      const text = stderr.trim().replace(/^mhs: /, "");
      if (last) res[last.cell] = Object.assign({}, res[last.cell], { error: text });
      else return { all: text, cells: res };
    }
    return { cells: res };
  }

  /**
   * A value of type Display (Haskell lite, 7 November 2026) prints the @@
   * protocol: `@@table`, `@@graphics`, ... on a line of its own, and `@@/`
   * at the end of the block (plain text again after it). Such output as
   * blocks (like parseOutput), otherwise null (plain text).
   */
  function hsBlocks(text) {
    const lines = text.split("\n");
    if (!lines.some((l) => HS_BLOCK_RE.test(l))) return null;
    const blocks = [];
    let b = null;
    for (const l of lines) {
      const m = l.match(HS_BLOCK_RE);
      if (m) { b = { kind: m[1], lines: [] }; blocks.push(b); }
      else if (l === "@@/") b = null;
      else {
        if (!b) { b = { kind: "print", lines: [] }; blocks.push(b); }
        b.lines.push(l);
      }
    }
    return blocks.filter((x) => x.kind !== "print" || x.lines.some((l) => l !== "")).map((x) => {
      while (x.lines.length && x.lines[x.lines.length - 1] === "") x.lines.pop();
      return { kind: x.kind, content: x.lines.join("\n") };
    });
  }
  const HS_BLOCK_RE = /^@@(text|markdown|table|graphics)$/;

  /** A compile error (Nb.hs:line:column: ...) at the cell of that line. */
  function hsCompileError(msg, prog) {
    const m = (msg || "").match(/Nb\.hs:(\d+):(\d+)/);
    const n = m ? Number(m[1]) : 0;
    let cell = m ? prog.lineCell[n] : null;
    // An unfinished line at the end of a cell is reported only on the first
    // line of the next one (the layout closes it there with `;`).
    if (cell !== null && cell !== undefined && /found:\s*[;}]/.test(msg) && prog.lineCell[n - 1] !== cell) {
      const k = prog.cells.findIndex((h) => h.cell === cell);
      if (k > 0) cell = prog.cells[k - 1].cell;
    }
    const text = (msg || "").replace(/^[^\n]*Nb\.hs:\d+:\d+:\s*(error:\s*)?/, "");
    return { cell: cell === undefined ? null : cell, text: text.trim() || msg };
  }

  // == The notebook mode of the REPL in Sapl (8 October 2026) ================
  // The cells go as one file to `:nb path` (repl_sapl/mini_repl.spp), which
  // decides itself what must be compiled again. All definition cells go
  // along, the expression and type cells only when they are in `only` (or
  // all of them without `only`).
  // mode: "any" (in any order, one letrec) or "top" (from top to bottom).
  // Result: { input, exprCells: [{ cell, n }], errors }; errors: cells that
  // classifyCell rejects.
  // `valuesDir`: keep values in that directory: the REPL writes every
  // computed `=:` CAF into it, the engine adds `@@restore` lines.
  function generateNbInput(cells, only, mode, valuesDir, hsTr) {
    // Haskell cells need mode any: the generated block and the cells refer to each other.
    const out = [`@@mode ${mode === "top" && !hsTr ? "top" : "any"}`];
    if (valuesDir) out.push(`@@values ${valuesDir}`);
    // The definitions panel: the REPL sends only the lines of cells compiled
    // again (`@@defsame <cell>` for the rest). If a definition cell has no
    // panel yet (the first run on this page), all of them.
    if (cells.some((c) => c.kind === "code" && classifyCell(c.source).kind === "def" && !(c.output && c.output.defs))) out.push("@@defsall");
    const exprCells = [];
    const errors = {};
    let n = 0;
    if (hsTr) {
      out.push(`@@def ${HS_PRELUDE_CELL}`, HS_PRELUDE_IMPORT);
      if (hsTr.gen) out.push(`@@def ${HS_GEN_CELL}`, hsTr.gen);
    }
    cells.forEach((c, i) => {
      if (c.kind === "hs" && hsTr && hsTr.cells[i]) {
        const h = hsTr.cells[i];
        if (h.kind === "def") { if (h.text) out.push(`@@def ${i}`, h.text); }
        else if (only && !only.has(i)) return;
        else { n += 1; exprCells.push({ cell: i, n, hs: h.kind }); out.push(`@@expr ${i} ${n}`, h.kind === "io" ? hsWithInput(h.text, hsStdinFor(cells, i), hsTyped(c)) : h.text); }
        return;
      }
      // A type cell: every line an expression, typed against the session.
      if (c.kind === "type" && (!only || only.has(i))) out.push(`@@type ${i}`, c.source);
      if (c.kind !== "code") return;
      const cls = classifyCell(c.source);
      if (cls.error) { errors[i] = cls.error; return; }
      if (cls.kind === "def") out.push(`@@def ${i}`, c.source);
      else if (cls.kind === "expr" && (!only || only.has(i))) {
        n += 1;
        exprCells.push({ cell: i, n });
        out.push(`@@expr ${i} ${n}`, c.source);
      }
    });
    return { input: out.join("\n") + "\n", exprCells, errors };
  }

  /**
   * The output of `:nb`: the cells as in parseOutput, plus
   * defErrors { cellIndex: message } (a definition cell with an error, or one
   * that depends on such a cell; cell -1 is the output layer itself), error
   * (an error outside the cells), types { cellIndex: [{ expr, type } |
   * { expr, error }] } (the type cells), typeWarnings { cellIndex: [message] }
   * (type errors in definition cells; the code runs anyway), defs
   * { cellIndex: [{ name, type }] } (what a definition cell defines, with the
   * type when there is one), defsSame [cellIndex] (cells not compiled again:
   * keep their previous defs), done (the line @@nbdone came), and the kept
   * values: saved [{ name, hash, path }], restored [name] and valueErrors
   * [{ name, error }] (restoring or keeping failed; the cell then simply
   * computes).
   */
  function parseNbOutput(raw) {
    const defErrors = {};
    const types = {};
    const typeWarnings = {};
    const defs = {};
    const defsSame = [];
    const stale = [];
    const general = [];
    const rest = [];
    const saved = [], restored = [], valueErrors = [];
    const sends = [];   // @@send <tok> <message>: from a connected cell (D.connected) to the server
    let done = false;
    for (const line of raw.split("\n")) {
      const d = line.match(/^@@deferror (-?\d+) (.*)$/);
      const e = line.match(/^@@error (.*)$/);
      const tok = line.match(/^@@typeok (\d+) (.*) :: (.*)$/);
      const terr = line.match(/^@@typeerr (\d+) (.*?) @@ (.*)$/);
      const tw = line.match(/^@@typewarn (-?\d+) (.*)$/);
      const df = line.match(/^@@def (-?\d+) (\S+)(?: :: (.*))?$/);
      const ds = line.match(/^@@defsame (-?\d+)$/);
      const st = line.match(/^@@stale (\S+)$/);
      const sv = line.match(/^@@saved (\S+) (\S+) (.+)$/);
      const rs = line.match(/^@@restored (\S+)$/);
      const rf = line.match(/^@@(?:restorefailed|savefailed) (\S+) ?(.*)$/);
      const se = line.match(/^@@send (\S+) (.*)$/);
      if (se) sends.push({ tok: se[1], line: unescapeField(se[2]) });
      else if (st) stale.push(st[1]);
      else if (sv) saved.push({ name: sv[1], hash: sv[2], path: sv[3] });
      else if (rs) restored.push(rs[1]);
      else if (rf) valueErrors.push({ name: rf[1], error: rf[2] });
      else if (/^@@restorestale \S+$/.test(line)) continue;
      else if (df) (defs[+df[1]] = defs[+df[1]] || []).push({ name: df[2], type: df[3] || "" });
      else if (ds) defsSame.push(+ds[1]);
      else if (tw) (typeWarnings[+tw[1]] = typeWarnings[+tw[1]] || []).push(tw[2]);
      else if (tok) (types[+tok[1]] = types[+tok[1]] || []).push({ expr: tok[2], type: tok[3] });
      else if (terr) (types[+terr[1]] = types[+terr[1]] || []).push({ expr: terr[2], error: terr[3] });
      else if (d) defErrors[+d[1]] = defErrors[+d[1]] ? defErrors[+d[1]] + "\n" + d[2] : d[2];
      else if (e) general.push(e[1]);
      else if (line === "@@nbdone") done = true;
      else rest.push(line);
    }
    const parsed = parseOutput(rest.join("\n"));
    if (defErrors[-1]) general.unshift("output layer: " + defErrors[-1]);
    return { cells: parsed.cells, loose: parsed.loose, defErrors, types, typeWarnings, defs, defsSame, stale, saved, restored, valueErrors, sends, error: general.join("\n"), done };
  }

  // == Forms =================================================================
  // An expression cell `D.form x` / `D.slider lo hi x` / `D.choice options x`
  // shows a form (@@form, lib/display.spp). The page writes a change back
  // into the definition `x = ...` (source text), and runs that cell again
  // with what depends on it.

  function unescapeField(s) {
    return s.replace(/\\(\\|t|n)/g, (_, c) => (c === "t" ? "\t" : c === "n" ? "\n" : "\\"));
  }

  /** The @@form block as an object; null when it cannot be read. */
  function parseForm(content) {
    const rows = content.split("\n").filter((l) => l !== "").map((l) => l.split("\t").map(unescapeField));
    if (!rows.length) return null;
    const [head, ...rest] = rows;
    const fields = rest.filter((r) => r[0] === "field").map((r) => ({ name: r[1], type: r[2], value: r[3], opts: optList(r[4]) }));
    if (head[0] === "record") return { kind: "record", con: head[1], fields };
    if (head[0] === "sum") {
      // A sum type: per constructor (`alt`) the fields with name, kind,
      // options and a default value (Sapl text, "" when there is none).
      const alts = rest.filter((r) => r[0] === "alt").map((r) => {
        const fs = [];
        for (let i = 2; i + 2 < r.length; i += 4) fs.push({ name: r[i], type: r[i + 1], opts: optList(r[i + 2]), dflt: r[i + 3] || "" });
        return { con: r[1], fields: fs };
      });
      return { kind: "sum", con: head[1], type: head[2], alts, fields };
    }
    if (head[0] === "value") return { kind: "value", type: head[1], value: head[2] };
    if (head[0] === "slider") return { kind: "slider", type: head[1], value: head[2], lo: head[3], hi: head[4] };
    if (head[0] === "choice") return { kind: "choice", type: "str", value: head[1], options: head.slice(2) };
    return null;
  }

  function optList(s) { return s ? s.split(" ").filter((x) => x) : []; }

  // == Sum types (23 October 2026) ===========================================
  // Choosing another constructor: the new value as Sapl text. A field with
  // the same name and kind as in the current constructor keeps its value
  // (the text from the definition); the rest get the default value. null
  // when a field has neither (a type variable, a list).
  function switchLiteral(form, altCon, oldArgs) {
    const alt = form.alts.find((a) => a.con === altCon);
    if (!alt) return null;
    const args = [];
    for (const f of alt.fields) {
      const k = form.fields.findIndex((g) => g.name === f.name && g.type === f.type);
      let lit = null;
      if (k >= 0 && oldArgs && oldArgs[k] !== undefined) lit = oldArgs[k];
      else if (k >= 0 && f.type !== "other") lit = saplLiteral(f.type, form.fields[k].value);
      if (lit === null || lit === "") lit = f.dflt || (f.type === "con" && f.opts.length ? f.opts[0] : null);
      if (lit === null || lit === "") return null;
      args.push(lit);
    }
    return [alt.con, ...args].join(" ");
  }

  /** Can an interactive cell switch to constructor `altCon` (Sh.input in the
   * session keeps fields with the same name and kind, the rest get a default)? */
  function canSwitch(form, altCon) {
    const alt = form.alts.find((a) => a.con === altCon);
    return !!alt && alt.fields.every((f) => form.fields.some((g) => g.name === f.name && g.type === f.type) || f.dflt || (f.type === "con" && f.opts.length));
  }

  /** The arguments of `name = Con a b c` in the source text (without Con), or null. */
  function definitionArgs(source, name) {
    const lines = source.split("\n");
    const re = defLineRe(name);
    const k = lines.findIndex((l) => re.test(l));
    if (k < 0) return null;
    let end = k + 1;
    while (end < lines.length && /^\s+\S/.test(lines[end]) && !/^\s*\/\//.test(lines[end])) end++;
    const m = lines[k].match(re);
    let inner = [m[2], ...lines.slice(k + 1, end).map((l) => l.trim())].join(" ").replace(/\s*\/\/.*$/, "").trim();
    while (/^\(.*\)$/.test(inner) && splitArgs(inner).length === 1 && balancedOuter(inner)) inner = inner.slice(1, -1).trim();
    const parts = splitArgs(inner);
    return parts.length && /^[A-Z]/.test(parts[0]) ? parts.slice(1) : null;
  }

  // == Interactive cells (23 October 2026) ==================================
  // `D.interactive model update view` (lib/display.spp): the cell starts with
  // a block @@interactive with "<key> <ms>", then the rendering of view. An
  // event goes to the session as `:nbmsg <key> <event>`; the answer is such
  // a cell again (or `@@stale <key>`).

  /** The @@interactive block: { tok, ms, url } (url with D.connected, else null); null when it cannot be read. */
  function parseInteractive(content) {
    const m = String(content).trim().match(/^(\d+_\d+) (\d+)(?: (\S+))?$/);
    return m ? { tok: m[1], ms: +m[2], url: m[3] || null } : null;
  }

  function escapeField(s) {
    return String(s).replace(/\\/g, "\\\\").replace(/\t/g, "\\t").replace(/\n/g, "\\n");
  }

  /** An event as a line: kind and fields separated by a tab
   * (lib/notebook_glue.cfp, nbEvent): click x y, key name, tick ms, input field value. */
  function eventLine(kind, ...fields) {
    return [kind, ...fields].map(escapeField).join("\t");
  }

  /** The name a form cell edits: the last argument, when it is a bare name. */
  function formBinding(source) {
    const text = codeLines(source).join(" ").trim();
    const m = text.match(/^D\.(form|slider|choice)\b.*?\s([a-z_][A-Za-z0-9_']*)$/);
    return m ? m[2] : null;
  }

  // The line `name = ...` (or `name =: ...`) in column 0, with its continuation lines.
  function defLineRe(name) {
    return new RegExp("^" + name.replace(/'/g, "\\'") + "\\s*(=:|=)(?![=>])\\s*(.*)$");
  }

  /** The definition cell of `name` (a definition without arguments): { cell } or null. */
  function findDefinition(cells, name) {
    const re = defLineRe(name);
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      if (c.kind !== "code" || classifyCell(c.source).kind !== "def") continue;
      if (c.source.split("\n").some((l) => re.test(l))) return { cell: i };
    }
    return null;
  }

  /** A value from an input field as Sapl text; null when it does not fit. */
  function saplLiteral(type, raw) {
    const t = String(raw).trim();
    if (type === "int") {
      if (!/^-?\d+$/.test(t)) return null;
      const n = parseInt(t, 10);
      return n < 0 ? `(0 - ${-n})` : String(n);
    }
    if (type === "float") {
      if (!/^-?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(t)) return null;
      const x = parseFloat(t);
      let a = String(Math.abs(x));
      if (/e/i.test(a)) a = Math.abs(x).toFixed(12).replace(/0+$/, "").replace(/\.$/, ".0");
      if (!a.includes(".")) a += ".0";
      return x < 0 ? `(0.0 - ${a})` : a;
    }
    if (type === "bool") return raw === true || t === "True" ? "True" : "False";
    if (type === "char") return t.length === 1 ? (t === "'" || t === "\\" ? `'\\${t}'` : `'${t}'`) : null;
    if (type === "con") return /^[A-Z][A-Za-z0-9_']*$/.test(t) ? t : null;
    if (type === "str") return '"' + String(raw).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n").replace(/\t/g, "\\t") + '"';
    return null;
  }

  // The top-level arguments of `Con a (b c) "d e" [1, 2]`.
  function splitArgs(text) {
    const out = [];
    let i = 0;
    while (i < text.length) {
      while (i < text.length && /\s/.test(text[i])) i++;
      if (i >= text.length) break;
      const start = i;
      let depth = 0;
      while (i < text.length && (depth > 0 || !/\s/.test(text[i]))) {
        const c = text[i];
        if (c === '"' || c === "'") {
          i++;
          while (i < text.length && text[i] !== c) { if (text[i] === "\\") i++; i++; }
        } else if (c === "(" || c === "[" || c === "{") depth++;
        else if (c === ")" || c === "]" || c === "}") depth--;
        i++;
      }
      out.push(text.slice(start, i));
    }
    return out;
  }

  /**
   * Sets the definition of `name` in `source` to `literal` (field null) or
   * replaces only argument `field` of the constructor (`x = Con a b c`).
   * Returns { source } or { error }.
   */
  function rewriteDefinition(source, name, field, literal) {
    const lines = source.split("\n");
    const re = defLineRe(name);
    const k = lines.findIndex((l) => re.test(l));
    if (k < 0) return { error: `no definition ${name} = ... found` };
    let end = k + 1;
    while (end < lines.length && /^\s+\S/.test(lines[end]) && !/^\s*\/\//.test(lines[end])) end++;
    const m = lines[k].match(re);
    const head = lines[k].slice(0, lines[k].length - m[2].length);
    let rhs = [m[2], ...lines.slice(k + 1, end).map((l) => l.trim())].join(" ").replace(/\s*\/\/.*$/, "").trim();
    if (field === null || field === undefined) rhs = literal;
    else {
      let inner = rhs;
      while (/^\(.*\)$/.test(inner) && splitArgs(inner).length === 1 && balancedOuter(inner)) inner = inner.slice(1, -1).trim();
      const parts = splitArgs(inner);
      if (parts.length < 2 || !/^[A-Z]/.test(parts[0]) || field + 1 >= parts.length) {
        return { error: `${name} is not a constructor with arguments (${rhs}); write ${name} = Constructor field1 field2 ...` };
      }
      parts[field + 1] = literal;
      rhs = parts.join(" ");
    }
    lines.splice(k, end - k, head + rhs);
    return { source: lines.join("\n") };
  }

  // `(a) (b)` starts and ends with brackets, but they do not belong together.
  function balancedOuter(text) {
    let depth = 0;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === '"' || c === "'") { i++; while (i < text.length && text[i] !== c) { if (text[i] === "\\") i++; i++; } continue; }
      if (c === "(") depth++;
      else if (c === ")") { depth--; if (depth === 0 && i < text.length - 1) return false; }
    }
    return true;
  }

  // Presentation mode (30 October 2026): a slide starts at every text cell
  // whose first non-empty line is a heading `#` or `##`; `###` stays inside
  // the slide. Cells before the first heading together form the first slide.
  // So nothing extra goes into the file. Returns the start indexes.
  function slideStarts(cells) {
    const starts = [0];
    cells.forEach((c, i) => {
      if (i === 0 || c.kind !== "markdown") return;
      const first = (c.source || "").split("\n").find((l) => l.trim() !== "") || "";
      if (/^#{1,2}\s/.test(first.trim())) starts.push(i);
    });
    return starts;
  }

  const api = {
    slideStarts,
    generateNbInput, parseNbOutput, parseSettings, NO_MESSAGE,
    parseNotebook, serializeNotebook, cellSummary, classifyCell, parseOutput, definedNames, cafHintNames,
    referencedNames, providedNames, dependents, lcInput, parseLcOutput,
    hsCellKind, hsProgram, parseHsOutput, hsBlocks, hsCompileError,
    hsCellProgram, parseHsCells, hsCellOutput, hsCellError, hsErrorPos, hsHoverMap, hsTypeAt, hsStdinFor, hsWithInput, hsTyped, hsNeedsInput, hsSplitEof, HS_PRELUDE_CELL, HS_GEN_CELL,
    parseForm, formBinding, findDefinition, saplLiteral, splitArgs, rewriteDefinition,
    parseInteractive, eventLine, switchLiteral, definitionArgs, canSwitch,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.SaplNotebook = api;
})(typeof window !== "undefined" ? window : globalThis);
