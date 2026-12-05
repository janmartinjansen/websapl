/**
 * WebSapl Dedicated Web Worker
 * Runs the JMVM WebAssembly runtime, the self-hosted Sapl compiler (saplcomp.jmvm),
 * and the Stage-4 Retag compiler (retagcomp.jmvm) completely client-side in the browser.
 */

// De VM-wasm: jmvm.wasm telt alleen calls en creates; met `?tellen=1` op de
// worker (de pagina geeft dat door als ze zelf `?tellen=1` heeft) de versie
// die ook elke instructie telt (jmvm_tel.wasm, ~8% trager; 28 oktober 2026,
// websapl/tools/build_wasm.sh).
const JMVM_WASM = (typeof location !== "undefined" && /[?&]tellen=1(&|$)/.test(location.search)) ? "./jmvm_tel.wasm" : "./jmvm.wasm";

let jmvmModule = null;
let isInitialized = false;
let isExecuting = false;

let stdlibContent = "";
let saplcompBytecode = null;
let retagcompBytecode = null;
let driverBytecode = null;
let lamliftBytecode = null;
// Hindley-Milner type-inferentie voor Sapl+ (typing/README.md), een
// losstaande tool -- géén desugar/codegen-stap, dus géén #import-
// afhankelijkheden van zichzelf nodig zoals driverBytecode hierboven
// (preprocess/typecheck.cfp's eigen #imports zijn al bij het bouwen van
// typecheck.jmvm ingebakken). Het GECHECKTE bestand kan uiteraard zelf wel
// `#import "lib/stdlib.cfp"` gebruiken -- vandaar dat typecheckSource()
// hieronder toch /lib/stdlib.cfp mount, dezelfde stdlibContent-string als
// preprocessSpp hierboven.
let typecheckBytecode = null;
// Modulegewijs compileren (docs/2026-09-13_modules_compileren_en_linken_
// gebruik.md, workbench's "modules"-backend): saplcomp_module.jmvm
// compileert één module tegen de defs/typedefs van zijn afhankelijkheden,
// retaglink.jmvm linkt+snoeit meerdere modules' retag-tekst samen vanaf
// een entry-functie. Zie buildModules() verderop in dit bestand.
let saplcompModuleBytecode = null;
let retaglinkBytecode = null;
// Het binaire laadformaat (laadformaat/ANALYSE.md, 9 oktober 2026): een
// compiler als .jvb ophalen (zo'n 2,7x kleiner, en de VM hoeft niets te
// tokenizen). Sinds 11 oktober 2026 leest de VM-wasm alleen nog .jvb
// (parser_geen_tekst.cpp); is er alleen een .jmvm, dan zet de tool-wasm die
// eerst om (textToJvb hieronder). enginePath zegt onder welke naam hij in het
// VFS staat; de VM herkent het formaat aan de extensie.
const enginePath = { saplcomp: "/saplcomp.jvb", retagcomp: "/retagcomp.jvb", driver: "/driver.jvb",
  lamlift: "/lamlift.jvb", typecheck: "/typecheck.jvb", saplcomp_module: "/saplcomp_module.jvb",
  retaglink: "/retaglink.jvb", core: "/core.jvb", spp_frontend: "/spp_frontend.jvb" };
// Toolchain v2 (toolchain/, since 5 December 2026 also behind ./compile and
// ./compile-spp): core.jvb generates the bytecode (stage "jmvm") and
// spp_frontend.jvb preprocesses .spp, both through their stdin protocol. The
// intermediate stages, the type warnings, the REPL and the module build still
// use the legacy tools. Without these two files the worker falls back to gen1
// and driver.jvb, as before.
let coreBytecode = null;
let sppFrontendBytecode = null;
// Alleen een echt .jvb-bestand (begint met "JVB0"): een server die voor een
// ontbrekend bestand een HTML-pagina teruggeeft, mag geen .jvb opleveren.
function isJvb(bytes) {
  return bytes.length >= 4 && bytes[0] === 74 && bytes[1] === 86 && bytes[2] === 66 && bytes[3] === 48;
}
async function fetchEngine(name) {
  for (const ext of [".jvb", ".jmvm"]) {
    try {
      const res = await fetch("./" + name + ext + "?v=" + Date.now());
      if (!res.ok) continue;
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (ext === ".jvb" && !isJvb(bytes)) continue;
      return await asJvb(bytes);
    } catch (_) {}
  }
  return null;
}

// .jvb of .jmvm-tekst (bytes) -> .jvb.
async function asJvb(bytes) {
  return isJvb(bytes) ? bytes : await textToJvb(new TextDecoder().decode(bytes));
}

// == De tool-wasm (jvbtool.js: jmvm2jvb + jvb2jmvm, laadformaat/jvbtool_wasm.cpp) ==
// Zelfde rolverdeling als native: de tekstlezer zit in de converter, niet in
// de VM. gen1 en retagcomp schrijven hier .jvb (één compileerrun); de tekst
// voor het jmvm-tabblad komt uit jvb2jmvm (jvbToText). Tekst die alleen als
// tekst bestaat (een bewerkt .jmvm-tabblad, een .jmvm uit de bestandsboom,
// lc_repl.jmvm) zet jmvm2jvb om (textToJvb). jvbForText onthoudt per tekst
// de bytes, zodat Run na Compile niets hoeft om te zetten.
const jvbForText = new Map();
function rememberJvb(text, bytes) {
  jvbForText.delete(text);
  jvbForText.set(text, bytes);
  while (jvbForText.size > 32) jvbForText.delete(jvbForText.keys().next().value);
}
let jvbToolLoaded = false;
async function runJvbTool(args, inPath, inData, outPath, asText) {
  if (!jvbToolLoaded) { importScripts("./jvbtool.js?v=" + Date.now()); jvbToolLoaded = true; }
  const log = [];
  const tool = await createJvbTool({
    locateFile: (p, prefix) => (p.endsWith(".wasm") ? "./jvbtool.wasm" : (prefix || "") + p),
    print: (t) => log.push(t),
    printErr: (t) => log.push(t)
  });
  tool.FS.writeFile(inPath, inData);
  let status = 0;
  try { status = tool.callMain(args); } catch (e) { status = (e && typeof e.status === "number") ? e.status : 1; }
  const meldingen = log.filter((r) => r && !/^Reading file|instr read/.test(r)).join("\n");
  if (status !== 0 || !tool.FS.analyzePath(outPath).exists) throw new Error(meldingen || args[0] + " mislukt");
  return tool.FS.readFile(outPath, asText ? { encoding: "utf8" } : undefined);
}
async function textToJvb(text) {
  const known = jvbForText.get(text);
  if (known) return known;
  const bytes = await runJvbTool(["jmvm2jvb", "--nosrc", "/in.jmvm", "/out.jvb"], "/in.jmvm", text, "/out.jvb", false);
  rememberJvb(text, bytes);
  return bytes;
}
async function jvbToText(bytes) {
  const text = await runJvbTool(["jvb2jmvm", "/in.jvb", "/out.jmvm"], "/in.jvb", bytes, "/out.jmvm", true);
  rememberJvb(text, bytes);
  return text;
}
// Een .jvb die een compiler in `instance` schreef: de bytes, en in jmvmModule
// de tekst onder `jmvmPath` en de bytes ernaast (voor RUN met isPath).
async function takeJvbOutput(instance, jvbPath, jmvmPath) {
  const bytes = instance.FS.readFile(jvbPath);
  const text = await jvbToText(bytes);
  try {
    mkdirsFor(jmvmModule.FS, jmvmPath);
    jmvmModule.FS.writeFile(jmvmPath, text);
    jmvmModule.FS.writeFile(jvbPath, bytes);
  } catch (_) {}
  return text;
}
// #import dependencies driver.jmvm's own expandImports (preprocess/
// importexpand.cfp) needs on disk to preprocess the bundled Sapl+ examples
// (websapl/benchmarks_saplplus/, websapl/parser_combinators/):
// VFS-absolute path -> file text, fetched once at init. Keyed by the SAME
// repo-root-relative path a `#import "..."` line
// names verbatim (expandImports calls `readFile` on that string directly,
// no /workspace/-prefixing -- unlike this worker's own resolveImports(),
// a separate, .cfp-specific JS reimplementation used for the "Compileer"
// button, see below).
let sppDeps = {};

function base64ToUint8Array(base64) {
  const binaryString = atob(base64);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

function ensureDirFor(vfsPath) {
  const dir = vfsPath.slice(0, vfsPath.lastIndexOf("/"));
  if (!dir) return;
  const parts = dir.split("/").filter(Boolean);
  let cur = "";
  for (const part of parts) {
    cur += "/" + part;
    if (!jmvmModule.FS.analyzePath(cur).exists) jmvmModule.FS.mkdir(cur);
  }
}

/**
 * Preprocess #import recursively using VFS and strip || comments for saplcomp
 */
async function resolveImports(source, currentFile = "/workspace/main.cfp", seen = new Set()) {
  if (seen.has(currentFile)) return "";
  seen.add(currentFile);

  const lines = source.split("\n");
  const outputLines = [];

  for (let line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith("||")) continue;

    // Strip trailing || comments outside string literals. In een string slaat
    // een backslash het volgende teken over (19 oktober 2026: "/\\" eindigt
    // op een escape, niet op een escaped quote; daarna werd een "||" in een
    // string voor commentaar gehouden en de regel afgekapt).
    let inStr = false;
    let cleanLine = "";
    for (let i = 0; i < line.length; i++) {
      if (inStr && line[i] === "\\" && i + 1 < line.length) {
        cleanLine += line[i] + line[i + 1];
        i++;
        continue;
      }
      if (line[i] === '"') {
        inStr = !inStr;
      }
      if (!inStr && line[i] === "|" && i + 1 < line.length && line[i + 1] === "|") {
        break;
      }
      cleanLine += line[i];
    }
    line = cleanLine;

    const match = line.trim().match(/^#import\s+"([^"]+)"/);
    if (match) {
      const importPath = match[1];
      let resolvedPath = importPath;
      if (!resolvedPath.startsWith("/")) {
        if (resolvedPath.startsWith("lib/")) {
          resolvedPath = "/" + resolvedPath;
        } else {
          resolvedPath = "/workspace/" + resolvedPath;
        }
      }

      let importedContent = "";
      try {
        if (jmvmModule && jmvmModule.FS.analyzePath(resolvedPath).exists) {
          importedContent = jmvmModule.FS.readFile(resolvedPath, { encoding: "utf8" });
        } else if (importPath === "lib/stdlib.cfp" || importPath === "/lib/stdlib.cfp") {
          importedContent = stdlibContent;
        } else if (importPath.includes("graphics.cfp")) {
          if (jmvmModule && jmvmModule.FS.analyzePath("/grafisch/graphics.cfp").exists) {
            importedContent = jmvmModule.FS.readFile("/grafisch/graphics.cfp", { encoding: "utf8" });
          }
        } else {
          // Nog niet in de VFS: een project-eigen bestand (bv. een ander
          // voorbeeld in dezelfde map) dat nooit apart geopend/gemount is.
          // Eenmalig ophalen zoals app.js's getFileContentForPath() ook
          // doet, en in de VFS cachen zodat een herhaalde #import (of een
          // tweede compilatie) niet opnieuw hoeft te fetchen.
          const fetchPath = importPath.startsWith("/") ? importPath.slice(1) : importPath;
          const res = await fetch("../" + fetchPath);
          if (res.ok) {
            importedContent = await res.text();
            if (jmvmModule) {
              ensureDirFor(resolvedPath);
              jmvmModule.FS.writeFile(resolvedPath, importedContent);
            }
          } else {
            throw new Error(`Imported file not found: ${importPath}`);
          }
        }
      } catch (err) {
        throw new Error(`Failed to resolve import "${importPath}": ${err.message}`);
      }

      const inlined = await resolveImports(importedContent, resolvedPath, seen);
      outputLines.push(inlined);
    } else {
      outputLines.push(line);
    }
  }

  return outputLines.join("\n") + "\n";
}

/**
 * Initialize the JMVM Module and VFS
 */
// data.lazyJmvm (28 november 2026): de JMVM (jmvm.js/.wasm en de compilers als
// .jvb) pas laden bij het eerste bericht dat hem nodig heeft (ensureJmvm); een
// notebook op engine r2w heeft hem niet nodig (docs/2026-11-28_per_cel_jmvm_wasm_plan.md).
let jmvmLazyData = null, jmvmLoadPromise = null;
async function initEngine(data = {}) {
  if (isInitialized && (jmvmModule || jmvmLazyData)) {
    postMessage({ type: "INIT_DONE" });
    return;
  }
  await initEngineBasis(data);
  if (data.lazyJmvm) {
    jmvmLazyData = data;
    isInitialized = true;
    postMessage({ type: "INIT_DONE" });
    return;
  }
  await initEngineJmvm(data);
  isInitialized = true;
  postMessage({ type: "INIT_DONE" });
}

function ensureJmvm() {
  if (jmvmModule || !jmvmLazyData) return Promise.resolve();
  if (!jmvmLoadPromise) {
    jmvmLoadPromise = initEngineJmvm(jmvmLazyData)
      .then(() => { jmvmLazyData = null; })
      .catch((err) => { jmvmLoadPromise = null; throw err; });
  }
  return jmvmLoadPromise;
}

// alleen de notebookberichten van engine r2w kunnen zonder JMVM
function needsJmvm(msg) {
  if (msg.type === "INIT") return false;
  if (["NB_RUN", "NB_MSG", "NB_WARM", "NB_RESET"].includes(msg.type) && msg.engine === "r2w") return false;
  return true;
}

// stdlib en de bronnen voor #import (ook voor de compiler-tools van r2w)
async function initEngineBasis(data) {
  stdlibContent = data.stdlib || "";
  if (!stdlibContent) {
    try {
      const res = await fetch("../lib/stdlib.cfp?v=" + Date.now());
      if (res.ok) stdlibContent = await res.text();
    } catch (_) {}
  }

  // Sapl+ (.spp) #import dependencies -- see the sppDeps declaration above
  // for why these exact repo-root-relative VFS paths matter.
  const sppDepFiles = [
    { url: "../sapl_compiler/ast.cfp", vfsPath: "/sapl_compiler/ast.cfp" },
    { url: "../sapl_compiler/lexer2.cfp", vfsPath: "/sapl_compiler/lexer2.cfp" },
    { url: "../sapl_compiler/ast_helpers.cfp", vfsPath: "/sapl_compiler/ast_helpers.cfp" },
    { url: "../sapl_compiler/stage_dump.cfp", vfsPath: "/sapl_compiler/stage_dump.cfp" },
    // stage_dump.cfp #import't sinds 13 sep 2026 ook stage5_codegen.cfp
    // (escapeStr/primInstr/genFuncMetas voor de defs-/typedefs-uitvoer).
    { url: "../sapl_compiler/stage5_codegen.cfp", vfsPath: "/sapl_compiler/stage5_codegen.cfp" },
    { url: "../parser_combinators/parsecomb.spp", vfsPath: "/parser_combinators/parsecomb.spp" },
    { url: "../parser_combinators/saplParse.spp", vfsPath: "/parser_combinators/saplParse.spp" },
    { url: "../benchmarks_saplplus/prologlib.spp", vfsPath: "/benchmarks_saplplus/prologlib.spp" },
    { url: "../repl/stddyn.cfp", vfsPath: "/repl/stddyn.cfp" }
  ];
  for (const dep of sppDepFiles) {
    try {
      const res = await fetch(dep.url + "?v=" + Date.now());
      if (res.ok) sppDeps[dep.vfsPath] = await res.text();
    } catch (_) {}
  }
}

// de JMVM: jmvm.js, de compilers als .jvb, de VM zelf en het opwarmen
async function initEngineJmvm(data) {
  if (typeof importScripts === "function") {
    importScripts("./jmvm.js?v=" + Date.now());
  }

  if (data.saplcompBase64) {
    saplcompBytecode = await asJvb(base64ToUint8Array(data.saplcompBase64));
  } else {
    saplcompBytecode = await fetchEngine("saplcomp");
  }

  if (data.retagcompBase64) {
    retagcompBytecode = await asJvb(base64ToUint8Array(data.retagcompBase64));
  } else {
    retagcompBytecode = await fetchEngine("retagcomp");
  }

  if (data.driverBase64) {
    driverBytecode = await asJvb(base64ToUint8Array(data.driverBase64));
  } else {
    driverBytecode = await fetchEngine("driver");
  }

  if (data.lamliftBase64) {
    lamliftBytecode = await asJvb(base64ToUint8Array(data.lamliftBase64));
  } else {
    lamliftBytecode = await fetchEngine("lamlift");
  }

  if (data.typecheckBase64) {
    typecheckBytecode = await asJvb(base64ToUint8Array(data.typecheckBase64));
  } else {
    typecheckBytecode = await fetchEngine("typecheck");
  }

  if (data.saplcompModuleBase64) {
    saplcompModuleBytecode = await asJvb(base64ToUint8Array(data.saplcompModuleBase64));
  } else {
    saplcompModuleBytecode = await fetchEngine("saplcomp_module");
  }

  if (data.retaglinkBase64) {
    retaglinkBytecode = await asJvb(base64ToUint8Array(data.retaglinkBase64));
  } else {
    retaglinkBytecode = await fetchEngine("retaglink");
  }

  coreBytecode = data.coreBase64 ? await asJvb(base64ToUint8Array(data.coreBase64)) : await fetchEngine("core");
  sppFrontendBytecode = data.sppFrontendBase64 ? await asJvb(base64ToUint8Array(data.sppFrontendBase64)) : await fetchEngine("spp_frontend");

  jmvmModule = await createJMVMModule({
    noInitialRun: true,
    locateFile: (p, prefix) => (p.endsWith(".wasm") ? JMVM_WASM + "?v=" + Date.now() : (prefix || "") + p)
  });

  // Setup directory structure
  const dirs = ["/workspace", "/lib", "/grafisch", "/benchmarks", "/examples", "/paper_examples", "/tmp"];
  for (const d of dirs) {
    try {
      if (!jmvmModule.FS.analyzePath(d).exists) jmvmModule.FS.mkdir(d);
    } catch (_) {}
  }

  // Write stdlib into /lib/stdlib.cfp
  if (stdlibContent) {
    jmvmModule.FS.writeFile("/lib/stdlib.cfp", stdlibContent);
  }

  // Pre-load graphics.cfp into VFS
  try {
    const gRes = await fetch("../grafisch/graphics.cfp");
    if (gRes.ok) {
      const gContent = await gRes.text();
      jmvmModule.FS.writeFile("/grafisch/graphics.cfp", gContent);
      jmvmModule.FS.writeFile("/graphics.cfp", gContent);
    }
  } catch (_) {}

  // Write compiler into /saplcomp.jmvm
  if (saplcompBytecode) {
    jmvmModule.FS.writeFile(enginePath.saplcomp, saplcompBytecode);
  }
  if (retagcompBytecode) {
    jmvmModule.FS.writeFile(enginePath.retagcomp, retagcompBytecode);
  }

  await warmUpEngine();
}

/**
 * Opwarmrun (29 september 2026). V8 (Chrome, Edge) kan een wasm-functie die
 * al draait niet halverwege omzetten naar geoptimaliseerde code. De
 * interpreterlus van de engine blijft daardoor de hele eerste run op de
 * basiscompiler (Liftoff) staan: de eerste zware run van een sessie was ~2x
 * trager dan alle latere (primes 1,13 s tegen 0,57 s, een compilatie van gen1
 * 1,57 s tegen 0,90 s). Een piepkleine run hier start de optimalisatie
 * alvast; die loopt op de achtergrond (~50 ms nodig) terwijl de gebruiker nog
 * typt, en elke latere instantie van dezelfde jmvm.wasm krijgt de
 * geoptimaliseerde code. Kost ~5 ms. In Safari (JavaScriptCore) is er geen
 * verschil tussen koud en warm, daar doet dit niets. Gemeten met
 * websapl/wasm_test/opwarm/; zie wasm_compiler/README.md §8.
 */
// De opwarmrun als .jvb (de VM-wasm leest geen tekst; 11 oktober 2026),
// gemaakt met `./jmvm2jvb --nosrc` uit deze tekst (nfib 18, res: 8361):
//   start_lazy start nfib_lazy nfib nfib_then #
//               call 1
//               print 4
//               stop
//   0           jmp 1
//   1           push 18
//               tailcall 0 3
//   2           load 0
//               eval
//               store 0
//   3           ifltlv 0 2 4
//               loadadd 0 -1
//               call 3
//               loadadd 0 -2
//               call 3
//               add
//               inc
//               return 1
//   4           return_const 1 1
const WARMUP_JVB = "SlZCMAAAAAAEAAAABgAAAAEAAABYAAAAnAAAAAIAAAD4AAAABAAAAAMAAAAAAQAAKgAAAAQAAAAwAQAABAAAAAUAAAA4AQAACAAAAAYAAABAAQAALAAAAAwAAAAHAAAAEgAAAAQAAAAYAAAAIwAAAAIAAAAAAAAAEgAAACQAAAAAAAAAEQAAABMAAAAAAAAAHwAAABQAAAAAAAAABgAAAAAAAAACAAAAEgAAABUAAAAAAAAA/////wwAAAARAAAAFQAAAAAAAAD+////DAAAABEAAAABAAAADwAAAA0AAAABAAAADgAAAAEAAAABAAAAP0IPAAAAAAAAAAAAAAAAAHN0YXJ0X2xhenkAc3RhcnQAbmZpYl9sYXp5AG5maWIAbmZpYl90aGVuAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAFAAAABQAAAAAAAAAHAAAACwAAAAwAAAARAAAAEQAAABsAAAAjAAAAIAAAAA==";

async function warmUpEngine() {
  try {
    const inst = await createJMVMModule({
      noInitialRun: true,
      locateFile: (p, prefix) => (p.endsWith(".wasm") ? JMVM_WASM : (prefix || "") + p),
      stdin: () => null,
      stdout: () => {},
      stderr: () => {}
    });
    inst.FS.writeFile("/tmp/warmup.jvb", base64ToUint8Array(WARMUP_JVB));
    try { inst.callMain(["/tmp/warmup.jvb"]); } catch (_) {}
  } catch (_) {
    // Opwarmen is alleen een versnelling; een fout hier mag het laden niet breken.
  }
}

/**
 * Run compiler instance for a specific stage
 */
async function runCompilerStage(flattenedSource, stageFlag, outPath) {
  // De bytecode-stage schrijft .jvb (de VM-wasm leest geen tekst); de tekst
  // onder outPath komt uit jvb2jmvm (takeJvbOutput).
  const toJvb = stageFlag === "jmvm" || stageFlag === "jmvm_nostrict";
  const genPath = toJvb ? outPath.replace(/\.jmvm$/, "") + ".jvb" : outPath;
  const genFlag = toJvb ? stageFlag.replace("jmvm", "jvb") : stageFlag;
  // The bytecode comes from Toolchain v2 (core.jvb), like ./compile; the
  // target jvb-legacy keeps the "res:" line. Stdin: input, output, target,
  // flags, and three empty lines (no external defs/typedefs/CAFs).
  const v2 = toJvb && coreBytecode !== null;
  const compiler = v2 ? enginePath.core : enginePath.saplcomp;
  let compilerOutput = [];
  let stdinBuffer = (v2
    ? `/tmp/in.cfp\n${genPath}\njvb-legacy\n${stageFlag === "jmvm_nostrict" ? "no-strict" : ""}\n\n\n\n`
    : `/tmp/in.cfp\n${genPath}\n${genFlag}\n`).split("");
  let stdinIndex = 0;

  const instance = await createJMVMModule({
    noInitialRun: true,
    locateFile: (p, prefix) => (p.endsWith(".wasm") ? JMVM_WASM : (prefix || "") + p),
    stdin: () => {
      if (stdinIndex < stdinBuffer.length) {
        return stdinBuffer[stdinIndex++].charCodeAt(0);
      }
      return null;
    },
    stdout: (charCode) => {
      compilerOutput.push(String.fromCharCode(charCode));
    },
    stderr: (charCode) => {
      compilerOutput.push(String.fromCharCode(charCode));
    }
  });

  // Mount files
  instance.FS.writeFile(compiler, v2 ? coreBytecode : saplcompBytecode);
  instance.FS.writeFile("/tmp/in.cfp", flattenedSource);

  // Ensure output dir exists
  const parts = outPath.split("/");
  parts.pop();
  const dir = parts.join("/") || "/tmp";
  try {
    if (!instance.FS.analyzePath(dir).exists) instance.FS.mkdir(dir);
  } catch (_) {}

  try {
    instance.callMain([compiler]);
  } catch (e) {
    // normal VM exit throws in Emscripten
  }

  const outExists = instance.FS.analyzePath(genPath).exists;
  let content = "";
  if (outExists && toJvb) {
    content = await takeJvbOutput(instance, genPath, outPath);
  } else if (outExists) {
    content = instance.FS.readFile(outPath, { encoding: "utf8" });
    try {
      if (!jmvmModule.FS.analyzePath(dir).exists) jmvmModule.FS.mkdir(dir);
    } catch (_) {}
    jmvmModule.FS.writeFile(outPath, content);
  }

  return {
    success: outExists,
    content: content,
    output: compilerOutput.join("")
  };
}

/**
 * Compile Sapl Source across requested stages
 */
async function compileSapl(source, srcPath, stages, strictness) {
  if (!isInitialized) throw new Error("JMVM engine is not initialized.");

  const startTime = performance.now();
  let flattenedSource = "";
  try {
    flattenedSource = await resolveImports(source, srcPath);
  } catch (err) {
    return {
      success: false,
      error: `Import resolution failed: ${err.message}`,
      files: []
    };
  }

  const baseName = srcPath.split("/").pop().replace(/(\.cfp|\.cfp_retag|\.jmvm)$/, "");
  const outDir = "/tmp";
  const generatedFiles = [];
  let combinedStdout = "";
  let combinedStderr = "";
  let allSuccess = true;

  for (const stage of stages) {
    let outFileName;
    if (stage === "jmvm") {
      outFileName = `${baseName}.jmvm`;
    } else {
      outFileName = `${baseName}.cfp_${stage}`;
    }
    const targetPath = `${outDir}/${outFileName}`;

    let stageFlag = stage;
    if (!strictness) {
      if (stage === "jmvm") stageFlag = "jmvm_nostrict";
      else if (["bool", "lazytag", "lift", "retag"].includes(stage)) stageFlag = `${stage}_nostrict`;
    }

    // The Retag stage comes from Toolchain v2 (core.jvb, as ./compile
    // --emit=retag would with saplc --target=retag); the stages before it
    // (parse ... lift) are gen1's own and stay with gen1.
    const res = stage === "retag" && coreBytecode !== null
      ? await runCoreStage(flattenedSource, "/tmp/in.cfp", "retag", targetPath, [], [], strictness ? "" : "no-strict")
      : await runCompilerStage(flattenedSource, stageFlag, targetPath);
    combinedStdout += `[Stage: ${stage}]\n${res.output}\n`;

    if (res.success) {
      generatedFiles.push({
        stage: stage,
        name: outFileName,
        path: targetPath,
        content: res.content,
        size: res.content.length
      });
    } else {
      allSuccess = false;
      combinedStderr += `[Stage: ${stage} Failed]\n${res.output}\n`;
    }
  }

  const durationMs = Math.round(performance.now() - startTime);

  return {
    success: allSuccess,
    files: generatedFiles,
    durationMs: durationMs,
    stdout: combinedStdout,
    stderr: combinedStderr
  };
}

/**
 * Compile Stage-4 Retag source code directly to .jmvm bytecode using retagcomp.jmvm
 */
async function compileRetag(source, srcPath) {
  if (!isInitialized) throw new Error("JMVM engine is not initialized.");

  const startTime = performance.now();
  const baseName = srcPath.split("/").pop().replace(/(\.cfp_retag|\.cfp_decompiled|\.cfp)$/, "");
  const outPath = `/tmp/${baseName}.jmvm`;
  // Toolchain v2: core.jvb reads Retag text (an input path ending in
  // .retag.txt) and writes the bytecode, like the module build after linking.
  if (coreBytecode !== null) {
    const r = await runCoreStage(source, "/tmp/in.retag.txt", "jvb-legacy", outPath);
    return {
      success: r.success,
      files: r.success ? [{ stage: "jmvm", name: `${baseName}.jmvm`, path: outPath, content: r.content, size: r.content.length }] : [],
      durationMs: Math.round(performance.now() - startTime),
      stdout: r.output,
      stderr: r.success ? "" : "Retag compilation failed"
    };
  }
  const jvbPath = `/tmp/${baseName}.jvb`;   // retagcomp schrijft .jvb (doel op .jvb)

  let compilerOutput = [];
  let stdinBuffer = `/tmp/in_retag.cfp\n${jvbPath}\n`.split("");
  let stdinIndex = 0;

  const instance = await createJMVMModule({
    noInitialRun: true,
    locateFile: (p, prefix) => (p.endsWith(".wasm") ? JMVM_WASM : (prefix || "") + p),
    stdin: () => {
      if (stdinIndex < stdinBuffer.length) {
        return stdinBuffer[stdinIndex++].charCodeAt(0);
      }
      return null;
    },
    stdout: (charCode) => {
      compilerOutput.push(String.fromCharCode(charCode));
    },
    stderr: (charCode) => {
      compilerOutput.push(String.fromCharCode(charCode));
    }
  });

  instance.FS.writeFile(enginePath.retagcomp, retagcompBytecode);
  instance.FS.writeFile("/tmp/in_retag.cfp", source);

  try {
    instance.callMain([enginePath.retagcomp]);
  } catch (e) {
    // normal exit throws
  }

  const outExists = instance.FS.analyzePath(jvbPath).exists;
  let content = "";

  if (outExists) {
    content = await takeJvbOutput(instance, jvbPath, outPath);
  }
  const durationMs = Math.round(performance.now() - startTime);

  return {
    success: outExists,
    files: outExists ? [{
      stage: "jmvm",
      name: `${baseName}.jmvm`,
      path: outPath,
      content: content,
      size: content.length
    }] : [],
    durationMs: durationMs,
    stdout: compilerOutput.join(""),
    stderr: outExists ? "" : "Retag compilation failed"
  };
}

/**
 * Preprocess a Sapl+ (.spp) source into plain Sapl (.cfp) text, using
 * preprocess/driver.jmvm -- itself an ordinary compiled .jmvm program (the
 * preprocessor is self-hosted, written in Sapl, see preprocess/PLAN.md
 * section 1), so it runs on the exact same WASM VM as saplcomp.jmvm/
 * retagcomp.jmvm above, just with a different bytecode file mounted.
 * Same fresh-instance-per-call pattern as runCompilerStage/compileRetag
 * (each createJMVMModule() call gets its own independent virtual
 * filesystem, so every dependency has to be re-mounted here).
 */
/**
 * Verzamelt (recursief) elk bestand achter een `#import "pad"` of een
 * Sapl+-module-import `import "pad" as Naam` (preprocess/modules.cfp) dat
 * niet al in de vaste sppDeps-lijst staat, zodat driver.jmvm het in zijn
 * verse instantie kan `readFile`-en. Tot 26 september 2026 vond een .spp in
 * WebSapl alleen die vaste lijst. Bronnen, in volgorde: de eigen VFS van
 * deze worker (op "/pad" of "/workspace/pad", waar geopende en eerder
 * opgehaalde bestanden staan), anders één keer ophalen van de server (zoals
 * resolveImports hierboven). Resultaat: VFS-pad ("/pad") -> tekst.
 */
// De lc_repl-bytecode voor de lc-cellen van het notebook (LC_RUN).
let lcReplBytecode = null;

const SPP_IMPORT_RE = /^(?:#import|import(?:\s+extern)?)\s+"([^"]+)"/;

async function collectSppImports(source, found = {}) {
  for (const line of source.split("\n")) {
    const m = line.match(SPP_IMPORT_RE);
    if (!m) continue;
    const rel = m[1].startsWith("/") ? m[1].slice(1) : m[1];
    const vfsPath = "/" + rel;
    if (vfsPath === "/lib/stdlib.cfp" || sppDeps[vfsPath] !== undefined || found[vfsPath] !== undefined) continue;
    let content = null;
    for (const cand of [vfsPath, "/workspace/" + rel]) {
      if (jmvmModule && jmvmModule.FS.analyzePath(cand).exists) {
        content = jmvmModule.FS.readFile(cand, { encoding: "utf8" });
        break;
      }
    }
    if (content === null) {
      try {
        const res = await fetch("../" + rel);
        if (res.ok) {
          content = await res.text();
          if (jmvmModule) {
            ensureDirFor(vfsPath);
            jmvmModule.FS.writeFile(vfsPath, content);
          }
        }
      } catch (_) {}
    }
    // Niet gevonden: niets mounten; de preprocessor meldt dan zelf
    // "import: bestand niet gevonden of leeg: <pad>".
    if (content === null) continue;
    found[vfsPath] = content;
    await collectSppImports(content, found);
  }
  return found;
}

/**
 * Databestanden voor een notebook: elke string-literal in de bron die op
 * een datapad lijkt ("notebooks/data/fruit.csv", ook via C.read "..."), uit
 * de eigen VFS of van de server, op hetzelfde pad (relatief aan "/") in de
 * run-instantie. Zonder dit ziet readFile in de notebook niets.
 */
const DATA_PATH_RE = /"([^"\n]+\.(?:csv|tsv|txt|dat|json))"/g;

