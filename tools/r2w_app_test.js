// Toets voor de losse apps (websapl/tools/build_r2w_app.js + websapl/apps/app.html):
// bouwt wasm_simulatie en wasm_snelheid, laadt ze in Node zoals app.html doet
// (alleen rt, nb_base en de app-modules; geen worker, geen JMVM), in beide
// smaken (mk en mt), en vergelijkt elke cel met het notebook op de JMVM.
// Voor de interactieve cel: dezelfde reeks gebeurtenissen via nbR2wStep.
//   node websapl/tools/r2w_app_test.js   (vanuit de repo-root)
"use strict";
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const repo = path.resolve(__dirname, "..", "..");
const U = path.join(repo, "websapl", "engine", "r2w");
const NB = require(path.join(repo, "websapl", "js", "notebook_core.js"));
const { maakSessie } = require(path.join(repo, "experiments", "sapl2c", "wasm", "r2w", "r2w_laad.js"));

let fail = 0;
const check = (ok, l, d) => { console.log(`${ok ? "ok  " : "FOUT"}  ${l}`); if (!ok) { fail = 1; if (d) console.log("      " + d); } };
const norm = (bl) => JSON.stringify((bl || []).map((b) => (b.kind === "interactive" ? { kind: b.kind, content: b.content.replace(/^\S+/, "TOK") } : b)));
const blokken = (tekst) => { const c = Object.values(NB.parseOutput(tekst).cells)[0]; return c ? c.blocks || [] : []; };
const EVENTS = ["tick\t80", "tick\t160", "click\t0.1\t0.1", "key\t ", "key\tn", "key\t2", "tick\t240"];

async function referentie(nb) {
  // het notebook op de JMVM (de worker in een eigen proces), plus dezelfde gebeurtenissen
  const code = `
    const path = require("path"); const fs = require("fs");
    const H = require(${JSON.stringify(path.join(__dirname, "worker_harness.js"))});
    const NB = require(${JSON.stringify(path.join(repo, "websapl/js/notebook_core.js"))});
    (async () => {
      await H.init();
      const cells = NB.parseNotebook(fs.readFileSync(${JSON.stringify(path.join(repo, nb))}, "utf8"));
      const g = NB.generateNbInput(cells, null, "any");
      const r = await H.call({ type: "NB_RUN", input: g.input, engine: "jmvm" }, "NB_RESULT");
      const p = NB.parseNbOutput(r.output);
      const uit = {};
      for (const e of g.exprCells) {
        const c = p.cells[e.n]; uit[e.cell] = { blocks: c ? c.blocks : null, msgs: [] };
        const ib = c && c.blocks && c.blocks[0] && c.blocks[0].kind === "interactive" ? c.blocks[0] : null;
        if (ib) for (const ev of ${JSON.stringify(EVENTS)}) {
          const m = await H.call({ type: "NB_MSG", tok: ib.content.split(/\\s+/)[0], event: ev, engine: "jmvm" }, "NB_MSG_RESULT");
          const pc = Object.values(NB.parseOutput(m.output).cells)[0];
          uit[e.cell].msgs.push(pc ? pc.blocks : []);
        }
      }
      fs.writeFileSync(process.argv[1], JSON.stringify(uit)); process.exit(0);
    })();`;
  // via een bestand: process.exit wacht niet tot een pijp leeg is (64 KB)
  const tmp = path.join(require("os").tmpdir(), `r2w_app_ref_${process.pid}.json`);
  execFileSync(process.execPath, ["-e", code, tmp], { cwd: repo, stdio: ["ignore", "ignore", "inherit"] });
  const ref = JSON.parse(fs.readFileSync(tmp, "utf8"));
  fs.unlinkSync(tmp);
  return ref;
}

(async () => {
  for (const nb of ["notebooks/wasm_simulatie.spp", "notebooks/wasm_snelheid.spp"]) {
    const naam = path.basename(nb, ".spp");
    console.log(execFileSync(process.execPath, [path.join(__dirname, "build_r2w_app.js"), nb], { cwd: repo }).toString().trim());
    const app = JSON.parse(fs.readFileSync(path.join(repo, "websapl", "apps", naam, "app.json"), "utf8"));
    const ref = await referentie(nb);
    for (const smaak of ["mk", "mt"]) {
      const deel = app[smaak];
      const rt = { create: require(path.join(U, "rt.js")), module: await WebAssembly.compile(fs.readFileSync(path.join(U, "rt.wasm"))) };
      const sess = await maakSessie(rt, {});
      const base = await sess.laadModule(await WebAssembly.compile(fs.readFileSync(path.join(U, `nb_base.${smaak}.wasm`))),
        JSON.parse(fs.readFileSync(path.join(U, `nb_base.${smaak}.json`), "utf8")));
      for (const lib of app.libs || []) await sess.laadModule(await WebAssembly.compile(fs.readFileSync(path.join(U, "libs", `${lib}.${smaak}.wasm`))), JSON.parse(fs.readFileSync(path.join(U, "libs", `${lib}.${smaak}.json`), "utf8")));
      const handles = [];
      for (const m of deel.modules) handles.push(await sess.laadModule(await WebAssembly.compile(fs.readFileSync(path.join(repo, "websapl", "apps", naam, m.wasm))), m.meta));
      let diff = [];
      for (const c of deel.cells) {
        sess.output();
        let w = sess.call(handles[c.mod], c.fn, []);
        const bl = blokken(sess.output().join("\n"));
        if (norm(bl) !== norm(ref[c.cell].blocks)) diff.push(`cel ${c.cell}: ${norm(bl).slice(0, 100)} | ${norm(ref[c.cell].blocks).slice(0, 100)}`);
        if (bl[0] && bl[0].kind === "interactive") {
          EVENTS.forEach((ev, k) => {
            const e = sess.rootString(ev);
            sess.output();
            const nw = sess.call(base, "nbR2wStep", [w, e]);
            sess.rootFree(w); sess.rootFree(e); w = nw;
            const sb = blokken(sess.output().join("\n"));
            if (norm(sb) !== norm(ref[c.cell].msgs[k])) diff.push(`cel ${c.cell} na ${ev}: ${norm(sb).slice(0, 80)} | ${norm(ref[c.cell].msgs[k]).slice(0, 80)}`);
          });
        }
        sess.rootFree(w);
      }
      check(diff.length === 0, `${naam} (${smaak}): ${deel.cells.length} cellen${deel.cells.some((c) => ref[c.cell].msgs.length) ? ` en ${EVENTS.length} gebeurtenissen` : ""} gelijk aan het notebook op de JMVM, zonder JMVM of compiler`, diff.join("\n      "));
    }
  }
  process.exit(fail);
})().catch((e) => { console.error(e); process.exit(1); });
