// Toets voor incrementele Wasm-notebooks (`?engine=r2w`) in websapl/engine/worker.js:
//  1. Alle bestaande hoofdnotebooks (`kennismaking.spp`, `data_verkennen.spp`,
//     `formulieren.spp`, `lui_rekenen.spp`, `interactief.spp`) plus de nieuwe
//     showcase-notebooks (`wasm_snelheid.spp`, `wasm_simulatie.spp`) moeten
//     cel-voor-cel dezelfde uitvoer geven als de JMVM (`notebook_expected.json`
//     én directe JMVM-vergelijking), met 0 typewaarschuwingen.
//  2. Incrementeel herdefinieren & blijvende `=:` CAF's (`@@defsame` / hergebruik).
//  3. Foutisolatie (compileerfout, runtime-`error`, Wasm-trap `1 / 0`), `top`-volgorde,
//     `@@type`-cellen, `NB_MSG`-stappen.
//  4. Gemeten snelheidswinst `r2w` t.o.v. JMVM op `wasm_snelheid.spp` en
//     `wasm_simulatie.spp`.
//
//   node websapl/tools/notebook_r2w_test.js   (vanuit de repo-root)
const fs = require("fs");
const path = require("path");
const { call, init, repo } = require("./worker_harness.js");
const NB = require(path.join(__dirname, "..", "js", "notebook_core.js"));

const EXPECTED = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "notebook_expected.json"), "utf8"));
let fail = 0;
const now = () => performance.now();

// tijd per compileerstap (ms.prof van de worker), alleen ter informatie
function profTekst(r) {
  const p = (r && r.ms && r.ms.prof) || {};
  return Object.entries(p).map(([k, v]) => `${k} ${v}`).join(", ");
}

function check(label, ok, detail) {
  console.log(`${ok ? "ok  " : "FOUT"}  ${label}`);
  if (!ok) { fail = 1; if (detail) console.log("      " + detail); }
}

const normBlock = (b) => b && b.kind === "interactive"
  ? { kind: b.kind, content: b.content.replace(/^\S+/, "TOK") }
  : b;

function blocksEqual(a, b) {
  const ba = a && a.blocks ? a.blocks.map(normBlock) : null;
  const bb = b && b.blocks ? b.blocks.map(normBlock) : null;
  return JSON.stringify(ba) === JSON.stringify(bb) && (a && a.error) === (b && b.error);
}

async function runNb(cells, engine = "r2w", only = null, mode = "any") {
  const g = NB.generateNbInput(cells, only, mode);
  const t0 = now();
  const r = await call({ type: "NB_RUN", input: g.input, engine }, "NB_RESULT");
  const ms = now() - t0;
  if (!r.success) throw new Error(r.error || "NB_RUN mislukt");
  return { r, ms, gen: g, parsed: NB.parseNbOutput(r.output) };
}