async function collectDataFiles(source) {
  const files = {};
  for (const m of source.matchAll(DATA_PATH_RE)) {
    const rel = m[1].startsWith("/") ? m[1].slice(1) : m[1];
    const vfsPath = "/" + rel;
    if (files[vfsPath] !== undefined) continue;
    let content = null;
    for (const cand of [vfsPath, "/workspace/" + rel]) {
      if (jmvmModule && jmvmModule.FS.analyzePath(cand).exists) {
        content = jmvmModule.FS.readFile(cand);
        break;
      }
    }
    if (content === null) {
      try {
        const res = await fetch("../" + rel);
        if (res.ok) content = new Uint8Array(await res.arrayBuffer());
      } catch (_) {}
    }
    if (content !== null) files[vfsPath] = content;
  }
  return files;
}

function mkdirsFor(fs, filePath) {
  const parts = filePath.split("/").filter(Boolean);
  parts.pop();
  let cur = "";
  for (const p of parts) {
    cur += "/" + p;
    try {
      if (!fs.analyzePath(cur).exists) fs.mkdir(cur);
    } catch (_) {}
  }
}

async function preprocessSpp(source, srcPath) {
  if (!isInitialized) throw new Error("JMVM engine is not initialized.");
  // A .spp goes through the v2 frontend (spp_frontend.jvb, mode "full", as
  // ./compile-spp); driver.jvb only when the v2 frontend is missing.
  const v2 = sppFrontendBytecode !== null;
  if (!v2 && !driverBytecode) throw new Error("Sapl+ preprocessor (driver.jmvm) kon niet geladen worden.");
  const preprocessor = v2 ? enginePath.spp_frontend : enginePath.driver;

  const startTime = performance.now();
  const baseName = srcPath.split("/").pop().replace(/\.spp$/, "");
  const outPath = `/tmp/${baseName}.cfp`;

  let compilerOutput = [];
  let stdinBuffer = (v2 ? `/tmp/in.spp\n${outPath}\nfull\n\n\n` : `/tmp/in.spp\n${outPath}\n\n`).split("");
  let stdinIndex = 0;

  const instance = await createJMVMModule({
    noInitialRun: true,
    locateFile: (p, prefix) => (p.endsWith(".wasm") ? JMVM_WASM : (prefix || "") + p),
    stdin: () => {
      if (stdinIndex < stdinBuffer.length) {
        return stdinBuffer[stdinIndex++].charCodeAt(0);
      }
      return null;
    },
    stdout: (charCode) => {
      compilerOutput.push(String.fromCharCode(charCode));
    },
    stderr: (charCode) => {
      compilerOutput.push(String.fromCharCode(charCode));
    }
  });

  instance.FS.writeFile(preprocessor, v2 ? sppFrontendBytecode : driverBytecode);

  // Mount every #import dependency at the SAME repo-root-relative path
  // driver.jmvm's own expandImports (preprocess/importexpand.cfp) will
  // `readFile` verbatim -- see the sppDeps declaration up top.
  const depDirs = ["/lib", "/sapl_compiler", "/parser_combinators", "/benchmarks_saplplus", "/repl"];
  for (const d of depDirs) {
    try {
      if (!instance.FS.analyzePath(d).exists) instance.FS.mkdir(d);
    } catch (_) {}
  }
  instance.FS.writeFile("/lib/stdlib.cfp", stdlibContent);
  for (const [path, content] of Object.entries(sppDeps)) {
    instance.FS.writeFile(path, content);
  }
  const extraDeps = await collectSppImports(source);
  for (const [path, content] of Object.entries(extraDeps)) {
    mkdirsFor(instance.FS, path);
    instance.FS.writeFile(path, content);
  }

  instance.FS.writeFile("/tmp/in.spp", source);

  try {
    instance.callMain([preprocessor]);
  } catch (e) {
    // normal VM exit throws in Emscripten
  }

  const durationMs = Math.round(performance.now() - startTime);
  const outExists = instance.FS.analyzePath(outPath).exists;
  let content = "";

  if (outExists) {
    content = instance.FS.readFile(outPath, { encoding: "utf8" });
    jmvmModule.FS.writeFile(outPath, content);
  }

  return {
    success: outExists,
    files: outExists ? [{
      stage: "cfp",
      name: `${baseName}.cfp`,
      path: outPath,
      content: content,
      size: content.length
    }] : [],
    durationMs: durationMs,
    stdout: compilerOutput.join(""),
    stderr: outExists ? "" : "Preprocessing (.spp -> .cfp) mislukt -- zie uitvoer hierboven."
  };
}

/**
 * Preprocess a .lfp source (Sapl + kale, onbeperkte lambda's) into plain
 * Sapl (.cfp) text, using lamlift/lamlift.jmvm -- same self-hosted-Sapl-
 * program pattern as preprocessSpp above, just a different bytecode file.
 * Unlike driver.jmvm, lamlift.cfp's own preprocessFile does no runtime
 * #import expansion on its input (its own #import "lib/stdlib.cfp" was
 * already resolved at COMPILE time, when lamlift.cfp was built into
 * lamlift.jmvm) -- so no dependency-mounting step is needed here, just the
 * input file itself.
 */
async function preprocessLfp(source, srcPath) {
  if (!isInitialized) throw new Error("JMVM engine is not initialized.");
  if (!lamliftBytecode) throw new Error(".lfp preprocessor (lamlift.jmvm) kon niet geladen worden.");

  const startTime = performance.now();
  const baseName = srcPath.split("/").pop().replace(/\.lfp$/, "");
  const outPath = `/tmp/${baseName}.cfp`;

  let compilerOutput = [];
  let stdinBuffer = `/tmp/in.lfp\n${outPath}\n`.split("");
  let stdinIndex = 0;

  const instance = await createJMVMModule({
    noInitialRun: true,
    locateFile: (p, prefix) => (p.endsWith(".wasm") ? JMVM_WASM : (prefix || "") + p),
    stdin: () => {
      if (stdinIndex < stdinBuffer.length) {
        return stdinBuffer[stdinIndex++].charCodeAt(0);
      }
      return null;
    },
    stdout: (charCode) => {
      compilerOutput.push(String.fromCharCode(charCode));
    },
    stderr: (charCode) => {
      compilerOutput.push(String.fromCharCode(charCode));
    }
  });

  instance.FS.writeFile(enginePath.lamlift, lamliftBytecode);
  instance.FS.writeFile("/tmp/in.lfp", source);

  try {
    instance.callMain([enginePath.lamlift]);
  } catch (e) {
    // normal VM exit throws in Emscripten
  }

  const durationMs = Math.round(performance.now() - startTime);
  const outExists = instance.FS.analyzePath(outPath).exists;
  let content = "";

  if (outExists) {
    content = instance.FS.readFile(outPath, { encoding: "utf8" });
    jmvmModule.FS.writeFile(outPath, content);
  }

  return {
    success: outExists,
    files: outExists ? [{
      stage: "cfp",
      name: `${baseName}.cfp`,
      path: outPath,
      content: content,
      size: content.length
    }] : [],
    durationMs: durationMs,
    stdout: compilerOutput.join(""),
    stderr: outExists ? "" : "Lambda-lifting (.lfp -> .cfp) mislukt -- zie uitvoer hierboven."
  };
}

/**
 * Hindley-Milner type-inferentie voor Sapl+ (preprocess/typecheck.jmvm,
 * zie typing/README.md) tegen één bronbestand -- géén desugar/codegen,
 * dus géén outputbestand: de uitvoer is puur het tekstuele rapport
 * ("naam :: type" per topniveaufunctie, of "naam: FOUT: ..."). Zelfde
 * fresh-instance/stdin-feed/stdout-capture patroon als preprocessSpp/
 * preprocessLfp hierboven, maar zonder hun eigen #import-afhankelijkheden
 * (typecheck.cfp's eigen #imports zijn al bij het bouwen van typecheck.jmvm
 * ingebakken) -- alleen /lib/stdlib.cfp plus dezelfde vaste depDirs/sppDeps
 * als preprocessSpp worden gemount, voor het geval het GECHECKTE bestand
 * zelf #import-regels heeft.
 */
async function typecheckSource(source, srcPath) {
  if (!isInitialized) throw new Error("JMVM engine is not initialized.");
  // Toolchain v2: the frontend's check-only mode (as `saplc --target=check`),
  // for .spp and .cfp; report lines `name :: type` / `name: ERROR: ...`.
  // The legacy typecheck.jvb stays as the fallback.
  const v2 = sppFrontendBytecode !== null;
  if (!v2 && !typecheckBytecode) throw new Error("Typechecker (typecheck.jmvm) kon niet geladen worden.");
  const checker = v2 ? enginePath.spp_frontend : enginePath.typecheck;

  const startTime = performance.now();

  let compilerOutput = [];
  // De extensie telt: bij een .cfp meldt de legacy checker ook waar gen1 de
  // tekst anders leest dan hij eruitziet (LET OP-regels); bij een .spp niet.
  const inPath = (srcPath || "").endsWith(".spp") ? "/tmp/in.spp" : "/tmp/in.cfp";
  let stdinBuffer = (v2 ? `${inPath}\n\ncheck-only\n\n\n` : `${inPath}\n`).split("");
  let stdinIndex = 0;

  const instance = await createJMVMModule({
    noInitialRun: true,
    locateFile: (p, prefix) => (p.endsWith(".wasm") ? JMVM_WASM : (prefix || "") + p),
    stdin: () => {
      if (stdinIndex < stdinBuffer.length) {
        return stdinBuffer[stdinIndex++].charCodeAt(0);
      }
      return null;
    },
    stdout: (charCode) => {
      compilerOutput.push(String.fromCharCode(charCode));
    },
    stderr: (charCode) => {
      compilerOutput.push(String.fromCharCode(charCode));
    }
  });

  instance.FS.writeFile(checker, v2 ? sppFrontendBytecode : typecheckBytecode);

  const depDirs = ["/lib", "/sapl_compiler", "/parser_combinators", "/benchmarks_saplplus", "/repl"];
  for (const d of depDirs) {
    try {
      if (!instance.FS.analyzePath(d).exists) instance.FS.mkdir(d);
    } catch (_) {}
  }
  instance.FS.writeFile("/lib/stdlib.cfp", stdlibContent);
  for (const [depPath, content] of Object.entries(sppDeps)) {
    instance.FS.writeFile(depPath, content);
  }
  // Zelfde aanvulling als in preprocessSpp: modules achter `import "..."`.
  const extraDeps = await collectSppImports(source);
  for (const [depPath, content] of Object.entries(extraDeps)) {
    mkdirsFor(instance.FS, depPath);
    instance.FS.writeFile(depPath, content);
  }

  instance.FS.writeFile(inPath, source);

  try {
    instance.callMain([checker]);
  } catch (e) {
    // normal VM exit throws in Emscripten
  }

  const durationMs = Math.round(performance.now() - startTime);
  const rawOutput = compilerOutput.join("");

  // Strip the JMVM runner's own startup/shutdown banner ("VM starting
  // for...", "execution started, progsize=N", trailing "res: N"/"stop"/
  // "Elapsed time:"/etc.) -- printed for every .jmvm run regardless of
  // program, never part of the actual report. Same approach as
  // workbench/server.js's extractJmvmReport.
  const startMarker = rawOutput.match(/execution started, progsize=\d+\r?\n?/);
  let report = startMarker ? rawOutput.slice(startMarker.index + startMarker[0].length) : rawOutput;
  const endMarker = report.match(/\n(?:res: |stop\r?\n)/);
  if (endMarker) report = report.slice(0, endMarker.index);
  report = report.replace(/^\n+/, "").replace(/\n+$/, "");

  return {
    success: true,
    report: report,
    stdout: rawOutput,
    durationMs: durationMs
  };
}

