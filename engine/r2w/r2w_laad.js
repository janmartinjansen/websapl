// r2w_laad.js -- runtime (rt_wasm.c via emcc) + programma (sapl_naar_wasm.py) samen laden en
// draaien; voor node en de browser (proef retag2wasm, 20 nov 2026, README.md hier).
//
//   const { draaiR2w, maakSessie } = require("./r2w_laad.js")
//   x = await draaiR2w(rt, progModule, meta, io)       // klassiek: één programma per sessie
//   s = await maakSessie(rt, io)                       // incrementeel: meerdere modules + opruimen
//
// De voortzettingsvorm (R2W_CPS, *.k.wasm) houdt de aanroepstack in het geheugen van de module;
// boven de grens env.kspl roept het programma env.kover aan, en dat gooit deze fout.
class EigenStackVol extends Error {}

async function draaiR2w(rt, progModule, meta, io = null) {
  const uit = [], fouten = [];
  const invoer = io ? new TextEncoder().encode(io.stdin) : new Uint8Array(0);
  let ip = 0, inst = null;
  const exnTag = new WebAssembly.Tag({ parameters: [] });
  const t0 = performance.now();
  const m = await rt.create({
    noInitialRun: true,
    instantiateWasm: (imp, klaar) => { WebAssembly.instantiate(rt.module, imp).then((i) => { inst = i; klaar(i, rt.module); }); return {}; },
    print: (s) => uit.push(s), printErr: (s) => fouten.push(s),
    stdin: () => (ip < invoer.length ? invoer[ip++] : null),
    _r2wRaiseExn: () => { throw new WebAssembly.Exception(exnTag, []); },
    _r2wKover: () => { throw new EigenStackVol("the program's own stack is full"); },
  });
  const ex = inst.exports;
  const table = ex.__indirect_function_table;
  const tbase = table.length;
  table.grow(meta.table);
  const dbase = ex.malloc(meta.data + 16);
  const g = (v, t = "i32") => new WebAssembly.Global({ value: t }, v);
  const contab = ex.rt_contab();
  const rtImp = {};
  for (const k of Object.keys(ex)) if (k.startsWith("rt_")) rtImp[k] = ex[k];
  // R2W_TEL=1 (node): tel de aanroepen per runtimefunctie (via een JS-omhulsel: traag, alleen om te tellen)
  const tel = typeof process !== "undefined" && process.env && process.env.R2W_TEL ? {} : null;
  if (tel) for (const k of Object.keys(rtImp)) { const f = rtImp[k]; tel[k] = 0; rtImp[k] = (...a) => { tel[k]++; return f(...a); }; }
  // proef stacksegmenten (meta.seg): seg.call schort de huidige stack op en draait het doel
  // via de promising export run_seg op een verse stack
  let runSeg = null, nSeg = 0;
  const segImp = meta.seg ? { call: new WebAssembly.Suspending(async (...a) => { nSeg++; return await runSeg(...a); }) } : undefined;
  const p = await WebAssembly.instantiate(progModule, {
    ...(segImp ? { seg: segImp } : {}),
    rt: rtImp,
    env: { memory: ex.memory, table, tbase: g(tbase), dbase: g(dbase), hendp: g(ex.rt_hend_addr()),
           contab: g(contab), contab64: g(BigInt(contab | 1), "i64"), caftab: g(ex.rt_caftab()),
           exn: exnTag,
           ksplp: g(ex.rt_stack_lim_addr ? ex.rt_stack_lim_addr() : 0),
           kspl: g(ex.rt_stack_lim ? ex.rt_stack_lim() : 0),
           kover: () => { throw new EigenStackVol("the program's own stack is full"); } },
  });
  if (meta.seg) runSeg = WebAssembly.promising(p.exports.run_seg);
  if (typeof process !== "undefined" && process.env && process.env.R2W_TOON) console.error(JSON.stringify({ tbase, dbase, hendp: ex.rt_hend_addr(), contab, caftab: ex.rt_caftab() }));
  p.exports.init();
  if (io) for (const [pad, b] of Object.entries(io.bestanden || {})) { const d = pad.slice(0, pad.lastIndexOf("/")); if (d) m.FS.mkdirTree(d); m.FS.writeFile(pad, b); }
  const t1 = performance.now();
  // fout: de melding; foutSoort: de naam van wat er gegooid werd (RangeError, InternalError, ...),
  // om een stack-overflow te herkennen zonder op de tekst te gokken
  let fout = null, foutSoort = null;
  const vang = (e) => { fout = String(e && e.message || e); foutSoort = (e && e.constructor && e.constructor.name) || typeof e; };
  // R2W_JSPI=1 (of io.jspi): main op een eigen stack via WebAssembly.promising (proef)
  const jspi = meta.seg || (io && io.jspi) || (typeof process !== "undefined" && process.env && process.env.R2W_JSPI === "1");
  if (jspi) {
    try { await WebAssembly.promising(ex.main)(0, 0); }
    catch (e) { if (!(e && e.name === "ExitStatus")) vang(e); }
  } else {
    try { m.callMain([]); } catch (e) { vang(e); }
  }
  const t2 = performance.now();
  let uitBestand = null;
  if (io && io.uitPad) { try { uitBestand = m.FS.readFile(io.uitPad); } catch (_) {} }
  if (tel) console.error(JSON.stringify(Object.fromEntries(Object.entries(tel).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]))));
  return { nSeg, ms: t2 - t1, totaal: t2 - t0, uit, fouten, fout, foutSoort, uitBestand, geheugen: ex.memory.buffer.byteLength };
}

