/**
 * WebSapl Dedicated Web Worker
 * Runs the JMVM WebAssembly runtime and Toolchain v2 (core.jvb, spp_frontend.jvb,
 * codegen.jvb) completely client-side in the browser.
 */

// The VM wasm: jmvm.wasm counts only calls and creates; with `?tellen=1` on
// the worker (the page passes it on when it has `?tellen=1` itself) the
// version that also counts every instruction (jmvm_tel.wasm, ~8% slower;
// websapl/tools/build_wasm.sh).
const JMVM_WASM = (typeof location !== "undefined" && /[?&]tellen=1(&|$)/.test(location.search)) ? "./jmvm_tel.wasm" : "./jmvm.wasm";

let jmvmModule = null;
let isInitialized = false;
let isExecuting = false;

let stdlibContent = "";
// lamlift.jvb (.lfp, private to this repo, D5 of the public-repo plan) is
// fetched on the first .lfp, not at start-up.
let lamliftBytecode = null;
// The binary load format (laadformaat/ANALYSE.md): fetch a compiler as .jvb
// (about 2.7x smaller, and the VM need not tokenize anything). The VM wasm
// reads only .jvb; when there is only a .jmvm, the tool wasm converts it
// first (textToJvb below). enginePath says under which name it is in the
// VFS; the VM recognizes the format by the extension.
const enginePath = { lamlift: "/lamlift.jvb", core: "/core.jvb", spp_frontend: "/spp_frontend.jvb" };
// Toolchain v2 (toolchain/): core.jvb generates Retag and bytecode, builds and
// links modules; spp_frontend.jvb preprocesses and typechecks .spp. Since 6
// December 2026 they are the only compilers here: the legacy tools (gen1,
// driver, typecheck, saplcomp_module, retagcomp, retaglink, sapl2c) are gone,
// and so are the gen1 stage views (parse ... lift). Without core.jvb or
// spp_frontend.jvb the engine does not start.
let coreBytecode = null;
let sppFrontendBytecode = null;
function needCore() {
  if (!coreBytecode) throw new Error("engine/core.jvb (Toolchain v2) could not be loaded");
}
function needSppFrontend() {
  if (!sppFrontendBytecode) throw new Error("engine/spp_frontend.jvb (Toolchain v2) could not be loaded");
}
// Only a real .jvb file (starts with "JVB0"): a server that returns an HTML
// page for a missing file must not yield a .jvb.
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

// .jvb or .jmvm text (bytes) -> .jvb.
async function asJvb(bytes) {
  return isJvb(bytes) ? bytes : await textToJvb(new TextDecoder().decode(bytes));
}

// == The tool wasm (jvbtool.js: jmvm2jvb + jvb2jmvm, laadformaat/jvbtool_wasm.cpp) ==
// The same division of labour as native: the text reader is in the converter,
// not in the VM. core.jvb writes .jvb here (one compile run); the text for
// the jmvm tab comes from jvb2jmvm (jvbToText). Text that exists only as text
// (an edited .jmvm tab, a .jmvm from the file tree, lc_repl.jmvm) is
// converted by jmvm2jvb (textToJvb). jvbForText remembers the bytes per
// text, so Run after Compile need not convert anything.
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
  if (status !== 0 || !tool.FS.analyzePath(outPath).exists) throw new Error(meldingen || args[0] + " failed");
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
// A .jvb a compiler wrote in `instance`: the bytes, and in jmvmModule the
// text under `jmvmPath` with the bytes next to it (for RUN with isPath).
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
 * Preprocess #import recursively using VFS and strip || comments for the compiler
 */