/**
 * Modulegewijs compileren (docs/2026-09-13_modules_compileren_en_linken_
 * gebruik.md #"Bouwvolgorde automatiseren"): een JS-poort van
 * sapl_compiler/tools/build_modules.py's orkestratie -- leest een
 * expliciet manifest, sorteert topologisch, en roept per module in de
 * juiste volgorde saplcomp.jmvm (--emit=defs/typedefs, via de al
 * bestaande runCompilerStage hierboven -- een module heeft zelf geen
 * #import-regels, dus resolveImports() overslaan is hier veilig/nodig)
 * en saplcomp_module.jmvm (--emit=retag tegen de afhankelijkheden' defs/
 * typedefs) aan, gevolgd door retaglink.jmvm (linken+snoeien vanaf de
 * entry-functie) en retagcomp.jmvm (naar echte bytecode).
 *
 * BEWUST GEEN staleness/make-achtige overslaan-als-ongewijzigd zoals de
 * CLI-versie (mtime-vergelijking tegen een bestaand .retag.txt) -- er is
 * hier geen persistente "laatst gebouwde versie op schijf" tussen
 * paginaherladingen, en elke module opnieuw bouwen is in WASM goedkoop
 * genoeg voor de kleine, samenhorende module-mapjes waar dit spoor voor
 * bedoeld is (zelfde schaal-aanname als suggest_manifest.py hieronder in
 * de UI-laag). `moduleSources` (path -> broncode) komt van de hoofdthread
 * mee -- de worker heeft geen eigen bestandssysteem met de gebruiker se
 * bestanden, alleen de gedeelde `jmvmModule.FS` voor compiler-artefacten.
 */
function parseManifestText(text) {
  const deps = {};
  const lines = text.split("\n");
  for (const raw of lines) {
    const line = raw.split("#")[0].trim();
    if (!line) continue;
    const idx = line.indexOf(":");
    if (idx === -1) throw new Error(`ongeldige manifestregel (geen ':' gevonden): ${raw}`);
    const mod = line.slice(0, idx).trim();
    const rest = line.slice(idx + 1).trim();
    deps[mod] = rest ? rest.split(/\s+/) : [];
  }
  return deps;
}

function topoOrderModules(deps, entry) {
  const order = [];
  const visiting = new Set();
  const visited = new Set();
  function visit(mod, stack) {
    if (visited.has(mod)) return;
    if (visiting.has(mod)) {
      throw new Error(`circulaire afhankelijkheid: ${stack.concat([mod]).join(" -> ")}`);
    }
    if (!(mod in deps)) {
      throw new Error(`'${mod}' wordt als afhankelijkheid genoemd maar staat niet in het manifest`);
    }
    visiting.add(mod);
    for (const dep of deps[mod]) visit(dep, stack.concat([mod]));
    visiting.delete(mod);
    visited.add(mod);
    order.push(mod);
  }
  visit(entry, []);
  return order;
}

/**
 * Eén module compileren tegen de defs/typedefs van zijn afhankelijkheden
 * (saplcomp_module.jmvm's 5-regelige stdin-protocol: bron, doel, stage,
 * defs-paden (spatie-gescheiden), typedefs-paden). Elke afhankelijkheid'
 * defs/typedefs-TEKST (al elders gegenereerd) wordt hier naar een eigen
 * tijdelijk VFS-pad geschreven, puur om aan het protocol te voldoen --
 * saplcomp_module.jmvm leest ze zelf weer in als gewone bestanden.
 */
async function runSaplcompModuleStage(moduleSource, stage, outPath, defsContents, typedefsContents, extraLine = null) {
  if (!saplcompModuleBytecode) throw new Error("saplcomp_module.jmvm kon niet geladen worden.");

  const defsPaths = defsContents.map((_, i) => `/tmp/deps/d${i}.defs.txt`);
  const typedefsPaths = typedefsContents.map((_, i) => `/tmp/deps/d${i}.typedefs.txt`);
  const stdinText = `/tmp/mod_in.cfp\n${outPath}\n${stage}\n${defsPaths.join(" ")}\n${typedefsPaths.join(" ")}\n` + (extraLine !== null ? extraLine + "\n" : "");
  let stdinBuffer = stdinText.split("");
  let stdinIndex = 0;
  let compilerOutput = [];

  const instance = await createJMVMModule({
    noInitialRun: true,
    locateFile: (p, prefix) => (p.endsWith(".wasm") ? JMVM_WASM : (prefix || "") + p),
    stdin: () => (stdinIndex < stdinBuffer.length ? stdinBuffer[stdinIndex++].charCodeAt(0) : null),
    stdout: (c) => compilerOutput.push(String.fromCharCode(c)),
    stderr: (c) => compilerOutput.push(String.fromCharCode(c))
  });

  instance.FS.writeFile(enginePath.saplcomp_module, saplcompModuleBytecode);
  instance.FS.writeFile("/tmp/mod_in.cfp", moduleSource);
  try { if (!instance.FS.analyzePath("/tmp/deps").exists) instance.FS.mkdir("/tmp/deps"); } catch (_) {}
  defsContents.forEach((c, i) => instance.FS.writeFile(defsPaths[i], c));
  typedefsContents.forEach((c, i) => instance.FS.writeFile(typedefsPaths[i], c));

  const outParts = outPath.split("/");
  outParts.pop();
  const outDir = outParts.join("/") || "/tmp";
  try { if (!instance.FS.analyzePath(outDir).exists) instance.FS.mkdir(outDir); } catch (_) {}

  try {
    instance.callMain([enginePath.saplcomp_module]);
  } catch (e) {
    // normal VM exit throws in Emscripten
  }

  const outExists = instance.FS.analyzePath(outPath).exists;
  const content = outExists ? instance.FS.readFile(outPath, { encoding: "utf8" }) : "";
  return { success: outExists, content, output: compilerOutput.join("") };
}

/**
 * Toolchain v2 (core.jvb) on one input: a module (.cfp) against the
 * defs/typedefs of its dependencies, or linked Retag text. Stdin protocol:
 * input, output, target, flags, defs paths, typedefs paths, CAF paths (the
 * last three space-separated). target "jvb-legacy" writes a .jvb; its text
 * (as the other routes give it) comes from takeJvbOutput.
 */
// `input` may also be a list of Retag texts: core then links them (flag
// `link=<root>`; the paths come from `inPath`, a list of the same length).
async function runCoreStage(input, inPath, target, outPath, defsContents = [], typedefsContents = [], flags = "") {
  const inputs = Array.isArray(input) ? input : [input];
  const inPaths = Array.isArray(input) ? inPath : [inPath];
  const defsPaths = defsContents.map((_, i) => `/tmp/deps/d${i}.defs.txt`);
  const typedefsPaths = typedefsContents.map((_, i) => `/tmp/deps/d${i}.typedefs.txt`);
  const toJvb = target === "jvb-legacy";
  const genPath = toJvb ? outPath.replace(/\.jmvm$/, "") + ".jvb" : outPath;
  const stdinBuffer = `${inPaths.join(" ")}\n${genPath}\n${target}\n${flags}\n${defsPaths.join(" ")}\n${typedefsPaths.join(" ")}\n\n`.split("");
  let stdinIndex = 0;
  const compilerOutput = [];
  const instance = await createJMVMModule({
    noInitialRun: true,
    locateFile: (p, prefix) => (p.endsWith(".wasm") ? JMVM_WASM : (prefix || "") + p),
    stdin: () => (stdinIndex < stdinBuffer.length ? stdinBuffer[stdinIndex++].charCodeAt(0) : null),
    stdout: (c) => compilerOutput.push(String.fromCharCode(c)),
    stderr: (c) => compilerOutput.push(String.fromCharCode(c))
  });
  instance.FS.writeFile(enginePath.core, coreBytecode);
  inputs.forEach((c, i) => {
    mkdirsFor(instance.FS, inPaths[i]);
    instance.FS.writeFile(inPaths[i], c);
  });
  mkdirsFor(instance.FS, "/tmp/deps/x");
  defsContents.forEach((c, i) => instance.FS.writeFile(defsPaths[i], c));
  typedefsContents.forEach((c, i) => instance.FS.writeFile(typedefsPaths[i], c));
  mkdirsFor(instance.FS, genPath);
  try {
    instance.callMain([enginePath.core]);
  } catch (e) {
    // normal VM exit throws in Emscripten
  }
  const outExists = instance.FS.analyzePath(genPath).exists;
  let content = "";
  if (outExists) content = toJvb ? await takeJvbOutput(instance, genPath, outPath) : instance.FS.readFile(genPath, { encoding: "utf8" });
  return { success: outExists, content, output: compilerOutput.join("") };
}

/**
 * Meerdere modules' retag-tekst linken+snoeien vanaf een entry-functie
 * (retaglink.jmvm's 3-regelige stdin-protocol: bestanden spatie-
 * gescheiden, doelbestand, entry-naam).
 */
async function runRetagLinkStage(retagContents, outPath, entryFunc) {
  if (!retaglinkBytecode) throw new Error("retaglink.jmvm kon niet geladen worden.");

  const retagPaths = retagContents.map((_, i) => `/tmp/retag/m${i}.retag.txt`);
  const stdinText = `${retagPaths.join(" ")}\n${outPath}\n${entryFunc || ""}\n`;
  let stdinBuffer = stdinText.split("");
  let stdinIndex = 0;
  let compilerOutput = [];

  const instance = await createJMVMModule({
    noInitialRun: true,
    locateFile: (p, prefix) => (p.endsWith(".wasm") ? JMVM_WASM : (prefix || "") + p),
    stdin: () => (stdinIndex < stdinBuffer.length ? stdinBuffer[stdinIndex++].charCodeAt(0) : null),
    stdout: (c) => compilerOutput.push(String.fromCharCode(c)),
    stderr: (c) => compilerOutput.push(String.fromCharCode(c))
  });

  instance.FS.writeFile(enginePath.retaglink, retaglinkBytecode);
  try { if (!instance.FS.analyzePath("/tmp/retag").exists) instance.FS.mkdir("/tmp/retag"); } catch (_) {}
  retagContents.forEach((c, i) => instance.FS.writeFile(retagPaths[i], c));

  // Elke createJMVMModule()-aanroep krijgt zijn EIGEN, verse, lege VFS --
  // een map die een eerdere instantie (bv. runCompilerStage/
  // runSaplcompModuleStage hierboven, voor dezelfde outPath-boom) al
  // aanmaakte bestaat hier dus niet vanzelf. Zonder deze aanmaak faalde
  // `outPath` binnen een niet-standaard map (alles buiten kaal `/tmp`
  // zelf, bv. `/tmp/mods/...`) stilzwijgend: retaglink.jmvm meldde zelf
  // "success" op stdout, maar schreef feitelijk niets weg omdat de
  // doelmap ontbrak (gevonden tijdens het testen, zie
  // buildModules()'s eigen toelichting).
  const outParts = outPath.split("/");
  outParts.pop();
  const outDir = outParts.join("/") || "/tmp";
  try { if (!instance.FS.analyzePath(outDir).exists) instance.FS.mkdir(outDir); } catch (_) {}

  try {
    instance.callMain([enginePath.retaglink]);
  } catch (e) {
    // normal VM exit throws in Emscripten
  }

  const outExists = instance.FS.analyzePath(outPath).exists;
  const content = outExists ? instance.FS.readFile(outPath, { encoding: "utf8" }) : "";
  return { success: outExists, content, output: compilerOutput.join("") };
}

/**
 * Gelinkte retag-tekst naar echte .jmvm-bytecode (retagcomp.jmvm's
 * 2-regelige stdin-protocol: bronbestand, doelbestand) -- zelfde
 * onderliggende programma als compileRetag() hierboven, maar met een
 * expliciete `outPath` (build_modules.py's derde CLI-argument) i.p.v.
 * een van `srcPath` afgeleide bestandsnaam.
 */
async function runRetagCompStage(retagText, outPath) {
  if (!retagcompBytecode) throw new Error("retagcomp.jmvm kon niet geladen worden.");

  const jvbPath = outPath.replace(/\.jmvm$/, "") + ".jvb";   // retagcomp schrijft .jvb
  const stdinText = `/tmp/linked.retag.txt\n${jvbPath}\n`;
  let stdinBuffer = stdinText.split("");
  let stdinIndex = 0;
  let compilerOutput = [];

  const instance = await createJMVMModule({
    noInitialRun: true,
    locateFile: (p, prefix) => (p.endsWith(".wasm") ? JMVM_WASM : (prefix || "") + p),
    stdin: () => (stdinIndex < stdinBuffer.length ? stdinBuffer[stdinIndex++].charCodeAt(0) : null),
    stdout: (c) => compilerOutput.push(String.fromCharCode(c)),
    stderr: (c) => compilerOutput.push(String.fromCharCode(c))
  });

  instance.FS.writeFile(enginePath.retagcomp, retagcompBytecode);
  instance.FS.writeFile("/tmp/linked.retag.txt", retagText);

  // Zelfde reden als runRetagLinkStage hierboven: een verse VFS per
  // instantie, dus de doelmap van een niet-standaard `outPath` bestaat
  // hier niet vanzelf.
  const outParts = outPath.split("/");
  outParts.pop();
  const outDir = outParts.join("/") || "/tmp";
  try { if (!instance.FS.analyzePath(outDir).exists) instance.FS.mkdir(outDir); } catch (_) {}

  try {
    instance.callMain([enginePath.retagcomp]);
  } catch (e) {
    // normal VM exit throws in Emscripten
  }

  const outExists = instance.FS.analyzePath(jvbPath).exists;
  const content = outExists ? await takeJvbOutput(instance, jvbPath, outPath) : "";
  return { success: outExists, content, output: compilerOutput.join("") };
}

/**
 * Orkestreert de volledige modulegewijze build -- de kern van
 * build_modules.py, hierboven in JS herschreven (zie de toelichting bij
 * parseManifestText/topoOrderModules).
 */
async function buildModules(manifestText, entryModule, entryFunc, moduleSources, outPath) {
  if (!isInitialized) throw new Error("JMVM engine is not initialized.");

  const startTime = performance.now();
  const deps = parseManifestText(manifestText);
  if (!(entryModule in deps)) {
    throw new Error(`entry-module '${entryModule}' staat niet in het manifest`);
  }
  const order = topoOrderModules(deps, entryModule);

  const defsCache = {};
  const typedefsCache = {};
  const retagCache = {};
  let log = "";

  for (let i = 0; i < order.length; i++) {
    const mod = order[i];
    const src = moduleSources[mod];
    if (src === undefined) {
      throw new Error(`geen broncode gevonden voor module '${mod}' -- is dat bestand geopend (of aanwezig) in de bestandsboom?`);
    }
    log += `build_modules: bouw ${mod} ...\n`;

    const depMods = deps[mod];
    const defsContents = depMods.map((d) => defsCache[d]);
    const typedefsContents = depMods.map((d) => typedefsCache[d]);

    // De defs van een module MET afhankelijkheden tegen die afhankelijkheden
    // maken (saplcomp_module, stage defs): los bleef een kale verwijzing naar
    // een externe naam zonder argumenten (bv. een CAF uit een andere module)
    // een onbekende variabele ("findArgStrict: unknown variable"). Zelfde
    // fix als build_modules.py, 5 oktober 2026; test: tools/modules_test.js.
    // With Toolchain v2 (core.jvb) the defs, typedefs and Retag of each
    // module come from core, and core links them below.
    const v2 = coreBytecode !== null;
    const modIn = `/tmp/mods/${i}.in.cfp`;
    const defsRes = v2
      ? await runCoreStage(src, modIn, "defs", `/tmp/mods/${i}.defs.txt`, defsContents, typedefsContents)
      : depMods.length
      ? await runSaplcompModuleStage(src, "defs", `/tmp/mods/${i}.defs.txt`, defsContents, typedefsContents)
      : await runCompilerStage(src, "defs", `/tmp/mods/${i}.defs.txt`);
    if (!defsRes.success) throw new Error(`defs-extractie mislukt voor ${mod}:\n${defsRes.output}`);
    defsCache[mod] = defsRes.content;

    const typedefsRes = v2
      ? await runCoreStage(src, modIn, "typedefs", `/tmp/mods/${i}.typedefs.txt`)
      : await runCompilerStage(src, "typedefs", `/tmp/mods/${i}.typedefs.txt`);
    if (!typedefsRes.success) throw new Error(`typedefs-extractie mislukt voor ${mod}:\n${typedefsRes.output}`);
    typedefsCache[mod] = typedefsRes.content;
    const retagRes = v2
      ? await runCoreStage(src, modIn, "retag", `/tmp/mods/${i}.retag.txt`, defsContents, typedefsContents)
      : await runSaplcompModuleStage(src, "retag", `/tmp/mods/${i}.retag.txt`, defsContents, typedefsContents);
    log += retagRes.output;
    if (!retagRes.success) throw new Error(`retag-compilatie mislukt voor ${mod}:\n${retagRes.output}`);
    retagCache[mod] = retagRes.content;
  }

  log += `build_modules: linken (${order.length} module(s), entry-functie '${entryFunc}') ...\n`;
  const retagContents = order.map((m) => retagCache[m]);
  let compRes;
  if (coreBytecode !== null) {
    // Toolchain v2: core links (merge, prune from the entry function) and
    // compiles in one run.
    compRes = await runCoreStage(retagContents, order.map((_, i) => `/tmp/mods/${i}.retag.txt`), "jvb-legacy", outPath,
      [], [], `link=${entryFunc || "start"}`);
    log += compRes.output;
    if (!compRes.success) throw new Error(`linken mislukt:\n${compRes.output}`);
  } else {
    const linkRes = await runRetagLinkStage(retagContents, "/tmp/mods/_linked.retag.txt", entryFunc);
    log += linkRes.output;
    if (!linkRes.success) throw new Error(`linken mislukt:\n${linkRes.output}`);
    compRes = await runRetagCompStage(linkRes.content, outPath);
    if (!compRes.success) throw new Error(`retagcomp mislukt:\n${compRes.output}`);
  }
  log += `build_modules: klaar -- ${outPath}\n`;

  if (compRes.content) {
    try {
      const parts = outPath.split("/");
      parts.pop();
      const dir = parts.join("/") || "/tmp";
      if (!jmvmModule.FS.analyzePath(dir).exists) jmvmModule.FS.mkdir(dir);
      jmvmModule.FS.writeFile(outPath, compRes.content);
    } catch (_) {}
  }

  const durationMs = Math.round(performance.now() - startTime);
  return {
    success: true,
    files: [{
      stage: "jmvm",
      name: outPath.split("/").pop(),
      path: outPath,
      content: compRes.content,
      size: compRes.content.length
    }],
    durationMs: durationMs,
    stdout: log,
    stderr: ""
  };
}

/**
 * Execute a compiled .jmvm file on JMVM WASM
 */
