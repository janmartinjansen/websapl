// Toets voor de notebook-engine "auto" (websapl/engine/worker.js, nbAutoRun):
// per cel JMVM of Wasm (docs/2026-11-28_per_cel_jmvm_wasm_plan.md).
//  1. wasm_snelheid.spp: eerste run alles op de JMVM, de zware cellen worden
//     heet; tweede run draaien die in r2w; uitvoer steeds gelijk aan JMVM-only.
//  2. `// @wasm` en `// @jmvm` per cel; reflectie blijft op de JMVM.
//  3. terugvallen: een @wasm-cel die in r2w niet past (heap) en een cel erna;
//     uitvoer gelijk aan JMVM-only, alleen de eerste gaat niet meer naar r2w.
//  4. interactief: een @wasm-cel met D.animated; tikken gaan naar r2w, met
//     dezelfde uitvoer als op de JMVM.
//  5. alle notebooks uit notebook_r2w_test met elke expressiecel @wasm: gelijk.
//   node websapl/tools/notebook_auto_test.js   (vanuit de repo-root)
const fs = require("fs");
const path = require("path");
const { call, init, repo } = require("./worker_harness.js");
const NB = require(path.join(__dirname, "..", "js", "notebook_core.js"));

let fail = 0;
const check = (ok, label, detail) => { console.log(`${ok ? "ok  " : "FOUT"}  ${label}`); if (!ok) { fail = 1; if (detail) console.log("      " + detail); } };
const norm = (c) => JSON.stringify(c && c.blocks ? c.blocks.map((b) => (b.kind === "interactive" ? { ...b, content: b.content.replace(/^\S+/, "TOK") } : b)) : c || null);

async function run(cells, engine) {
  const g = NB.generateNbInput(cells, null, "any");
  const t0 = performance.now();
  const r = await call({ type: "NB_RUN", input: g.input, engine }, "NB_RESULT");
  if (!r.success) throw new Error(r.error);
  return { r, g, p: NB.parseNbOutput(r.output), ms: performance.now() - t0 };
}
function zelfde(a, b) {
  const d = [];
  for (const e of a.g.exprCells) if (norm(a.p.cells[e.n]) !== norm(b.p.cells[e.n])) d.push(`cel ${e.cell}: ${norm(a.p.cells[e.n]).slice(0, 90)} | ${norm(b.p.cells[e.n]).slice(0, 90)}`);
  return d;
}
const reset = async () => {
  await call({ type: "NB_RESET", engine: "jmvm" }, "NB_RESET_DONE");
  await call({ type: "NB_RESET", engine: "auto" }, "NB_RESET_DONE");
};
const laad = (f) => NB.parseNotebook(fs.readFileSync(path.join(repo, f), "utf8"));
const metWasm = (cells, pred = () => true) => cells.map((c) => (c.kind === "code" && NB.classifyCell(c.source).kind === "expr" && pred(c) ? { ...c, source: "// @wasm\n" + c.source } : c));

