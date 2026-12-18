// build_r2w_libs.js -- prebuilt library modules for incremental Wasm
// (`engine=r2w` in the notebook, and standalone apps): the TOP libraries
// (lib/task.spp and what it imports: List, Text, Shape, Ui) compiled once,
// with the worker's own pipeline, next to nb_base. The worker loads them
// instead of compiling (nbR2wLoadPrebuiltLib), an app ships only its own code.
// Design: docs/2026-11-28_top_orthogonal_design.md §10 (step 2, option A).
//
//   node websapl/tools/build_r2w_libs.js           (from the repo root)
//   node websapl/tools/build_r2w_libs.js --check   (are the modules up to date?)
//
// Output in websapl/engine/r2w/libs/: <Canon>.{mk,mt}.{wasm,json} per library
// with code, index.json (per library: path, source hash, defs, typedefs, ADTs,
// functions; plus the hash of nb_base.defs.txt), and the stamp
// ../libs.BRON.txt (sha256 per file, for the cache of the browser). After a
// change to one of these libraries or to nb_base: build again (the worker
// then compiles the library itself, which is correct but slower).
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { execFileSync } = require("child_process");

const repo = path.resolve(__dirname, "..", "..");
const R2W = path.join(repo, "websapl", "engine", "r2w");
const OUT = path.join(R2W, "libs");
const ROOT_IMPORT = "lib/task.spp";   // all TOP libraries are reached from here
const [arg, flavourArg, tmpOut] = process.argv.slice(2);

// The same hash as nbR2wHashStr in websapl/engine/worker.js.
function hashStr(s) {
  let h1 = 0x811c9dc5, h2 = 0x9e3779b9;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  return h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0");
}
// The worker reads the copies in websapl/ (node websapl/tools/sync_from_repo.js).
const srcOf = (rel) => fs.readFileSync(path.join(repo, "websapl", rel), "utf8");
// The generator that made the modules (the worker's tool_sapl2c, Toolchain v2's
// Wasm generator, both flavours): a new one may write other tables (29 Nov
// 2026: aliases for pack), so the modules go with it.
const generatorHash = () => {
  const h = crypto.createHash("sha256");
  for (const f of ["tool_sapl2c.mk.wasm", "tool_sapl2c.mt.wasm"]) h.update(fs.readFileSync(path.join(R2W, f)));
  return h.digest("hex").slice(0, 16);
};

if (arg === "--check") {
  let ok = true;
  const idx = JSON.parse(fs.readFileSync(path.join(OUT, "index.json"), "utf8"));
  if (idx.nbBase !== hashStr(fs.readFileSync(path.join(R2W, "nb_base.defs.txt"), "utf8"))) { console.log("FAIL libs/index.json belongs to another nb_base"); ok = false; }
  if (idx.generator !== generatorHash()) { console.log("FAIL libs/index.json was made by another generator (websapl/engine/r2w/tool_sapl2c)"); ok = false; }
  for (const l of idx.libs) if (l.src !== hashStr(srcOf(l.path))) { console.log(`FAIL libs/${l.canon}: ${l.path} changed`); ok = false; }
  if (ok) console.log(`ok   ${idx.libs.length} prebuilt libraries match their sources, nb_base and the generator`);
  else console.log("     build again: node websapl/tools/build_r2w_libs.js");
  process.exit(ok ? 0 : 1);
}