// `files`: optioneel {pad: inhoud}, in het bestandssysteem van de run gezet
// (de taallab-pagina geeft zo het programma mee, voor readFile).
async function executeJmvm(contentOrPath, isPath = false, customStdin = "", runId = null, files = null) {
  if (!isInitialized) throw new Error("JMVM engine is not initialized.");

  // De VM-wasm leest alleen .jvb (sinds 11 oktober 2026): de tekst eerst
  // omzetten. Na Compile kent jvbForText hem al; anders doet jmvm2jvb het
  // (een bewerkt .jmvm-tabblad), met zijn foutmelding als het niet lukt.
  let program;
  if (isPath) {
    if (!jmvmModule.FS.analyzePath(contentOrPath).exists) throw new Error(`${contentOrPath} bestaat niet`);
    program = await asJvb(jmvmModule.FS.readFile(contentOrPath));
  } else {
    program = typeof contentOrPath === "string" ? await textToJvb(contentOrPath) : await asJvb(contentOrPath);
  }

  isExecuting = true;
  const targetPath = "/tmp/run.jvb";

  let outText = "";
  let fullOutput = [];
  let stdinBuffer = (customStdin || "").split("");
  let stdinIndex = 0;

  const execInstance = await createJMVMModule({
    noInitialRun: true,
    locateFile: (p, prefix) => (p.endsWith(".wasm") ? JMVM_WASM : (prefix || "") + p),
    stdin: () => {
      if (stdinIndex < stdinBuffer.length) {
        return stdinBuffer[stdinIndex++].charCodeAt(0);
      }
      return null;
    },
    stdout: (charCode) => {
      const char = String.fromCharCode(charCode);
      outText += char;
      fullOutput.push(char);
      if (char === "\n") {
        postMessage({ type: "STDOUT", text: outText });
        outText = "";
      }
    },
    stderr: (charCode) => {
      const char = String.fromCharCode(charCode);
      postMessage({ type: "STDERR", text: char });
    }
  });

  // Ensure base dirs exist
  const dirs = ["/workspace", "/lib", "/grafisch", "/benchmarks", "/examples", "/paper_examples", "/tmp"];
  for (const d of dirs) {
    try {
      if (!execInstance.FS.analyzePath(d).exists) execInstance.FS.mkdir(d);
    } catch (_) {}
  }

  execInstance.FS.writeFile(targetPath, program);
  if (files) {
    for (const [p, c] of Object.entries(files)) {
      const vp = "/" + p.replace(/^\//, "");
      mkdirsFor(execInstance.FS, vp);
      execInstance.FS.writeFile(vp, c);
    }
  }

  const startTime = performance.now();
  postMessage({ type: "STDOUT", text: `[VM] Starting execution for ${targetPath}...\n` });

  try {
    execInstance.callMain([targetPath]);
  } catch (e) {
    // Normal exit throws in Emscripten
  }

  if (outText.length > 0) {
    postMessage({ type: "STDOUT", text: outText + "\n" });
  }

  const totalTimeMs = Math.round(performance.now() - startTime);
  const rawOutput = fullOutput.join("");

  // Parse statistics
  const metrics = {
    res: null,
    elapsed_time: (totalTimeMs / 1000).toFixed(2),
    instr_executed: null,
    calls: null,
    creates: null,
    gc_count: null
  };

  const resMatch = rawOutput.match(/res:\s*([^\n\r]+)/);
  if (resMatch) metrics.res = resMatch[1].trim();

  const timeMatch = rawOutput.match(/Elapsed time:\s*([0-9.]+)\s*secs/);
  if (timeMatch) metrics.elapsed_time = parseFloat(timeMatch[1]).toFixed(2);

  const instrMatch = rawOutput.match(/instr executed:\s*([0-9]+)/);
  if (instrMatch) metrics.instr_executed = parseInt(instrMatch[1], 10);

  const callsMatch = rawOutput.match(/calls:\s*([0-9]+)/);
  if (callsMatch) metrics.calls = parseInt(callsMatch[1], 10);

  const createsMatch = rawOutput.match(/creates:\s*([0-9]+)/);
  if (createsMatch) metrics.creates = parseInt(createsMatch[1], 10);

  const gcMatch = rawOutput.match(/nr gc:\s*([0-9]+)/);
  if (gcMatch) metrics.gc_count = parseInt(gcMatch[1], 10);

  isExecuting = false;
  postMessage({
    type: "RUN_COMPLETE",
    id: runId,
    metrics,
    output: rawOutput,
    durationMs: totalTimeMs
  });
}

// De REPL draait sinds 8 oktober 2026 als de REPL in Sapl (rsEval hieronder,
// repl_sapl/). De vorige JavaScript-REPL (replSession, replEvalLine, ...)
// is weggehaald; zie git-geschiedenis vóór die datum.

// == De REPL in Sapl (stap 6 van docs/2026-10-07_repl_in_sapl_plan.md) ======
// Eén Sapl-programma (repl_sapl/build/mini_repl.jmvm: preprocessor,
// compiler en typechecker als modules, plus de sessie) in een EIGEN
// wasm-exemplaar, dat tussen de regels gepauzeerd staat bij readLine
// (jmvm_rs_start/jmvm_rs_feed in vm.cpp). Dat exemplaar wordt voor niets
// anders gebruikt: de gepauzeerde run bezit alle globale toestand van de VM.
// Sterft het (een wasm-trap, bv. 1 / 0), dan speelt de worker alle eerder
// verwerkte regels opnieuw af in een vers exemplaar (rsJournal, rsReplay):
// de sessie komt terug, met `resN` opnieuw berekend; wijkt een uitkomst af
// (bv. door readFile), dan wordt dat gemeld.
let rsInstance = null;
let rsOutput = [];
// Optioneel: krijgt elk uitvoerteken (de notebookmodus meldt zo voortgang).
let rsOnChar = null;
// De regels die de engine verwerkte (zonder de regel die de trap gaf), met
// de eerste uitvoerregel om na het opnieuw afspelen te vergelijken.
let rsJournal = [];
// De bestanden die de interface meegaf (RSAPL_EVAL's `files`, bv. de taal van
// het taallab): ook in een vers exemplaar, zodat het opnieuw afspelen na een
// trap ze nog vindt.
const rsGivenFiles = {};
// De REPL zelf als .jvb (het binaire laadformaat: 2,3 i.p.v. 6 MB, en geen
// tokenizen bij de start); de .jmvm alleen als terugval (rsStart), omgezet
// met de tool-wasm.
const RS_MAIN = "repl_sapl/build/mini_repl";
const RS_FILES = ["repl_sapl/build/prelude/prelude.cfp",
  "repl_sapl/build/prelude/prelude.pp.cfp", "repl_sapl/build/prelude/prelude.defs.txt"];

function rsText() {
  return new TextDecoder().decode(Uint8Array.from(rsOutput));
}

async function rsStart() {
  const inst = await createJMVMModule({
    noInitialRun: true,
    locateFile: (p, prefix) => (p.endsWith(".wasm") ? JMVM_WASM : (prefix || "") + p),
    stdin: () => null,
    stdout: (c) => { rsOutput.push(c & 255); if (rsOnChar) rsOnChar(c & 255); },
    stderr: () => {}
  });
  let rsMain = null;
  for (const ext of [".jvb", ".jmvm"]) {
    const res = await fetch("../" + RS_MAIN + ext + "?v=" + Date.now());
    if (!res.ok) continue;
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (ext === ".jvb" && !isJvb(bytes)) continue;
    rsMain = RS_MAIN + ".jvb";   // de VM-wasm leest alleen .jvb: een .jmvm eerst omzetten
    mkdirsFor(inst.FS, "/" + rsMain);
    inst.FS.writeFile("/" + rsMain, await asJvb(bytes));
    break;
  }
  if (!rsMain) throw new Error("REPL in Sapl: " + RS_MAIN + ".jvb/.jmvm niet gevonden");
  for (const rel of RS_FILES) {
    const res = await fetch("../" + rel + "?v=" + Date.now());
    if (!res.ok) throw new Error("REPL in Sapl: " + rel + " niet gevonden");
    mkdirsFor(inst.FS, "/" + rel);
    inst.FS.writeFile("/" + rel, new Uint8Array(await res.arrayBuffer()));
  }
  // De vooraf gebouwde modules en uitvoerlaag (repl_sapl/build/modules/,
  // zie :prebuild): de index, en per regel de vier bestanden van het stuk.
  const pbRes = await fetch("../repl_sapl/build/modules/index.txt?v=" + Date.now());
  if (pbRes.ok) {
    const index = await pbRes.text();
    mkdirsFor(inst.FS, "/repl_sapl/build/modules/index.txt");
    inst.FS.writeFile("/repl_sapl/build/modules/index.txt", index);
    // `@prelude` (sinds 11 oktober 2026) heeft alleen de typeschema's.
    const rows = index.split("\n").map((l) => l.trim().split(/\s+/)).filter((w) => w[3]);
    await Promise.all(rows.flatMap(([key, , , b]) => (key === "@prelude" ? [".schemes.txt"] : [".jvb", ".defs.txt", ".pp.cfp", ".adts.cfp", ".schemes.txt", ".names.txt"]).map(async (ext) => {
      const r = await fetch("../" + b + ext);
      if (r.ok) inst.FS.writeFile("/" + b + ext, new Uint8Array(await r.arrayBuffer()));
    })));
  }
  mkdirsFor(inst.FS, "/lib/stdlib.cfp");
  inst.FS.writeFile("/lib/stdlib.cfp", stdlibContent);
  for (const [p, c] of Object.entries(sppDeps)) { mkdirsFor(inst.FS, p); inst.FS.writeFile(p, c); }
  for (const [p, c] of Object.entries(rsGivenFiles)) { mkdirsFor(inst.FS, p); inst.FS.writeFile(p, c); }
  mkdirsFor(inst.FS, "/repl_sapl/gen/x");
  inst.FS.chdir("/");
  rsOutput = [];
  const st = inst.ccall("jmvm_rs_start", "number", ["string"], [rsMain]);
  if (st !== 1) throw new Error("REPL in Sapl startte niet: " + rsText());
  rsInstance = inst;
}

// Bestanden die een regel nodig heeft vóór hij naar de VM gaat: bij
// `:import "pad" as X` de module en (transitief) haar imports, bij `:load
// pad` het bestand en zijn imports. De VM kan in een worker niet zelf
// ophalen.
async function rsPrepare(line) {
  let src = "";
  const mi = line.match(/^:import\s+(.*)$/);
  if (mi) src = "import " + mi[1].trim();
  const ml = line.match(/^:load\s+(\S+)/);
  if (ml) { const content = await rsFetchFile(ml[1]); if (content !== null) src = content; }
  // `:lang "pad" naam ...` (een eigen taal, taalproto/): de taal en
  // repl_taal.spp met hun #imports; `:prog pad`: een programma in die taal.
  const mg = line.match(/^:lang\s+"([^"]+)"/);
  if (mg) {
    const lp = "/" + mg[1].replace(/^\//, "");
    const lang = rsInstance.FS.analyzePath(lp).exists ? rsInstance.FS.readFile(lp, { encoding: "utf8" }) : (await rsFetchFile(mg[1])) || "";
    src = `#import "taalproto/repl_taal.spp"\n` + lang;
  }
  const mp = line.match(/^:prog\s+(\S+)/);
  if (mp) await rsFetchFile(mp[1]);
  // `:nb pad` (de notebookmodus): het bestand staat al in het
  // bestandssysteem van de engine (RSAPL_EVAL's `files`); daarbij de
  // uitvoerlaag met haar imports, de imports van de cellen en de
  // databestanden die de cellen noemen.
  const mn = line.match(/^:nb\s+(\S+)/);
  if (mn) {
    const vp = "/" + mn[1].replace(/^\//, "");
    const nb = rsInstance.FS.analyzePath(vp).exists ? rsInstance.FS.readFile(vp, { encoding: "utf8" }) : "";
    if (!rsInstance.FS.analyzePath("/lib/notebook_glue.cfp").exists) {
      const res = await fetch("../lib/notebook_glue.cfp");
      if (!res.ok) throw new Error("lib/notebook_glue.cfp niet gevonden");
      mkdirsFor(rsInstance.FS, "/lib/notebook_glue.cfp");
      rsInstance.FS.writeFile("/lib/notebook_glue.cfp", await res.text());
    }
    src = 'import "lib/display.spp" as D\nimport "grafisch/graphics.cfp" as G\n' + nb;
    const data = await collectDataFiles(nb);
    for (const [p, c] of Object.entries(data)) { mkdirsFor(rsInstance.FS, p); rsInstance.FS.writeFile(p, c); }
  }
  // Databestanden die de regel noemt (`C.read "notebooks/data/fruit.csv"`),
  // zoals het notebook (collectDataFiles); anders leest readFile niets.
  const data = await collectDataFiles(line);
  for (const [p, c] of Object.entries(data)) { mkdirsFor(rsInstance.FS, p); rsInstance.FS.writeFile(p, c); }
  if (!src) return;
  const found = await collectSppImports(src);
  for (const [p, c] of Object.entries(found)) { mkdirsFor(rsInstance.FS, p); rsInstance.FS.writeFile(p, c); }
}

// Een bestand in het bestandssysteem van de engine zetten (uit de werkmap van
// de worker, of van de server); geeft de inhoud, of null.
async function rsFetchFile(p) {
  const rel = p.startsWith("/") ? p.slice(1) : p;
  let content = null;
  for (const cand of ["/" + rel, "/workspace/" + rel]) {
    if (jmvmModule && jmvmModule.FS.analyzePath(cand).exists) { content = jmvmModule.FS.readFile(cand, { encoding: "utf8" }); break; }
  }
  if (content === null) {
    try { const res = await fetch("../" + rel); if (res.ok) content = await res.text(); } catch (_) {}
  }
  if (content !== null) { mkdirsFor(rsInstance.FS, "/" + rel); rsInstance.FS.writeFile("/" + rel, content); }
  return content;
}

function rsFirstLine(text) {
  const t = text.endsWith("repl> ") ? text.slice(0, -6) : text;
  return t.split("\n")[0];
}

// Eén invoerregel: de uitvoer van de REPL tot de volgende prompt.
async function rsEval(line) {
  if (!rsInstance) await rsStart();
  await rsPrepare(line);
  rsOutput = [];
  let st;
  try {
    st = rsInstance.ccall("jmvm_rs_feed", "number", ["string"], [line]);
  } catch (e) {
    rsInstance = null;
    const replay = await rsReplay();
    return { output: "", restarted: true, replay };
  }
  const text = rsText();
  if (st !== 1) { rsInstance = null; rsJournal = []; }   // het programma stopte (quit)
  else rsJournal.push({ line, first: rsFirstLine(text) });
  return { output: text.endsWith("repl> ") ? text.slice(0, -6) : text, restarted: false };
}

// Na een trap: een vers exemplaar en alle verwerkte regels opnieuw.
async function rsReplay() {
  const lines = rsJournal;
  const differ = [];
  try {
    await rsStart();
    for (const j of lines) {
      await rsPrepare(j.line);
      rsOutput = [];
      rsInstance.ccall("jmvm_rs_feed", "number", ["string"], [j.line]);
      if (rsFirstLine(rsText()) !== j.first) differ.push(j.line);
    }
  } catch (e) {
    rsInstance = null;
    rsJournal = [];
    return { ok: false, n: lines.length, differ };
  }
  return { ok: true, n: lines.length, differ };
}

// De notebookmodus (`:nb`, docs/2026-10-08_notebook_in_sapl_plan.md stap 3):
// één run van het notebook in de REPL in Sapl. Geen logboek zoals bij de
// REPL: na een wasm-trap (bv. 1 / 0) komt de uitvoer tot dan toe terug, en
// begint de volgende run in een vers exemplaar (het notebook zelf is het
// logboek; alles wordt dan opnieuw gecompileerd). onProgress krijgt de
// uitvoer telkens als een regel @@begin/@@end af is (NOTEBOOK_PROGRESS).
const NB_INPUT = "repl_sapl/gen/notebook_in.txt";

// Notebookruns achter elkaar (10 oktober 2026): NB_WARM (bij het laden van de
// pagina) en NB_RUN gebruiken dezelfde REPL, en een run mag nooit midden in
// het opwarmen beginnen.
let nbChain = Promise.resolve();
function nbQueued(fn) {
  const p = nbChain.then(fn, fn);
  nbChain = p.catch(() => {});
  return p;
}

// Bewaarde waarden van het notebook (fase F, docs/2026-10-23_waarden_bewaren_
// plan.md): pad -> bytes. Hier en niet alleen in het bestandssysteem van het
// exemplaar: na een trap begint een vers exemplaar met een leeg
// bestandssysteem. De pagina stuurt ze één keer per worker (NB_RUN.values,
// uit IndexedDB); de worker zet ze vóór elke run in het bestandssysteem, met
// een regel `@@restore <naam> <hash> <pad>` per bestand in de map van
// `@@values` (de REPL zet een waarde alleen terug als de hash klopt).
const nbValueStore = new Map();

function nbValuesDir(input) {
  const m = input.match(/^@@values (\S+)$/m);
  return m ? m[1] : null;
}

function nbWithRestores(input) {
  const dir = nbValuesDir(input);
  if (!dir) return input;
  mkdirsFor(rsInstance.FS, dir + "/x");
  const lines = [];
  for (const [p, bytes] of nbValueStore) {
    const m = p.startsWith(dir + "/") && p.slice(dir.length + 1).match(/^([^./]+)\.([^/]+)\.val$/);
    if (!m) continue;
    rsInstance.FS.writeFile(p, bytes);
    lines.push(`@@restore ${m[1]} ${m[2]} ${p}`);
  }
  return lines.length ? input + (input.endsWith("\n") ? "" : "\n") + lines.join("\n") + "\n" : input;
}

// Na een run: de nieuw bewaarde waarden (`@@saved <naam> <hash> <pad>`) in de
// opslag, en per naam de oudere versies weg (ook uit het bestandssysteem).
function nbCollectSaved(output) {
  const saved = [];
  for (const m of output.matchAll(/^@@saved (\S+) (\S+) (\S+)$/gm)) {
    const [, name, hash, p] = m;
    let bytes;
    try { bytes = rsInstance.FS.readFile(p); } catch (_) { continue; }
    const dir = p.slice(0, p.lastIndexOf("/"));
    const removed = [];
    for (const q of [...nbValueStore.keys()]) {
      if (q !== p && q.startsWith(`${dir}/${name}.`) && q.endsWith(".val")) {
        nbValueStore.delete(q);
        removed.push(q);
        try { rsInstance.FS.unlink(q); } catch (_) {}
      }
    }
    nbValueStore.set(p, bytes);
    saved.push({ name, hash, path: p, bytes, removed });
  }
  return saved;
}

async function nbRun(input, onProgress) {
  // Een verse sessie (de eerste run, of na een trap): de sleutels van de
  // interactieve cellen beginnen dan opnieuw, dus de pagina stopt de oude.
  const restarted = !rsInstance;
  if (!rsInstance) await rsStart();
  input = nbWithRestores(input);
  mkdirsFor(rsInstance.FS, "/" + NB_INPUT);
  rsInstance.FS.writeFile("/" + NB_INPUT, input);
  const line = ":nb " + NB_INPUT;
  await rsPrepare(line);
  rsOutput = [];
  let lineBuf = [];
  let sent = 0;
  // rekentijd per expressiecel (ms, op nummer n van @@begin/@@end): de REPL
  // schrijft die regels synchroon tijdens jmvm_rs_feed, dus de tijd ertussen
  // is wat de cel kostte (voor de keuze JMVM of Wasm per cel)
  const cellMs = {};
  let tBegin = 0;
  rsOnChar = (c) => {
    if (c !== 10) { lineBuf.push(c); return; }
    const l = new TextDecoder().decode(Uint8Array.from(lineBuf));
    lineBuf = [];
    const mb = l.match(/^@@(begin|end) (\d+)/);
    if (mb) {
      if (mb[1] === "begin") tBegin = performance.now();
      else cellMs[mb[2]] = Math.round((performance.now() - tBegin) * 10) / 10;
    }
    if (onProgress && /^@@(begin|end) /.test(l)) {
      const text = rsText();
      onProgress(text.slice(sent));
      sent = text.length;
    }
  };
  try {
    rsInstance.ccall("jmvm_rs_feed", "number", ["string"], [line]);
  } catch (e) {
    rsInstance = null;
    rsJournal = [];
    return { trapped: true, restarted, output: rsText(), cellMs };
  } finally {
    rsOnChar = null;
  }
  const text = rsText();
  return { trapped: false, restarted, output: text.endsWith("repl> ") ? text.slice(0, -6) : text, saved: nbCollectSaved(text), cellMs };
}

// Een gebeurtenis voor een interactieve cel (fase E van het notebookplan,
// 23 oktober 2026): `:nbmsg <sleutel> <gebeurtenis>` in dezelfde REPL als de
// runs (via nbQueued, nooit midden in een run). Rechtstreeks gevoerd, niet via
// rsEval: een gebeurtenis hoort niet in rsJournal, anders zou een herstart na
// een wasm-trap elke tik opnieuw afspelen. Na een trap is de sessie weg: de
// pagina stopt dan haar interactieve cellen. Met waarden bewaren komt het
// laatst bewaarde model (fase F) bij de volgende run terug.
async function nbMsg(tok, ev) {
  if (!rsInstance) return { trapped: true, output: "" };
  const line = ":nbmsg " + tok + " " + ev;
  rsOutput = [];
  try {
    rsInstance.ccall("jmvm_rs_feed", "number", ["string"], [line]);
  } catch (e) {
    rsInstance = null;
    rsJournal = [];
    return { trapped: true, output: rsText() };
  }
  const text = rsText();
  // Het model van de cel (fase F): na een stap die het veranderde, een regel
  // `@@saved`, net als na een run.
  return { trapped: false, output: text.endsWith("repl> ") ? text.slice(0, -6) : text, saved: nbCollectSaved(text) };
}

function rsTrapMessage(replay) {
  if (!replay || !replay.ok) return "de REPL-engine stopte (bv. 1 / 0), en opnieuw opbouwen lukte niet: de sessie is weg";
  let m = "de REPL-engine stopte (bv. 1 / 0); de sessie is opnieuw opgebouwd";
  if (replay.n > 0) m += ` (${replay.n} eerdere regel${replay.n === 1 ? "" : "s"} opnieuw uitgevoerd, resN opnieuw berekend)`;
  if (replay.differ.length) m += `; andere uitkomst dan eerst bij: ${replay.differ.join(" | ")}`;
  return m;
}

/** Draait een gecompileerd .jmvm-programma en geeft de VOLLEDIGE stdout
 * in één keer terug (geen live per-regel postMessage zoals executeJmvm,
 * die is voor de "Run"-knop se terminal-streaming) -- nodig om printVal's
 * eigen uitvoer achteraf uit de vaste vm.cpp-banner (`VM starting for
 * .../execution started.../res: <code>/stop/...`) te kunnen isoleren. */
// onProgress (optioneel): krijgt de nieuwe uitvoer telkens als er een regel
// `@@begin N`/`@@end N` af is. Gebruikt voor de lc-cellen van het notebook
// (LC_RUN).
async function runJmvmCapture(jmvmContent, extraFiles = {}, stdinText = "", onProgress = null) {
  const program = typeof jmvmContent === "string" ? await textToJvb(jmvmContent) : await asJvb(jmvmContent);
  let output = [];
  let lineStart = 0;
  let flushed = 0;
  const stdinBytes = new TextEncoder().encode(stdinText);
  let stdinPos = 0;
  const instance = await createJMVMModule({
    noInitialRun: true,
    locateFile: (p, prefix) => (p.endsWith(".wasm") ? JMVM_WASM : (prefix || "") + p),
    stdin: () => (stdinPos < stdinBytes.length ? stdinBytes[stdinPos++] : null),
    stdout: (c) => {
      output.push(String.fromCharCode(c));
      if (c === 10 && onProgress) {
        const line = output.slice(lineStart, lineStart + 7).join("");
        lineStart = output.length;
        if (line.startsWith("@@begin") || line.startsWith("@@end")) {
          onProgress(output.slice(flushed).join(""));
          flushed = output.length;
        }
      }
    },
    stderr: (c) => output.push(String.fromCharCode(c))
  });
  instance.FS.writeFile("/tmp/repl_turn.jvb", program);
  for (const [path, content] of Object.entries(extraFiles)) {
    mkdirsFor(instance.FS, path);
    instance.FS.writeFile(path, content);
  }
  try {
    instance.callMain(["/tmp/repl_turn.jvb"]);
  } catch (e) {
    // normal VM exit throws in Emscripten
  }
  return output.join("");
}





// Wat het beeld bij de laatste REPL-regel deed (voor tests).
// Draaide de laatste regel op het beeld (dan is `resN` een momentopname daar).

// De resN die als momentopname in het repl-exemplaar staan, en die verliepen
// doordat het exemplaar zelf stierf (een wasm-trap, 7 oktober 2026: na `5`,
// `1 / 0` gaf `res0 + 1` stil een opnieuw berekende waarde). Het nieuwe
// exemplaar weet daar niets van, dus houdt de worker het bij.





// == Haskell-cellen in de browser (6 november 2026) =========================
// Haskell lite (micro_haskell/hlite/, docs/2026-11-04_haskell_lite_frontend_
// plan.md): the front end in Sapl+ (hlite/hs2spp.jvb). Until 30 November 2026
// the worker translated and ran all Haskell cells as one program here
// (HS_RUN); now it only translates them per cell (hsCells below) and the
// notebook runs them in its :nb session. There is no MicroHs here to fall
// back on: what Haskell lite does not know gives a message.
let hliteFiles = null;
async function hliteLoad() {
  if (hliteFiles) return hliteFiles;
  const get = async (name, binary) => {
    const res = await fetch("../hlite/" + name + "?v=" + Date.now());
    if (!res.ok) throw new Error("hlite/" + name + " niet gevonden");
    return binary ? new Uint8Array(await res.arrayBuffer()) : await res.text();
  };
  hliteFiles = { hs2spp: await get("hs2spp.jvb", true), typen: await get("hprelude_typen.hs", false), inter: await get("hnb_display.spp", false) };
  // the parsed Prelude (hs2spp's cache; without it hs2spp parses the Prelude)
  try { hliteFiles.pack = await get("hprelude_typen.pack", true); } catch (_) { hliteFiles.pack = null; }
  return hliteFiles;
}

// The library modules (hlite/lib/, micro_haskell/hlite/lib in the repo:
// Data.Array, Numeric, System.Time, System.Random, ...), fetched once when a
// Haskell cell imports something: { "/micro_haskell/hlite/lib/X/Y.hs": text }.
// hs2spp reads only the ones the cells import (usermodules.spp); the list
// comes from manifest.json (sync_from_repo.js copies the whole tree).
let hliteLibPromise = null;
function hliteLib() {
  if (!hliteLibPromise) {
    hliteLibPromise = (async () => {
      const res = await fetch("../manifest.json?v=" + Date.now());
      if (!res.ok) throw new Error("manifest.json niet gevonden");
      const paths = [];
      const walk = (items) => { for (const it of items || []) { if (it.type === "directory") walk(it.children); else if (/^hlite\/lib\/.*\.hs$/.test(it.path)) paths.push(it.path); } };
      walk((await res.json()).tree);
      const files = {};
      await Promise.all(paths.map(async (p) => {
        const r = await fetch("../" + p + "?v=" + Date.now());
        if (r.ok) files["/micro_haskell/" + p] = await r.text();
      }));
      return files;
    })().catch((err) => { hliteLibPromise = null; throw err; });
  }
  return hliteLibPromise;
}

// De uitvoer van een VM-run: { ok, body } -- ok als het programma tot
// "res: N" kwam (body: wat ervoor stond), anders body = de melding (tot "stop").
function hliteVmOutput(raw) {
  const text = new TextDecoder().decode(Uint8Array.from(raw, (ch) => ch.charCodeAt(0) & 255));
  const m = text.match(/execution started, progsize=\d+\r?\n?/);
  const body = m ? text.slice(m.index + m[0].length) : text;
  const res = body.lastIndexOf("res: ");
  if (res >= 0 && /^res: -?\d+/.test(body.slice(res))) return { ok: true, body: body.slice(0, res) };
  const stop = body.search(/stop\r?\n|Elapsed time/);
  return { ok: false, body: (stop >= 0 ? body.slice(0, stop) : body).replace(/stop$/, "").trim() };
}

// Haskell cells through the :nb session (30 November 2026, step 4 of
// docs/2026-11-10_haskell_notebook_via_nb_plan.md): only the translation.
// The module of all Haskell cells (NB.hsCellProgram, with `-- @@cel K kind`
// lines) goes through the cell mode of hs2spp; the page puts the result per
// cell into the :nb input of the notebook (NB.parseHsCells,
// NB.generateNbInput). Answer: { output } or { compileError } (with
// `Nb.hs:<line>:1:` when the message names a line, as the old HS_RUN did).
async function hsCells(source) {
  const f = await hliteLoad();
  const t0 = performance.now();
  // hnb_display.spp: what hs2spp adds for interactive cells
  const files = { "/Nb.hs": source, "/micro_haskell/hlite/hprelude_typen.hs": f.typen, "/micro_haskell/hlite/hnb_display.spp": f.inter };
  if (f.pack) files["/micro_haskell/hlite/hprelude_typen.pack"] = f.pack;
  if (/^import\s/m.test(source)) Object.assign(files, await hliteLib());
  const v = hliteVmOutput(await runJmvmCapture(f.hs2spp, files, "/Nb.hs\n"));
  if (!v.ok) {
    // `regel 5 in micro_haskell/hlite/lib/...` is a line of a library module
    const r = v.body.match(/regel (\d+)(?!\d| in )/);
    const pos = /^(typefout|verwacht|onbekende)/.test(v.body) && r && Number(r[1]) < 1000000 ? `Nb.hs:${r[1]}:1: ` : "";
    return { success: true, compileError: pos + v.body };
  }
  return { success: true, output: v.body, ms: Math.round(performance.now() - t0) };
}

// == retag2wasm: Sapl naar WebAssembly in de browser (24 november 2026) =====
// docs/2026-11-24_retag2wasm_in_websapl_plan.md, voor de pagina sapl2wasm.html.
// Since 5 December 2026 on Toolchain v2: core.jvb to Retag, then the v2
// generator codegen.jvb (mode mk, mt or mt-tr) in a fresh VM instance: retag
// -> .wasm + .json (the same .json as sapl2c, the .wasm a few bytes smaller).
// Without core.jvb/codegen.jvb: gen1 (saplcomp.jvb) and sapl2c.jvb (with
// sapl2wasm.cfp), as before. Then
// WebAssembly.compile en draaien tegen de runtime (r2w/rt.js + rt.wasm, rt.h
// van sapl2c via emcc) met r2w/r2w_laad.js. De generator kent geen try/catch
// en geen float-literals (hij stopt met een melding); een programma dat te
// diep gaat voor de stack van de browser geeft een RangeError (V8, JSC) of
// InternalError (SpiderMonkey).
let sapl2cBytecode = null, codegenBytecode = null, r2wRuntime = null, r2wLoadPromise = null;

// == Vaste URL's voor de bestanden van retag2wasm ==
// De drie stempels (r2w/BRON.txt, nb_base.BRON.txt, tools.BRON.txt) noemen de
// sha256 van elk gebouwd bestand. Die hash (en niet Date.now()) gaat als ?v=
// mee, zodat de browser de ~20 MB wasm uit zijn HTTP-cache haalt zolang het
// bestand niet veranderd is (en Chrome dan ook zijn gecompileerde code van
// compileStreaming hergebruikt). Alleen de kleine stempels zelf halen we
// altijd vers op. Een bestand zonder hash in een stempel: Date.now().
let r2wVersiesPromise = null;
function r2wVersies() {
  if (!r2wVersiesPromise) {
    r2wVersiesPromise = (async () => {
      const v = new Map();
      await Promise.all(["BRON.txt", "nb_base.BRON.txt", "tools.BRON.txt", "libs.BRON.txt"].map(async (f) => {
        try {
          const r = await fetch(`./r2w/${f}?v=${Date.now()}`);
          if (!r.ok) return;
          for (const l of (await r.text()).split("\n")) {
            const m = l.match(/^sha256: ([0-9a-f]{64}) websapl\/engine\/r2w\/(\S+)$/);
            if (m) v.set(m[2], m[1].slice(0, 16));
          }
        } catch (_) {}
      }));
      return v;
    })();
  }
  return r2wVersiesPromise;
}
async function r2wUrl(file) {
  const v = (await r2wVersies()).get(file);
  return `./r2w/${file}?v=${v || Date.now()}`;
}
// fetch + compileren; in de browser via compileStreaming (sneller, en Chrome
// bewaart dan de machinecode bij het gecachete antwoord), anders via de bytes
async function r2wCompileUrl(file) {
  const res = await fetch(await r2wUrl(file));
  if (!res.ok) throw new Error(`engine/r2w/${file} niet gevonden`);
  if (typeof WebAssembly.compileStreaming === "function" && typeof Response !== "undefined" && res instanceof Response) {
    const reserve = res.clone();
    try { return await WebAssembly.compileStreaming(res); }
    catch (_) { return WebAssembly.compile(await reserve.arrayBuffer()); }  // bv. geen application/wasm
  }
  return WebAssembly.compile(await res.arrayBuffer());
}
async function r2wFetchTxt(file) {
  const res = await fetch(await r2wUrl(file));
  if (!res.ok) throw new Error(`engine/r2w/${file} niet gevonden`);
  return res.text();
}

// alleen de runtime (rt.js, r2w_laad.js, rt.wasm): genoeg voor de notebooks
let r2wRuntimePromise = null;
function r2wLoadRuntime() {
  if (r2wRuntime) return Promise.resolve(r2wRuntime);
  if (!r2wRuntimePromise) {
    r2wRuntimePromise = (async () => {
      importScripts(await r2wUrl("rt.js"));
      importScripts(await r2wUrl("r2w_laad.js"));
      r2wRuntime = { create: maak_rt, module: await r2wCompileUrl("rt.wasm") };
      return r2wRuntime;
    })().catch((err) => { r2wRuntimePromise = null; throw err; });
  }
  return r2wRuntimePromise;
}

// runtime + the generator (for the whole-program route of sapl2wasm.html):
// codegen.jvb of Toolchain v2 when core.jvb is there, else sapl2c.jvb
function r2wLoad() {
  if (r2wRuntime && (codegenBytecode || sapl2cBytecode)) return Promise.resolve(r2wRuntime);
  if (r2wLoadPromise) return r2wLoadPromise;
  r2wLoadPromise = (async () => {
    try {
      if (coreBytecode !== null) codegenBytecode = await fetchEngine("codegen");
      if (!codegenBytecode) sapl2cBytecode = await fetchEngine("sapl2c");
      if (!codegenBytecode && !sapl2cBytecode) throw new Error("engine/codegen.jvb and engine/sapl2c.jvb not found");
      return await r2wLoadRuntime();
    } catch (err) {
      r2wLoadPromise = null;
      throw err;
    }
  })();
  return r2wLoadPromise;
}

// Antwoord: { success, stage (waar het misging: imports, gen1, generator,
// compile, run), message, output, res, ms: {gen1, generator, compile, run},
// wasmSize, wasm (de bytes, voor de downloadknop), stackOverflow, foutSoort }.
// compileOnly: stoppen na de generator, met wasm en meta (de .json) in het
// antwoord: sapl2wasm.html draait de module in de pagina zelf, want de stack
// van een worker is in Chrome en Safari kleiner (in een worker liep in Chromium
// maar 5 van de 13 benchmarks door, 24 november 2026).
// cps: de voortzettingsvorm (eigen stack in het geheugen van de module, doel *.k.wasm):
// loopt niet vast op de stack van de browser, maar is trager (in Safari veel); kan dus
// gewoon in de worker draaien. Een te diep programma geeft ownStackFull (EigenStackVol).
// tramp: dezelfde eigen stack, maar met een trampoline in plaats van staartsprongen (doel
// *.t.wasm): in Safari (JavaScriptCore) ~2× sneller, in Chrome en Firefox 3-7× trager
// (experiments/sapl2c/wasm/r2w/trampoline/README.md).
async function compileWasm(source, srcPath, stdinText, strictness, compileOnly = false, cps = false, runs = 1, tramp = false) {
  if (!isInitialized) throw new Error("JMVM engine is not initialized.");
  const rt = await r2wLoad();
  const ms = {};
  let flattened;
  try { flattened = await resolveImports(source, srcPath); }
  catch (err) { return { success: false, stage: "imports", message: err.message, ms }; }
  // 1. source -> retag: core.jvb (Toolchain v2), else gen1. ms.gen1 is the
  // time of this step (the name from before v2; the page shows "→ Retag").
  const v2 = codegenBytecode !== null;
  let t = performance.now();
  const retag = v2
    ? await runCoreStage(flattened, "/tmp/r2w_prog.cfp", "retag", "/tmp/r2w_prog.retag.txt", [], [], strictness ? "" : "no-strict")
    : await runCompilerStage(flattened, strictness ? "retag" : "retag_nostrict", "/tmp/r2w_prog.cfp_retag");
  ms.gen1 = Math.round(performance.now() - t);
  if (!retag.success) return { success: false, stage: "gen1", message: retag.output, ms };
  // 2. the generator: retag -> .wasm + .json. codegen's modes: mk direct, mt
  // own stack with tail calls (.k), mt-tr own stack with a trampoline (.t);
  // stdin: input, output, meta, mode, ext (none). sapl2c: input, output, meta.
  t = performance.now();
  const uit = [];
  const doel = tramp ? "/uit.t.wasm" : cps ? "/uit.k.wasm" : "/uit.wasm";
  const invoer = v2
    ? "/in.retag.txt\n" + doel + "\n/uit.json\n" + (tramp ? "mt-tr" : cps ? "mt" : "mk") + "\n\n"
    : "/in.retag.txt\n" + doel + "\n/uit.json\n";
  let ip = 0;
  const vm = await createJMVMModule({
    noInitialRun: true,
    locateFile: (p, prefix) => (p.endsWith(".wasm") ? JMVM_WASM : (prefix || "") + p),
    stdin: () => (ip < invoer.length ? invoer.charCodeAt(ip++) : null),
    stdout: (c) => uit.push(String.fromCharCode(c)),
    stderr: (c) => uit.push(String.fromCharCode(c))
  });
  vm.FS.writeFile("/prog.jvb", v2 ? codegenBytecode : sapl2cBytecode);
  vm.FS.writeFile("/in.retag.txt", retag.content);
  try { vm.callMain(["/prog.jvb"]); } catch (_) {}
  let wasm = null, meta = null;
  try { wasm = vm.FS.readFile(doel); meta = JSON.parse(vm.FS.readFile("/uit.json", { encoding: "utf8" })); } catch (_) {}
  ms.generator = Math.round(performance.now() - t);
  if (!wasm || !meta) {
    // de banner van de VM weg; wat overblijft is de melding van de generator
    const tekst = uit.join("").replace(/^[\s\S]*?execution started[^\n]*\n/, "").replace(/\n?(res:|stop)[\s\S]*$/, "").trim();
    return { success: false, stage: "generator", message: tekst || "the generator wrote no wasm", ms };
  }
  if (compileOnly) return { success: true, stage: null, ms, wasmSize: wasm.length, wasm, meta };
  // 3. compileren door de engine (V8 compileert lui: de echte kosten zitten in de run)
  t = performance.now();
  let mod;
  try { mod = await WebAssembly.compile(wasm); }
  catch (err) { return { success: false, stage: "compile", message: String(err && err.message || err), ms, wasmSize: wasm.length }; }
  ms.compile = Math.round(performance.now() - t);
  // 4. draaien
  // runs: zo vaak draaien (elk een vers exemplaar) en de snelste tijd nemen; stopt bij een fout
  let x = null;
  for (let i = 0; i < Math.max(1, runs); i++) {
    const y = await draaiR2w(rt, mod, meta, { stdin: stdinText || "", bestanden: {}, uitPad: null });
    if (y.fout) { x = y; ms.run = Math.round(y.ms); break; }
    if (!x || y.ms < ms.run) ms.run = Math.round(y.ms);
    if (!x) x = y;
  }
  // de runtime sluit af met "tijd .. ms, gc .., heap .." (stderr); die regel hoort niet bij het programma
  const output = x.uit.join("\n") + (x.uit.length ? "\n" : "");
  x.fouten = x.fouten.filter((l) => !/^tijd [0-9.]+ ms, gc /.test(l));
  const resMatch = output.match(/res:\s*([^\n\r]+)/);
  const stackOverflow = draaiR2w.isStackOverflow(x);
  const ownStackFull = draaiR2w.isOwnStackFull(x);
  return {
    success: !x.fout, stage: x.fout ? "run" : null,
    message: x.fout ? (stackOverflow ? "too deep for the browser stack" : ownStackFull ? "the program's own stack is full" : x.fout) : null,
    output, stderr: x.fouten.join("\n"), res: resMatch ? resMatch[1].trim() : null,
    ms, wasmSize: wasm.length, wasm, stackOverflow, ownStackFull, foutSoort: x.foutSoort
  };
}

// == Incrementeel Wasm-notebook (`?engine=r2w`) ================================
// Draait naast `nbRun`/`nbMsg` (JMVM-REPL) zonder daar iets aan te wijzigen.
// De basismodule `nb_base` (stdlib, stddyn, D, G, notebook_glue) wordt één keer
// geladen; de 4 compiler-tools (`tool_driver`, `tool_typecheck`,
// `tool_saplcomp_module`, `tool_sapl2c`) draaien zelf ook als incrementele
// Wasm-modules in één vaste `nbR2wCompilerSession`. Elke notebookcel en elke
// geïmporteerde bibliotheek wordt afzonderlijk naar incrementeel Wasm
// gecompileerd en in `nbR2wSession` (`maakSessie`) geladen.
let nbR2wAssetsCache = null;
let nbR2wAssetsPromise = null;
let nbR2wSession = null;
let nbR2wCompilerSession = null;

function nbR2wHasTailCall() {
  try {
    return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 4, 1, 96, 0, 0, 3, 2, 1, 0, 10, 6, 1, 4, 0, 18, 0, 11]));
  } catch (_) { return false; }
}

