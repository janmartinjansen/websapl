// build_r2w_app.js -- een notebook vooraf vertalen naar een losse app voor
// websapl/apps/app.html: alleen de runtime (rt.wasm), nb_base en de modules van
// dit notebook; geen worker, geen JMVM, geen compiler in de browser
// (docs/2026-11-28_top_app_lader_plan.md).
//
//   node websapl/tools/build_r2w_app.js notebooks/wasm_simulatie.spp [naam]   (vanuit de repo-root)
//
// Draait het notebook één keer met engine r2w (de worker in Node, JMVM niet
// geladen) en bewaart elke module die daarbij gemaakt wordt, in laadvolgorde:
// bibliotheken, definitiecellen en de expressiecellen (__nb_expr_N). Dat
// twee keer: smaak mk (Chrome/Firefox, staartaanroepen) en mt (Safari,
// trampoline), elk in een eigen proces. Uitvoer: websapl/apps/<naam>/
// {app.json, mk/, mt/}, niet in git (bouwproduct; hoort bij één versie van
// rt.wasm en nb_base, die app.json met hun sha256 noemt).
"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { execFileSync } = require("child_process");

const repo = path.resolve(__dirname, "..", "..");
const [nbArg, naamArg, smaakArg, uitJson] = process.argv.slice(2);
if (!nbArg) { console.error("gebruik: build_r2w_app.js notebook.spp [naam]"); process.exit(2); }
const nbPad = path.resolve(nbArg);
const naam = naamArg || path.basename(nbPad, ".spp");
const uit = path.join(repo, "websapl", "apps", naam);

if (!smaakArg) {
  // ouderproces: per smaak een eigen proces (de worker onthoudt zijn smaak)
  fs.rmSync(uit, { recursive: true, force: true });
  const delen = {};
  for (const smaak of ["mk", "mt"]) {
    // via een bestand: process.exit wacht niet tot een pijp leeg is (64 KB)
    const tmp = path.join(require("os").tmpdir(), `r2w_app_${process.pid}_${smaak}.json`);
    execFileSync(process.execPath, [__filename, nbPad, naam, smaak, tmp], { cwd: repo, stdio: ["ignore", "ignore", "inherit"] });
    delen[smaak] = JSON.parse(fs.readFileSync(tmp, "utf8"));
    fs.unlinkSync(tmp);
  }
  const NB = require(path.join(repo, "websapl", "js", "notebook_core.js"));
  const tekst = fs.readFileSync(nbPad, "utf8");
  const cells = NB.parseNotebook(tekst);
  const sha = (f) => crypto.createHash("sha256").update(fs.readFileSync(path.join(repo, "websapl", "engine", "r2w", f))).digest("hex").slice(0, 16);
  const app = {
    naam, bron: path.relative(repo, nbPad),
    titel: (tekst.match(/^\/\/ # (.*)$/m) || [null, naam])[1],
    runtime: { "rt.wasm": sha("rt.wasm"), "nb_base.mk.wasm": sha("nb_base.mk.wasm"), "nb_base.mt.wasm": sha("nb_base.mt.wasm"),
               ...(delen.mk.libs.length ? { "libs/index.json": sha("libs/index.json") } : {}) },
    // prebuilt library modules (websapl/engine/r2w/libs/, build_r2w_libs.js), in load order
    libs: delen.mk.libs,
    // de pagina: markdowncellen als tekst, codecellen als uitvoer (zonder code)
    items: cells.map((c, i) => (c.kind === "markdown" ? { md: c.source } : delen.mk.cells.find((x) => x.cell === i) ? { cell: i } : null)).filter(Boolean),
    mk: delen.mk, mt: delen.mt,
  };
  fs.writeFileSync(path.join(uit, "app.json"), JSON.stringify(app, null, 1));
  const kb = (s) => Math.round(s.modules.reduce((a, m) => a + fs.statSync(path.join(uit, m.wasm)).size, 0) / 1024);
  console.log(`${naam}: ${app.libs.length ? "prebuilt " + app.libs.join(", ") + " + " : ""}${app.mk.modules.length} modules, mk ${kb(app.mk)} KB, mt ${kb(app.mt)} KB, ${app.mk.cells.length} cellen -> ${path.relative(repo, uit)}/`);
  process.exit(0);
}

// kindproces: één smaak
(async () => {
  const vm = require("vm");
  const H = require("./worker_harness.js");
  const NB = require(path.join(repo, "websapl", "js", "notebook_core.js"));
  vm.runInThisContext(`nbR2wPickMode = () => ${JSON.stringify(smaakArg)};`);
  const modules = [];
  global.nbR2wDump = (retag, wasm, meta) => modules.push({ wasm: Buffer.from(wasm), meta });
  await H.init({ lazyJmvm: true });
  const tekst = fs.readFileSync(nbPad, "utf8");
  const cells = NB.parseNotebook(tekst);
  const settings = NB.parseSettings(tekst);
  const g = NB.generateNbInput(cells, null, settings.order);
  const r = await H.call({ type: "NB_RUN", input: g.input, engine: "r2w" }, "NB_RESULT");
  const p = NB.parseNbOutput(r.output || "");
  if (!r.success || r.trapped || Object.keys(p.defErrors).length || p.error) {
    console.error(`build_r2w_app: het notebook draait niet foutloos op r2w: ${r.error || p.error || JSON.stringify(p.defErrors)}`);
    process.exit(1);
  }
  fs.mkdirSync(path.join(uit, smaakArg), { recursive: true });
  const lijst = modules.map((m, i) => {
    const f = `${smaakArg}/m${i}.wasm`;
    fs.writeFileSync(path.join(uit, f), m.wasm);
    return { wasm: f, meta: m.meta };
  });
  // welke module welke expressiecel draait
  const celLijst = [];
  for (const e of g.exprCells) {
    const fn = `__nb_expr_${e.n}`;
    const mi = lijst.findIndex((m) => m.meta.exports && m.meta.exports[fn] !== undefined);
    if (mi >= 0) celLijst.push({ cell: e.cell, n: e.n, mod: mi, fn });
  }
  // the prebuilt libraries the worker loaded (not in the dump, the app loads them from engine/r2w/libs/)
  const sessState = vm.runInThisContext("nbR2wSession");
  const libs = [...sessState.libs.values()].filter((l) => l.prebuilt && l.modHandle).map((l) => l.canon);
  if ([...sessState.libs.values()].some((l) => !l.prebuilt) && libs.length) { console.error("build_r2w_app: a mix of prebuilt and compiled libraries; build them again (build_r2w_libs.js)"); process.exit(1); }
  fs.writeFileSync(uitJson, JSON.stringify({ modules: lijst, cells: celLijst, libs }));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
