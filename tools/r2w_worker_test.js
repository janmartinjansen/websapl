// Toets voor COMPILE_WASM in websapl/engine/worker.js (retag2wasm in de browser,
// docs/2026-11-24_retag2wasm_in_websapl_plan.md), in Node zonder browser: de 13
// kernbenchmarks via het worker-bericht, `res:` tegen ./runfast (via RUN in dezelfde
// worker, de JMVM-wasm), plus float-literals, try/catch en groeiende eigen stack.
//
//   node websapl/tools/r2w_worker_test.js               standaard stack (~1 MB, zoals een
//                                                        browser): diepe programma's moeten
//                                                        de stackmelding geven
//   node websapl/tools/r2w_worker_test.js --grote-stack alles via wasm (stack 2 GB)
//
// Vanuit de repo-root.
const { Worker, isMainThread } = require("worker_threads");
const groot = process.argv.includes("--grote-stack");
if (isMainThread) {
  process.chdir(require("path").join(__dirname, "..", "engine"));   // worker_harness.js wil daar staan
  const w = new Worker(__filename, { argv: process.argv.slice(2), resourceLimits: groot ? { stackSizeMb: 2048 } : {} });
  w.on("exit", (c) => (process.exitCode = c));
  return;
}
const fs = require("fs");
const path = require("path");
const { call, init, repo } = require("./worker_harness.js");
const namen = ["fib", "primes", "queens", "sort", "knights", "hamming", "match", "twice",
  "eval", "sprimes", "parsetest", "prolog", "eval2"];

(async () => {
  await init();
  let fail = 0;
  const regel = (ok, tekst) => { if (!ok) fail = 1; console.log(`${ok ? "ok  " : "FOUT"}  ${tekst}`); };
  for (const n of namen) {
    const pad = `benchmarks_sapl/${n}.cfp`;
    const bron = fs.readFileSync(path.join(repo, "websapl", pad), "utf8");
    const j = await call({ type: "COMPILE", source: bron, path: "/" + pad, stages: ["jmvm"] });
    const r = await call({ type: "RUN", contentOrPath: j.files[0].content, isPath: false }, "RUN_COMPLETE");
    const w = await call({ type: "COMPILE_WASM", source: bron, path: "/" + pad }, "WASM_COMPLETE");
    const jm = String(r.metrics.res);
    const tijden = `gen1 ${w.ms.gen1} ms, generator ${w.ms.generator} ms, run ${w.ms.run} ms (JMVM ${r.durationMs} ms), ${w.wasmSize} bytes`;
    if (w.success) regel(w.res === jm, `${n.padEnd(10)} res ${w.res} (JMVM ${jm}); ${tijden}`);
    else if (w.stackOverflow && !groot) console.log(`ok    ${n.padEnd(10)} stackmelding (${w.foutSoort}: ${w.message}) na ${w.ms.run} ms; JMVM res ${jm}`);
    else regel(false, `${n.padEnd(10)} ${w.stage}: ${w.message} [${w.foutSoort}]`);
  }
  // de voortzettingsvorm (eigen stack): alle 13 moeten nu ook met de standaard stack lopen
  for (const n of namen) {
    const pad = `benchmarks_sapl/${n}.cfp`;
    const bron = fs.readFileSync(path.join(repo, "websapl", pad), "utf8");
    const j = await call({ type: "COMPILE", source: bron, path: "/" + pad, stages: ["jmvm"] });
    const r = await call({ type: "RUN", contentOrPath: j.files[0].content, isPath: false }, "RUN_COMPLETE");
    const jm = String(r.metrics.res);
    // staartsprongen en de trampoline (voor Safari)
    for (const tramp of [false, true]) {
      const w = await call({ type: "COMPILE_WASM", source: bron, path: "/" + pad, cps: true, tramp }, "WASM_COMPLETE");
      regel(w.success && w.res === jm, `${n.padEnd(10)} eigen stack${tramp ? " (trampoline)" : ""}: res ${w.res} (JMVM ${jm}); generator ${w.ms.generator} ms, run ${w.ms.run} ms, ${w.wasmSize} bytes${w.success ? "" : " " + w.stage + ": " + w.message}`);
    }
  }
  // diepe geldige recursie (>2M cellen) triggert rt_stack_grow en slaagt; oneindige recursie geeft ownStackFull
  const diepGroeiBron = "start = f 300000 1 1 1 1 1 1 1\n\nf !n !a !b !c !d !e !g !h = if (n == 0) 0 (a + b + c + d + e + g + h + f (n - 1) a b c d e g h)\n";
  for (const tramp of [false, true]) {
    const w = await call({ type: "COMPILE_WASM", source: diepGroeiBron, path: "/tmp/groei.cfp", cps: true, tramp }, "WASM_COMPLETE");
    regel(w.success && w.res === "2100000", `groei >2M (eigen stack${tramp ? ", trampoline" : ""}) res ${w.res}${w.success ? "" : ` ${w.stage}: ${w.message}`}`);
  }
  for (const tramp of [false, true]) {
    const w = await call({ type: "COMPILE_WASM", source: "start = f 50000000\n\nf n = if (n == 0) 0 (1 + f (n - 1))\n", path: "/tmp/diep.cfp", cps: true, tramp }, "WASM_COMPLETE");
    regel(!w.success && w.ownStackFull, `diep (eigen stack${tramp ? ", trampoline" : ""}) ${w.stage}: ${w.message}`);
  }
  // float-literals en try/catch: alle vormen (direct, CPS, trampoline) moeten exact overeenkomen met de JMVM
  const extraProgs = [
    ["float-expr", "start = 1.5 * 2.0\n", "3", "/tmp/x_flt.cfp"],
    ["try-expr", "h e = 7\nstart = try (error \"fout\") h\n", "7", "/tmp/x_try.cfp"],
    ["floats", fs.readFileSync(path.join(repo, "experiments", "sapl2c", "tests", "floats.cfp"), "utf8"), null, "/experiments/sapl2c/tests/floats.cfp"],
    ["float_res", fs.readFileSync(path.join(repo, "experiments", "sapl2c", "tests", "float_resultaat.cfp"), "utf8"), null, "/experiments/sapl2c/tests/float_resultaat.cfp"],
    ["trycatch", fs.readFileSync(path.join(repo, "experiments", "sapl2c", "tests", "trycatch.cfp"), "utf8"), null, "/experiments/sapl2c/tests/trycatch.cfp"],
  ];
  for (const [naam, bron, verwacht, srcPad] of extraProgs) {
    let jm = verwacht;
    if (jm === null) {
      const j = await call({ type: "COMPILE", source: bron, path: srcPad, stages: ["jmvm"] });
      const r = await call({ type: "RUN", contentOrPath: j.files[0].content, isPath: false }, "RUN_COMPLETE");
      jm = String(r.metrics.res);
    }
    for (const [vorm, cps, tramp] of [["direct", false, false], ["cps", true, false], ["tramp", true, true]]) {
      const w = await call({ type: "COMPILE_WASM", source: bron, path: srcPad, cps, tramp }, "WASM_COMPLETE");
      regel(w.success && w.res === jm, `${naam.padEnd(10)} ${vorm.padEnd(6)} res ${w.res} (JMVM ${jm})${w.success ? "" : ` ${w.stage}: ${w.message}`}`);
    }
  }
  process.exit(fail);
})();