if (arg !== "--flavour") {
  // parent: one process per flavour (the worker keeps its flavour)
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  const parts = {};
  for (const flavour of ["mk", "mt"]) {
    const tmp = path.join(os.tmpdir(), `r2w_libs_${process.pid}_${flavour}.json`);
    execFileSync(process.execPath, [__filename, "--flavour", flavour, tmp], { cwd: repo, stdio: ["ignore", "ignore", "inherit"] });
    parts[flavour] = JSON.parse(fs.readFileSync(tmp, "utf8"));
    fs.unlinkSync(tmp);
  }
  // The libraries themselves (defs, typedefs, functions) must not depend on the flavour.
  if (JSON.stringify(parts.mk.libs) !== JSON.stringify(parts.mt.libs)) { console.error("build_r2w_libs: mk and mt differ in their library info"); process.exit(1); }
  const index = { nbBase: parts.mk.nbBase, generator: generatorHash(), root: ROOT_IMPORT, libs: parts.mk.libs };
  fs.writeFileSync(path.join(OUT, "index.json"), JSON.stringify(index, null, 1) + "\n");
  const files = fs.readdirSync(OUT).sort();
  const stamp = files.map((f) => `sha256: ${crypto.createHash("sha256").update(fs.readFileSync(path.join(OUT, f))).digest("hex")} websapl/engine/r2w/libs/${f}`);
  fs.writeFileSync(path.join(R2W, "libs.BRON.txt"), `# made by websapl/tools/build_r2w_libs.js\n${stamp.join("\n")}\n`);
  const gz = (flavour) => Math.round(index.libs.filter((l) => l.hasModule).reduce((a, l) => a + require("zlib").gzipSync(fs.readFileSync(path.join(OUT, `${l.canon}.${flavour}.wasm`)), { level: 9 }).length, 0) / 1024);
  console.log(`prebuilt: ${index.libs.map((l) => l.canon).join(", ")}; mk ${gz("mk")} KB gzip, mt ${gz("mt")} KB gzip -> websapl/engine/r2w/libs/`);
  process.exit(0);
}

// child: one flavour
(async () => {
  const vm = require("vm");
  const H = require("./worker_harness.js");
  vm.runInThisContext(`nbR2wPickMode = () => ${JSON.stringify(flavourArg)};`);
  global.nbR2wNoPrebuilt = true;           // compile them, do not load old ones
  let k = 0;
  global.nbR2wLibTag = () => "p" + (++k);  // own tags: never clash with l1, d1, e1, ... (lowercase, see worker.js)
  const dumps = [];
  global.nbR2wDump = (retag, wasm, meta) => dumps.push({ wasm: Buffer.from(wasm), meta });
  await H.init({ lazyJmvm: true });
  const NB = require(path.join(repo, "websapl", "js", "notebook_core.js"));
  const cells = NB.parseNotebook(`//%%\nimport "${ROOT_IMPORT}" as K\n//%%\n1\n`);
  const g = NB.generateNbInput(cells, null, "any");
  const r = await H.call({ type: "NB_RUN", input: g.input, engine: "r2w" }, "NB_RESULT");
  if (!r.success) { console.error("build_r2w_libs: " + (r.error || "run failed")); process.exit(1); }
  // a library that does not compile is reported in the output, not as a failure
  const err = (r.output || "").split("\n").find((l) => l.startsWith("@@error"));
  if (err) { console.error("build_r2w_libs: " + err); process.exit(1); }
  const sessState = vm.runInThisContext("nbR2wSession");
  const nbBase = hashStr(vm.runInThisContext("nbR2wAssetsCache").baseDefsTxt);
  const libs = [];
  for (const lib of sessState.libs.values()) {
    const info = {
      path: lib.path, canon: lib.canon, lowPrefix: lib.lowPrefix, src: hashStr(srcOf(lib.path)),
      hasModule: !!lib.modHandle, defsText: lib.defsText, typedefsText: lib.typedefsText,
      adtLines: lib.adtLines, funcs: [...lib.funcSet],
    };
    if (lib.modHandle) {
      // the module of this library: the one that exports its functions
      const d = dumps.find((x) => Object.keys(x.meta.exports || {}).some((e) => e.startsWith(lib.lowPrefix)));
      if (!d) { console.error(`build_r2w_libs: no module found for ${lib.canon}`); process.exit(1); }
      fs.writeFileSync(path.join(OUT, `${lib.canon}.${flavourArg}.wasm`), d.wasm);
      fs.writeFileSync(path.join(OUT, `${lib.canon}.${flavourArg}.json`), JSON.stringify(d.meta));
    }
    libs.push(info);
  }
  fs.writeFileSync(tmpOut, JSON.stringify({ nbBase, libs }));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