(async () => {
  await init();

  // == 1. Bestaande notebooks vs JMVM & fixtures/notebook_expected.json ====
  for (const nbFile of [
    "notebooks/kennismaking.spp",
    "notebooks/data_verkennen.spp",
    "notebooks/formulieren.spp",
    "notebooks/lui_rekenen.spp",
    "notebooks/interactief.spp",
  ]) {
    const cells = NB.parseNotebook(fs.readFileSync(path.join(repo, nbFile), "utf8"));
    await call({ type: "NB_RESET", engine: "r2w" }, "NB_RESET_DONE");
    const jRes = await runNb(cells, "jmvm");
    const wRes = await runNb(cells, "r2w");

    let diffs = 0;
    for (const e of wRes.gen.exprCells) {
      const a = jRes.parsed.cells[e.n];
      const b = wRes.parsed.cells[e.n];
      if (!blocksEqual(a, b)) {
        diffs++;
        console.log(`      DIFF ${nbFile} cel ${e.cell} (n=${e.n}):`, { jmvm: a, r2w: b });
      }
      if (EXPECTED[nbFile] && EXPECTED[nbFile][e.cell]) {
        const want = EXPECTED[nbFile][e.cell];
        if (!blocksEqual(want, b)) {
          diffs++;
          console.log(`      FIXTURE-DIFF ${nbFile} cel ${e.cell}:`, { expected: want, r2w: b });
        }
      }
    }
    check(`${nbFile}: alle ${wRes.gen.exprCells.length} expressiecellen gelijk aan JMVM (comp ${wRes.r.ms.compile}ms, run ${wRes.r.ms.run}ms)\n      stappen: ${profTekst(wRes.r)}`,
      diffs === 0 && Object.keys(wRes.parsed.defErrors).length === 0 && !wRes.parsed.error && !wRes.r.trapped && Object.keys(wRes.parsed.typeWarnings).length === 0,
      `defErr=${JSON.stringify(wRes.parsed.defErrors)} err=${wRes.parsed.error} tw=${JSON.stringify(wRes.parsed.typeWarnings)}`);

    if (nbFile === "notebooks/interactief.spp") {
      const toks = [];
      for (const e of wRes.gen.exprCells) {
        const blk = wRes.parsed.cells[e.n] && wRes.parsed.cells[e.n].blocks && wRes.parsed.cells[e.n].blocks.find((x) => x.kind === "interactive");
        if (blk) toks.push(blk.content.split(/\s+/)[0]);
      }
      let msgOk = toks.length > 0;
      for (const tok of toks) {
        const mr = await call({ type: "NB_MSG", tok, event: "click\t0.25\t0.25", engine: "r2w" }, "NB_MSG_RESULT");
        if (!mr.success || mr.trapped || !mr.output.includes("@@interactive")) msgOk = false;
      }
      check(`interactief.spp: NB_MSG klik op alle ${toks.length} interactieve cellen`, msgOk);
    }
  }

  // == 1b. Functiewaarde uit een andere cel (28 nov 2026) =====================
  // `f =: verdubbel` (of `g = verdubbel`) in de ene cel, `f 4` in een andere: in
  // r2w werd dat een aanroep van f met 1 argument (f heeft ariteit 0) en gaf het
  // de functie terug of stopte de cel. sapl2c krijgt nu de ariteit van externe
  // namen (de defs) en past de rest toe.
  {
    const src = [
      "//%%", 'import "lib/list.spp" as L',
      "verdubbel !x = x * 2", "optel !a !b = a + b", "kies !b = if b verdubbel (optel 100)",
      "//%%", "f =: verdubbel", "g = verdubbel", "p =: optel 10", "h = kies False",
      "//%%", "f 4",
      "//%%", "g 4 + p 1",
      "//%%", "[f 1, g 2, p 3, h 4, kies True 5]",
      "//%%", "L.map f [1, 2, 3]",
      "//%%", "L.map (optel 1) (L.map g [4, 5])",
    ].join("\n");
    const cells = NB.parseNotebook(src);
    await call({ type: "NB_RESET", engine: "r2w" }, "NB_RESET_DONE");
    const jRes = await runNb(cells, "jmvm");
    const wRes = await runNb(cells, "r2w");
    let diffs = 0;
    for (const e of wRes.gen.exprCells) {
      if (!blocksEqual(jRes.parsed.cells[e.n], wRes.parsed.cells[e.n])) {
        diffs++;
        console.log(`      DIFF cel ${e.cell}:`, JSON.stringify({ jmvm: jRes.parsed.cells[e.n], r2w: wRes.parsed.cells[e.n] }));
      }
    }
    check(`functiewaarde uit een andere cel (f =: verdubbel; f 4, g 4, PAP, map f): ${wRes.gen.exprCells.length} cellen gelijk aan JMVM`,
      diffs === 0 && !wRes.r.trapped && !Object.keys(wRes.parsed.defErrors).length);
  }

  // == 2. Showcase-notebooks & snelheidsvergelijking =========================
  for (const nbFile of ["notebooks/wasm_snelheid.spp", "notebooks/wasm_simulatie.spp"]) {
    const cells = NB.parseNotebook(fs.readFileSync(path.join(repo, nbFile), "utf8"));
    await call({ type: "NB_RESET", engine: "r2w" }, "NB_RESET_DONE");
    const jRes = await runNb(cells, "jmvm");
    const wRes = await runNb(cells, "r2w");

    let diffs = 0;
    for (const e of wRes.gen.exprCells) {
      if (!blocksEqual(jRes.parsed.cells[e.n], wRes.parsed.cells[e.n])) diffs++;
    }
    const speedup = (jRes.ms / Math.max(1, wRes.r.ms.run)).toFixed(1);
    check(`${nbFile}: gelijk aan JMVM, 0 typewaarschuwingen (JMVM ${Math.round(jRes.ms)}ms vs Wasm run ${wRes.r.ms.run}ms = ${speedup}x, comp ${wRes.r.ms.compile}ms)\n      stappen: ${profTekst(wRes.r)}`,
      diffs === 0 && Object.keys(wRes.parsed.defErrors).length === 0 && !wRes.parsed.error && !wRes.r.trapped && Object.keys(wRes.parsed.typeWarnings).length === 0);

    if (nbFile === "notebooks/wasm_simulatie.spp") {
      const tokJ = jRes.parsed.cells[1].blocks.find((b) => b.kind === "interactive").content.split(/\s+/)[0];
      const tokW = wRes.parsed.cells[1].blocks.find((b) => b.kind === "interactive").content.split(/\s+/)[0];
      let tj = 0, tw = 0, stepOk = true;
      for (let i = 1; i <= 10; i++) {
        const a0 = now();
        const mj = await call({ type: "NB_MSG", tok: tokJ, event: `tick\t${i * 80}`, engine: "jmvm" }, "NB_MSG_RESULT");
        tj += now() - a0;
        const b0 = now();
        const mw = await call({ type: "NB_MSG", tok: tokW, event: `tick\t${i * 80}`, engine: "r2w" }, "NB_MSG_RESULT");
        tw += now() - b0;
        if (!mj.success || !mw.success || mw.trapped) stepOk = false;
      }
      check(`wasm_simulatie.spp: 10 Game-of-Life-stappen (JMVM ${(tj / 10).toFixed(1)}ms vs Wasm ${(tw / 10).toFixed(1)}ms = ${(tj / Math.max(0.1, tw)).toFixed(1)}x)`, stepOk);
    }
  }

  // == 3. Incrementele herdefinitie, CAF-behoud (`@@defsame`), foutisolatie ====
  await call({ type: "NB_RESET", engine: "r2w" }, "NB_RESET_DONE");
  const baseCells = [
    { kind: "code", source: "fib !n = if (n <= 1) n (fib (n - 1) + fib (n - 2))\ncafA =: fib 33", output: null },
    { kind: "code", source: "f !x = cafA + x", output: null },
    { kind: "code", source: "f 1", output: null },
    { kind: "type", source: "fib 10\nf", output: null },
  ];
  const r1 = await runNb(baseCells, "r2w");
  baseCells[0].output = { defs: r1.parsed.defs[0] || [] };
  baseCells[1].output = { defs: r1.parsed.defs[1] || [] };
  baseCells[2].source = "f 2";
  const r2 = await runNb(baseCells, "r2w", new Set([2]));
  check("incrementeel: ongewijzigde CAF-cel krijgt @@defsame en blijft direct kloppen",
    r1.parsed.cells[1].blocks[0].content === "3524579" &&
    r2.parsed.cells[1].blocks[0].content === "3524580" &&
    r2.parsed.defsSame.includes(0) && r2.parsed.defsSame.includes(1) &&
    r2.r.ms.run <= 5 &&
    r1.parsed.types[3] && r1.parsed.types[3].length === 2);

  // Compileerfout + runtimefout isolatie
  await call({ type: "NB_RESET", engine: "r2w" }, "NB_RESET_DONE");
  const errCells = [
    { kind: "code", source: "goed x = x + 10", output: null },
    { kind: "code", source: "kapot x = onbekendeNaam x", output: null },
    { kind: "code", source: "afhankelijk x = kapot x + 1", output: null },
    { kind: "code", source: "error \"cel-fout\"", output: null },
    { kind: "code", source: "goed 5", output: null },
  ];
  const errR = await runNb(errCells, "r2w");
  check("foutisolatie: compileerfout op def+afhankelijke, runtime-error op cel 3, cel 4 loopt door",
    !!errR.parsed.defErrors[1] && !!errR.parsed.defErrors[2] && !errR.parsed.defErrors[0] &&
    !!errR.parsed.cells[1].error && errR.parsed.cells[2].blocks[0].content === "15");

  // Volgorde `top` vs `any`
  await call({ type: "NB_RESET", engine: "r2w" }, "NB_RESET_DONE");
  const orderCells = [
    { kind: "code", source: "voor x = na x + 1", output: null },
    { kind: "code", source: "na x = x * 2", output: null },
    { kind: "code", source: "voor 4", output: null },
  ];
  const anyR = await runNb(orderCells, "r2w", null, "any");
  await call({ type: "NB_RESET", engine: "r2w" }, "NB_RESET_DONE");
  const topR = await runNb(orderCells, "r2w", null, "top");
  check("volgorde: `any` (9) vs `top` (fout op latere definitie)",
    anyR.parsed.cells[1].blocks[0].content === "9" && !!topR.parsed.defErrors[0]);

  // Wasm-trap (`1 / 0`) + herstel
  await call({ type: "NB_RESET", engine: "r2w" }, "NB_RESET_DONE");
  const trapCells = [
    { kind: "code", source: "deel !x = 10 / x", output: null },
    { kind: "code", source: "deel 0", output: null },
  ];
  const trapR = await runNb(trapCells, "r2w");
  const afterTrapR = await runNb([{ kind: "code", source: "1 + 41", output: null }], "r2w");
  check("wasm-trap: meldt trapped=true en volgende run herstelt schoon (= 42)",
    trapR.r.trapped === true && !afterTrapR.r.trapped && afterTrapR.parsed.cells[1].blocks[0].content === "42");

  // pack van een thunk van een functie uit een andere module (een andere cel, of een
  // bibliotheek): in de module-modus een thunk van een stub __extt_...; pack schrijft de
  // functie zelf, zoals de JMVM (29 november 2026; daarvoor "functie zonder naam").
  const packCells = [
    { kind: "code", source: 'import "lib/list.spp" as L', output: null },
    { kind: "code", source: "::Box = Box f\n\nlf n = n + 1", output: null },
    { kind: "code", source: "pack (Box (lf 3))", output: null },
    { kind: "code", source: "pack (Box (L.map lf [1]))", output: null },
    { kind: "code", source: "case (unpack (pack (Box (L.map lf [1, 2])))) (Box x -> L.sum x)", output: null },
  ];
  for (const engine of ["jmvm", "r2w"]) await call({ type: "NB_RESET", engine }, "NB_RESET_DONE");
  const pj = await runNb(packCells, "jmvm"), pw = await runNb(packCells, "r2w");
  const pval = (res, k) => { const c = res.parsed.cells[res.gen.exprCells[k].n]; return c ? (c.error || (c.blocks && c.blocks[0] && c.blocks[0].content)) : "?"; };
  check("pack: thunk van een functie uit een andere cel, zoals de JMVM",
    pval(pw, 0) === "K Box Box 1 T lf S 1 i3" && pval(pw, 0) === pval(pj, 0), `${pval(pw, 0)} / ${pval(pj, 0)}`);
  check("pack: thunk van L.map (een bibliotheek) heeft een naam",
    /^K Box Box 1 T list__map /.test(pval(pw, 1)), pval(pw, 1));
  check("pack + unpack over modules heen: 5", pval(pw, 2) === "5" && pval(pj, 2) === "5", `${pval(pw, 2)} / ${pval(pj, 2)}`);

  process.exit(fail);
})();