function nbR2wPickMode() {
  const ua = typeof navigator !== "undefined" ? (navigator.userAgent || "") : "";
  const isSafari = /Safari/.test(ua) && !/Chrome|Chromium|Edg|Firefox|Android/.test(ua);
  return (!nbR2wHasTailCall() || isSafari) ? "mt" : "mk";
}

function nbR2wLoadAssets() {
  if (nbR2wAssetsCache) return Promise.resolve(nbR2wAssetsCache);
  if (nbR2wAssetsPromise) return nbR2wAssetsPromise;
  nbR2wAssetsPromise = (async () => {
    try {
      const rt = await r2wLoadRuntime();
      const mode = nbR2wPickMode();
      const toolNames = ["driver", "typecheck", "saplcomp_module", "sapl2c"];
      const [baseWasm, baseMetaTxt, baseDefsTxt, baseTypedefsTxt, toolPairs] = await Promise.all([
        r2wCompileUrl(`nb_base.${mode}.wasm`),
        r2wFetchTxt(`nb_base.${mode}.json`),
        r2wFetchTxt("nb_base.defs.txt"),
        r2wFetchTxt("nb_base.typedefs.txt"),
        Promise.all(toolNames.map(async (t) => {
          const [wasm, metaTxt] = await Promise.all([
            r2wCompileUrl(`tool_${t}.${mode}.wasm`),
            r2wFetchTxt(`tool_${t}.${mode}.json`),
          ]);
          return [t, { wasm, meta: JSON.parse(metaTxt) }];
        })),
      ]);
      const baseMeta = JSON.parse(baseMetaTxt);
      const baseFuncs = new Set(baseDefsTxt.split("\n").map((l) => l.trim().split(/\s+/)[0]).filter(Boolean));
      const baseAdts = baseTypedefsTxt.split("\n").filter((l) => l.startsWith("::") && !/^::(?:list|List)\b/.test(l));
      const baseAdtNames = new Set(baseTypedefsTxt.split("\n").filter((l) => l.startsWith("::")).map((l) => l.split("=")[0].trim()));
      const tools = Object.fromEntries(toolPairs);
      // Prebuilt library modules (websapl/tools/build_r2w_libs.js): optional.
      let prebuilt = null;
      if (self.nbR2wNoPrebuilt !== true) {
        try {
          const idx = JSON.parse(await r2wFetchTxt("libs/index.json"));
          if (idx.nbBase === nbR2wHashStr(baseDefsTxt)) prebuilt = new Map(idx.libs.map((l) => [l.path, l]));
        } catch (_) {}
      }
      nbR2wAssetsCache = {
        rt, mode, baseWasm, baseMeta, baseDefsTxt, baseTypedefsTxt,
        baseFuncs, baseAdts, baseAdtNames, tools, prebuilt,
      };
      return nbR2wAssetsCache;
    } catch (err) {
      nbR2wAssetsPromise = null;
      throw err;
    }
  })();
  return nbR2wAssetsPromise;
}

async function nbR2wEnsureCompiler() {
  if (nbR2wCompilerSession) return nbR2wCompilerSession;
  // één belofte tegelijk: nbR2wWarm en een eerste NB_RUN mogen niet elk een sessie bouwen
  if (!nbR2wCompilerPromise) {
    const tE0 = performance.now();
    nbR2wCompilerPromise = nbR2wEnsureCompiler1()
      .finally(() => { nbR2wProfAdd("compilerLaden", performance.now() - tE0); nbR2wCompilerPromise = null; });
  }
  return nbR2wCompilerPromise;
}
let nbR2wCompilerPromise = null;

async function nbR2wEnsureCompiler1() {
  const assets = await nbR2wLoadAssets();
  const sess = await maakSessie(assets.rt, {});
  const [driverMod, typecheckMod, scmMod, sapl2cMod] = await Promise.all([
    sess.laadModule(assets.tools.driver.wasm, assets.tools.driver.meta),
    sess.laadModule(assets.tools.typecheck.wasm, assets.tools.typecheck.meta),
    sess.laadModule(assets.tools.saplcomp_module.wasm, assets.tools.saplcomp_module.meta),
    sess.laadModule(assets.tools.sapl2c.wasm, assets.tools.sapl2c.meta),
  ]);
  const fs = sess.m.FS;
  for (const d of ["/tmp", "/lib", "/sapl_compiler", "/parser_combinators", "/benchmarks_saplplus", "/repl"]) {
    try { if (!fs.analyzePath(d).exists) fs.mkdir(d); } catch (_) {}
  }
  const mounted = new Map();
  if (stdlibContent) {
    fs.writeFile("/lib/stdlib.cfp", stdlibContent);
    mounted.set("/lib/stdlib.cfp", stdlibContent);
  }
  for (const [p, content] of Object.entries(sppDeps)) {
    mkdirsFor(fs, p);
    fs.writeFile(p, content);
    mounted.set(p, content);
  }
  nbR2wCompilerSession = { sess, fs, driverMod, typecheckMod, scmMod, sapl2cMod, mounted, mode: assets.mode };
  return nbR2wCompilerSession;
}

