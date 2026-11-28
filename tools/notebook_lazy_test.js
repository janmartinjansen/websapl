// Toets: een notebook op engine r2w laadt de JMVM niet (INIT met lazyJmvm,
// worker.js: initEngineBasis/ensureJmvm/needsJmvm), en de instelling
// engine=wasm|auto in het notebook (notebook_core.js parseSettings/serializeNotebook).
//  1. INIT { lazyJmvm }, NB_WARM en NB_RUN op r2w: geen jmvm.js, geen .jvb;
//     uitvoer gelijk aan fixtures/notebook_expected.json.
//  2. daarna een NB_RUN op de JMVM: die laadt hem alsnog, en werkt.
//  3. engine=wasm|auto heen en terug door parseSettings/serializeNotebook.
//   node websapl/tools/notebook_lazy_test.js   (vanuit de repo-root)
const fs = require("fs");
const path = require("path");
const H = require("./worker_harness.js");
const NB = require(path.join(__dirname, "..", "js", "notebook_core.js"));

let fail = 0;
const check = (ok, label, detail) => { console.log(`${ok ? "ok  " : "FOUT"}  ${label}`); if (!ok) { fail = 1; if (detail) console.log("      " + detail); } };
const EXPECTED = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "notebook_expected.json"), "utf8"));

// wat de worker ophaalt bijhouden
const geladen = [];
const echtImport = global.importScripts, echtFetch = global.fetch;
global.importScripts = (p) => { geladen.push("script " + p.split("?")[0]); return echtImport(p); };
global.fetch = (u) => { geladen.push("fetch " + String(u).split("?")[0]); return echtFetch(u); };
const jmvmDelen = () => geladen.filter((g) => /jmvm\.js|\.jvb$|jmvm\.wasm|jvbtool/.test(g));

(async () => {
  await H.init({ lazyJmvm: true });
  check(jmvmDelen().length === 0, `INIT met lazyJmvm: niets van de JMVM opgehaald (${geladen.length} bestanden, o.a. stdlib)`);

  const nbFile = "notebooks/kennismaking.spp";
  const cells = NB.parseNotebook(fs.readFileSync(path.join(H.repo, nbFile), "utf8"));
  self.onmessage({ data: { type: "NB_WARM", engine: "r2w" } });
  const g = NB.generateNbInput(cells, null, "any");
  const r = await H.call({ type: "NB_RUN", input: g.input, engine: "r2w" }, "NB_RESULT");
  const p = NB.parseNbOutput(r.output);
  let diffs = 0;
  for (const e of g.exprCells) {
    const want = EXPECTED[nbFile] && EXPECTED[nbFile][e.cell];
    if (want && JSON.stringify(want.blocks) !== JSON.stringify(p.cells[e.n] && p.cells[e.n].blocks)) diffs++;
  }
  check(r.success && diffs === 0, `${nbFile} op r2w: ${g.exprCells.length} cellen gelijk aan de fixtures (comp ${r.ms && r.ms.compile} ms)`);
  check(jmvmDelen().length === 0, `na opwarmen en draaien op r2w: nog steeds niets van de JMVM (${jmvmDelen().join(", ") || "geen"})`);

  const rj = await H.call({ type: "NB_RUN", input: g.input, engine: "jmvm" }, "NB_RESULT");
  const pj = NB.parseNbOutput(rj.output);
  let dj = 0;
  for (const e of g.exprCells) if (JSON.stringify(pj.cells[e.n] && pj.cells[e.n].blocks) !== JSON.stringify(p.cells[e.n] && p.cells[e.n].blocks)) dj++;
  check(rj.success && dj === 0 && jmvmDelen().some((x) => /jmvm\.js/.test(x)),
    `daarna op de JMVM: die wordt alsnog geladen (${jmvmDelen().length} bestanden) en geeft dezelfde uitvoer`);

  // 3. de instelling in het notebook
  for (const [eng, tekst] of [["r2w", "engine=wasm"], ["auto", "engine=auto"]]) {
    const txt = NB.serializeNotebook([{ kind: "code", source: "1 + 1" }], { order: "any", engine: eng });
    check(txt.includes(tekst) && NB.parseSettings(txt).engine === eng, `instelling ${tekst} heen en terug`);
  }
  const zonder = NB.serializeNotebook([{ kind: "code", source: "1 + 1" }], { order: "any" });
  check(!/engine=/.test(zonder) && NB.parseSettings(zonder).engine === undefined, "zonder engine= blijft het bestand zoals het was");
  process.exit(fail);
})();