async function resolveImports(source, currentFile = "/workspace/main.cfp", seen = new Set()) {
  if (seen.has(currentFile)) return "";
  seen.add(currentFile);

  const lines = source.split("\n");
  const outputLines = [];

  for (let line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith("||")) continue;

    // Strip trailing || comments outside string literals. In a string a
    // backslash skips the next character (19 October 2026: "/\\" ends in an
    // escape, not in an escaped quote; after it a "||" in a string was taken
    // for a comment and the line was cut off).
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
          // Not in the VFS yet: a file of the project (e.g. another example
          // in the same directory) that was never opened or mounted on its
          // own. Fetch it once, as app.js's getFileContentForPath() does,
          // and cache it in the VFS, so a repeated #import (or a second
          // compilation) need not fetch it again.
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
// data.lazyJmvm (28 November 2026): load the JMVM (jmvm.js/.wasm and the
// compilers as .jvb) only at the first message that needs it (ensureJmvm); a
// notebook on engine r2w does not need it.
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

// only the notebook messages of engine r2w can do without the JMVM
function needsJmvm(msg) {
  if (msg.type === "INIT") return false;
  if (["NB_RUN", "NB_MSG", "NB_WARM", "NB_RESET"].includes(msg.type) && msg.engine === "r2w") return false;
  return true;
}

// stdlib and the sources for #import (also for the compiler tools of r2w)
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
  // Fetched up front; any other #import is fetched on demand
  // (collectSppImports, resolveImports).
  const sppDepFiles = [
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

// the JMVM: jmvm.js, the compilers as .jvb, the VM itself and the warm-up
async function initEngineJmvm(data) {
  if (typeof importScripts === "function") {
    importScripts("./jmvm.js?v=" + Date.now());
  }

  coreBytecode = data.coreBase64 ? await asJvb(base64ToUint8Array(data.coreBase64)) : await fetchEngine("core");
  sppFrontendBytecode = data.sppFrontendBase64 ? await asJvb(base64ToUint8Array(data.sppFrontendBase64)) : await fetchEngine("spp_frontend");
  // Missing: the engine still starts (the VM can run bytecode), and every
  // compile says which file is missing (needCore/needSppFrontend).
  if (!coreBytecode) console.error("engine/core.jvb (Toolchain v2) could not be loaded");
  if (!sppFrontendBytecode) console.error("engine/spp_frontend.jvb (Toolchain v2) could not be loaded");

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

  await warmUpEngine();
}

/**
 * Warm-up run (29 September 2026). V8 (Chrome, Edge) cannot switch a wasm
 * function that is already running to optimized code halfway. The engine's
 * interpreter loop therefore stays on the baseline compiler (Liftoff) for
 * the whole first run: the first heavy run of a session was ~2x slower than
 * all later ones (primes 1.13 s against 0.57 s, a compilation of gen1 1.57 s
 * against 0.90 s). A tiny run here starts the optimization early; it runs in
 * the background (~50 ms needed) while the user is still typing, and every
 * later instance of the same jmvm.wasm gets the optimized code. Costs ~5 ms.
 * In Safari (JavaScriptCore) there is no difference between cold and warm;
 * there this does nothing.
 */
// The warm-up run as .jvb (the VM wasm reads no text), made with
// `./jmvm2jvb --nosrc` from this text (nfib 18, res: 8361):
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
    // Warming up only speeds things up; an error here must not break loading.
  }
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

    // Toolchain v2 (core.jvb), as ./compile --emit=retag and ./compile do:
    // target retag for the Retag view, jvb-legacy for the bytecode (keeps
    // the "res:" line). Other stages (gen1's parse ... lift) no longer exist.
    const flags = strictness ? "" : "no-strict";
    const res = stage === "retag" || stage === "jmvm"
      ? await runCoreStage(flattenedSource, "/tmp/in.cfp", stage === "retag" ? "retag" : "jvb-legacy", targetPath, [], [], flags)
      : { success: false, content: "", output: `unknown stage '${stage}' (the views are types, cfp, retag and jmvm)\n` };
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
 * Compile Stage-4 Retag source code directly to .jmvm bytecode using core.jvb
 */
async function compileRetag(source, srcPath) {
  if (!isInitialized) throw new Error("JMVM engine is not initialized.");

  const startTime = performance.now();
  const baseName = srcPath.split("/").pop().replace(/(\.cfp_retag|\.cfp_decompiled|\.cfp)$/, "");
  const outPath = `/tmp/${baseName}.jmvm`;
  // Toolchain v2: core.jvb reads Retag text (an input path ending in
  // .retag.txt) and writes the bytecode, like the module build after linking.
  const r = await runCoreStage(source, "/tmp/in.retag.txt", "jvb-legacy", outPath);
  return {
    success: r.success,
    files: r.success ? [{ stage: "jmvm", name: `${baseName}.jmvm`, path: outPath, content: r.content, size: r.content.length }] : [],
    durationMs: Math.round(performance.now() - startTime),
    stdout: r.output,
    stderr: r.success ? "" : "Retag compilation failed"
  };
}

/**
 * Collects (recursively) every file behind an `#import "path"` or a Sapl+
 * module import `import "path" as Name` (preprocess/modules.cfp) that is not
 * already in the fixed sppDeps list, so driver.jmvm can `readFile` it in its
 * fresh instance. Sources, in order: this worker's own VFS (at "/path" or
 * "/workspace/path", where opened and earlier fetched files are), otherwise
 * fetched once from the server (like resolveImports above). Result: VFS path
 * ("/path") -> text.
 */
// The lc_repl bytecode for the notebook's lc cells (LC_RUN).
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
    // Not found: mount nothing; the preprocessor then reports it itself
    // (the file is missing or empty).
    if (content === null) continue;
    found[vfsPath] = content;
    await collectSppImports(content, found);
  }
  return found;
}

/**
 * Data files for a notebook: every string literal in the source that looks
 * like a data path ("notebooks/data/fruit.csv", also through C.read "..."),
 * from the own VFS or from the server, at the same path (relative to "/") in
 * the run instance. Without this readFile sees nothing in the notebook.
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
  // ./compile-spp), in a fresh VM instance with every dependency mounted.
  needSppFrontend();
  const preprocessor = enginePath.spp_frontend;

  const startTime = performance.now();
  const baseName = srcPath.split("/").pop().replace(/\.spp$/, "");
  const outPath = `/tmp/${baseName}.cfp`;

  let compilerOutput = [];
  let stdinBuffer = `/tmp/in.spp\n${outPath}\nfull\n\n\n`.split("");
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

  instance.FS.writeFile(preprocessor, sppFrontendBytecode);

  // Mount every #import dependency at the SAME repo-root-relative path the
  // frontend will `readFile` verbatim -- see the sppDeps declaration up top.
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
    stderr: outExists ? "" : "Preprocessing (.spp -> .cfp) failed -- see the output above."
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
  if (!lamliftBytecode) lamliftBytecode = await fetchEngine("lamlift");
  if (!lamliftBytecode) throw new Error(".lfp preprocessor (lamlift.jvb) could not be loaded.");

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
    stderr: outExists ? "" : "Lambda lifting (.lfp -> .cfp) failed -- see the output above."
  };
}

/**
 * Typechecks one source text with the Toolchain v2 frontend, check-only mode
 * (as `saplc --target=check`), for .spp and .cfp: no output file, only the
 * report ("name :: type" per top-level function, or "name: ERROR: ...").
 * The same dependencies as preprocessSpp are mounted, for a checked file
 * with #import or import lines of its own.
 */