function nbR2wUnlink(fs, p) {
  try { if (fs.analyzePath(p).exists) fs.unlink(p); } catch (_) {}
}

async function nbR2wMountCompilerDeps(cs, source) {
  if (stdlibContent && cs.mounted.get("/lib/stdlib.cfp") !== stdlibContent) {
    cs.fs.writeFile("/lib/stdlib.cfp", stdlibContent);
    cs.mounted.set("/lib/stdlib.cfp", stdlibContent);
  }
  const extraDeps = await collectSppImports(source);
  for (const [p, content] of Object.entries(extraDeps)) {
    if (cs.mounted.get(p) === content) continue;
    mkdirsFor(cs.fs, p);
    cs.fs.writeFile(p, content);
    cs.mounted.set(p, content);
  }
}

// Tijd per compileerstap (ms), per NB_RUN opnieuw op nul; gaat mee in `ms.prof`.
const NB_R2W_PROF_STAP = { r2wDriverRun: "preprocess", r2wTypecheckRun: "typecheck", r2wScmRun: "saplcomp", r2wSapl2cRun: "sapl2c" };
let nbR2wProf = {};
function nbR2wProfAdd(k, ms) { nbR2wProf[k] = (nbR2wProf[k] || 0) + ms; }
function nbR2wProfOut() {
  const o = {};
  for (const [k, v] of Object.entries(nbR2wProf)) o[k] = Math.round(v);
  return o;
}

function nbR2wCallTool(cs, mod, fnName, argStr) {
  const { sess } = cs;
  const tP0 = performance.now();
  sess.output();
  let argRoot = 0, resRoot = 0;
  try {
    argRoot = sess.rootString(argStr);
    resRoot = sess.call(mod, fnName, [argRoot]);
    const rc = sess.getInt(resRoot);
    const output = sess.output().join("\n");
    nbR2wProfAdd(NB_R2W_PROF_STAP[fnName] || fnName, performance.now() - tP0);
    return { rc, output };
  } catch (err) {
    nbR2wCompilerSession = null;
    throw err;
  } finally {
    if (argRoot) try { sess.rootFree(argRoot); } catch (_) {}
    if (resRoot) try { sess.rootFree(resRoot); } catch (_) {}
  }
}

async function nbR2wToolPreprocess(source, tag = "") {
  const cs = await nbR2wEnsureCompiler();
  await nbR2wMountCompilerDeps(cs, source);
  cs.fs.writeFile("/tmp/nb_in.spp", source);
  nbR2wUnlink(cs.fs, "/tmp/nb_out.cfp");
  const { rc, output } = nbR2wCallTool(cs, cs.driverMod, "r2wDriverRun", `/tmp/nb_in.spp\n/tmp/nb_out.cfp\n${tag}`);
  if (rc !== 0 || !cs.fs.analyzePath("/tmp/nb_out.cfp").exists) {
    throw new Error(nbR2wCleanVmText(output) || "preprocessen mislukt");
  }
  return cs.fs.readFile("/tmp/nb_out.cfp", { encoding: "utf8" });
}

async function nbR2wToolTypecheck(source, srcPath) {
  const cs = await nbR2wEnsureCompiler();
  await nbR2wMountCompilerDeps(cs, source);
  const inPath = (srcPath || "").endsWith(".spp") ? "/tmp/nb_tc.spp" : "/tmp/nb_tc.cfp";
  cs.fs.writeFile(inPath, source);
  const { output } = nbR2wCallTool(cs, cs.typecheckMod, "r2wTypecheckRun", inPath);
  return { report: output };
}

async function nbR2wToolScmBoth(cfpSource, defsList, typedefsList) {
  const cs = await nbR2wEnsureCompiler();
  cs.fs.writeFile("/tmp/nb_mod.cfp", cfpSource);
  const nonEmptyDefs = defsList.filter((x) => x && x.trim());
  const nonEmptyTds = typedefsList.filter((x) => x && x.trim());
  let defsLine = "";
  let tdsLine = "";
  if (nonEmptyDefs.length) {
    cs.fs.writeFile("/tmp/nb_ext.defs.txt", nonEmptyDefs.map((x) => x.replace(/\n+$/, "")).join("\n") + "\n");
    defsLine = "/tmp/nb_ext.defs.txt";
  }
  if (nonEmptyTds.length) {
    cs.fs.writeFile("/tmp/nb_ext.typedefs.txt", nonEmptyTds.map((x) => x.replace(/\n+$/, "")).join("\n") + "\n");
    tdsLine = "/tmp/nb_ext.typedefs.txt";
  }
  nbR2wUnlink(cs.fs, "/tmp/nb_mod.defs.txt");
  nbR2wUnlink(cs.fs, "/tmp/nb_mod.retag.txt");
  const { rc, output } = nbR2wCallTool(
    cs, cs.scmMod, "r2wScmRun",
    `/tmp/nb_mod.cfp\n/tmp/nb_mod.defs.txt\nboth\n${defsLine}\n${tdsLine}\n/tmp/nb_mod.retag.txt`
  );
  if (rc !== 0 || !cs.fs.analyzePath("/tmp/nb_mod.defs.txt").exists || !cs.fs.analyzePath("/tmp/nb_mod.retag.txt").exists) {
    throw new Error(nbR2wCleanVmText(output) || "saplcomp_module mislukt");
  }
  return {
    defsText: cs.fs.readFile("/tmp/nb_mod.defs.txt", { encoding: "utf8" }),
    retagText: cs.fs.readFile("/tmp/nb_mod.retag.txt", { encoding: "utf8" }),
  };
}

async function nbR2wEnsureSession() {
  if (nbR2wSession) return { sessState: nbR2wSession, wasRestarted: false };
  const assets = await nbR2wLoadAssets();
  const sess = await maakSessie(assets.rt, {});
  const baseMod = await sess.laadModule(assets.baseWasm, assets.baseMeta);
  nbR2wSession = {
    sess,
    assets,
    baseMod,
    libs: new Map(),      // libPath -> { path, canon, lowPrefix, modHandle, defsText, typedefsText, funcSet, adtLines, adtNames }
    units: new Map(),     // unitKey -> { key, cellIds, hash, modHandle, defsText, typedefsText, funcSet, defsMeta }
    widgets: new Map(),   // tok -> { stepperRoot, modHandle }
    mountedFiles: new Set(),
    seq: 0,
    runSeq: 0,
    prevDefUnitKeys: [],
  };
  return { sessState: nbR2wSession, wasRestarted: true };
}

async function nbR2wWarm() {
  await Promise.all([nbR2wEnsureSession(), nbR2wEnsureCompiler()]);
}

function nbR2wHashStr(s) {
  let h1 = 0x811c9dc5, h2 = 0x9e3779b9;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  return h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0");
}

function nbR2wCodeLines(source) {
  return source.split("\n").filter((l) => l.trim() !== "" && !l.trim().startsWith("//"));
}