(async () => {
  await init();

  // 1. wasm_snelheid: meten, heet worden, daarna in r2w
  {
    const cells = laad("notebooks/wasm_snelheid.spp");
    await reset();
    const ref = await run(cells, "jmvm");
    await call({ type: "NB_RESET", engine: "jmvm" }, "NB_RESET_DONE");
    const a1 = await run(cells, "auto");
    check(zelfde(ref, a1).length === 0 && a1.r.auto.wasm.length === 0,
      `wasm_snelheid run 1: alles JMVM, gelijk (${Math.round(a1.ms)} ms), heet: ${JSON.stringify(a1.r.auto.hot)}`, zelfde(ref, a1).join("\n      "));
    const tabel = cells.findIndex((c) => /^D\.table/.test(c.source.trim()));
    check(a1.r.auto.hot.includes(tabel), `de tabelcel (${tabel}) is heet na run 1`);
    const a2 = await run(cells, "auto");
    check(zelfde(ref, a2).length === 0 && a2.r.auto.wasm.includes(tabel) && !a2.r.auto.fallback.length,
      `wasm_snelheid run 2: ${JSON.stringify(a2.r.auto.wasm)} in r2w, gelijk (${Math.round(a2.ms)} ms; JMVM-only ${Math.round(ref.ms)} ms)`, zelfde(ref, a2).join("\n      "));
    const a3 = await run(cells, "auto");
    check(zelfde(ref, a3).length === 0, `wasm_snelheid run 3 (warm): gelijk (${Math.round(a3.ms)} ms)`);
  }

  // 2. handmatig en reflectie
  {
    const src = ["//%%", "fib !n = if (n <= 1) n (fib (n - 1) + fib (n - 2))", "::Kleur = Rood | Groen",
      "//%%", "// @wasm\nfib 22", "//%%", "// @jmvm\nfib 23", "//%%", "// @wasm\ntypeId Groen > 0", "//%%", "fib 10"].join("\n");
    const cells = NB.parseNotebook(src);
    await reset();
    const ref = await run(cells, "jmvm");
    await call({ type: "NB_RESET", engine: "jmvm" }, "NB_RESET_DONE");
    const a = await run(cells, "auto");
    const idx = (t) => cells.findIndex((c) => c.source.includes(t));
    check(zelfde(ref, a).length === 0, "handmatig: uitvoer gelijk aan JMVM-only", zelfde(ref, a).join("\n      "));
    check(JSON.stringify(a.r.auto.wasm) === JSON.stringify([idx("fib 22")]), `alleen de @wasm-cel in r2w (${JSON.stringify(a.r.auto.wasm)}); @jmvm en reflectie (typeId) op de JMVM`);
  }

  // 3. terugvallen
  {
    const src = ["//%%", 'import "lib/list.spp" as L', "fib !n = if (n <= 1) n (fib (n - 1) + fib (n - 2))",
      "//%%", "// @wasm\nL.length (L.reverse (L.range 1 4000000))", "//%%", "// @wasm\nfib 21", "//%%", "fib 9"].join("\n");
    const cells = NB.parseNotebook(src);
    await reset();
    const ref = await run(cells, "jmvm");
    await call({ type: "NB_RESET", engine: "jmvm" }, "NB_RESET_DONE");
    const a = await run(cells, "auto");
    const groot = cells.findIndex((c) => c.source.includes("4000000")), fibC = cells.findIndex((c) => c.source.includes("fib 21"));
    check(zelfde(ref, a).length === 0, `terugvallen: uitvoer gelijk aan JMVM-only (fallback ${JSON.stringify(a.r.auto.fallback)})`, zelfde(ref, a).join("\n      "));
    check(a.r.auto.fallback.includes(groot), "de cel die in r2w niet past ging terug naar de JMVM");
    const a2 = await run(cells, "auto");
    check(zelfde(ref, a2).length === 0 && a2.r.auto.wasm.includes(fibC) && !a2.r.auto.wasm.includes(groot) && !a2.r.auto.fallback.length,
      `volgende run: fib 21 weer in r2w (${JSON.stringify(a2.r.auto.wasm)}), de grote cel (trap) niet meer (fallback ${JSON.stringify(a2.r.auto.fallback)})`);
  }

  // 4. interactief: tikken naar r2w
  {
    const cells = metWasm(laad("notebooks/wasm_simulatie.spp"));
    await reset();
    const ref = await run(laad("notebooks/wasm_simulatie.spp"), "jmvm");
    const a = await run(cells, "auto");
    check(zelfde(ref, a).length === 0 && a.r.auto.wasm.length > 0, `interactief: in r2w (${JSON.stringify(a.r.auto.wasm)}), gelijk aan JMVM`);
    const tokJ = ref.p.cells[1].blocks.find((b) => b.kind === "interactive").content.split(/\s+/)[0];
    const tokA = a.p.cells[1].blocks.find((b) => b.kind === "interactive").content.split(/\s+/)[0];
    let ok = true;
    for (let i = 1; i <= 5; i++) {
      const mj = await call({ type: "NB_MSG", tok: tokJ, event: `tick\t${i * 80}`, engine: "jmvm" }, "NB_MSG_RESULT");
      const ma = await call({ type: "NB_MSG", tok: tokA, event: `tick\t${i * 80}`, engine: "auto" }, "NB_MSG_RESULT");
      const nm = (s) => (s || "").replace(/^@@(begin|end) \d+$/gm, "").replace(/^(@@interactive\n)\S+/gm, "$1TOK");
      if (!ma.success || ma.trapped || nm(mj.output) !== nm(ma.output)) ok = false;
    }
    check(ok, "interactief: 5 tikken via engine auto naar r2w, zelfde uitvoer als op de JMVM");
  }

  // 5. alle expressiecellen @wasm
  for (const f of ["kennismaking", "data_verkennen", "formulieren", "lui_rekenen", "interactief"]) {
    const orig = laad(`notebooks/${f}.spp`);
    await reset();
    const ref = await run(orig, "jmvm");
    await call({ type: "NB_RESET", engine: "jmvm" }, "NB_RESET_DONE");
    const a = await run(metWasm(orig), "auto");
    const d = zelfde(ref, a);
    check(d.length === 0, `${f}: elke cel @wasm (${a.r.auto.wasm.length} in r2w, terug ${JSON.stringify(a.r.auto.fallback)}), gelijk aan JMVM-only`, d.join("\n      "));
  }
  process.exit(fail);
})();
