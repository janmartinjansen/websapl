// Gedeelde Node-omgeving voor websapl/engine/worker.js (zonder browser):
// laadt de worker met minimale importScripts/fetch/postMessage-shims en
// geeft `call(msg)` (stuurt een bericht, wacht op het antwoord met hetzelfde
// id) en `init()`. Gebruikt door repl_test.js en modules_test.js. Uit
// repl_test.js gehaald op 5 oktober 2026.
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
// (in een worker_thread kan chdir niet: dan heeft de hoofdthread het al gedaan)
if (process.cwd() !== engineDir) process.chdir(engineDir);

// == Een minimale worker-omgeving ============================================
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
  // jmvm.js (de VM) of jvbtool.js (de tool-wasm): de fabriek die erin staat.
  const code = fs.readFileSync(file, "utf8") +
    "\n;if (typeof createJMVMModule !== 'undefined') globalThis.createJMVMModule = createJMVMModule;" +
    "\n;if (typeof createJvbTool !== 'undefined') globalThis.createJvbTool = createJvbTool;" +
    // retag2wasm (sapl2wasm.html): de runtime r2w/rt.js en de lader r2w/r2w_laad.js
    "\n;if (typeof maak_rt !== 'undefined') globalThis.maak_rt = maak_rt;" +
    "\n;if (typeof draaiR2w !== 'undefined') globalThis.draaiR2w = draaiR2w;" +
    "\n;if (typeof maakSessie !== 'undefined') globalThis.maakSessie = maakSessie;" +
    "\n;if (typeof EigenStackVol !== 'undefined') globalThis.EigenStackVol = EigenStackVol;";
  // Cache-buster (`?v=...`) strippen: in de browser een URL, hier een pad.
  const strip = (f) => (typeof f === "string" ? f.split("?")[0] : f);
  const fsShim = { ...fs, readFileSync: (f, ...rest) => fs.readFileSync(strip(f), ...rest) };
  const req = (m) => (m === "node:fs" || m === "fs" ? fsShim : require(m));
  new Function("require", "__dirname", "__filename", code)(req, engineDir, file);
};
// Eerst zoals in de browser (relatief aan engine/); daarna de repo-root,
// voor testmodules die niet in websapl/ staan (bv. preprocess/tests/).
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
// `want`: optioneel het berichttype waarop gewacht wordt (andere berichten
// met hetzelfde id, zoals voortgangsmeldingen, worden overgeslagen).
function call(msg, want) {
  return new Promise((resolve) => {
    const id = ++seq;
    pending.set(id, { resolve, want });
    self.onmessage({ data: { ...msg, id } });
  });
}

// data: extra velden voor INIT (bv. { lazyJmvm: true })
const init = (data = {}) => new Promise((r) => { initResolve = r; self.onmessage({ data: { type: "INIT", ...data } }); });

module.exports = { call, init, repo };