async function typecheckSource(source, srcPath) {
  if (!isInitialized) throw new Error("JMVM engine is not initialized.");
  needSppFrontend();
  const checker = enginePath.spp_frontend;

  const startTime = performance.now();

  let compilerOutput = [];
  const inPath = (srcPath || "").endsWith(".spp") ? "/tmp/in.spp" : "/tmp/in.cfp";
  let stdinBuffer = `${inPath}\n\ncheck-only\n\n\n`.split("");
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

  instance.FS.writeFile(checker, sppFrontendBytecode);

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
  // The same addition as in preprocessSpp: the modules behind `import "..."`.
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
 * Compiling module by module: a JS port of the orchestration of
 * sapl_compiler/tools/build_modules.py -- reads an
 * explicit manifest, sorts topologically, and runs core.jvb per module in
 * order (defs, typedefs and Retag against the dependencies' defs/typedefs;
 * a module has no #import lines of its own, so resolveImports() is skipped),
 * then core.jvb once more to link (merge, prune from the entry function) and
 * compile to bytecode.
 *
 * DELIBERATELY no make-like skipping of unchanged modules as in the CLI
 * version (an mtime comparison against an existing .retag.txt) -- there is
 * no persistent "last built version on disk" between page reloads here, and
 * building every module again is cheap enough in WASM for the small,
 * related module directories this path is meant for. `moduleSources`
 * (path -> source) comes from the main thread -- the worker has no file
 * system of its own with the user's files, only the shared `jmvmModule.FS`
 * for compiler artifacts.
 */
function parseManifestText(text) {
  const deps = {};
  const lines = text.split("\n");
  for (const raw of lines) {
    const line = raw.split("#")[0].trim();
    if (!line) continue;
    const idx = line.indexOf(":");
    if (idx === -1) throw new Error(`invalid manifest line (no ':' found): ${raw}`);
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
      throw new Error(`circular dependency: ${stack.concat([mod]).join(" -> ")}`);
    }
    if (!(mod in deps)) {
      throw new Error(`'${mod}' is named as a dependency but is not in the manifest`);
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
  needCore();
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
 * Orchestrates the whole module-by-module build -- the core of
 * build_modules.py, rewritten in JS above (see the notes at
 * parseManifestText/topoOrderModules).
 */
async function buildModules(manifestText, entryModule, entryFunc, moduleSources, outPath) {
  if (!isInitialized) throw new Error("JMVM engine is not initialized.");

  const startTime = performance.now();
  const deps = parseManifestText(manifestText);
  if (!(entryModule in deps)) {
    throw new Error(`entry module '${entryModule}' is not in the manifest`);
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
      throw new Error(`no source found for module '${mod}' -- is that file open (or present) in the file tree?`);
    }
    log += `build_modules: bouw ${mod} ...\n`;

    const depMods = deps[mod];
    const defsContents = depMods.map((d) => defsCache[d]);
    const typedefsContents = depMods.map((d) => typedefsCache[d]);

    // Toolchain v2 (core.jvb): the defs, typedefs and Retag of each module,
    // against the defs/typedefs of its dependencies; core links them below.
    const modIn = `/tmp/mods/${i}.in.cfp`;
    const defsRes = await runCoreStage(src, modIn, "defs", `/tmp/mods/${i}.defs.txt`, defsContents, typedefsContents);
    if (!defsRes.success) throw new Error(`defs extraction failed for ${mod}:\n${defsRes.output}`);
    defsCache[mod] = defsRes.content;

    const typedefsRes = await runCoreStage(src, modIn, "typedefs", `/tmp/mods/${i}.typedefs.txt`);
    if (!typedefsRes.success) throw new Error(`typedefs extraction failed for ${mod}:\n${typedefsRes.output}`);
    typedefsCache[mod] = typedefsRes.content;
    const retagRes = await runCoreStage(src, modIn, "retag", `/tmp/mods/${i}.retag.txt`, defsContents, typedefsContents);
    log += retagRes.output;
    if (!retagRes.success) throw new Error(`Retag compilation failed for ${mod}:\n${retagRes.output}`);
    retagCache[mod] = retagRes.content;
  }

  log += `build_modules: linken (${order.length} module(s), entry-functie '${entryFunc}') ...\n`;
  const retagContents = order.map((m) => retagCache[m]);
  // core links (merge, prune from the entry function) and compiles in one run.
  const compRes = await runCoreStage(retagContents, order.map((_, i) => `/tmp/mods/${i}.retag.txt`), "jvb-legacy", outPath,
    [], [], `link=${entryFunc || "start"}`);
  log += compRes.output;
  if (!compRes.success) throw new Error(`linking failed:\n${compRes.output}`);
  log += `build_modules: done -- ${outPath}\n`;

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
// `files`: optional {path: content}, put into the run's file system (the
// language lab page passes the program this way, for readFile).
async function executeJmvm(contentOrPath, isPath = false, customStdin = "", runId = null, files = null) {
  if (!isInitialized) throw new Error("JMVM engine is not initialized.");

  // The VM wasm reads only .jvb: convert the text first. After Compile
  // jvbForText knows it already; otherwise jmvm2jvb does it (an edited .jmvm
  // tab), with its error message when that fails.
  let program;
  if (isPath) {
    if (!jmvmModule.FS.analyzePath(contentOrPath).exists) throw new Error(`${contentOrPath} does not exist`);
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

// The REPL runs as the REPL in Sapl (rsEval below, repl_sapl/). The earlier
// JavaScript REPL (replSession, replEvalLine, ...) was removed on 8 October
// 2026.

// == The REPL in Sapl ==========================================================
// One Sapl program (repl_sapl/build/mini_repl.jmvm: preprocessor, compiler
// and typechecker as modules, plus the session) in a wasm instance of its
// OWN, paused between lines at readLine (jmvm_rs_start/jmvm_rs_feed in
// vm.cpp). That instance is used for nothing else: the paused run owns all
// global state of the VM. If it dies (a wasm trap, e.g. 1 / 0), the worker
// replays all lines processed before in a fresh instance (rsJournal,
// rsReplay): the session comes back, with `resN` computed again; if a result
// differs (e.g. because of readFile), that is reported.
let rsInstance = null;
let rsOutput = [];
// Optional: receives every output character (notebook mode reports progress this way).
let rsOnChar = null;
// The lines the engine processed (without the line that trapped), with the
// first output line, to compare after the replay.
let rsJournal = [];
// The files the interface passed (RSAPL_EVAL's `files`, e.g. the language of
// the language lab): also in a fresh instance, so the replay after a trap
// still finds them.
const rsGivenFiles = {};
// The REPL itself as .jvb (the binary load format: 2.3 instead of 6 MB, and
// no tokenizing at the start); the .jmvm only as a fallback (rsStart),
// converted with the tool wasm.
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
    rsMain = RS_MAIN + ".jvb";   // the VM wasm reads only .jvb: convert a .jmvm first
    mkdirsFor(inst.FS, "/" + rsMain);
    inst.FS.writeFile("/" + rsMain, await asJvb(bytes));
    break;
  }
  if (!rsMain) throw new Error("REPL in Sapl: " + RS_MAIN + ".jvb/.jmvm not found");
  for (const rel of RS_FILES) {
    const res = await fetch("../" + rel + "?v=" + Date.now());
    if (!res.ok) throw new Error("REPL in Sapl: " + rel + " not found");
    mkdirsFor(inst.FS, "/" + rel);
    inst.FS.writeFile("/" + rel, new Uint8Array(await res.arrayBuffer()));
  }
  // The prebuilt modules and output layer (repl_sapl/build/modules/, see
  // :prebuild): the index, and per line the four files of the piece.
  const pbRes = await fetch("../repl_sapl/build/modules/index.txt?v=" + Date.now());
  if (pbRes.ok) {
    const index = await pbRes.text();
    mkdirsFor(inst.FS, "/repl_sapl/build/modules/index.txt");
    inst.FS.writeFile("/repl_sapl/build/modules/index.txt", index);
    // `@prelude` has only the type schemes.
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
  if (st !== 1) throw new Error("the REPL in Sapl did not start: " + rsText());
  rsInstance = inst;
}

// Files a line needs before it goes to the VM: for `:import "path" as X` the
// module and (transitively) its imports, for `:load path` the file and its
// imports. The VM cannot fetch them itself in a worker.
async function rsPrepare(line) {
  let src = "";
  const mi = line.match(/^:import\s+(.*)$/);
  if (mi) src = "import " + mi[1].trim();
  const ml = line.match(/^:load\s+(\S+)/);
  if (ml) { const content = await rsFetchFile(ml[1]); if (content !== null) src = content; }
  // `:lang "path" name ...` (a language of your own, taalproto/): the
  // language and repl_taal.spp with their #imports; `:prog path`: a program
  // in that language.
  const mg = line.match(/^:lang\s+"([^"]+)"/);
  if (mg) {
    const lp = "/" + mg[1].replace(/^\//, "");
    const lang = rsInstance.FS.analyzePath(lp).exists ? rsInstance.FS.readFile(lp, { encoding: "utf8" }) : (await rsFetchFile(mg[1])) || "";
    src = `#import "taalproto/repl_taal.spp"\n` + lang;
  }
  const mp = line.match(/^:prog\s+(\S+)/);
  if (mp) await rsFetchFile(mp[1]);
  // `:nb path` (notebook mode): the file is already in the engine's file
  // system (RSAPL_EVAL's `files`); add the output layer with its imports, the
  // imports of the cells and the data files the cells name.
  const mn = line.match(/^:nb\s+(\S+)/);
  if (mn) {
    const vp = "/" + mn[1].replace(/^\//, "");
    const nb = rsInstance.FS.analyzePath(vp).exists ? rsInstance.FS.readFile(vp, { encoding: "utf8" }) : "";
    if (!rsInstance.FS.analyzePath("/lib/notebook_glue.cfp").exists) {
      const res = await fetch("../lib/notebook_glue.cfp");
      if (!res.ok) throw new Error("lib/notebook_glue.cfp not found");
      mkdirsFor(rsInstance.FS, "/lib/notebook_glue.cfp");
      rsInstance.FS.writeFile("/lib/notebook_glue.cfp", await res.text());
    }
    src = 'import "lib/display.spp" as D\nimport "grafisch/graphics.cfp" as G\n' + nb;
    const data = await collectDataFiles(nb);
    for (const [p, c] of Object.entries(data)) { mkdirsFor(rsInstance.FS, p); rsInstance.FS.writeFile(p, c); }
  }
  // Data files the line names (`C.read "notebooks/data/fruit.csv"`), as in
  // the notebook (collectDataFiles); otherwise readFile reads nothing.
  const data = await collectDataFiles(line);
  for (const [p, c] of Object.entries(data)) { mkdirsFor(rsInstance.FS, p); rsInstance.FS.writeFile(p, c); }
  if (!src) return;
  const found = await collectSppImports(src);
  for (const [p, c] of Object.entries(found)) { mkdirsFor(rsInstance.FS, p); rsInstance.FS.writeFile(p, c); }
}

// Put a file into the engine's file system (from the worker's working
// directory, or from the server); returns the content, or null.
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

// One input line: the REPL's output up to the next prompt.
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
  if (st !== 1) { rsInstance = null; rsJournal = []; }   // the program stopped (quit)
  else rsJournal.push({ line, first: rsFirstLine(text) });
  return { output: text.endsWith("repl> ") ? text.slice(0, -6) : text, restarted: false };
}

// After a trap: a fresh instance and all processed lines again.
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

// Notebook mode (`:nb`): one run of the notebook in the REPL in Sapl. No
// journal as in the REPL: after a wasm trap (e.g. 1 / 0) the output up to
// then comes back, and the next run starts in a fresh instance (the notebook
// itself is the journal; everything is compiled again then). onProgress gets
// the output each time a line @@begin/@@end is complete (NOTEBOOK_PROGRESS).
const NB_INPUT = "repl_sapl/gen/notebook_in.txt";

// Notebook runs one after the other: NB_WARM (when the page loads) and
// NB_RUN use the same REPL, and a run must never start in the middle of the
// warm-up.
let nbChain = Promise.resolve();
function nbQueued(fn) {
  const p = nbChain.then(fn, fn);
  nbChain = p.catch(() => {});
  return p;
}

// The notebook's kept values: path -> bytes. Here and not only in the
// instance's file system: after a trap a fresh instance starts with an empty
// file system. The page sends them once per worker (NB_RUN.values, from
// IndexedDB); the worker puts them into the file system before every run,
// with a line `@@restore <name> <hash> <path>` per file in the directory of
// `@@values` (the REPL restores a value only when the hash matches).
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

// After a run: the newly kept values (`@@saved <name> <hash> <path>`) into
// the store, and per name the older versions removed (also from the file system).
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
  // A fresh session (the first run, or after a trap): the keys of the
  // interactive cells start again, so the page stops the old ones.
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
  // compute time per expression cell (ms, by number n of @@begin/@@end): the
  // REPL writes those lines synchronously during jmvm_rs_feed, so the time
  // between them is what the cell cost (for choosing JMVM or Wasm per cell)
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

// An event for an interactive cell: `:nbmsg <key> <event>` in the same REPL
// as the runs (through nbQueued, never in the middle of a run). Fed directly,
// not through rsEval: an event does not belong in rsJournal, otherwise a
// restart after a wasm trap would replay every tick. After a trap the
// session is gone: the page then stops its interactive cells. With kept
// values the last kept model comes back at the next run.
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
  // The cell's model: after a step that changed it, a line `@@saved`, as
  // after a run.
  return { trapped: false, output: text.endsWith("repl> ") ? text.slice(0, -6) : text, saved: nbCollectSaved(text) };
}

function rsTrapMessage(replay) {
  if (!replay || !replay.ok) return "the REPL engine stopped (e.g. 1 / 0), and rebuilding failed: the session is gone";
  let m = "the REPL engine stopped (e.g. 1 / 0); the session was rebuilt";
  if (replay.n > 0) m += ` (${replay.n} earlier line${replay.n === 1 ? "" : "s"} run again, resN computed again)`;
  if (replay.differ.length) m += `; a different result than before at: ${replay.differ.join(" | ")}`;
  return m;
}

/** Runs a compiled .jmvm program and returns the WHOLE stdout at once (no
 * live per-line postMessage as in executeJmvm, which is for the "Run"
 * button's terminal streaming) -- needed to isolate printVal's own output
 * from the fixed vm.cpp banner (`VM starting for
 * .../execution started.../res: <code>/stop/...`) afterwards. */
// onProgress (optional): gets the new output each time a line
// `@@begin N`/`@@end N` is complete. Used for the notebook's lc cells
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





// What the image did at the last REPL line (for tests).
// Did the last line run on the image (then `resN` is a snapshot there).

// The resN that are snapshots in the repl instance and that expired because
// the instance itself died (a wasm trap, 7 October 2026: after `5`, `1 / 0`
// made `res0 + 1` silently a recomputed value). The new instance knows
// nothing of that, so the worker keeps track of it.





// == Haskell cells in the browser (6 November 2026) ============================
// Haskell lite (haskell_lite/): the front end in Sapl+
// (haskell_lite/hs2spp.jvb). Until 30 November 2026
// the worker translated and ran all Haskell cells as one program here
// (HS_RUN); now it only translates them per cell (hsCells below) and the
// notebook runs them in its :nb session. There is no MicroHs here to fall
// back on: what Haskell lite does not know gives a message.
let hliteFiles = null;
async function hliteLoad() {
  if (hliteFiles) return hliteFiles;
  const get = async (name, binary) => {
    const res = await fetch("../haskell_lite/" + name + "?v=" + Date.now());
    if (!res.ok) throw new Error("haskell_lite/" + name + " not found");
    return binary ? new Uint8Array(await res.arrayBuffer()) : await res.text();
  };
  hliteFiles = { hs2spp: await get("hs2spp.jvb", true), types: await get("hprelude_types.hs", false), inter: await get("hnb_display.spp", false) };
  // the parsed Prelude (hs2spp's cache; without it hs2spp parses the Prelude)
  try { hliteFiles.pack = await get("hprelude_types.pack", true); } catch (_) { hliteFiles.pack = null; }
  return hliteFiles;
}

// The library modules (haskell_lite/lib/, as in the repo:
// Data.Array, Numeric, System.Time, System.Random, ...), fetched once when a
// Haskell cell imports something: { "/haskell_lite/lib/X/Y.hs": text }.
// hs2spp reads only the ones the cells import (usermodules.spp); the list
// comes from manifest.json (sync_from_repo.js copies the whole tree).
let hliteLibPromise = null;
function hliteLib() {
  if (!hliteLibPromise) {
    hliteLibPromise = (async () => {
      const res = await fetch("../manifest.json?v=" + Date.now());
      if (!res.ok) throw new Error("manifest.json not found");
      const paths = [];
      const walk = (items) => { for (const it of items || []) { if (it.type === "directory") walk(it.children); else if (/^haskell_lite\/lib\/.*\.hs$/.test(it.path)) paths.push(it.path); } };
      walk((await res.json()).tree);
      const files = {};
      await Promise.all(paths.map(async (p) => {
        const r = await fetch("../" + p + "?v=" + Date.now());
        if (r.ok) files["/" + p] = await r.text();
      }));
      return files;
    })().catch((err) => { hliteLibPromise = null; throw err; });
  }
  return hliteLibPromise;
}

// The output of a VM run: { ok, body } -- ok when the program reached
// "res: N" (body: what came before), otherwise body = the message (up to "stop").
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
  const files = { "/Nb.hs": source, "/haskell_lite/hprelude_types.hs": f.types, "/haskell_lite/hnb_display.spp": f.inter };
  if (f.pack) files["/haskell_lite/hprelude_types.pack"] = f.pack;
  if (/^import\s/m.test(source)) Object.assign(files, await hliteLib());
  const v = hliteVmOutput(await runJmvmCapture(f.hs2spp, files, "/Nb.hs\n"));
  if (!v.ok) {
    // `line 5 in haskell_lite/lib/...` is a line of a library module
    const r = v.body.match(/line (\d+)(?!\d| in )/);
    const pos = /^(type error|expected|unknown)/.test(v.body) && r && Number(r[1]) < 1000000 ? `Nb.hs:${r[1]}:1: ` : "";
    return { success: true, compileError: pos + v.body };
  }
  return { success: true, output: v.body, ms: Math.round(performance.now() - t0) };
}

// == retag2wasm: Sapl to WebAssembly in the browser (24 November 2026) ========
// For the page sapl2wasm.html.
// Since 5 December 2026 on Toolchain v2: core.jvb to Retag, then the v2
// generator codegen.jvb (mode mk, mt or mt-tr) in a fresh VM instance: retag
// -> .wasm + .json (the same .json as sapl2c, the .wasm a few bytes smaller).
// Then WebAssembly.compile and run against the runtime (r2w/rt.js + rt.wasm,
// rt.h of sapl2c through emcc) with r2w/r2w_laad.js. The generator knows no
// try/catch and no float literals (it stops with a message); a program that
// goes too deep for the browser's stack gives a RangeError (V8, JSC) or
// InternalError (SpiderMonkey).
let codegenBytecode = null, r2wRuntime = null, r2wLoadPromise = null;

// == Fixed URLs for the files of retag2wasm ==
// The three stamps (r2w/BRON.txt, nb_base.BRON.txt, tools.BRON.txt) name the
// sha256 of every built file. That hash (and not Date.now()) goes along as
// ?v=, so the browser takes the ~20 MB of wasm from its HTTP cache as long as
// the file has not changed (and Chrome then also reuses its compiled code of
// compileStreaming). Only the small stamps themselves are always fetched
// fresh. A file without a hash in a stamp: Date.now().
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
// fetch + compile; in the browser through compileStreaming (faster, and
// Chrome then keeps the machine code with the cached response), otherwise from the bytes
async function r2wCompileUrl(file) {
  const res = await fetch(await r2wUrl(file));
  if (!res.ok) throw new Error(`engine/r2w/${file} not found`);
  if (typeof WebAssembly.compileStreaming === "function" && typeof Response !== "undefined" && res instanceof Response) {
    const reserve = res.clone();
    try { return await WebAssembly.compileStreaming(res); }
    catch (_) { return WebAssembly.compile(await reserve.arrayBuffer()); }  // e.g. no application/wasm
  }
  return WebAssembly.compile(await res.arrayBuffer());
}
async function r2wFetchTxt(file) {
  const res = await fetch(await r2wUrl(file));
  if (!res.ok) throw new Error(`engine/r2w/${file} not found`);
  return res.text();
}

// only the runtime (rt.js, r2w_laad.js, rt.wasm): enough for the notebooks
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
// codegen.jvb of Toolchain v2
function r2wLoad() {
  if (r2wRuntime && codegenBytecode) return Promise.resolve(r2wRuntime);
  if (r2wLoadPromise) return r2wLoadPromise;
  r2wLoadPromise = (async () => {
    try {
      needCore();
      codegenBytecode = await fetchEngine("codegen");
      if (!codegenBytecode) throw new Error("engine/codegen.jvb not found");
      return await r2wLoadRuntime();
    } catch (err) {
      r2wLoadPromise = null;
      throw err;
    }
  })();
  return r2wLoadPromise;
}

// Answer: { success, stage (where it went wrong: imports, gen1, generator,
// compile, run), message, output, res, ms: {gen1, generator, compile, run},
// wasmSize, wasm (the bytes, for the download button), stackOverflow, foutSoort }.
// compileOnly: stop after the generator, with wasm and meta (the .json) in the
// answer: sapl2wasm.html runs the module in the page itself, because a
// worker's stack is smaller in Chrome and Safari (in a worker only 5 of the
// 13 benchmarks got through in Chromium, 24 November 2026).
// cps: the continuation form (its own stack in the module's memory, target *.k.wasm):
// does not get stuck on the browser's stack, but is slower (much so in Safari); so it
// can simply run in the worker. A program that goes too deep gives ownStackFull (EigenStackVol).
// tramp: the same own stack, but with a trampoline instead of tail calls (target
// *.t.wasm): in Safari (JavaScriptCore) ~2x faster, in Chrome and Firefox 3-7x slower
// (experiments/sapl2c/wasm/r2w/trampoline/README.md).
async function compileWasm(source, srcPath, stdinText, strictness, compileOnly = false, cps = false, runs = 1, tramp = false) {
  if (!isInitialized) throw new Error("JMVM engine is not initialized.");
  const rt = await r2wLoad();
  const ms = {};
  let flattened;
  try { flattened = await resolveImports(source, srcPath); }
  catch (err) { return { success: false, stage: "imports", message: err.message, ms }; }
  // 1. source -> retag: core.jvb (Toolchain v2). ms.gen1 is the time of
  // this step (the name from before v2; the page shows "→ Retag").
  let t = performance.now();
  const retag = await runCoreStage(flattened, "/tmp/r2w_prog.cfp", "retag", "/tmp/r2w_prog.retag.txt", [], [], strictness ? "" : "no-strict");
  ms.gen1 = Math.round(performance.now() - t);
  if (!retag.success) return { success: false, stage: "gen1", message: retag.output, ms };
  // 2. the generator: retag -> .wasm + .json. codegen's modes: mk direct, mt
  // own stack with tail calls (.k), mt-tr own stack with a trampoline (.t);
  // stdin: input, output, meta, mode, ext (none).
  t = performance.now();
  const out = [];
  const target = tramp ? "/out.t.wasm" : cps ? "/out.k.wasm" : "/out.wasm";
  const input = "/in.retag.txt\n" + target + "\n/out.json\n" + (tramp ? "mt-tr" : cps ? "mt" : "mk") + "\n\n";
  let ip = 0;
  const vm = await createJMVMModule({
    noInitialRun: true,
    locateFile: (p, prefix) => (p.endsWith(".wasm") ? JMVM_WASM : (prefix || "") + p),
    stdin: () => (ip < input.length ? input.charCodeAt(ip++) : null),
    stdout: (c) => out.push(String.fromCharCode(c)),
    stderr: (c) => out.push(String.fromCharCode(c))
  });
  vm.FS.writeFile("/prog.jvb", codegenBytecode);
  vm.FS.writeFile("/in.retag.txt", retag.content);
  try { vm.callMain(["/prog.jvb"]); } catch (_) {}
  let wasm = null, meta = null;
  try { wasm = vm.FS.readFile(target); meta = JSON.parse(vm.FS.readFile("/out.json", { encoding: "utf8" })); } catch (_) {}
  ms.generator = Math.round(performance.now() - t);
  if (!wasm || !meta) {
    // the VM's banner removed; what is left is the generator's message
    const text = out.join("").replace(/^[\s\S]*?execution started[^\n]*\n/, "").replace(/\n?(res:|stop)[\s\S]*$/, "").trim();
    return { success: false, stage: "generator", message: text || "the generator wrote no wasm", ms };
  }
  if (compileOnly) return { success: true, stage: null, ms, wasmSize: wasm.length, wasm, meta };
  // 3. compiling by the engine (V8 compiles lazily: the real cost is in the run)
  t = performance.now();
  let mod;
  try { mod = await WebAssembly.compile(wasm); }
  catch (err) { return { success: false, stage: "compile", message: String(err && err.message || err), ms, wasmSize: wasm.length }; }
  ms.compile = Math.round(performance.now() - t);
  // 4. run
  // runs: run this many times (each a fresh instance) and take the fastest time; stops at an error
  let x = null;
  for (let i = 0; i < Math.max(1, runs); i++) {
    const y = await draaiR2w(rt, mod, meta, { stdin: stdinText || "", bestanden: {}, uitPad: null });
    if (y.fout) { x = y; ms.run = Math.round(y.ms); break; }
    if (!x || y.ms < ms.run) ms.run = Math.round(y.ms);
    if (!x) x = y;
  }
  // the runtime ends with "tijd .. ms, gc .., heap .." (stderr); that line is not part of the program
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

// == Incremental Wasm notebook (`?engine=r2w`) ==================================
// Runs next to `nbRun`/`nbMsg` (the JMVM REPL) without changing anything there.
// The base module `nb_base` (stdlib, stddyn, D, G, notebook_glue) is loaded
// once; the 4 compiler tools (`tool_driver`, `tool_typecheck`,
// `tool_saplcomp_module`, `tool_sapl2c`) run as incremental Wasm modules
// themselves, in one fixed `nbR2wCompilerSession`. Every notebook cell and
// every imported library is compiled to incremental Wasm on its own and
// loaded into `nbR2wSession` (`maakSessie`).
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
  // one promise at a time: nbR2wWarm and a first NB_RUN must not each build a session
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

// Time per compile step (ms), back to zero per NB_RUN; goes along in `ms.prof`.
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
  sess.errors();   // only what this call writes goes with a trap
  let argRoot = 0, resRoot = 0;
  try {
    argRoot = sess.rootString(argStr);
    resRoot = sess.call(mod, fnName, [argRoot]);
    const rc = sess.getInt(resRoot);
    const output = sess.output().join("\n");
    nbR2wProfAdd(NB_R2W_PROF_STAP[fnName] || fnName, performance.now() - tP0);
    return { rc, output };
  } catch (err) {
    // what the runtime wrote to stderr before it stopped (rt_fail: "error: out of memory ...")
    let why = "";
    try { why = sess.errors().join("\n").trim(); } catch (_) {}
    nbR2wCompilerSession = null;
    if (why && err && typeof err === "object") err.message = `${why} (${fnName}: ${err.message})`;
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
    throw new Error(nbR2wCleanVmText(output) || "preprocessing failed");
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
    throw new Error(nbR2wCleanVmText(output) || "saplcomp_module failed");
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
    // @@prune: only the definition cells the expression/type cells of this run
    // need (transitively) (choosing between JMVM and Wasm per cell)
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

// Compile .retag.txt (+ merged typedefs of dependencies) with tool_sapl2c in
// nbR2wCompilerSession to incremental Wasm (.mk.wasm or .mt.wasm + .json).
// defsList: the defs of nb_base, libraries and earlier cells; sapl2c gets them as
// the arity of the external names (otherwise `f 4` goes wrong when f is a CAF holding a function)
async function nbR2wRetagToWasm(retagText, allTypedefsList, mode, defsList = []) {
  const rtLines = retagText.split("\n").filter((l) => l.trim() !== "");
  const adtsOut = [];
  const seenType = new Set();
  const addAdt = (l) => {
    const key = l.split("=")[0].trim();
    if (!seenType.has(key)) { seenType.add(key); adtsOut.push(l); }
  };
  // ::list always first, followed by nb_base + loaded modules, then own ADTs
  for (const l of allTypedefsList) if (l.startsWith("::list ")) addAdt(l);
  for (const l of allTypedefsList) if (l.startsWith("::") && !l.startsWith("::__Char")) addAdt(l);
  const fnLines = [];
  for (const l of rtLines) {
    if (l.startsWith("::")) addAdt(l);
    else fnLines.push(l);
  }
  // Only ADTs this module names (plus ::list and its own ADTs): sapl2c makes
  // constructor functions for every ADT passed (with t_/a_/s_ variants); those
  // of Display/Graphics/... are already in nb_base. Saves ~500 wasm functions per cell.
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
    throw new Error(nbR2wCleanVmText(output) || "sapl2c gave no module");
  }
  // diagnosis (only tests in Node set this): what went in and what came out
  if (typeof self.nbR2wDump === "function") self.nbR2wDump(combined, wasmBytes, meta);
  const tW0 = performance.now();
  const wasmMod = await WebAssembly.compile(wasmBytes);
  nbR2wProfAdd("wasmCompile", performance.now() - tW0);
  nbR2wProfAdd("wasmBytes", wasmBytes.length);
  return { wasmMod, meta };
}

// Takes only the own ADTs and functions (+ reachable driver helper functions)
// from driver.jmvm's output; what is already in `nb_base` or loaded libraries is dropped.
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
      // lifted helper functions (__lam_/__let_/__pat_/__zf_/__apN) only when something reaches them:
      // the driver also lifts the lambdas of imported libraries (with a tag per
      // run), and those are already in nb_base or the library module.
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
  // Load only modules that carry functions or types (with only imports there is nothing to load)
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
  // Topological order of all needed (not built-in) libraries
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
  // `any`: mutual dependencies -> Tarjan SCC -> topological order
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
  // Tarjan yields SCCs in reverse topological order already (dependencies first!)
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

  // 1. Collect imports & data files from the whole notebook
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

  // tbl for nbCellI: "<lowCanon> <Alias> ..."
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

  // @@prune: which units the expression/type cells need transitively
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

  const activeUnits = []; // compiled/valid units so far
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
        out.push(`@@deferror ${c.cellId} skipped because of an error in a cell it depends on`);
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
        if (definedGlobalNames.has(nm)) { dupMsg = `'${nm}' is already defined in an earlier cell`; break; }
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

  // 3. Typechecking for Bool detection, @@def types, @@typewarn and @@type cells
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
    // If one expression or type cell had a syntax error, the whole parse failed;
    // then fall back to defs only + checking one by one, so valid cells still get types.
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
      // Keep in the cache for a later @@defsall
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
    sess.errors();
    if (onProgress) onProgress(`@@begin ${ec.n}\n`);
    let rRoot;
    try {
      rRoot = sess.call(compiled.modHandle, fnGo, []);
    } catch (err) {
      runMs += Math.round(performance.now() - tR0);
      let partial = sess.output().join("\n");
      // what the runtime wrote to stderr before it stopped (rt_fail: "error: ...")
      try { const why = sess.errors().join("\n").trim(); if (why) partial = partial ? `${partial}\n${why}` : why; } catch (_) {}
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

// == Engine "auto": choosing between JMVM and Wasm per cell (28 November 2026) ==
// The JMVM runs everything except the hot expression cells; r2w runs those
// (with @@prune: only the definitions they need). The blocks @@begin n ..
// @@end n of r2w go into the JMVM's output; every cell keeps its own n (the
// worker filters the input itself), so the page notices nothing. A cell gets
// hot when it computed longer than NB_AUTO_DREMPEL_MS on the JMVM (or an
// interactive cell that needed longer than NB_AUTO_TIK_MS per step), or with
// `// @wasm` as its first line; never with `// @jmvm` or with reflection. A
// hot cell that does not finish in r2w runs on the JMVM right away; after a
// trap in r2w, or when the JMVM does finish it, it no longer goes to r2w
// afterwards (not even with @wasm). Remembered only in the session (not in
// the notebook).
const NB_AUTO_DREMPEL_MS = 300;
const NB_AUTO_TIK_MS = 8;
const nbAuto = {
  hot: new Set(),       // cell ids that go to r2w
  noWasm: new Set(),    // cell ids that failed in r2w and not on the JMVM
  tokEngine: new Map(), // key of an interactive cell -> "r2w"
  tokCell: new Map(),   // sleutel -> cel-id
};
const NB_AUTO_REFLECTIE = /lookup\s*"@|\btypeId\b|\bfuncAddr\b|\bcodehash\b|@meta:/;

// the input in blocks: a header line (@@...) with the lines after it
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
  const first = (src.split("\n").find((l) => l.trim() !== "") || "").trim();
  if (/^\/\/\s*@jmvm\b/.test(first)) return false;
  if (NB_AUTO_REFLECTIE.test(src) || nbAuto.noWasm.has(cellId)) return false;
  if (/^\/\/\s*@wasm\b/.test(first)) return true;
  return nbAuto.hot.has(cellId);
}

// from an output the blocks @@begin n .. @@end n of the numbers in `ns`;
// a block without @@end counts as unfinished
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

// keys of interactive cells in a block (the line after @@interactive)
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

  // 1. the JMVM: everything except the hot expression cells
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

  // 2. r2w: only the hot cells, with the definitions they need
  const wInput = nbAutoText([{ head: modeLine, lines: [] }, { head: "@@prune", lines: [] }, ...defBlocks, ...hot.map((e) => e.block)]);
  let rW;
  try { rW = await nbR2wRun(wInput, null); }
  catch (err) { rW = { output: "", trapped: true, restarted: true }; nbR2wSession = null; }
  const hotNs = new Set(hot.map((e) => e.n));
  const wTaken = nbAutoTake(rW.output || "", hotNs);
  const done = [], fallback = [];
  for (const e of hot) {
    const b = wTaken.get(e.n);
    if (b && b.ended) done.push(b); else fallback.push(e);
  }
  for (const b of done) {
    for (const t of nbAutoToks(b.lines)) { nbAuto.tokEngine.set(t, "r2w"); nbAuto.tokCell.set(t, nToCell.get(b.n)); }
  }
  // 3. fall back: what r2w did not finish, on the JMVM (the definitions are there already)
  const extra = [...done];
  if (fallback.length) {
    const fInput = nbAutoText([{ head: modeLine, lines: [] }, ...defBlocks, ...fallback.map((e) => e.block)]);
    const rF = await nbRun(fInput, null);
    const fTaken = nbAutoTake(rF.output, new Set(fallback.map((e) => e.n)));
    // only the first cell r2w did not finish can be the cause; the cells
    // after it simply did not run after a trap
    const culprit = fallback.reduce((a, e) => (a && a.n < e.n ? a : e), null);
    for (const e of fallback) {
      const b = fTaken.get(e.n);
      if (!b) continue;
      extra.push(b);
      // after a trap (heap or stack full in r2w; the JMVM catches that per cell) always,
      // after an ordinary error only when the JMVM does finish the cell
      if (e === culprit && (b.ended || rW.trapped)) nbAuto.noWasm.add(e.cellId);
      for (const t of nbAutoToks(b.lines)) nbAuto.tokCell.set(t, e.cellId);
    }
    if (rF.trapped) result.trapped = true;
  }
  if (onProgress && extra.length) onProgress(extra.flatMap((b) => b.lines).join("\n") + "\n");
  result.output = nbAutoMerge(rJ.output, extra.sort((a, b) => a.n - b.n));
  result.restarted = result.restarted || !!rW.restarted;
  result.ms = rW.ms || null;
  result.auto = { wasm: done.map((b) => nToCell.get(b.n)), fallback: fallback.map((e) => e.cellId), hot: [...nbAuto.hot] };
  return result;
}

// an event of an interactive cell to the engine that runs it; if a step on
// the JMVM takes longer than NB_AUTO_TIK_MS, the cell gets hot (at the next
// run, when the cell starts again)
async function nbAutoMsg(tok, event) {
  if (nbAuto.tokEngine.get(tok) === "r2w") return { ...(await nbR2wMsg(tok, event)), engine: "wasm", hot: true };
  const t0 = performance.now();
  const r = await nbMsg(tok, event);
  const c = nbAuto.tokCell.get(tok);
  if (c !== undefined && /^tick\b/.test(event) && performance.now() - t0 > NB_AUTO_TIK_MS) nbAuto.hot.add(c);
  return { ...r, engine: "jmvm", hot: c !== undefined && nbAuto.hot.has(c) };
}

async function nbR2wMsg(tok, event) {
  if (!nbR2wSession) return { trapped: false, output: "@@error the Wasm session is not active\n", saved: [] };
  const w = nbR2wSession.widgets.get(tok);
  if (!w) return { trapped: false, output: "@@error interactive cell no longer active\n", saved: [] };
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
  // lazily loaded JMVM (INIT with lazyJmvm): load it first when this message needs it
  if (jmvmLazyData && !jmvmModule && needsJmvm(msg)) {
    try { await ensureJmvm(); }
    catch (err) { console.error("loading the JMVM failed: " + err.message); }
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
      // the notebook's lc cells: lc_repl/lc_repl.jmvm with all lc lines as
      // stdin (notebook_core.js's lcInput/parseLcOutput).
      try {
        if (!lcReplBytecode) {
          const res = await fetch("../lc_repl/lc_repl.jmvm");
          if (!res.ok) throw new Error("lc_repl/lc_repl.jmvm not found: this site has no λ-calculus REPL");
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
      // The REPL in Sapl (rsEval above). `files`: files the interface
      // already has (e.g. :load of an open tab), first into the engine's
      // file system.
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

    // Warming up: start the REPL and run an empty notebook, so the output
    // layer with display and graphics is loaded already before the first
    // real run comes (which reuses them, as a second run does). No answer;
    // if it fails, the first run simply starts fresh.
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
        // the sessions again; which cells are hot stays (that is knowledge about the cells)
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
      // :save: the REPL in Sapl writes the session in its own file system;
      // the text goes back (the interface opens it as a new tab, as in the
      // current REPL).
      try {
        const path = "repl_sapl/gen/websapl_save.cfp";
        const r = await rsEval(":save " + path);
        if (r.restarted || !rsInstance) throw new Error("saving failed");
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