function nbR2wDefinedNames(source) {
  const names = [];
  for (const l of nbR2wCodeLines(source)) {
    if (/^\s/.test(l) || /^(::|#|import |module )/.test(l)) continue;
    const m = l.match(/^\(([^)\s]+)\)/) || l.match(/^([A-Za-z_][A-Za-z0-9_']*)/);
    if (m && !names.includes(m[1])) names.push(m[1]);
  }
  return names;
}

const NB_R2W_KEYWORDS = new Set(["let", "in", "case", "if", "then", "else", "import", "as", "module", "nomatch", "try", "throw", "otherwise"]);

function nbR2wProvidedNames(source) {
  const names = new Set(nbR2wDefinedNames(source));
  let global = false;
  for (const l of nbR2wCodeLines(source)) {
    if (/^#import\b/.test(l)) global = true;
    const imp = l.match(/^import\s+"[^"]*"\s+as\s+([A-Z][A-Za-z0-9_]*)/);
    if (imp) names.add(imp[1]);
    const rec = l.match(/^::\s*([A-Z][A-Za-z0-9_]*)\s*=\s*\{([^}]*)\}?/);
    if (rec) {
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
    const m = n.match(/^(?:render|show)_(.+)$/);
    if (m) names.add(m[1]);
  }
  return { names, global };
}

function nbR2wReferencedNames(source) {
  const stripped = source.replace(/"(?:\\.|[^"\\])*"/g, " ").replace(/'(?:\\.|[^'\\])'/g, " ").replace(/\/\/.*$/gm, " ");
  const refs = new Set();
  for (const m of stripped.matchAll(/[A-Za-z_][A-Za-z0-9_']*/g)) {
    if (!NB_R2W_KEYWORDS.has(m[0])) refs.add(m[0]);
  }
  return refs;
}

function nbR2wCleanVmText(raw) {
  return raw
    .replace(/^[\s\S]*?execution started[^\n]*\r?\n?/, "")
    .replace(/\r?\n?(res:|stop|Elapsed time:)[\s\S]*$/, "")
    .replace(/^preprocess:\s*wrote[^\n]*\r?\n?/gm, "")
    .trim();
}

function nbR2wCanonName(path, src) {
  const m = (src || "").match(/^\s*module\s+([A-Z][A-Za-z0-9_]*)/m);
  if (m) return m[1];
  const base = path.split("/").pop().replace(/\.[^.]+$/, "");
  return base ? base[0].toUpperCase() + base.slice(1) : "Mod";
}

function nbR2wParseNbInput(raw) {
  const lines = raw.split("\n");
  let mode = "any";
  let defsAll = false;
  let prune = false;
  const defs = [];
  const exprs = [];
  const types = [];
  let cur = null;
  const flush = () => {
    if (!cur) return;
    const src = cur.lines.join("\n").replace(/\n+$/, "");
    if (cur.kind === "def") defs.push({ cellId: cur.cellId, source: src });
    else if (cur.kind === "expr") exprs.push({ cellId: cur.cellId, n: cur.n, source: src });
    else if (cur.kind === "type") types.push({ cellId: cur.cellId, source: src });
    cur = null;
  };
  for (const l of lines) {
    let m;
    if ((m = l.match(/^@@mode\s+(any|top)$/))) { flush(); mode = m[1]; continue; }
    if (l === "@@defsall") { flush(); defsAll = true; continue; }
    // @@prune: alleen de definitiecellen die de expressie-/typecellen van deze run
    // (transitief) nodig hebben (per cel kiezen tussen JMVM en Wasm)
    if (l === "@@prune") { flush(); prune = true; continue; }
    if (/^@@values\b/.test(l)) { flush(); continue; }
    if ((m = l.match(/^@@def\s+(\d+)$/))) { flush(); cur = { kind: "def", cellId: +m[1], lines: [] }; continue; }
    if ((m = l.match(/^@@expr\s+(\d+)\s+(\d+)$/))) { flush(); cur = { kind: "expr", cellId: +m[1], n: +m[2], lines: [] }; continue; }
    if ((m = l.match(/^@@type\s+(\d+)$/))) { flush(); cur = { kind: "type", cellId: +m[1], lines: [] }; continue; }
    if (cur) cur.lines.push(l);
  }
  flush();
  return { mode, defsAll, prune, defs, exprs, types };
}

function nbR2wExtractImports(source) {
  const out = [];
  const body = [];
  for (const l of source.split("\n")) {
    const m = l.match(/^\s*import\s+"([^"]+)"\s+as\s+([A-Z][A-Za-z0-9_]*)(.*)$/);
    if (m) out.push({ path: m[1].replace(/^\//, ""), alias: m[2], rest: m[3] || "", line: l.trim() });
    else body.push(l);
  }
  return { imports: out, body: body.join("\n") };
}

// Compileer .retag.txt (+ samengevoegde typedefs van afhankelijkheden) met tool_sapl2c
// in nbR2wCompilerSession naar incrementeel Wasm (.mk.wasm of .mt.wasm + .json).
// defsList: de defs van nb_base, bibliotheken en eerdere cellen; sapl2c krijgt ze als
// ariteit van de externe namen (anders gaat `f 4` mis als f een CAF met een functie is)
async function nbR2wRetagToWasm(retagText, allTypedefsList, mode, defsList = []) {
  const rtLines = retagText.split("\n").filter((l) => l.trim() !== "");
  const adtsOut = [];
  const seenType = new Set();
  const addAdt = (l) => {
    const key = l.split("=")[0].trim();
    if (!seenType.has(key)) { seenType.add(key); adtsOut.push(l); }
  };
  // ::list altijd eerst, gevolgd door nb_base + geladen modules, daarna eigen ADT's
  for (const l of allTypedefsList) if (l.startsWith("::list ")) addAdt(l);
  for (const l of allTypedefsList) if (l.startsWith("::") && !l.startsWith("::__Char")) addAdt(l);
  const fnLines = [];
  for (const l of rtLines) {
    if (l.startsWith("::")) addAdt(l);
    else fnLines.push(l);
  }
  // Alleen ADT's die deze module noemt (plus ::list en de eigen ADT's): sapl2c maakt
  // voor elke meegegeven ADT constructorfuncties (met t_/a_/s_-varianten); die van
  // Display/Graphics/... staan al in nb_base. Scheelt ~500 wasm-functies per cel.
  const fnTokens = new Set();
  for (const l of fnLines) for (const m of l.replace(/'(?:\\.|[^'\\])'/g, " ").replace(/"(?:\\.|[^"\\])*"/g, " ").matchAll(/[A-Za-z_][A-Za-z0-9_']*/g)) fnTokens.add(m[0]);
  const ownAdts = new Set(rtLines.filter((l) => l.startsWith("::")).map((l) => l.split("=")[0].trim()));
  const adtNoemd = (l) => {
    const key = l.split("=")[0].trim();
    if (key === "::list" || ownAdts.has(key)) return true;
    const rhs = l.slice(l.indexOf("=") + 1);
    return rhs.split("|").some((alt) => { const c = alt.trim().split(/\s+/)[0]; return c && fnTokens.has(c); });
  };
  const combined = adtsOut.filter(adtNoemd).concat(fnLines).join("\n") + "\n";
  const cs = await nbR2wEnsureCompiler();
  const doel = `/tmp/nb_uit.${mode}.wasm`;
  cs.fs.writeFile("/tmp/nb_in.retag.txt", combined);
  cs.fs.writeFile("/tmp/nb_s2c_ext.defs.txt", defsList.filter((x) => x && x.trim()).map((x) => x.replace(/\n+$/, "")).join("\n") + "\n");
  nbR2wUnlink(cs.fs, doel);
  nbR2wUnlink(cs.fs, "/tmp/nb_uit.json");
  const { rc, output } = nbR2wCallTool(cs, cs.sapl2cMod, "r2wSapl2cRun", `/tmp/nb_in.retag.txt\n${doel}\n/tmp/nb_uit.json\n/tmp/nb_s2c_ext.defs.txt`);
  let wasmBytes = null, meta = null;
  if (rc === 0) {
    try {
      wasmBytes = cs.fs.readFile(doel);
      meta = JSON.parse(cs.fs.readFile("/tmp/nb_uit.json", { encoding: "utf8" }));
    } catch (_) {}
  }
  if (!wasmBytes || !meta) {
    throw new Error(nbR2wCleanVmText(output) || "sapl2c leverde geen module");
  }
  // diagnose (alleen tests in Node zetten dit): wat ging er in en wat kwam eruit
  if (typeof self.nbR2wDump === "function") self.nbR2wDump(combined, wasmBytes, meta);
  const tW0 = performance.now();
  const wasmMod = await WebAssembly.compile(wasmBytes);
  nbR2wProfAdd("wasmCompile", performance.now() - tW0);
  nbR2wProfAdd("wasmBytes", wasmBytes.length);
  return { wasmMod, meta };
}

// Haalt alleen de eigen ADT's en functies (+ bereikbare driver-hulpfuncties) uit
// driver.jmvm's uitvoer; wat al in `nb_base` of geladen bibliotheken zit vervalt.
function nbR2wFilterCfp(cfpText, isLib, libCanon, dropPrefixes, dropFuncSet, dropAdtSet, dropAdtPrefixes = []) {
  const lowCanon = libCanon ? (libCanon[0].toLowerCase() + libCanon.slice(1) + "__") : "";
  const adts = [];
  const fnMap = new Map();
  const fnOrder = [];
  for (const l of cfpText.split("\n")) {
    const t = l.trim();
    if (!t) continue;
    if (t.startsWith("::")) {
      const k = t.split("=")[0].trim();
      if (/^::(?:list|List)\b/.test(k) || dropAdtSet.has(k)) continue;
      if (dropAdtPrefixes.some((p) => k.startsWith(p))) continue;
      if (isLib) {
        if (k.startsWith(`::${libCanon}__`) || k.startsWith("::__Tuple")) adts.push(t);
      } else {
        adts.push(t);
      }
      continue;
    }
    const eq = t.indexOf(" =");
    const sp = t.search(/[\s=]/);
    const fn = sp > 0 ? t.slice(0, sp) : "";
    if (fn && eq > 0) { fnMap.set(fn, t); fnOrder.push(fn); }
  }
  const isDropped = (fn) => {
    if (dropFuncSet.has(fn) || fn.startsWith("__deepEq") || fn === "__deepNeq") return true;
    for (const p of dropPrefixes) if (fn.startsWith(p)) return true;
    return false;
  };
  const roots = [];
  for (const fn of fnOrder) {
    if (isLib) {
      if (fn.startsWith(lowCanon) || fn.startsWith(`show_${libCanon}__`) || fn.startsWith(`render_${libCanon}__`) ||
          fn.startsWith(`__fields_${libCanon}__`) || fn.startsWith(`__alts_${libCanon}__`)) {
        roots.push(fn);
      }
    } else if (!isDropped(fn) && !/^__(?:lam|let|pat|zf|ap)\w|^__[a-z]+\d+_/.test(fn)) {
      // opgetilde hulpfuncties (__lam_/__let_/__pat_/__zf_/__apN) alleen als iets ze bereikt:
      // de driver tilt ook de lambda's van geïmporteerde bibliotheken op (met een
      // tag per run), en die zitten al in nb_base of de bibliotheekmodule.
      // The v2 frontend names them __<tag>_<function>__pat<N> / __zf (tag d3, e7, ...).
      roots.push(fn);
    }
  }
  const keep = new Set(roots);
  const queue = [...roots];
  while (queue.length) {
    const fn = queue.shift();
    const line = fnMap.get(fn);
    if (!line) continue;
    const rhs = line.slice(line.indexOf("=") + 1);
    for (const m of rhs.matchAll(/[A-Za-z_][A-Za-z0-9_']*/g)) {
      const id = m[0];
      if (!keep.has(id) && fnMap.has(id) && !isDropped(id)) {
        keep.add(id);
        queue.push(id);
      }
    }
  }
  const fnsOut = [];
  for (const fn of fnOrder) if (keep.has(fn)) fnsOut.push(fnMap.get(fn));
  return {
    cfp: adts.concat(fnsOut).join("\n") + (adts.length || fnsOut.length ? "\n" : ""),
    adts,
    fnNames: fnsOut.map((l) => l.slice(0, l.search(/[\s=]/))),
  };
}

function nbR2wExtContext(sessState, extraUnits = []) {
  const { assets, libs } = sessState;
  const defsList = [assets.baseDefsTxt];
  const typedefsList = [assets.baseTypedefsTxt];
  const dropPrefixes = ["display__", "graphics__"];
  const dropAdtPrefixes = ["::Display__", "::Graphics__"];
  const dropFuncs = new Set(assets.baseFuncs);
  const dropAdts = new Set(assets.baseAdtNames);
  const allAdtLines = [...assets.baseTypedefsTxt.split("\n").filter((l) => l.startsWith("::") && !l.startsWith("::__Char"))];
  for (const lib of libs.values()) {
    if (lib.defsText) defsList.push(lib.defsText);
    if (lib.typedefsText) {
      typedefsList.push(lib.typedefsText);
      for (const l of lib.adtLines) allAdtLines.push(l);
    }
    dropPrefixes.push(lib.lowPrefix);
    dropAdtPrefixes.push(`::${lib.canon}__`);
    for (const fn of lib.funcSet) dropFuncs.add(fn);
    for (const adt of lib.adtNames) dropAdts.add(adt);
  }
  for (const u of extraUnits) {
    if (u.defsText) defsList.push(u.defsText);
    if (u.typedefsText) {
      typedefsList.push(u.typedefsText);
      for (const l of u.typedefsText.split("\n")) if (l.startsWith("::")) allAdtLines.push(l);
    }
  }
  return { defsList, typedefsList, dropPrefixes, dropAdtPrefixes, dropFuncs, dropAdts, allAdtLines };
}

async function nbR2wCompileCfpToMod(sessState, cfpSource, defsList, typedefsList, allAdtLines, isLib, libCanon) {
  if (!cfpSource.trim()) {
    return { modHandle: null, defsText: "", typedefsText: "", funcSet: new Set() };
  }
  const { assets, sess } = sessState;
  const { defsText, retagText } = await nbR2wToolScmBoth(cfpSource, defsList, typedefsList);
  const rtLines = retagText.split("\n");
  const tdLines = rtLines.filter((l) => l.startsWith("::") && !l.startsWith("::__Char"));
  const typedefsText = tdLines.join("\n") + (tdLines.length ? "\n" : "");
  const funcSet = new Set(defsText.split("\n").map((l) => l.trim().split(/\s+/)[0]).filter(Boolean));
  // Alleen functie- of type-dragende modules laden (bij enkel imports is niets te laden)
  const hasFn = rtLines.some((l) => l.trim() && !l.startsWith("::"));
  if (!hasFn && !tdLines.length) {
    return { modHandle: null, defsText, typedefsText, funcSet };
  }
  const { wasmMod, meta } = await nbR2wRetagToWasm(retagText, allAdtLines, assets.mode, defsList);
  const tL0 = performance.now();
  const modHandle = await sess.laadModule(wasmMod, meta);
  nbR2wProfAdd("laadModule", performance.now() - tL0);
  return { modHandle, defsText, typedefsText, funcSet };
}

const NB_R2W_BUILTIN_LIBS = new Set(["lib/display.spp", "grafisch/graphics.cfp"]);

async function nbR2wEnsureLibs(sessState, allImports) {
  // Topologische volgorde van alle benodigde (niet-ingebouwde) bibliotheken
  const seed = allImports.filter((im) => !NB_R2W_BUILTIN_LIBS.has(im.path));
  if (!seed.length) return;
  const header = seed.map((s) => `import "${s.path}" as T${s.alias}`).join("\n") + "\n";
  const foundFiles = await collectSppImports(header);
  const visiting = new Set(), visited = new Set(), order = [];
  const visit = (rel) => {
    if (NB_R2W_BUILTIN_LIBS.has(rel) || visited.has(rel)) return;
    if (visiting.has(rel)) return;
    visiting.add(rel);
    const src = foundFiles["/" + rel] || "";
    const { imports } = nbR2wExtractImports(src);
    for (const sub of imports) visit(sub.path);
    visiting.delete(rel);
    visited.add(rel);
    order.push({ path: rel, src });
  };
  for (const s of seed) visit(s.path);

  for (const { path: rel, src } of order) {
    if (sessState.libs.has(rel)) continue;
    if (await nbR2wLoadPrebuiltLib(sessState, rel, src)) continue;
    const canon = nbR2wCanonName(rel, src);
    const lowPrefix = canon[0].toLowerCase() + canon.slice(1) + "__";
    // build_r2w_libs.js gives the prebuilt libraries their own tag (P1, ...),
    // so their lifted names never clash with a library compiled later.
    // Tags are lowercase: the v2 frontend names generated variables `__<tag>_...`,
    // and the v2 core reads a name whose first letter after the underscores is
    // uppercase as a constructor.
    const tag = (typeof self.nbR2wLibTag === "function" && self.nbR2wLibTag(rel)) || "l" + (++sessState.seq);
    const preCfp = await nbR2wToolPreprocess(`import "${rel}" as Imp\n`, tag);
    const ctx = nbR2wExtContext(sessState);
    const flt = nbR2wFilterCfp(preCfp, true, canon, ctx.dropPrefixes, ctx.dropFuncs, ctx.dropAdts, ctx.dropAdtPrefixes);
    const compiled = await nbR2wCompileCfpToMod(sessState, flt.cfp, ctx.defsList, ctx.typedefsList, ctx.allAdtLines, true, canon);
    sessState.libs.set(rel, {
      path: rel,
      canon,
      lowPrefix,
      modHandle: compiled.modHandle,
      defsText: compiled.defsText,
      typedefsText: compiled.typedefsText,
      funcSet: compiled.funcSet,
      adtLines: flt.adts,
      adtNames: new Set(flt.adts.map((l) => l.split("=")[0].trim())),
    });
  }
}

// A prebuilt library module (websapl/engine/r2w/libs/, made by
// websapl/tools/build_r2w_libs.js) instead of compiling the library: only if
// its source is the same as when it was built, nb_base is the same (checked
// when the index is read), and every library it imports also came prebuilt
// (it was compiled with those in its context). Otherwise compile as usual:
// a stale prebuilt module costs time, never correctness.
async function nbR2wLoadPrebuiltLib(sessState, rel, src) {
  const pre = sessState.assets.prebuilt && sessState.assets.prebuilt.get(rel);
  if (!pre || pre.src !== nbR2wHashStr(src)) return false;
  for (const dep of nbR2wExtractImports(src).imports) {
    if (NB_R2W_BUILTIN_LIBS.has(dep.path)) continue;
    const d = sessState.libs.get(dep.path);
    if (!d || !d.prebuilt) return false;
  }
  const mode = sessState.assets.mode;
  let modHandle = null;
  if (pre.hasModule) {
    const tL0 = performance.now();
    const [wasmMod, metaTxt] = await Promise.all([r2wCompileUrl(`libs/${pre.canon}.${mode}.wasm`), r2wFetchTxt(`libs/${pre.canon}.${mode}.json`)]);
    modHandle = await sessState.sess.laadModule(wasmMod, JSON.parse(metaTxt));
    nbR2wProfAdd("prebuiltLib", performance.now() - tL0);
  }
  sessState.libs.set(rel, {
    path: rel, canon: pre.canon, lowPrefix: pre.lowPrefix, modHandle,
    defsText: pre.defsText, typedefsText: pre.typedefsText,
    funcSet: new Set(pre.funcs), adtLines: pre.adtLines,
    adtNames: new Set(pre.adtLines.map((l) => l.split("=")[0].trim())),
    prebuilt: true,
  });
  return true;
}

function nbR2wBuildUnits(defCells, mode) {
  const n = defCells.length;
  const parsed = defCells.map((c) => ({ ...c, prov: nbR2wProvidedNames(c.source), refs: nbR2wReferencedNames(c.source) }));
  if (mode === "top") {
    return parsed.map((c, idx) => {
      const deps = [];
      for (let j = 0; j < idx; j++) {
        const p = parsed[j].prov;
        if (p.global || [...p.names].some((nm) => c.refs.has(nm))) deps.push(j);
      }
      return {
        key: "t:" + c.cellId,
        cells: [c],
        cellIds: [c.cellId],
        depUnitIdxs: deps,
        unitIdx: idx,
      };
    });
  }
  // `any`: onderlinge afhankelijkheden -> Tarjan SCC -> topologische volgorde
  const adj = Array.from({ length: n }, () => new Set());
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const p = parsed[j].prov;
      if (p.global || [...p.names].some((nm) => parsed[i].refs.has(nm))) adj[i].add(j);
    }
  }
  let idx = 0;
  const indices = new Array(n).fill(-1), low = new Array(n).fill(0), onStack = new Array(n).fill(false), stack = [], sccs = [];
  function strong(v) {
    indices[v] = low[v] = idx++;
    stack.push(v); onStack[v] = true;
    for (const w of adj[v]) {
      if (indices[w] === -1) { strong(w); low[v] = Math.min(low[v], low[w]); }
      else if (onStack[w]) low[v] = Math.min(low[v], indices[w]);
    }
    if (low[v] === indices[v]) {
      const comp = [];
      while (true) { const w = stack.pop(); onStack[w] = false; comp.push(w); if (w === v) break; }
      comp.sort((a, b) => a - b);
      sccs.push(comp);
    }
  }
  for (let i = 0; i < n; i++) if (indices[i] === -1) strong(i);
  // Tarjan levert SCC's al in omgekeerde topologische volgorde (dependencies eerst!)
  const sccOf = new Array(n);
  sccs.forEach((comp, si) => comp.forEach((v) => { sccOf[v] = si; }));
  return sccs.map((comp, si) => {
    const deps = new Set();
    for (const v of comp) for (const w of adj[v]) if (sccOf[w] !== si) deps.add(sccOf[w]);
    const cells = comp.map((v) => parsed[v]);
    return {
      key: "u:" + cells.map((c) => c.cellId).join(","),
      cells,
      cellIds: cells.map((c) => c.cellId),
      depUnitIdxs: [...deps].sort((a, b) => a - b),
      unitIdx: si,
    };
  });
}

function nbR2wImportHeader(imports) {
  const lines = [];
  const seen = new Set();
  const hasD = imports.some((im) => im.alias === "D" || im.path === "lib/display.spp");
  const hasG = imports.some((im) => im.alias === "G" || im.path === "grafisch/graphics.cfp");
  if (!hasD) { lines.push('import "lib/display.spp" as D'); seen.add('import "lib/display.spp" as D'); }
  if (!hasG) { lines.push('import "grafisch/graphics.cfp" as G'); seen.add('import "grafisch/graphics.cfp" as G'); }
  for (const im of imports) {
    if (!seen.has(im.line)) { seen.add(im.line); lines.push(im.line); }
  }
  return lines.join("\n") + (lines.length ? "\n" : "");
}

function nbR2wParseTypeReport(report) {
  const ok = new Map();
  const err = new Map();
  for (const l of (report || "").split("\n")) {
    let m;
    if ((m = l.match(/^([A-Za-z0-9_']+):\s*(?:ERROR|FOUT):\s*(.*)$/))) { err.set(m[1], m[2]); continue; }
    if ((m = l.match(/^([A-Za-z0-9_']+)\s*::\s*(.*)$/))) { ok.set(m[1], m[2]); continue; }
  }
  return { ok, err };
}

async function nbR2wRun(input, onProgress) {
  const tStart = performance.now();
  let compileMs = 0, runMs = 0;
  nbR2wProf = {};
  const { sessState, wasRestarted } = await nbR2wEnsureSession();
  const { sess, assets } = sessState;
  const parsed = nbR2wParseNbInput(input);
  const out = [];

  // 1. Verzamel imports & databestanden uit het hele notebook
  const allDefsSrc = parsed.defs.map((d) => d.source).join("\n");
  const allExprsSrc = parsed.exprs.map((e) => e.source).join("\n");
  const allCombinedSrc = allDefsSrc + "\n" + allExprsSrc;
  const nbImps = nbR2wExtractImports(allDefsSrc).imports;
  const impHeader = nbR2wImportHeader(nbImps);

  const dataFiles = await collectDataFiles(allCombinedSrc);
  for (const [vp, bytes] of Object.entries(dataFiles)) {
    mkdirsFor(sess.m.FS, vp);
    sess.m.FS.writeFile(vp, bytes);
    sessState.mountedFiles.add(vp);
  }

  let tc0 = performance.now();
  try {
    await nbR2wEnsureLibs(sessState, nbImps);
  } catch (err) {
    compileMs += Math.round(performance.now() - tc0);
    return { output: `@@error ${err.message}\n@@nbdone\n`, trapped: false, restarted: wasRestarted, saved: [], ms: { compile: compileMs, run: 0, prof: nbR2wProfOut() } };
  }
  compileMs += Math.round(performance.now() - tc0);

  // tbl voor nbCellI: "<lowCanon> <Alias> ..."
  const tblParts = [];
  for (const im of nbImps) {
    const lib = sessState.libs.get(im.path);
    const canon = lib ? lib.canon : (im.path === "lib/display.spp" ? "Display" : im.path === "grafisch/graphics.cfp" ? "Graphics" : nbR2wCanonName(im.path, ""));
    tblParts.push(canon[0].toLowerCase() + canon.slice(1), im.alias);
  }
  const tbl = tblParts.join(" ");

  // 2. Definitiecellen ordenen, incrementeel hashen en compileren
  const units = nbR2wBuildUnits(parsed.defs, parsed.mode);
  const newKeys = new Set(units.map((u) => u.key));
  for (const oldKey of [...sessState.units.keys()]) {
    if (!newKeys.has(oldKey)) {
      const oldU = sessState.units.get(oldKey);
      if (oldU && oldU.modHandle) sess.schrijfModuleAf(oldU.modHandle);
      sessState.units.delete(oldKey);
    }
  }

  // @@prune: welke eenheden de expressie-/typecellen transitief nodig hebben
  let needed = null;
  if (parsed.prune) {
    const refs = nbR2wReferencedNames(parsed.exprs.map((e) => e.source).concat(parsed.types.map((t) => t.source)).join("\n"));
    needed = new Set();
    const todo = [];
    units.forEach((u, i) => {
      if (u.cells.some((c) => c.prov.global || [...c.prov.names].some((nm) => refs.has(nm)))) { needed.add(i); todo.push(i); }
    });
    while (todo.length) for (const d of units[todo.pop()].depUnitIdxs) if (!needed.has(d)) { needed.add(d); todo.push(d); }
  }
  const prunedCells = new Set();
  if (needed) units.forEach((u, i) => { if (!needed.has(i)) for (const c of u.cells) prunedCells.add(c.cellId); });

  const activeUnits = []; // gecompileerde/geldige eenheden tot nu toe
  const unitFailed = new Array(units.length).fill(false);
  const brokenCells = new Set();
  const unitHashes = new Array(units.length).fill("");
  const definedGlobalNames = new Set();
  const changedCellIds = new Set();

  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (needed && !needed.has(i)) continue;
    const depFailed = u.depUnitIdxs.some((d) => unitFailed[d]);
    if (depFailed) {
      unitFailed[i] = true;
      for (const c of u.cells) {
        brokenCells.add(c.cellId);
        out.push(`@@deferror ${c.cellId} overgeslagen door fout in een cel waar deze van afhangt`);
      }
      const prev = sessState.units.get(u.key);
      if (prev && prev.modHandle) sess.schrijfModuleAf(prev.modHandle);
      sessState.units.delete(u.key);
      continue;
    }

    // Check dubbele definities over eerdere eenheden heen
    const ownNames = [];
    let dupMsg = null;
    for (const c of u.cells) {
      for (const nm of nbR2wDefinedNames(c.source)) {
        if (definedGlobalNames.has(nm)) { dupMsg = `'${nm}' is al in een eerdere cel gedefinieerd`; break; }
        ownNames.push(nm);
      }
      if (dupMsg) break;
    }
    if (dupMsg) {
      unitFailed[i] = true;
      for (const c of u.cells) { brokenCells.add(c.cellId); out.push(`@@deferror ${c.cellId} ${dupMsg}`); }
      const prev = sessState.units.get(u.key);
      if (prev && prev.modHandle) sess.schrijfModuleAf(prev.modHandle);
      sessState.units.delete(u.key);
      continue;
    }
    for (const nm of ownNames) definedGlobalNames.add(nm);

    const depHashPart = u.depUnitIdxs.map((d) => unitHashes[d]).join(",");
    const fullHash = nbR2wHashStr(impHeader + "\n" + u.cells.map((c) => c.source).join("\n---\n") + "\n#" + depHashPart);
    unitHashes[i] = fullHash;

    const prev = sessState.units.get(u.key);
    if (prev && prev.hash === fullHash && !parsed.mode.startsWith("force")) {
      activeUnits.push(prev);
      for (const c of u.cells) {
        if (parsed.defsAll && prev.defsByCell && prev.defsByCell[c.cellId]) {
          for (const d of prev.defsByCell[c.cellId]) out.push(`@@def ${c.cellId} ${d.name}${d.type ? " :: " + d.type : ""}`);
        } else {
          out.push(`@@defsame ${c.cellId}`);
        }
      }
      continue;
    }

    // Hercompileren
    const tcU0 = performance.now();
    try {
      const strippedBodies = u.cells.map((c) => nbR2wExtractImports(c.source).body).join("\n");
      const tag = "d" + (++sessState.seq);
      const preCfp = await nbR2wToolPreprocess(impHeader + strippedBodies + "\n", tag);
      const ctx = nbR2wExtContext(sessState, activeUnits);
      const flt = nbR2wFilterCfp(preCfp, false, null, ctx.dropPrefixes, ctx.dropFuncs, ctx.dropAdts, ctx.dropAdtPrefixes);
      const compiled = await nbR2wCompileCfpToMod(sessState, flt.cfp, ctx.defsList, ctx.typedefsList, ctx.allAdtLines, false, null);
      if (prev && prev.modHandle) sess.schrijfModuleAf(prev.modHandle);
      const stored = {
        key: u.key,
        cellIds: u.cellIds,
        hash: fullHash,
        modHandle: compiled.modHandle,
        defsText: compiled.defsText,
        typedefsText: compiled.typedefsText,
        funcSet: compiled.funcSet,
        defsByCell: {},
      };
      sessState.units.set(u.key, stored);
      activeUnits.push(stored);
      for (const c of u.cells) changedCellIds.add(c.cellId);
    } catch (err) {
      unitFailed[i] = true;
      for (const c of u.cells) {
        brokenCells.add(c.cellId);
        out.push(`@@deferror ${c.cellId} ${err.message}`);
      }
      if (prev && prev.modHandle) sess.schrijfModuleAf(prev.modHandle);
      sessState.units.delete(u.key);
    }
    compileMs += Math.round(performance.now() - tcU0);
  }

  // 3. Typechecking voor Bool-herkenning, @@def-typen, @@typewarn en @@type-cellen
  const tcT0 = performance.now();
  const validDefs = parsed.defs.filter((d) => !brokenCells.has(d.cellId) && !prunedCells.has(d.cellId));
  const validDefSrc = '#import "lib/stdlib.cfp"\n#import "repl/stddyn.cfp"\n' + impHeader + validDefs.map((d) => nbR2wExtractImports(d.source).body).join("\n") + "\n";
  const exprTypes = {};
  const exprTcName = (n) => `__nb_tc_e_${n}`;
  const typeTcName = (cid, k) => `__nb_tc_t_${cid}_${k}`;

  if (parsed.exprs.length || parsed.types.length || changedCellIds.size || parsed.defsAll) {
    const tcExtras = [];
    for (const ec of parsed.exprs) {
      const ind = ec.source.split("\n").map((l) => "  " + l).join("\n");
      tcExtras.push(`${exprTcName(ec.n)} =\n${ind}`);
    }
    const typeCellItems = [];
    for (const tc of parsed.types) {
      const lines = tc.source.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("//"));
      typeCellItems.push({ cellId: tc.cellId, lines });
      lines.forEach((line, k) => { tcExtras.push(`${typeTcName(tc.cellId, k)} = ${line}`); });
    }
    let report = "";
    try {
      const r = await nbR2wToolTypecheck(validDefSrc + tcExtras.join("\n") + "\n", "/tmp/nb_tc.spp");
      report = r.report || "";
    } catch (_) {}
    let { ok: tcOk, err: tcErr } = nbR2wParseTypeReport(report);
    // Als één expressie- of typecel een syntaxfout had, viel de hele parse weg;
    // val dan terug op defs-only + individueel checken zodat geldige cellen gewoon typen krijgen.
    if (!tcOk.size && !tcErr.size && tcExtras.length) {
      try {
        const rDefs = await nbR2wToolTypecheck(validDefSrc, "/tmp/nb_tc_defs.spp");
        const pd = nbR2wParseTypeReport(rDefs.report || "");
        tcOk = pd.ok; tcErr = pd.err;
      } catch (_) {}
      for (const ec of parsed.exprs) {
        const ind = ec.source.split("\n").map((l) => "  " + l).join("\n");
        try {
          const rOne = await nbR2wToolTypecheck(validDefSrc + `${exprTcName(ec.n)} =\n${ind}\n`, "/tmp/nb_tc_one.spp");
          const pOne = nbR2wParseTypeReport(rOne.report || "");
          if (pOne.ok.has(exprTcName(ec.n))) tcOk.set(exprTcName(ec.n), pOne.ok.get(exprTcName(ec.n)));
        } catch (_) {}
      }
      for (const item of typeCellItems) {
        for (let k = 0; k < item.lines.length; k++) {
          const nm = typeTcName(item.cellId, k);
          try {
            const rOne = await nbR2wToolTypecheck(validDefSrc + `${nm} = ${item.lines[k]}\n`, "/tmp/nb_tc_t.spp");
            const pOne = nbR2wParseTypeReport(rOne.report || "");
            if (pOne.ok.has(nm)) tcOk.set(nm, pOne.ok.get(nm));
            else if (pOne.err.has(nm)) tcErr.set(nm, pOne.err.get(nm));
            else tcErr.set(nm, nbR2wCleanVmText(rOne.report || "") || "typefout");
          } catch (e) { tcErr.set(nm, e.message); }
        }
      }
    }

    for (const d of validDefs) {
      if (!changedCellIds.has(d.cellId) && !parsed.defsAll) continue;
      const nms = nbR2wDefinedNames(d.source);
      const metas = [];
      for (const nm of nms) {
        if (tcErr.has(nm)) out.push(`@@typewarn ${d.cellId} ${nm}: ${tcErr.get(nm)}`);
        const ty = tcOk.get(nm) || "";
        metas.push({ name: nm, type: ty });
        out.push(`@@def ${d.cellId} ${nm}${ty ? " :: " + ty : ""}`);
      }
      // Bewaar in cache voor latere @@defsall
      for (const u of activeUnits) if (u.cellIds.includes(d.cellId)) u.defsByCell[d.cellId] = metas;
    }
    for (const ec of parsed.exprs) exprTypes[ec.n] = tcOk.get(exprTcName(ec.n)) || "";
    for (const item of typeCellItems) {
      for (let k = 0; k < item.lines.length; k++) {
        const nm = typeTcName(item.cellId, k);
        if (tcOk.has(nm)) out.push(`@@typeok ${item.cellId} ${item.lines[k]} :: ${tcOk.get(nm)}`);
        else out.push(`@@typeerr ${item.cellId} ${item.lines[k]} @@ ${tcErr.get(nm) || "typefout"}`);
      }
    }
  }
  compileMs += Math.round(performance.now() - tcT0);

  if (onProgress && out.length) onProgress(out.join("\n") + "\n");

  // 4. Expressiecellen compileren en uitvoeren
  const runId = ++sessState.runSeq;
  const ctx = nbR2wExtContext(sessState, activeUnits);
  for (const ec of parsed.exprs) {
    const tC0 = performance.now();
    const fnGo = `__nb_expr_${ec.n}`;
    const fnVal = `__nb_val_${ec.n}`;
    const tok = `${runId}_${ec.cellId}`;
    const ty = exprTypes[ec.n] || "";
    const ind = ec.source.split("\n").map((l) => "  " + l).join("\n");
    const cellSpp = `${impHeader}${fnVal} __dummy =\n${ind}\n${fnGo} = nbR2wExecCell ${ec.n} ${JSON.stringify(tbl)} ${JSON.stringify(tok)} ${JSON.stringify(ty)} (${fnVal} 0)\n`;
    let compiled;
    try {
      const tag = "e" + (++sessState.seq);
      const preCfp = await nbR2wToolPreprocess(cellSpp, tag);
      const flt = nbR2wFilterCfp(preCfp, false, null, ctx.dropPrefixes, ctx.dropFuncs, ctx.dropAdts, ctx.dropAdtPrefixes);
      compiled = await nbR2wCompileCfpToMod(sessState, flt.cfp, ctx.defsList, ctx.typedefsList, ctx.allAdtLines, false, null);
    } catch (err) {
      compileMs += Math.round(performance.now() - tC0);
      const errOut = `@@begin ${ec.n}\n${err.message}\n`;
      out.push(errOut.trimEnd());
      if (onProgress) onProgress(errOut);
      continue;
    }
    compileMs += Math.round(performance.now() - tC0);

    const tR0 = performance.now();
    sess.output(); // drain
    if (onProgress) onProgress(`@@begin ${ec.n}\n`);
    let rRoot;
    try {
      rRoot = sess.call(compiled.modHandle, fnGo, []);
    } catch (err) {
      runMs += Math.round(performance.now() - tR0);
      const partial = sess.output().join("\n");
      if (partial) { out.push(partial); if (onProgress) onProgress(partial + "\n"); }
      nbR2wSession = null;
      return { output: out.join("\n") + (out.length ? "\n" : ""), trapped: true, restarted: true, saved: [], ms: { compile: compileMs, run: runMs, prof: nbR2wProfOut() } };
    }
    runMs += Math.round(performance.now() - tR0);
    const cellOut = sess.output().join("\n");
    if (cellOut) {
      out.push(cellOut);
      if (onProgress) onProgress(cellOut + "\n");
    }
    if (/^@@interactive$/m.test(cellOut)) {
      for (const [oldTok, oldW] of [...sessState.widgets.entries()]) {
        if (oldTok.endsWith(`_${ec.cellId}`)) {
          if (oldW.stepperRoot) sess.rootFree(oldW.stepperRoot);
          if (oldW.modHandle) sess.schrijfModuleAf(oldW.modHandle);
          sessState.widgets.delete(oldTok);
        }
      }
      sessState.widgets.set(tok, { stepperRoot: rRoot, modHandle: compiled.modHandle });
    } else {
      sess.rootFree(rRoot);
      if (compiled.modHandle) sess.schrijfModuleAf(compiled.modHandle);
    }
  }
  sess.ruimOp();
  out.push("@@nbdone");
  return { output: out.join("\n") + "\n", trapped: false, restarted: wasRestarted, saved: [], ms: { compile: compileMs, run: runMs, prof: nbR2wProfOut() } };
}

// == Engine "auto": per cel kiezen tussen JMVM en Wasm (28 november 2026) ==
// docs/2026-11-28_per_cel_jmvm_wasm_plan.md. De JMVM draait alles behalve de
// hete expressiecellen; die draait r2w (met @@prune: alleen de definities die
// ze nodig hebben). De blokken @@begin n .. @@end n van r2w komen in de uitvoer
// van de JMVM; elke cel houdt zijn eigen n (de worker filtert de invoer zelf),
// dus de pagina merkt niets. Heet wordt een cel die op de JMVM langer dan
// NB_AUTO_DREMPEL_MS rekende (of een interactieve cel die per stap langer dan
// NB_AUTO_TIK_MS nodig had), of met `// @wasm` als eerste regel; nooit met
// `// @jmvm` of met reflectie. Een hete cel die in r2w niet afmaakt draait
// meteen nog eens op de JMVM; na een trap in r2w, of als de JMVM hem wel
// afmaakt, gaat hij daarna niet meer naar r2w (ook niet met @wasm). Alleen in
// de sessie onthouden (niet in het notebook).
const NB_AUTO_DREMPEL_MS = 300;
const NB_AUTO_TIK_MS = 8;
const nbAuto = {
  hot: new Set(),       // cel-id's die naar r2w gaan
  noWasm: new Set(),    // cel-id's die in r2w faalden en op de JMVM niet
  tokEngine: new Map(), // sleutel van een interactieve cel -> "r2w"
  tokCell: new Map(),   // sleutel -> cel-id
};
const NB_AUTO_REFLECTIE = /lookup\s*"@|\btypeId\b|\bfuncAddr\b|\bcodehash\b|@meta:/;

// de invoer in blokken: een kopregel (@@...) met de regels erna
function nbAutoBlocks(input) {
  const blocks = [];
  for (const l of input.split("\n")) {
    if (/^@@/.test(l)) blocks.push({ head: l, lines: [] });
    else if (blocks.length) blocks[blocks.length - 1].lines.push(l);
    else blocks.push({ head: "", lines: [l] });
  }
  return blocks;
}
const nbAutoText = (blocks) => blocks.map((b) => [b.head, ...b.lines].filter((x, i) => i > 0 || x !== "").join("\n")).join("\n").replace(/\n*$/, "\n");

function nbAutoWil(cellId, src) {
  const eerste = (src.split("\n").find((l) => l.trim() !== "") || "").trim();
  if (/^\/\/\s*@jmvm\b/.test(eerste)) return false;
  if (NB_AUTO_REFLECTIE.test(src) || nbAuto.noWasm.has(cellId)) return false;
  if (/^\/\/\s*@wasm\b/.test(eerste)) return true;
  return nbAuto.hot.has(cellId);
}

// uit een uitvoer de blokken @@begin n .. @@end n van de nummers in `ns`;
// een blok zonder @@end telt als niet afgemaakt
function nbAutoTake(output, ns) {
  const got = new Map();
  let cur = null;
  for (const l of output.split("\n")) {
    const b = l.match(/^@@begin (\d+)$/), e = l.match(/^@@end (\d+)$/);
    if (b && ns.has(+b[1])) { cur = { n: +b[1], lines: [l], ended: false }; got.set(cur.n, cur); continue; }
    if (cur) {
      cur.lines.push(l);
      if (e && +e[1] === cur.n) { cur.ended = true; cur = null; }
      else if (/^@@(begin \d+|nbdone)$/.test(l)) { cur.lines.pop(); cur = null; }
    }
  }
  return got;
}

// sleutels van interactieve cellen in een blok (de regel na @@interactive)
function nbAutoToks(lines) {
  const toks = [];
  lines.forEach((l, i) => { if (l === "@@interactive" && lines[i + 1]) toks.push(lines[i + 1].split(/\s+/)[0]); });
  return toks;
}

function nbAutoMerge(jOutput, extra) {
  const lines = jOutput.split("\n");
  const at = lines.lastIndexOf("@@nbdone");
  const add = extra.flatMap((b) => b.lines);
  if (at >= 0) lines.splice(at, 0, ...add); else lines.push(...add);
  return lines.join("\n");
}

async function nbAutoRun(input, onProgress) {
  const blocks = nbAutoBlocks(input);
  const exprs = [];   // { cellId, n, src, block }
  for (const b of blocks) {
    const m = b.head.match(/^@@expr (\d+) (\d+)$/);
    if (m) exprs.push({ cellId: +m[1], n: +m[2], src: b.lines.join("\n"), block: b });
  }
  const hot = exprs.filter((e) => nbAutoWil(e.cellId, e.src));
  const hotSet = new Set(hot.map((e) => e.block));
  const modeLine = (blocks.find((b) => /^@@mode /.test(b.head)) || { head: "@@mode any" }).head;
  const defBlocks = blocks.filter((b) => /^@@def /.test(b.head));

  // 1. de JMVM: alles behalve de hete expressiecellen
  const jInput = nbAutoText(blocks.filter((b) => !hotSet.has(b)));
  const rJ = await nbRun(jInput, onProgress);
  const nToCell = new Map(exprs.map((e) => [e.n, e.cellId]));
  for (const [n, ms] of Object.entries(rJ.cellMs || {})) {
    const c = nToCell.get(+n);
    if (c !== undefined && ms > NB_AUTO_DREMPEL_MS) nbAuto.hot.add(c);
  }
  for (const [tok, eng] of [...nbAuto.tokEngine]) if (eng === "r2w") nbAuto.tokEngine.delete(tok);
  const jTaken = nbAutoTake(rJ.output, new Set(exprs.filter((e) => !hotSet.has(e.block)).map((e) => e.n)));
  for (const [n, b] of jTaken) for (const t of nbAutoToks(b.lines)) nbAuto.tokCell.set(t, nToCell.get(n));
  const result = { output: rJ.output, trapped: rJ.trapped, restarted: rJ.restarted, saved: rJ.saved || [], cellMs: rJ.cellMs,
                   auto: { wasm: [], fallback: [], hot: [] }, ms: null };
  if (!hot.length || rJ.trapped) { result.auto.hot = [...nbAuto.hot]; return result; }

  // 2. r2w: alleen de hete cellen, met de definities die ze nodig hebben
  const wInput = nbAutoText([{ head: modeLine, lines: [] }, { head: "@@prune", lines: [] }, ...defBlocks, ...hot.map((e) => e.block)]);
  let rW;
  try { rW = await nbR2wRun(wInput, null); }
  catch (err) { rW = { output: "", trapped: true, restarted: true }; nbR2wSession = null; }
  const hotNs = new Set(hot.map((e) => e.n));
  const wTaken = nbAutoTake(rW.output || "", hotNs);
  const klaar = [], terug = [];
  for (const e of hot) {
    const b = wTaken.get(e.n);
    if (b && b.ended) klaar.push(b); else terug.push(e);
  }
  for (const b of klaar) {
    for (const t of nbAutoToks(b.lines)) { nbAuto.tokEngine.set(t, "r2w"); nbAuto.tokCell.set(t, nToCell.get(b.n)); }
  }
  // 3. terugvallen: wat r2w niet afmaakte, op de JMVM (de definities zijn er al)
  const extra = [...klaar];
  if (terug.length) {
    const fInput = nbAutoText([{ head: modeLine, lines: [] }, ...defBlocks, ...terug.map((e) => e.block)]);
    const rF = await nbRun(fInput, null);
    const fTaken = nbAutoTake(rF.output, new Set(terug.map((e) => e.n)));
    // alleen de eerste cel die r2w niet afmaakte kan de oorzaak zijn; de cellen
    // erna draaiden na een trap gewoon niet
    const schuldig = terug.reduce((a, e) => (a && a.n < e.n ? a : e), null);
    for (const e of terug) {
      const b = fTaken.get(e.n);
      if (!b) continue;
      extra.push(b);
      // na een trap (heap of stack vol in r2w; de JMVM vangt dat per cel) altijd, na een
      // gewone fout alleen als de JMVM de cel wel afmaakt
      if (e === schuldig && (b.ended || rW.trapped)) nbAuto.noWasm.add(e.cellId);
      for (const t of nbAutoToks(b.lines)) nbAuto.tokCell.set(t, e.cellId);
    }
    if (rF.trapped) result.trapped = true;
  }
  if (onProgress && extra.length) onProgress(extra.flatMap((b) => b.lines).join("\n") + "\n");
  result.output = nbAutoMerge(rJ.output, extra.sort((a, b) => a.n - b.n));
  result.restarted = result.restarted || !!rW.restarted;
  result.ms = rW.ms || null;
  result.auto = { wasm: klaar.map((b) => nToCell.get(b.n)), fallback: terug.map((e) => e.cellId), hot: [...nbAuto.hot] };
  return result;
}

// een gebeurtenis van een interactieve cel naar de engine die hem draait; duurt
// een stap op de JMVM langer dan NB_AUTO_TIK_MS, dan wordt de cel heet (bij de
// volgende run, als de cel opnieuw start)
async function nbAutoMsg(tok, event) {
  if (nbAuto.tokEngine.get(tok) === "r2w") return { ...(await nbR2wMsg(tok, event)), engine: "wasm", hot: true };
  const t0 = performance.now();
  const r = await nbMsg(tok, event);
  const c = nbAuto.tokCell.get(tok);
  if (c !== undefined && /^tick\b/.test(event) && performance.now() - t0 > NB_AUTO_TIK_MS) nbAuto.hot.add(c);
  return { ...r, engine: "jmvm", hot: c !== undefined && nbAuto.hot.has(c) };
}

async function nbR2wMsg(tok, event) {
  if (!nbR2wSession) return { trapped: false, output: "@@error de Wasm-sessie is niet actief\n", saved: [] };
  const w = nbR2wSession.widgets.get(tok);
  if (!w) return { trapped: false, output: "@@error interactieve cel niet meer actief\n", saved: [] };
  const { sess, baseMod } = nbR2wSession;
  sess.output();
  let evRoot = 0;
  try {
    evRoot = sess.rootString(event);
    const nextRoot = sess.call(baseMod, "nbR2wStep", [w.stepperRoot, evRoot]);
    sess.rootFree(evRoot); evRoot = 0;
    sess.rootFree(w.stepperRoot);
    w.stepperRoot = nextRoot;
    const text = sess.output().join("\n");
    return { trapped: false, output: text ? text + "\n" : "", saved: [] };
  } catch (err) {
    if (evRoot) try { sess.rootFree(evRoot); } catch (_) {}
    nbR2wSession = null;
    const text = sess.output().join("\n");
    return { trapped: true, output: text ? text + "\n" : "", saved: [] };
  }
}

/**
 * Handle messages from the UI thread
 */
self.onmessage = async function (e) {
  const msg = e.data;
  // lui geladen JMVM (INIT met lazyJmvm): eerst laden als dit bericht hem nodig heeft
  if (jmvmLazyData && !jmvmModule && needsJmvm(msg)) {
    try { await ensureJmvm(); }
    catch (err) { console.error("JMVM laden mislukt: " + err.message); }
  }
  switch (msg.type) {
    case "INIT":
      await initEngine(msg);
      break;

    case "COMPILE":
      try {
        const result = await compileSapl(msg.source, msg.path, msg.stages || ["jmvm"], msg.strictness !== false);
        postMessage({
          type: "COMPILE_COMPLETE",
          id: msg.id,
          ...result
        });
      } catch (err) {
        postMessage({
          type: "COMPILE_COMPLETE",
          id: msg.id,
          success: false,
          error: err.message,
          files: []
        });
      }
      break;

    case "COMPILE_WASM":
      try {
        const result = await compileWasm(msg.source, msg.path, msg.stdin || "", msg.strictness !== false, !!msg.compileOnly, !!msg.cps, msg.runs || 1, !!msg.tramp);
        postMessage({ type: "WASM_COMPLETE", id: msg.id, ...result });
      } catch (err) {
        postMessage({ type: "WASM_COMPLETE", id: msg.id, success: false, stage: "worker", message: err.message, ms: {} });
      }
      break;

    case "COMPILE_RETAG":
      try {
        const result = await compileRetag(msg.source, msg.path);
        postMessage({
          type: "COMPILE_COMPLETE",
          id: msg.id,
          ...result
        });
      } catch (err) {
        postMessage({
          type: "COMPILE_COMPLETE",
          id: msg.id,
          success: false,
          error: err.message,
          files: []
        });
      }
      break;

    case "PREPROCESS":
      try {
        const result = msg.kind === "lfp"
          ? await preprocessLfp(msg.source, msg.path)
          : await preprocessSpp(msg.source, msg.path);
        postMessage({
          type: "COMPILE_COMPLETE",
          id: msg.id,
          ...result
        });
      } catch (err) {
        postMessage({
          type: "COMPILE_COMPLETE",
          id: msg.id,
          success: false,
          error: err.message,
          files: []
        });
      }
      break;

    case "TYPECHECK":
      try {
        const result = await typecheckSource(msg.source, msg.path);
        postMessage({
          type: "COMPILE_COMPLETE",
          id: msg.id,
          ...result
        });
      } catch (err) {
        postMessage({
          type: "COMPILE_COMPLETE",
          id: msg.id,
          success: false,
          error: err.message
        });
      }
      break;

    case "BUILD_MODULES":
      try {
        const result = await buildModules(msg.manifest, msg.entryModule, msg.entryFunc || "start", msg.moduleSources || {}, msg.outPath);
        postMessage({
          type: "COMPILE_COMPLETE",
          id: msg.id,
          ...result
        });
      } catch (err) {
        postMessage({
          type: "COMPILE_COMPLETE",
          id: msg.id,
          success: false,
          error: err.message,
          stderr: err.message,
          files: []
        });
      }
      break;

    case "RUN":
      try {
        await executeJmvm(msg.contentOrPath, msg.isPath, msg.stdin || "", msg.id, msg.files || null);
      } catch (err) {
        postMessage({ type: "STDERR", text: `VM Error: ${err.message}\n` });
        postMessage({
          type: "RUN_COMPLETE",
          id: msg.id,
          metrics: { res: "Error", elapsed_time: "0", instr_executed: 0, calls: 0, creates: 0, gc_count: 0 },
          output: err.message
        });
      }
      break;

    case "LC_RUN":
      // lc-cellen van de notebook: lc_repl/lc_repl.jmvm met alle lc-regels
      // als stdin (notebook_core.js's lcInput/parseLcOutput).
      try {
        if (!lcReplBytecode) {
          const res = await fetch("../lc_repl/lc_repl.jmvm");
          if (!res.ok) throw new Error("lc_repl/lc_repl.jmvm niet gevonden");
          lcReplBytecode = await res.text();
        }
        const raw = await runJmvmCapture(lcReplBytecode, {}, msg.stdin);
        const output = new TextDecoder().decode(Uint8Array.from(raw, (ch) => ch.charCodeAt(0) & 255));
        postMessage({ type: "LC_RESULT", id: msg.id, success: true, output });
      } catch (err) {
        postMessage({ type: "LC_RESULT", id: msg.id, success: false, error: err.message });
      }
      break;

    case "HS_CELLS":
      // Haskell cells of the notebook: the translation per cell (hsCells above).
      try {
        postMessage(Object.assign({ type: "HS_RESULT", id: msg.id }, await hsCells(msg.source)));
      } catch (err) {
        postMessage({ type: "HS_RESULT", id: msg.id, success: false, error: err.message });
      }
      break;

    case "RSAPL_EVAL":
      // De REPL in Sapl (rsEval hierboven). `files`: bestanden die de
      // interface al heeft (bv. :load van een open tabblad), eerst in het
      // bestandssysteem van de engine.
      try {
        if (msg.files) {
          if (!rsInstance) await rsStart();
          for (const [p, c] of Object.entries(msg.files)) { const vp = "/" + p.replace(/^\//, ""); mkdirsFor(rsInstance.FS, vp); rsInstance.FS.writeFile(vp, c); rsGivenFiles[vp] = c; }
        }
        const r = await rsEval(msg.line);
        postMessage({ type: "RSAPL_RESULT", id: msg.id, success: !r.restarted, output: r.output,
          error: r.restarted ? rsTrapMessage(r.replay) : undefined });
      } catch (err) {
        postMessage({ type: "RSAPL_RESULT", id: msg.id, success: false, error: err.message });
      }
      break;

    case "NB_RUN":
      nbQueued(async () => {
        try {
          if (msg.engine === "r2w") {
            const r = await nbR2wRun(msg.input, (text) => postMessage({ type: "NOTEBOOK_PROGRESS", id: msg.id, text }));
            postMessage({ type: "NB_RESULT", id: msg.id, success: true, engine: "r2w", output: r.output, trapped: r.trapped, restarted: r.restarted, saved: r.saved || [], ms: r.ms });
          } else if (msg.engine === "auto") {
            for (const v of msg.values || []) nbValueStore.set(v.path, v.bytes);
            const r = await nbAutoRun(msg.input, (text) => postMessage({ type: "NOTEBOOK_PROGRESS", id: msg.id, text }));
            postMessage({ type: "NB_RESULT", id: msg.id, success: true, engine: "auto", output: r.output, trapped: r.trapped, restarted: r.restarted, saved: r.saved || [], cellMs: r.cellMs, ms: r.ms, auto: r.auto });
          } else {
            for (const v of msg.values || []) nbValueStore.set(v.path, v.bytes);
            const r = await nbRun(msg.input, (text) => postMessage({ type: "NOTEBOOK_PROGRESS", id: msg.id, text }));
            postMessage({ type: "NB_RESULT", id: msg.id, success: true, output: r.output, trapped: r.trapped, restarted: r.restarted, saved: r.saved || [], cellMs: r.cellMs });
          }
        } catch (err) {
          if (msg.engine === "r2w") nbR2wSession = null;
          else if (msg.engine === "auto") { rsInstance = null; nbR2wSession = null; }
          else rsInstance = null;
          postMessage({ type: "NB_RESULT", id: msg.id, success: false, error: err.message });
        }
      });
      break;

    case "NB_MSG":
      nbQueued(async () => {
        try {
          const r = msg.engine === "r2w" ? await nbR2wMsg(msg.tok, msg.event)
            : msg.engine === "auto" ? await nbAutoMsg(msg.tok, msg.event) : await nbMsg(msg.tok, msg.event);
          postMessage({ type: "NB_MSG_RESULT", id: msg.id, success: true, output: r.output, trapped: r.trapped, saved: r.saved || [], engine: r.engine || "", hot: !!r.hot });
        } catch (err) {
          postMessage({ type: "NB_MSG_RESULT", id: msg.id, success: false, error: err.message });
        }
      });
      break;

    // Opwarmen (10 oktober 2026): de REPL starten en een leeg notebook draaien,
    // zodat de uitvoerlaag met display en graphics al geladen is voordat de
    // eerste echte run komt (die hergebruikt ze, zoals bij een tweede run).
    // Geen antwoord; mislukt het, dan begint de eerste run gewoon vers.
    case "NB_WARM":
      nbQueued(async () => {
        if (msg.engine === "r2w" || (msg.engine === "auto" && nbAuto.hot.size)) {
          try { await nbR2wWarm(); } catch (_) { nbR2wSession = null; }
        }
        if (msg.engine !== "r2w") {
          try { await nbRun("@@mode any\n"); } catch (_) { rsInstance = null; }
        }
      });
      break;

    case "NB_RESET":
      if (msg.engine === "r2w") {
        nbR2wSession = null;
      } else if (msg.engine === "auto") {
        // de sessies opnieuw; welke cellen heet zijn blijft (dat is kennis over de cellen)
        nbR2wSession = null;
        rsInstance = null;
        rsJournal = [];
        nbAuto.tokEngine.clear();
        nbAuto.tokCell.clear();
      } else {
        rsInstance = null;
        rsJournal = [];
      }
      if (msg.id !== undefined) postMessage({ type: "NB_RESET_DONE", id: msg.id, success: true });
      break;

    case "RSAPL_SAVE":
      // :save: de REPL in Sapl schrijft de sessie in zijn eigen
      // bestandssysteem; de tekst gaat terug (de interface opent hem als
      // nieuw tabblad, zoals bij de huidige REPL).
      try {
        const path = "repl_sapl/gen/websapl_save.cfp";
        const r = await rsEval(":save " + path);
        if (r.restarted || !rsInstance) throw new Error("opslaan mislukt");
        const content = rsInstance.FS.readFile("/" + path, { encoding: "utf8" });
        postMessage({ type: "RSAPL_RESULT", id: msg.id, success: true, content });
      } catch (err) {
        postMessage({ type: "RSAPL_RESULT", id: msg.id, success: false, error: err.message });
      }
      break;

    case "RSAPL_RESET":
      rsInstance = null;
      rsJournal = [];
      postMessage({ type: "RSAPL_RESULT", id: msg.id, success: true, output: "" });
      break;

    default:
      console.warn("Unknown worker message type:", msg.type);
  }
};
