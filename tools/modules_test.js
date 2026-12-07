// Regressietest voor het modulegewijs bouwen in WebSapl (worker.js's
// BUILD_MODULES, de JS-versie van sapl_compiler/tools/build_modules.py),
// in Node zonder browser. Bouwt een paar kleine manifesten, draait het
// resultaat en vergelijkt `res:`.
//
//   node websapl/tools/modules_test.js            (vanuit de repo-root)
const fs = require("fs");
const path = require("path");
const { call, init, repo } = require("./worker_harness.js");

const read = (p) => fs.readFileSync(path.join(repo, p), "utf8");

const cases = [
  {
    // docs/2026-09-13_modules_compileren_en_linken_gebruik.md, voorbeeld 1.
    name: "voorbeeld 1 (functies, dode code)",
    manifest: "module_a.cfp:\nmodule_b.cfp: module_a.cfp\n",
    entry: "module_b.cfp",
    sources: {
      "module_a.cfp": "double x = x + x\ntriple x = x + x + x\nunused_helper x = x * 999\n",
      "module_b.cfp": "combo n = double n + triple n\nstart = combo 5\n",
    },
    res: "25",
  },
  {
    // Een naam zonder argumenten uit een andere module (hier een CAF):
    // de defs van client.cfp moeten tegen die van table.cfp gemaakt worden,
    // los gaf dat "findArgStrict: unknown variable" (5 oktober 2026).
    name: "tests/caf/modules (CAF over de modulegrens)",
    manifest: read("tests/caf/modules/manifest.txt"),
    entry: "client.cfp",
    sources: { "table.cfp": read("tests/caf/modules/table.cfp"), "client.cfp": read("tests/caf/modules/client.cfp") },
    res: read("tests/caf/modules/client.cfp").match(/expected: *(\d+)/)[1],
    contains: "pushcaf",
  },
  {
    // Eigen functies die eval/thunk/closure heten: in retag-tekst zijn dat
    // markeringen. De dump schrijft ze als `__user_...` en de retag-parser
    // maakt er weer de eigen naam van (11 oktober 2026; daarvoor:
    // "finishApp: expected exactly one argument", zie benchmarks/eval2.cfp).
    name: "eigen eval/thunk/closure over de modulegrens",
    manifest: "namen.cfp:\ngebruik.cfp: namen.cfp\n",
    entry: "gebruik.cfp",
    sources: {
      "namen.cfp": "eval f x = f x + 1\nthunk x = x * 2\nclosure g = g 5\n",
      "gebruik.cfp": "twice f x = f (f x)\nstart = eval thunk 3 + closure (eval thunk) + twice thunk 1\n",
    },
    res: "22",
  },
  {
    // The same ADT declared in two modules: linked once (Toolchain v2's
    // linker in core, 5 December 2026; before that retaglink).
    name: "zelfde ADT in twee modules",
    manifest: "t1.cfp:\nt2.cfp: t1.cfp\n",
    entry: "t2.cfp",
    sources: {
      "t1.cfp": "::T = A | B !x\nk = case (B 4) (A -> 0) (B v -> v + 1)\n",
      "t2.cfp": "::T = A | B !x\nstart = k + case (B 2) (A -> 0) (B v -> v)\n",
    },
    res: "7",
  },
  {
    // Two different definitions under one name: linking fails, by name.
    name: "verschillende definities onder een naam",
    manifest: "f1.cfp:\nf2.cfp: f1.cfp\n",
    entry: "f2.cfp",
    sources: { "f1.cfp": "f x = x + 1\n", "f2.cfp": "f x = x + 2\nstart = f 1\n" },
    error: "defined more than once: f",
  },
];

(async () => {
  await init();
  let fail = 0;
  for (const c of cases) {
    const b = await call({ type: "BUILD_MODULES", manifest: c.manifest, entryModule: c.entry, moduleSources: c.sources, outPath: "/tmp/mods/uit.jmvm" });
    if (c.error) {
      const ok = !b.success && String(b.error).includes(c.error);
      if (!ok) fail = 1;
      console.log(`${ok ? "ok  " : "FOUT"}  ${c.name}: ${ok ? "fout gemeld" : String(b.error || "gebouwd").split("\n").slice(0, 4).join("\n  ")}`);
      continue;
    }
    if (!b.success) {
      fail = 1;
      console.log(`FOUT  ${c.name}: bouwen mislukt\n  ${String(b.error).split("\n").slice(0, 4).join("\n  ")}`);
      continue;
    }
    const content = b.files[0].content;
    const r = await call({ type: "RUN", contentOrPath: content, isPath: false });
    const res = String(r.metrics && r.metrics.res);
    const okRes = res === c.res;
    const okContains = !c.contains || content.includes(c.contains);
    if (okRes && okContains) console.log(`ok    ${c.name}: res ${res}`);
    else {
      fail = 1;
      console.log(`FOUT  ${c.name}: res ${res} (verwacht ${c.res})${okContains ? "" : `, geen ${c.contains}`}`);
    }
  }
  process.exit(fail);
})();