// Was de fout van draaiR2w een stack-overflow van de engine (niet een eigen fout van de
// runtime)? V8 en JavaScriptCore gooien een RangeError, SpiderMonkey een InternalError.
// de eigen stack van de voortzettingsvorm vol (zie EigenStackVol)
draaiR2w.isOwnStackFull = function (x) { return x.foutSoort === "EigenStackVol"; };

draaiR2w.isStackOverflow = function (x) {
  if (!x.fout) return false;
  if (x.foutSoort === "RangeError") return /call stack|stack size|too much recursion/i.test(x.fout);
  if (x.foutSoort === "InternalError") return /recursion/i.test(x.fout);
  return false;
};

// Incrementele sessie: meerdere losse wasm-modules tegen één gedeeld WebAssembly.Memory en één
// groeiende WebAssembly.Table laden, gebruiken, afschrijven en na gcollect() opruimen.
async function maakSessie(rt, io = null) {
  let uit = [], fouten = [];
  const invoer = io && io.stdin ? new TextEncoder().encode(io.stdin) : new Uint8Array(0);
  let ip = 0, inst = null;
  const exnTag = new WebAssembly.Tag({ parameters: [] });
  const m = await rt.create({
    noInitialRun: true,
    instantiateWasm: (imp, klaar) => { WebAssembly.instantiate(rt.module, imp).then((i) => { inst = i; klaar(i, rt.module); }); return {}; },
    print: (s) => uit.push(s),
    printErr: (s) => fouten.push(s),
    stdin: () => (ip < invoer.length ? invoer[ip++] : null),
    _r2wRaiseExn: () => { throw new WebAssembly.Exception(exnTag, []); },
    _r2wKover: () => { throw new EigenStackVol("the program's own stack is full"); },
  });
  const ex = inst.exports;
  ex.rt_session_init();
  const table = ex.__indirect_function_table;
  const rtImp = {};
  for (const k of Object.keys(ex)) if (k.startsWith("rt_")) rtImp[k] = ex[k];
  const g = (v, t = "i32") => new WebAssembly.Global({ value: t }, v);

  const freeTableBlocks = [];
  function allocTable(n) {
    if (n <= 0) return table.length;
    for (let i = 0; i < freeTableBlocks.length; i++) {
      const b = freeTableBlocks[i];
      if (b.len >= n) {
        const start = b.start;
        b.start += n;
        b.len -= n;
        if (b.len === 0) freeTableBlocks.splice(i, 1);
        return start;
      }
    }
    const start = table.length;
    table.grow(n);
    return start;
  }
  function freeTable(start, len) {
    if (len <= 0) return;
    for (let i = 0; i < len; i++) table.set(start + i, null);
    freeTableBlocks.push({ start, len });
    freeTableBlocks.sort((a, b) => a.start - b.start);
    for (let i = 1; i < freeTableBlocks.length; ) {
      const prev = freeTableBlocks[i - 1], cur = freeTableBlocks[i];
      if (prev.start + prev.len === cur.start) {
        prev.len += cur.len;
        freeTableBlocks.splice(i, 1);
      } else {
        i++;
      }
    }
  }

  const activeMods = new Map();
  const retiredMods = [];
  const dispatchSlots = new Map(); // sym -> { slot, ownerModId }

  function getDispatchSlot(sym) {
    let info = dispatchSlots.get(sym);
    if (!info) {
      info = { slot: allocTable(1), ownerModId: 0 };
      dispatchSlots.set(sym, info);
    }
    return info.slot;
  }

  async function laadModule(wasmModule, meta, extraImports = {}) {
    const tlen = meta.table || 0;
    const tbase = allocTable(tlen);
    const dlen = (meta.data || 0) + 16;
    const dbase = ex.malloc(dlen);
    if (!dbase) throw new Error(`malloc mislukt voor dbase (${dlen} bytes)`);
    const modId = ex.rt_mod_begin(tbase, tlen, dbase, dlen, meta.ncon || 0, meta.ncaf || 0, meta.ntid || 0);
    const contab = ex.rt_mod_contab(modId);
    const caftab = ex.rt_mod_caftab(modId);
    const tidbase = ex.rt_mod_tidbase(modId);
    const dynImp = {};
    for (const sym of (meta.dynImports || [])) {
      dynImp[sym] = g(getDispatchSlot(sym));
    }
    const p = await WebAssembly.instantiate(wasmModule, {
      rt: rtImp,
      env: {
        memory: ex.memory,
        table,
        tbase: g(tbase),
        tbase_shl12: g(BigInt(tbase) << 12n, "i64"),
        dbase: g(dbase),
        hendp: g(ex.rt_hend_addr()),
        contab: g(contab),
        contab64: g(BigInt(contab | 1), "i64"),
        caftab: g(caftab),
        exn: exnTag,
        ksplp: g(ex.rt_stack_lim_addr ? ex.rt_stack_lim_addr() : 0),
        kspl: g(ex.rt_stack_lim ? ex.rt_stack_lim() : 0),
        kover: () => { throw new EigenStackVol("the program's own stack is full"); },
        mod_id: g(modId),
        tidbase: g(tidbase),
      },
      ...(Object.keys(dynImp).length ? { dyn: dynImp } : {}),
      ...extraImports,
    });
    if (p.exports.init) p.exports.init();
    if (p.exports.init_cafs) ex.rt_set_hp(p.exports.init_cafs(ex.rt_get_hp(), ex.rt_stack_base()));
    for (const [sym, localIdx] of Object.entries(meta.dispatch || {})) {
      const slot = getDispatchSlot(sym);
      table.set(slot, table.get(tbase + localIdx));
      dispatchSlots.get(sym).ownerModId = modId;
    }
    const mode = meta.tramp === "central" ? 2 : meta.cps ? 1 : 0;
    const handle = { id: modId, tbase, tlen, dbase, dlen, exports: meta.exports || {}, mode };
    activeMods.set(modId, { instance: p, handle });
    return handle;
  }

  function schrijfModuleAf(modHandle) {
    if (!activeMods.has(modHandle.id)) return;
    activeMods.delete(modHandle.id);
    ex.rt_retire_mod(modHandle.id);
    retiredMods.push({ id: modHandle.id, tbase: modHandle.tbase, tlen: modHandle.tlen, dbase: modHandle.dbase, dlen: modHandle.dlen });
  }

  function ruimOp() {
    ex.rt_collect();
    const opgeruimd = [], nogLevend = [];
    for (const mod of retiredMods) {
      if (ex.rt_reap_mod(mod.id) === 1) {
        for (const info of dispatchSlots.values()) {
          if (info.ownerModId === mod.id) {
            table.set(info.slot, null);
            info.ownerModId = 0;
          }
        }
        freeTable(mod.tbase, mod.tlen);
        opgeruimd.push(mod.id);
      } else {
        nogLevend.push(mod);
      }
    }
    retiredMods.length = 0;
    for (const mod of nogLevend) retiredMods.push(mod);
    return { opgeruimd, nogLevend: nogLevend.map((mod) => mod.id) };
  }

  function runWithExn(fn, resume) {
    try { return fn(); }
    catch (e) {
      if (!(e instanceof WebAssembly.Exception && e.is(exnTag))) throw e;
      while (true) {
        try { return resume(); }
        catch (e2) { if (!(e2 instanceof WebAssembly.Exception && e2.is(exnTag))) throw e2; }
      }
    }
  }

  function callRaw(tidx, mode, argRoots = []) {
    return runWithExn(() => {
      if (argRoots.length === 0) return ex.rt_call0(tidx, mode);
      if (argRoots.length === 1) return ex.rt_call1(tidx, mode, argRoots[0]);
      if (argRoots.length === 2) return ex.rt_call2(tidx, mode, argRoots[0], argRoots[1]);
      throw new Error(`call ondersteunt hoogstens 2 argumenten (kreeg ${argRoots.length})`);
    }, () => ex.rt_resume_exn(mode));
  }

  function call(modHandle, fnName, argRoots = []) {
    const localIdx = modHandle.exports[fnName];
    if (localIdx === undefined) throw new Error(`onbekende export: ${fnName}`);
    return callRaw(modHandle.tbase + localIdx, modHandle.mode, argRoots);
  }

  function rootInt(n) {
    const h = ex.rt_root_new();
    ex.rt_root_set_int(h, BigInt(n));
    return h;
  }

  function rootString(s) {
    const bytes = new TextEncoder().encode(String(s));
    const buf = ex.malloc(Math.max(1, bytes.length));
    if (!buf) throw new Error(`malloc mislukt voor string (${bytes.length} bytes)`);
    const h = ex.rt_root_new();
    try {
      if (bytes.length > 0) new Uint8Array(ex.memory.buffer).set(bytes, buf);
      ex.rt_root_set_str(h, buf, bytes.length);
      return h;
    } finally {
      ex.free(buf);
    }
  }

  function getInt(h) { return Number(ex.rt_root_get_int(h)); }

  function readCString(ptr) {
    if (!ptr) return "";
    const mem = new Uint8Array(ex.memory.buffer);
    let end = ptr;
    while (mem[end] !== 0) end++;
    return new TextDecoder().decode(mem.subarray(ptr, end));
  }

  function packRoot(h) {
    const sh = ex.rt_pack_root(h);
    if (sh < 0) throw new Error("packRoot: ongeldig wortelhandvat");
    try {
      const ptr = ex.rt_str_data(sh);
      const len = ex.rt_str_len(sh);
      if (!ptr || len < 0) throw new Error("packRoot: geen string");
      return new TextDecoder().decode(new Uint8Array(ex.memory.buffer, ptr, len));
    } finally {
      ex.rt_root_free(sh);
    }
  }

  function tryUnpack(strOrBytes) {
    const bytes = typeof strOrBytes === "string" ? new TextEncoder().encode(strOrBytes) : strOrBytes;
    const buf = ex.malloc(bytes.length + 1);
    if (!buf) throw new Error(`malloc mislukt voor unpack (${bytes.length} bytes)`);
    try {
      const mem = new Uint8Array(ex.memory.buffer);
      mem.set(bytes, buf);
      mem[buf + bytes.length] = 0;
      const rh = ex.rt_unpack_try(buf, bytes.length);
      if (rh >= 0) return { ok: true, root: rh };
      if (rh === -2) return { ok: false, missing: readCString(ex.rt_last_missing()) };
      return { ok: false, error: readCString(ex.rt_last_error()) || "unpack mislukt" };
    } finally {
      ex.free(buf);
    }
  }

  async function unpackMetBijladen(strOrBytes, losOp) {
    for (let poging = 0; poging < 16; poging++) {
      const r = tryUnpack(strOrBytes);
      if (r.ok) return r.root;
      if (r.missing) {
        const geladen = await losOp(r.missing);
        if (!geladen) throw new Error(`onbekend symbool bij unpack: ${r.missing}`);
        continue;
      }
      throw new Error(r.error || "unpack mislukt");
    }
    throw new Error("unpackMetBijladen: te veel bijlaad-stappen (> 16)");
  }

  return {
    ex,
    m,
    table,
    laadModule,
    schrijfModuleAf,
    ruimOp,
    call,
    callRaw,
    force: (h, mode = 0) => runWithExn(() => ex.rt_force_root(h, mode), () => ex.rt_resume_force(h, mode)),
    rootNew: () => ex.rt_root_new(),
    rootFree: (h) => ex.rt_root_free(h),
    rootInt,
    rootString,
    getInt,
    packRoot,
    tryUnpack,
    unpackMetBijladen,
    rootType: (h) => ex.rt_root_type(h),
    rootFieldType: (h, i) => ex.rt_root_field_type(h, i),
    printRoot: (h) => ex.rt_print_root(h),
    collect: () => ex.rt_collect(),
    tableGet: (i) => table.get(i),
    stats: () => ({
      activeMods: ex.rt_stats_active_mods(),
      retiredMods: ex.rt_stats_retired_mods(),
      reapedTotal: ex.rt_stats_reaped_total(),
      nGc: ex.rt_stats_n_gc(),
      heapLive: ex.rt_stats_heap_live(),
      conSlabs: ex.rt_stats_con_slabs(),
      cafSlabs: ex.rt_stats_caf_slabs(),
      tableLen: table.length,
      freeTableSlots: freeTableBlocks.reduce((s, b) => s + b.len, 0),
      stackCap: ex.rt_stats_stack_cap ? ex.rt_stats_stack_cap() : 0,
      memoryBytes: ex.memory.buffer.byteLength,
    }),
    output: () => { const r = uit.slice(); uit.length = 0; return r; },
    errors: () => { const r = fouten.slice(); fouten.length = 0; return r; },
  };
}

if (typeof module !== "undefined") module.exports = { draaiR2w, maakSessie, EigenStackVol };
