#!/usr/bin/env node
// Draait WebSapl-notebooktests met `?engine=r2w` (en `#sel-engine` wisselen
// tussen JMVM en Wasm) in echte browsers: Chrome, Firefox en Safari.
// Serveert `websapl/` over lokale HTTP en gebruikt een same-origin testpagina
// (`/__r2w_nb_runner.html`) die `notebook.html` aanstuurt en resultaten terugpost.
//
// Gebruik:
//   node websapl/tools/notebook_r2w_browser_test.js                # alleen chrome (headless)
//   node websapl/tools/notebook_r2w_browser_test.js chrome
//   node websapl/tools/notebook_r2w_browser_test.js firefox
//   node websapl/tools/notebook_r2w_browser_test.js safari
//   HEADLESS=1 node websapl/tools/notebook_r2w_browser_test.js firefox
//   node websapl/tools/notebook_r2w_browser_test.js alle           # chrome + firefox + safari
"use strict";

const http = require("http");
const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const ARG = process.argv[2] || "chrome";
const TARGETS = ARG === "alle" ? ["chrome", "firefox", "safari"] : [ARG];
for (const t of TARGETS) {
  if (!["chrome", "firefox", "safari"].includes(t)) {
    console.error("Gebruik: node websapl/tools/notebook_r2w_browser_test.js [chrome|firefox|safari|alle]");
    process.exit(2);
  }
}

const REPO = path.resolve(__dirname, "..", "..");
const WEBSAPL = path.join(REPO, "websapl");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".wasm": "application/wasm",
  ".json": "application/json; charset=utf-8",
  ".spp": "text/plain; charset=utf-8",
  ".cfp": "text/plain; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".jvb": "application/octet-stream",
  ".jmvm": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};

const RUNNER_HTML = `<!doctype html><meta charset="utf-8"><title>nb r2w browser runner</title>
<iframe id="f" style="width:1100px;height:800px"></iframe>
<script>
(async () => {
  const results = [];
  const rec = (name, ok, detail = "") => results.push({ name, ok: !!ok, detail });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const waitFor = async (fn, ms = 45000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      let v = null;
      try { v = fn(); } catch (_) {}
      if (v) return v;
      await sleep(50);
    }
    throw new Error("timeout na " + ms + " ms");
  };
  const fr = document.getElementById("f");
  const openNb = async (qs) => {
    await new Promise((res) => { fr.onload = () => res(); fr.src = "about:blank"; });
    await new Promise((res) => { fr.onload = () => res(); fr.src = "/notebook.html?" + qs; });
    await waitFor(() => {
      const d = fr.contentDocument;
      return d && d.getElementById("status") && d.getElementById("btn-run") && !d.getElementById("btn-run").disabled && d.querySelectorAll(".cell").length > 0;
    });
    if (qs.includes("run=1")) {
      const done = await waitFor(() => {
        const d = fr.contentDocument;
        const st = d.getElementById("status").textContent;
        const ban = d.getElementById("banner") && !d.getElementById("banner").hidden ? d.getElementById("banner").textContent : "";
        if (ban) return { fail: ban + " (" + st + ")" };
        if (/^(klaar|ready) \\(/.test(st) || /^(gestopt|stopped)$/.test(st)) return { ok: true };
        return null;
      }, 60000);
      if (done.fail) throw new Error("banner: " + done.fail);
    }
    return fr.contentDocument;
  };
  const cellOuts = (d) => [...d.querySelectorAll(".cell")].map((c) => c.querySelector(".out") ? c.querySelector(".out").textContent : "");
  const statusOf = (d) => d.getElementById("status").textContent;

  try {
    // 1. kennismaking.spp op r2w
    let d = await openNb("nb=notebooks/kennismaking.spp&engine=r2w&run=1");
    let st = statusOf(d);
    let outs = cellOuts(d);
    rec("kennismaking.spp (r2w)", /Wasm: .* comp\., .* run/.test(st) && !d.querySelector(".out .err") && outs.some((t) => /1101010001/.test(t)), st);

    // 2. wisselen van engine in UI (#sel-engine) -> jmvm -> uitvoeren -> terug naar r2w
    const sel = d.getElementById("sel-engine");
    rec("#sel-engine toont r2w bij ?engine=r2w", sel && sel.value === "r2w", sel && sel.value);
    sel.value = "jmvm";
    sel.dispatchEvent(new Event("change"));
    d.getElementById("btn-run").click();
    await waitFor(() => /^klaar \\(\\d+ ms/.test(statusOf(d)));
    st = statusOf(d);
    rec("wisselen naar JMVM en draaien werkt", /^klaar \\(\\d+ ms/.test(st) && !d.querySelector(".out .err"), st);
    sel.value = "r2w";
    sel.dispatchEvent(new Event("change"));
    d.getElementById("btn-run").click();
    await waitFor(() => /Wasm: .* comp\., .* run/.test(statusOf(d)));
    rec("terugwisselen naar r2w en draaien werkt", /Wasm:/.test(statusOf(d)) && !d.querySelector(".out .err"), statusOf(d));

    // 3. interactief.spp op r2w + klik op de zeef
    d = await openNb("nb=notebooks/interactief.spp&engine=r2w&run=1");
    await waitFor(() => fr.contentWindow.__nbWidgets && fr.contentWindow.__nbWidgets.size >= 5);
    const zeefW = [...fr.contentWindow.__nbWidgets.values()].find((w) => w.ms === 0);
    rec("interactief.spp geladen (widgets >= 5)", fr.contentWindow.__nbWidgets.size >= 5 && !!zeefW, String(fr.contentWindow.__nbWidgets.size));
    const cv = zeefW.root.querySelector("canvas");
    const rect = cv.getBoundingClientRect();
    cv.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 }));
    await waitFor(() => (zeefW.c.output.blocks[1].content.match(/GraphDisc 10 /g) || []).length >= 1);
    rec("interactief.spp: klik op zeef werkt in r2w", true);

    // 4. wasm_snelheid.spp + wasm_simulatie.spp op r2w
    d = await openNb("nb=notebooks/wasm_snelheid.spp&engine=r2w&run=1");
    outs = cellOuts(d);
    rec("wasm_snelheid.spp op r2w", !d.querySelector(".out .err") && outs.some((t) => /24157817/.test(t)) && outs.some((t) => /45000150000/.test(t)), statusOf(d));

    d = await openNb("nb=notebooks/wasm_simulatie.spp&engine=r2w&run=1");
    await waitFor(() => fr.contentWindow.__nbWidgets && fr.contentWindow.__nbWidgets.size >= 1);
    const lifeW = [...fr.contentWindow.__nbWidgets.values()][0];
    await waitFor(() => lifeW && lifeW.frames >= 2);
    rec("wasm_simulatie.spp: Game of Life animeert in r2w", lifeW.frames >= 2 && !d.querySelector(".out .err"), "frames=" + lifeW.frames);

    await fetch("/rapport", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ok: results.every((r) => r.ok), userAgent: navigator.userAgent, results }),
    });
  } catch (err) {
    let diag = "";
    try {
      const d = fr.contentDocument;
      if (d) diag = " | status=" + (d.getElementById("status") && d.getElementById("status").textContent) + " banner=" + (d.getElementById("banner") && d.getElementById("banner").textContent);
    } catch (_) {}
    await fetch("/rapport", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ok: false, userAgent: navigator.userAgent, error: String(err && err.stack || err) + diag, results }),
    });
  }
})();
</script>`;

