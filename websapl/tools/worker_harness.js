// A shared Node environment for websapl/engine/worker.js (without a
// browser): loads the worker with minimal importScripts/fetch/postMessage
// shims and gives `call(msg)` (sends a message, waits for the answer with
// the same id) and `init()`. Used by repl_test.js and modules_test.js.
const fs = require("fs");
const path = require("path");
const vm = require("vm");
// Node 26 sometimes hangs in process.exit: it waits for a V8 worker thread
// stuck in the concurrent baseline compiler (Sparkplug), a deadlock at
// shutdown. Seen 5 December 2026 in notebook_nb_test.js (all checks passed,
// then no exit). Compiling baseline code on the main thread avoids it.
require("v8").setFlagsFromString("--no-concurrent-sparkplug");

const repo = path.resolve(__dirname, "..", "..");
const engineDir = path.join(repo, "websapl", "engine");
// (chdir is not possible in a worker_thread: then the main thread did it already)
if (process.cwd() !== engineDir) process.chdir(engineDir);

// == A minimal worker environment ===========================================
const pending = new Map();
let initResolve;
global.self = global;
global.postMessage = (m) => {
  if (m.type === "INIT_DONE") return initResolve && initResolve();
  if (m.id !== undefined && pending.has(m.id)) {
    const p = pending.get(m.id);
    if (p.want && m.type !== p.want) return;  // bv. NOTEBOOK_PROGRESS vóór NOTEBOOK_RESULT
    p.resolve(m); pending.delete(m.id);
  }
};
global.importScripts = (p) => {
  const file = path.join(engineDir, p.split("?")[0]);
  // jmvm.js (the VM) or jvbtool.js (the tool wasm): the factory in it.
  const code = fs.readFileSync(file, "utf8") +
    "\n;if (typeof createJMVMModule !== 'undefined') globalThis.createJMVMModule = createJMVMModule;" +
    "\n;if (typeof createJvbTool !== 'undefined') globalThis.createJvbTool = createJvbTool;" +
    // retag2wasm (sapl2wasm.html): the runtime r2w/rt.js and the loader r2w/r2w_laad.js
    "\n;if (typeof maak_rt !== 'undefined') globalThis.maak_rt = maak_rt;" +
    "\n;if (typeof draaiR2w !== 'undefined') globalThis.draaiR2w = draaiR2w;" +
    "\n;if (typeof maakSessie !== 'undefined') globalThis.maakSessie = maakSessie;" +
    "\n;if (typeof EigenStackVol !== 'undefined') globalThis.EigenStackVol = EigenStackVol;";
  // Strip the cache buster (`?v=...`): a URL in the browser, a path here.
  const strip = (f) => (typeof f === "string" ? f.split("?")[0] : f);
  const fsShim = { ...fs, readFileSync: (f, ...rest) => fs.readFileSync(strip(f), ...rest) };
  const req = (m) => (m === "node:fs" || m === "fs" ? fsShim : require(m));
  new Function("require", "__dirname", "__filename", code)(req, engineDir, file);
};
// First as in the browser (relative to engine/); then the repo root, for
// test modules that are not in websapl/ (e.g. preprocess/tests/).
global.fetch = async (url) => {
  let file = path.resolve(engineDir, url.split("?")[0]);
  if (!fs.existsSync(file) && url.startsWith("../")) file = path.resolve(repo, url.slice(3).split("?")[0]);
  if (!fs.existsSync(file)) return { ok: false };
  const buf = fs.readFileSync(file);
  return {
    ok: true,
    text: async () => buf.toString("utf8"),
    arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
  };
};
vm.runInThisContext(fs.readFileSync(path.join(engineDir, "worker.js"), "utf8"), { filename: "worker.js" });

let seq = 0;
// `want`: optionally the message type to wait for (other messages with the
// same id, such as progress reports, are skipped).
function call(msg, want) {
  return new Promise((resolve) => {
    const id = ++seq;
    pending.set(id, { resolve, want });
    self.onmessage({ data: { ...msg, id } });
  });
}

// data: extra fields for INIT (e.g. { lazyJmvm: true })
const init = (data = {}) => new Promise((r) => { initResolve = r; self.onmessage({ data: { type: "INIT", ...data } }); });

module.exports = { call, init, repo };