function runOneBrowser(welke) {
  return new Promise((resolve) => {
    let browser = null;
    let profiel = null;
    let done = false;
    const finish = (code, msg) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { browser && browser.kill(); } catch (_) {}
      try { srv && srv.close(); } catch (_) {}
      try { profiel && fs.rmSync(profiel, { recursive: true, force: true }); } catch (_) {}
      resolve({ welke, code, msg });
    };

    const srv = http.createServer((req, res) => {
      const url = new URL(req.url, "http://127.0.0.1");
      if (req.method === "POST" && url.pathname === "/rapport") {
        let body = "";
        req.on("data", (d) => (body += d));
        req.on("end", () => {
          res.end("ok");
          const r = JSON.parse(body);
          for (const item of r.results || []) {
            console.log(`  ${item.ok ? "ok  " : "FOUT"}  [${welke}] ${item.name}${item.detail ? " (" + item.detail + ")" : ""}`);
          }
          if (!r.ok) {
            finish(1, r.error || "één of meer controles gefaald");
          } else {
            finish(0, `${welke} OK (${(r.results || []).length} checks)`);
          }
        });
        return;
      }
      if (url.pathname === "/__r2w_nb_runner.html") {
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.setHeader("Cache-Control", "no-store");
        return res.end(RUNNER_HTML);
      }
      let p = path.join(WEBSAPL, url.pathname === "/" ? "notebook.html" : url.pathname.replace(/^\/+/, ""));
      if (!p.startsWith(WEBSAPL) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) {
        res.statusCode = 404; return res.end();
      }
      res.setHeader("Content-Type", MIME[path.extname(p).toLowerCase()] || "application/octet-stream");
      res.setHeader("Cache-Control", "no-store");
      fs.createReadStream(p).pipe(res);
    });

    const timeoutMs = Number(process.env.R2W_NB_BROWSER_TIMEOUT_MS || "90000");
    const timer = setTimeout(() => finish(1, `timeout na ${timeoutMs / 1000} s`), timeoutMs);

    srv.listen(0, "127.0.0.1", () => {
      const url = `http://127.0.0.1:${srv.address().port}/__r2w_nb_runner.html`;
      const headless = process.env.HEADLESS !== "0";
      if (welke === "firefox") {
        profiel = fs.mkdtempSync(path.join(os.tmpdir(), "r2w-nb-ff-"));
        fs.writeFileSync(path.join(profiel, "user.js"), [
          'user_pref("browser.aboutwelcome.enabled", false);',
          'user_pref("browser.shell.checkDefaultBrowser", false);',
          'user_pref("browser.startup.homepage_override.mstone", "ignore");',
          'user_pref("datareporting.policy.dataSubmissionPolicyBypassNotification", true);',
        ].join("\n") + "\n");
        browser = spawn("/Applications/Firefox.app/Contents/MacOS/firefox", ["-no-remote", "-new-instance", ...(headless ? ["-headless"] : []), "-profile", profiel, url], { stdio: "ignore" });
      } else if (welke === "chrome") {
        profiel = fs.mkdtempSync(path.join(os.tmpdir(), "r2w-nb-ch-"));
        browser = spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", [`--user-data-dir=${profiel}`, "--no-first-run", ...(headless ? ["--headless=new"] : ["--new-window"]), url], { stdio: "ignore" });
      } else {
        spawn("open", ["-a", "Safari", url], { stdio: "ignore" });
      }
    });
  });
}

(async () => {
  let fail = 0;
  for (const t of TARGETS) {
    console.log(`=== Browser-test r2w notebook: ${t} ===`);
    const res = await runOneBrowser(t);
    console.log(`${res.code === 0 ? "OK  " : "FOUT"}  ${res.msg}`);
    if (res.code !== 0) fail = 1;
  }
  process.exit(fail);
})();
