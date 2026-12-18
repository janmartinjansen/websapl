#!/usr/bin/env node
/**
 * Keeps the copies in websapl/ equal to their source elsewhere in the repo.
 *
 * WebSapl is a static site: everything the browser needs (compiler bytecode
 * in engine/, #import modules, examples) must be UNDER websapl/. Those files
 * are therefore copies, and without this script they fell behind unnoticed.
 *
 *   node websapl/tools/sync_from_repo.js          # copy what differs
 *   node websapl/tools/sync_from_repo.js --check  # only report; exit 1 when something differs
 *   node websapl/tools/sync_from_repo.js --available
 *       # in the public export (build_site.sh): copy what has a source in
 *       # this tree, skip the rest, and leave the r2w stamps to the build
 *
 * The source always leads: change the file there, not here. A few copies get
 * a path translation (`rewrite`), because websapl names some directories
 * differently (benchmarks/ -> benchmarks_sapl/, benchmarks_spp/ ->
 * benchmarks_saplplus/; also tests/x/ -> x/, experiments/x/ -> x/: websapl
 * kept the old layout). When you add a new copy: put it in ENTRIES and then
 * also run build_manifest.js.
 *
 * Deliberately NOT synchronized (websapl's own content with the same name):
 *   - io/lazy_io_test_input.txt: its own input text that explains the web
 *     version of lazy_io_test.cfp.
 *   - the README.md files: every websapl directory has its own README for
 *     the file tree in the browser.
 *   - css/workbench.css, server.js: websapl's own, not a copy of workbench/.
 *
 * clean-sandbox/ is a copy of another repository, made with
 * tools/naar_websapl.sh there. This script does not copy it, but checks the
 * stamp clean-sandbox/BRON.txt: if the directory was changed here directly,
 * it reports that (see checkCleanSandbox).
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const REPO = path.resolve(__dirname, "..", "..");
const WEBSAPL = path.join(REPO, "websapl");

// src: path from the repo root; dst: path from websapl/.
const ENTRIES = [
  { src: "benchmarks/eval.cfp", dst: "benchmarks_sapl/eval.cfp" },
  // eval2: the replacement of eval in the core benchmarks; it imports the
  // interpreter from Sapl_interpreter/, which the worker fetches with
  // fetch("../Sapl_interpreter/...").
  { src: "benchmarks/eval2.cfp", dst: "benchmarks_sapl/eval2.cfp" },
  { src: "Sapl_interpreter/ast.cfp", dst: "Sapl_interpreter/ast.cfp" },
  { src: "Sapl_interpreter/interp.cfp", dst: "Sapl_interpreter/interp.cfp" },
  { src: "Sapl_interpreter/lexer.cfp", dst: "Sapl_interpreter/lexer.cfp" },
  { src: "Sapl_interpreter/parser.cfp", dst: "Sapl_interpreter/parser.cfp" },
  { src: "benchmarks/fib.cfp", dst: "benchmarks_sapl/fib.cfp" },
  { src: "benchmarks/hamming.cfp", dst: "benchmarks_sapl/hamming.cfp" },
  { src: "benchmarks/knights.cfp", dst: "benchmarks_sapl/knights.cfp" },
  { src: "benchmarks/match.cfp", dst: "benchmarks_sapl/match.cfp" },
  { src: "benchmarks/parsetest.cfp", dst: "benchmarks_sapl/parsetest.cfp" },
  { src: "benchmarks/primes.cfp", dst: "benchmarks_sapl/primes.cfp" },
  { src: "benchmarks/prolog.cfp", dst: "benchmarks_sapl/prolog.cfp" },
  { src: "benchmarks/queens.cfp", dst: "benchmarks_sapl/queens.cfp" },
  { src: "benchmarks/sort.cfp", dst: "benchmarks_sapl/sort.cfp" },
  { src: "benchmarks/sprimes.cfp", dst: "benchmarks_sapl/sprimes.cfp" },
  { src: "benchmarks/twice.cfp", dst: "benchmarks_sapl/twice.cfp" },
  { src: "benchmarks_spp/eval.spp", dst: "benchmarks_saplplus/eval.spp" },
  { src: "benchmarks_spp/hamming.spp", dst: "benchmarks_saplplus/hamming.spp" },
  { src: "benchmarks_spp/knights.spp", dst: "benchmarks_saplplus/knights.spp" },
  { src: "benchmarks_spp/match.spp", dst: "benchmarks_saplplus/match.spp" },
  { src: "benchmarks_spp/parsetest.spp", dst: "benchmarks_saplplus/parsetest.spp", rewrite: [["\"benchmarks_spp/", "\"benchmarks_saplplus/"]] },
  { src: "benchmarks_spp/primes.spp", dst: "benchmarks_saplplus/primes.spp" },
  { src: "benchmarks_spp/prolog.spp", dst: "benchmarks_saplplus/prolog.spp", rewrite: [["\"benchmarks_spp/", "\"benchmarks_saplplus/"]] },
  { src: "benchmarks_spp/prologlib.spp", dst: "benchmarks_saplplus/prologlib.spp" },
  { src: "benchmarks_spp/queens.spp", dst: "benchmarks_saplplus/queens.spp" },
  { src: "benchmarks_spp/sort.spp", dst: "benchmarks_saplplus/sort.spp" },
  { src: "experiments/contracts/contracts.cfp", dst: "contracts/contracts.cfp", rewrite: [["experiments/contracts/", "contracts/"]] },
  { src: "experiments/contracts/phantom_types.cfp", dst: "contracts/phantom_types.cfp", rewrite: [["experiments/contracts/", "contracts/"]] },
  { src: "experiments/contracts/voorbeeld_precondities.cfp", dst: "contracts/voorbeeld_precondities.cfp", rewrite: [["experiments/contracts/", "contracts/"]] },
  { src: "experiments/contracts/voorbeeld_precondities_fout.cfp", dst: "contracts/voorbeeld_precondities_fout.cfp", rewrite: [["experiments/contracts/", "contracts/"]] },
  { src: "experiments/contracts/voorbeeld_refine.cfp", dst: "contracts/voorbeeld_refine.cfp", rewrite: [["experiments/contracts/", "contracts/"]] },
  { src: "experiments/contracts/voorbeeld_safe_makeconstr.cfp", dst: "contracts/voorbeeld_safe_makeconstr.cfp", rewrite: [["experiments/contracts/", "contracts/"]] },
  { src: "experiments/contracts/voorbeeld_safe_makeconstr_fout.cfp", dst: "contracts/voorbeeld_safe_makeconstr_fout.cfp", rewrite: [["experiments/contracts/", "contracts/"]] },
  { src: "workbench/css/codemirror.min.css", dst: "css/codemirror.min.css" },
  { src: "tests/dict/dict_basic.cfp", dst: "dict/dict_basic.cfp", rewrite: [["tests/dict/", "dict/"]] },
  { src: "tests/dict/dict_basic.jmvm", dst: "dict/dict_basic.jmvm" },
  { src: "docs/main.pdf", dst: "docs/main.pdf" },
  { src: "lamlift/lamlift.jmvm", dst: "engine/lamlift.jmvm" },
  { src: "lamlift/lamlift.jvb", dst: "engine/lamlift.jvb" },   // the binary load format (laadformaat/)
  // Toolchain v2: since 6 December 2026 the only compilers in the worker
  // (the legacy tools are no longer copied). toolchain/build/ is not in git: it is built from toolchain/seed/ and is
  // deterministic, see ensureToolchainBuild.
  { src: "toolchain/build/core.jvb", dst: "engine/core.jvb" },
  { src: "toolchain/build/spp_frontend.jvb", dst: "engine/spp_frontend.jvb" },
  { src: "toolchain/build/codegen.jvb", dst: "engine/codegen.jvb" },   // the v2 Wasm generator for sapl2wasm.html
  // retag2wasm in the browser (sapl2wasm.html, 24 November 2026): the loader (the generator
  // is codegen.jvb above). The runtime (engine/r2w/rt.js, rt.wasm) is not a copy but built
  // with emcc: see checkR2wRuntime.
  { src: "experiments/sapl2c/wasm/r2w/r2w_laad.js", dst: "engine/r2w/r2w_laad.js" },
  // The REPL in Sapl: bytecode and prelude interface.
  { src: "repl_sapl/build/mini_repl.jmvm", dst: "repl_sapl/build/mini_repl.jmvm" },
  { src: "repl_sapl/build/mini_repl.jvb", dst: "repl_sapl/build/mini_repl.jvb" },   // the binary load format (laadformaat/)
  { src: "repl_sapl/build/prelude/prelude.cfp", dst: "repl_sapl/build/prelude/prelude.cfp" },
  { src: "repl_sapl/build/prelude/prelude.pp.cfp", dst: "repl_sapl/build/prelude/prelude.pp.cfp" },
  { src: "repl_sapl/build/prelude/prelude.defs.txt", dst: "repl_sapl/build/prelude/prelude.defs.txt" },
  { src: "examples/curryvb.cfp", dst: "examples/curryvb.cfp" },
  { src: "examples/curryvbns.cfp", dst: "examples/curryvbns.cfp" },
  { src: "examples/fac.cfp", dst: "examples/fac.cfp" },
  { src: "examples/fib1.cfp", dst: "examples/fib1.cfp" },
  { src: "examples/fib43.cfp", dst: "examples/fib43.cfp" },
  { src: "examples/hanoi.cfp", dst: "examples/hanoi.cfp" },
  { src: "tests/io/iotest.cfp", dst: "examples/iotest.cfp" },
  { src: "tests/io/lazy_io_test.cfp", dst: "examples/lazy_io_test.cfp", rewrite: [["tests/io/", "io/"]] },
  { src: "examples/maptest.cfp", dst: "examples/maptest.cfp" },
  { src: "examples/print_primes.cfp", dst: "examples/print_primes.cfp", rewrite: [["\"benchmarks/", "\"benchmarks_sapl/"]] },
  { src: "examples/string.cfp", dst: "examples/string.cfp" },
  { src: "examples/tak.cfp", dst: "examples/tak.cfp" },
  { src: "examples/tlazy.cfp", dst: "examples/tlazy.cfp" },
  { src: "examples/twice1.cfp", dst: "examples/twice1.cfp" },
  { src: "examples/twice_direct.cfp", dst: "examples/twice_direct.cfp" },
  { src: "grafisch/boom.cfp", dst: "grafisch/boom.cfp" },
  { src: "grafisch/bspline.cfp", dst: "grafisch/bspline.cfp" },
  { src: "grafisch/convex.cfp", dst: "grafisch/convex.cfp" },
  { src: "grafisch/curves.cfp", dst: "grafisch/curves.cfp" },
  { src: "grafisch/grafiek.cfp", dst: "grafisch/grafiek.cfp" },
  { src: "grafisch/grafiek_paint_interactive.cfp", dst: "grafisch/grafiek_paint_interactive.cfp" },
  { src: "grafisch/graphics.cfp", dst: "grafisch/graphics.cfp" },
  { src: "grafisch/hwdes.cfp", dst: "grafisch/hwdes.cfp" },
  { src: "grafisch/menu_demo.cfp", dst: "grafisch/menu_demo.cfp" },
  { src: "grafisch/recpic.cfp", dst: "grafisch/recpic.cfp" },
  { src: "workbench/js/clike_mode.js", dst: "js/clike_mode.js" },
  { src: "workbench/js/closebrackets.min.js", dst: "js/closebrackets.min.js" },
  { src: "workbench/js/codemirror.min.js", dst: "js/codemirror.min.js" },
  { src: "workbench/js/marked.min.js", dst: "js/marked.min.js" },
  { src: "workbench/js/matchbrackets.min.js", dst: "js/matchbrackets.min.js" },
  { src: "workbench/js/sapl_mode.js", dst: "js/sapl_mode.js" },
  { src: "lamlift/case_map.lfp", dst: "lamlift/case_map.lfp" },
  { src: "lamlift/factorial.lfp", dst: "lamlift/factorial.lfp" },
  { src: "lamlift/feature_coverage.lfp", dst: "lamlift/feature_coverage.lfp" },
  { src: "lamlift/lam25.lfp", dst: "lamlift/lam25.lfp" },
  { src: "lamlift/self_application.lfp", dst: "lamlift/self_application.lfp" },
  { src: "lamlift/shadowing.lfp", dst: "lamlift/shadowing.lfp" },
  { src: "lamlift/tromp.lfp", dst: "lamlift/tromp.lfp" },
  { src: "lc_repl/lc_repl.jmvm", dst: "lc_repl/lc_repl.jmvm" },
  // Haskell lite (haskell_lite/): the front end as .jvb and the Prelude,
  // for the notebook's Haskell cells in the browser (hsCells in worker.js)
  { src: "haskell_lite/hs2spp.jvb", dst: "haskell_lite/hs2spp.jvb" },   // the binary load format (laadformaat/)
  { src: "haskell_lite/hprelude_types.hs", dst: "haskell_lite/hprelude_types.hs" },
  // the parsed typed Prelude, packed (hs2spp's cache, prelude_pack.sh)
  { src: "haskell_lite/hprelude_types.pack", dst: "haskell_lite/hprelude_types.pack" },
  // the converter for interactive Haskell cells (hs2spp adds it)
  { src: "haskell_lite/hnb_display.spp", dst: "haskell_lite/hnb_display.spp" },
  // the Prelude, where a notebook imports it as a module (Haskell cells
  // through :nb, docs/2026-11-10_haskell_notebook_via_nb_plan.md)
  { src: "haskell_lite/hprelude.spp", dst: "haskell_lite/hprelude.spp" },
  { src: "lib/dict.cfp", dst: "lib/dict.cfp" },
  { src: "lib/display.spp", dst: "lib/display.spp" },
  { src: "lib/list.spp", dst: "lib/list.spp" },
  { src: "lib/notebook_glue.cfp", dst: "lib/notebook_glue.cfp" },
  { src: "lib/text.spp", dst: "lib/text.spp" },
  { src: "lib/stats.spp", dst: "lib/stats.spp" },
  { src: "lib/plot.spp", dst: "lib/plot.spp" },
  { src: "lib/csv.spp", dst: "lib/csv.spp" },
  { src: "lib/shape.spp", dst: "lib/shape.spp" },
  { src: "lib/values.spp", dst: "lib/values.spp" },
  { src: "lib/connection.spp", dst: "lib/connection.spp" },
  { src: "lib/codehash.spp", dst: "lib/codehash.spp" },
  { src: "lib/compute.spp", dst: "lib/compute.spp" },
  { src: "lib/c2sketch.spp", dst: "lib/c2sketch.spp" },
  { src: "lib/taxi_minimal.spp", dst: "lib/taxi_minimal.spp" },
  { src: "lib/top.spp", dst: "lib/top.spp" },
  { src: "lib/top_sim.spp", dst: "lib/top_sim.spp" },
  { src: "lib/top_c2.spp", dst: "lib/top_c2.spp" },
  { src: "lib/task.spp", dst: "lib/task.spp" },
  { src: "lib/task_clock.spp", dst: "lib/task_clock.spp" },
  { src: "lib/ui.spp", dst: "lib/ui.spp" },
  { src: "lib/task_sim.spp", dst: "lib/task_sim.spp" },
  { src: "lib/task_live.spp", dst: "lib/task_live.spp" },
  { src: "lib/task_c2.spp", dst: "lib/task_c2.spp" },
  { src: "server/fase1/incident.spp", dst: "server/fase1/incident.spp" },
  { src: "server/shares.spp", dst: "server/shares.spp" },
  { src: "notebooks/data_verkennen.spp", dst: "notebooks/data_verkennen.spp" },
  { src: "notebooks/data/fruit.csv", dst: "notebooks/data/fruit.csv" },
  { src: "notebooks/kennismaking.spp", dst: "notebooks/kennismaking.spp" },
  { src: "notebooks/formulieren.spp", dst: "notebooks/formulieren.spp" },
  { src: "notebooks/interactief.spp", dst: "notebooks/interactief.spp" },
  { src: "notebooks/lui_rekenen.spp", dst: "notebooks/lui_rekenen.spp" },
  { src: "notebooks/taal_bouwen.spp", dst: "notebooks/taal_bouwen.spp" },
  { src: "notebooks/incidenten_gedeeld.spp", dst: "notebooks/incidenten_gedeeld.spp" },
  { src: "notebooks/rekenen_op_server.spp", dst: "notebooks/rekenen_op_server.spp" },
  { src: "notebooks/taxi_minimal.spp", dst: "notebooks/taxi_minimal.spp" },
  { src: "notebooks/top/trede0.spp", dst: "notebooks/top/trede0.spp" },
  { src: "notebooks/top/trede1.spp", dst: "notebooks/top/trede1.spp" },
  { src: "notebooks/top/demo.spp", dst: "notebooks/top/demo.spp" },
  { src: "notebooks/task/step1.spp", dst: "notebooks/task/step1.spp" },
  { src: "notebooks/task/layout.spp", dst: "notebooks/task/layout.spp" },
  { src: "notebooks/task/shares.spp", dst: "notebooks/task/shares.spp" },
  { src: "notebooks/task/server.spp", dst: "notebooks/task/server.spp" },
  { src: "notebooks/task/users.spp", dst: "notebooks/task/users.spp" },
  { src: "notebooks/task/pool_reflect.spp", dst: "notebooks/task/pool_reflect.spp" },
  { src: "notebooks/task/live_code.spp", dst: "notebooks/task/live_code.spp" },
  { src: "notebooks/task/battlefield.spp", dst: "notebooks/task/battlefield.spp" },
  { src: "notebooks/task/north_sea.spp", dst: "notebooks/task/north_sea.spp" },
  { src: "notebooks/task/location.spp", dst: "notebooks/task/location.spp" },
  { src: "notebooks/task/itasks_basics.spp", dst: "notebooks/task/itasks_basics.spp" },
  { src: "notebooks/task/itasks_multiuser.spp", dst: "notebooks/task/itasks_multiuser.spp" },
  { src: "notebooks/task/index.spp", dst: "notebooks/task/index.spp" },
  { src: "experiments/itasks_ui/json.spp", dst: "experiments/itasks_ui/json.spp" },
  { src: "experiments/itasks_ui/ui.spp", dst: "experiments/itasks_ui/ui.spp" },
  { src: "experiments/itasks_ui/editor.spp", dst: "experiments/itasks_ui/editor.spp" },
  { src: "experiments/itasks_ui/generic_editor.spp", dst: "experiments/itasks_ui/generic_editor.spp" },
  { src: "experiments/itasks_ui/layout.spp", dst: "experiments/itasks_ui/layout.spp" },
  { src: "experiments/itasks_ui/sample_types.spp", dst: "experiments/itasks_ui/sample_types.spp" },
  { src: "experiments/itasks_ui/web_cell.spp", dst: "experiments/itasks_ui/web_cell.spp" },
  { src: "experiments/itasks_ui/leaflet.spp", dst: "experiments/itasks_ui/leaflet.spp" },
  { src: "experiments/itasks_ui/itask.spp", dst: "experiments/itasks_ui/itask.spp" },
  { src: "notebooks/itasks_ui/index.spp", dst: "notebooks/itasks_ui/index.spp" },
  { src: "notebooks/itasks_ui/01_editors_and_validation.spp", dst: "notebooks/itasks_ui/01_editors_and_validation.spp" },
  { src: "notebooks/itasks_ui/02_sum_types_lists_and_tree.spp", dst: "notebooks/itasks_ui/02_sum_types_lists_and_tree.spp" },
  { src: "notebooks/itasks_ui/03_overrides_and_custom_widgets.spp", dst: "notebooks/itasks_ui/03_overrides_and_custom_widgets.spp" },
  { src: "notebooks/itasks_ui/04_layout_and_diff_inspector.spp", dst: "notebooks/itasks_ui/04_layout_and_diff_inspector.spp" },
  { src: "notebooks/itasks_ui/05_openstreetmap_and_form.spp", dst: "notebooks/itasks_ui/05_openstreetmap_and_form.spp" },
  { src: "notebooks/itasks_ui/01_editors_en_validatie.spp", dst: "notebooks/itasks_ui/01_editors_en_validatie.spp" },
  { src: "notebooks/itasks_ui/02_somtypen_lijsten_en_boom.spp", dst: "notebooks/itasks_ui/02_somtypen_lijsten_en_boom.spp" },
  { src: "notebooks/itasks_ui/03_overrides_en_custom_widgets.spp", dst: "notebooks/itasks_ui/03_overrides_en_custom_widgets.spp" },
  { src: "notebooks/itasks_ui/04_layout_en_diff_inspector.spp", dst: "notebooks/itasks_ui/04_layout_en_diff_inspector.spp" },
  { src: "notebooks/itasks_ui/05_openstreetmap_en_formulier.spp", dst: "notebooks/itasks_ui/05_openstreetmap_en_formulier.spp" },
  { src: "notebooks/itasks_ui/06_mini_incidone.spp", dst: "notebooks/itasks_ui/06_mini_incidone.spp" },
  { src: "notebooks/haskell_lite.spp", dst: "notebooks/haskell_lite.spp" },
  { src: "notebooks/haskell_course.spp", dst: "notebooks/haskell_course.spp" },
  { src: "notebooks/haskell_libraries.spp", dst: "notebooks/haskell_libraries.spp" },
  { src: "notebooks/haskell_interactive.spp", dst: "notebooks/haskell_interactive.spp" },
  { src: "notebooks/wasm_snelheid.spp", dst: "notebooks/wasm_snelheid.spp" },
  { src: "notebooks/wasm_simulatie.spp", dst: "notebooks/wasm_simulatie.spp" },
  { src: "notebooks/wasm_speed_en.spp", dst: "notebooks/wasm_speed_en.spp" },
  { src: "notebooks/wasm_simulation_en.spp", dst: "notebooks/wasm_simulation_en.spp" },
  { src: "notebooks/wasm_auto_animatie.spp", dst: "notebooks/wasm_auto_animatie.spp" },
  { src: "notebooks/wasm_auto_animation_en.spp", dst: "notebooks/wasm_auto_animation_en.spp" },
  { src: "notebooks/vm_metingen.spp", dst: "notebooks/vm_metingen.spp" },
  { src: "notebooks/waarden_bewaren.spp", dst: "notebooks/waarden_bewaren.spp" },
  { src: "notebooks/topdemo/presentatie.spp", dst: "topdemo/presentatie.spp" },
  { src: "notebooks/afscheid/presentatie.spp", dst: "afscheid/presentatie.spp" },
  { src: "notebooks/afscheid/paper_first_page.png", dst: "afscheid/paper_first_page.png" },
  { src: "notebooks/notebookdemo/presentatie.spp", dst: "notebookdemo/presentatie.spp" },
  { src: "notebooks/top2026/presentatie.spp", dst: "top2026/presentatie.spp" },
  { src: "notebooks/top2026/stijl.css", dst: "top2026/stijl.css" },
  { src: "notebooks/top2026/ecosystem.svg", dst: "top2026/ecosystem.svg" },
  { src: "notebooks/top2026/sandbox.svg", dst: "top2026/sandbox.svg" },
  { src: "logo/sapl-jmvm-banner-dark.svg", dst: "top2026/sapl-jmvm-banner-dark.svg" },
  { src: "logo/sapl-jmvm-banner-light.svg", dst: "top2026/sapl-jmvm-banner-light.svg" },
  { src: "logo/sapl-jmvm-banner-compact-dark.svg", dst: "top2026/sapl-jmvm-banner-compact-dark.svg" },
  { src: "logo/sapl-jmvm-banner-compact-light.svg", dst: "top2026/sapl-jmvm-banner-compact-light.svg" },
  { src: "logo/sapl-jmvm-sandbox.svg", dst: "clean-sandbox/sapl-jmvm-logo.svg" },
  { src: "docs/waarden_bewaren_gebruik.md", dst: "docs/waarden_bewaren.md" },
  { src: "notebooks/data/meting_info.csv", dst: "notebooks/data/meting_info.csv" },
  { src: "notebooks/data/benchmarks.csv", dst: "notebooks/data/benchmarks.csv" },
  { src: "notebooks/data/compiler.csv", dst: "notebooks/data/compiler.csv" },
  { src: "notebooks/data/opcodes.csv", dst: "notebooks/data/opcodes.csv" },
  { src: "notebooks/data/schaal_nfib.csv", dst: "notebooks/data/schaal_nfib.csv" },
  { src: "lib/eqnum.spp", dst: "lib/eqnum.spp" },
  { src: "lib/stdlib.cfp", dst: "lib/stdlib.cfp" },
  { src: "docs/main.pdf", dst: "paper_examples/main.pdf" },
  { src: "experiments/parser_combinators/calc_demo.spp", dst: "parser_combinators/calc_demo.spp", rewrite: [["experiments/parser_combinators/", "parser_combinators/"]] },
  { src: "experiments/parser_combinators/parsecomb.spp", dst: "parser_combinators/parsecomb.spp" },
  { src: "experiments/parser_combinators/saplParse.spp", dst: "parser_combinators/saplParse.spp", rewrite: [["experiments/parser_combinators/", "parser_combinators/"]] },
  { src: "experiments/parser_combinators/saplParse_demo.spp", dst: "parser_combinators/saplParse_demo.spp", rewrite: [["experiments/parser_combinators/", "parser_combinators/"]] },
  { src: "tests/records/records_showcase.spp", dst: "records/records_showcase.spp" },
  { src: "repl/repl_prelude.cfp", dst: "repl/repl_prelude.cfp" },
  { src: "repl/stddyn.cfp", dst: "repl/stddyn.cfp" },
  { src: "benchmarks/fib.cfp", dst: "repl_examples/fib.cfp" },
  { src: "benchmarks/hamming.cfp", dst: "repl_examples/hamming.cfp" },
  { src: "benchmarks/primes.cfp", dst: "repl_examples/primes.cfp" },
  { src: "benchmarks/queens.cfp", dst: "repl_examples/queens.cfp" },
  { src: "benchmarks/twice.cfp", dst: "repl_examples/twice.cfp" },
  { src: "sapl_compiler/ast_helpers.cfp", dst: "sapl_compiler/ast_helpers.cfp" },
  { src: "sapl_compiler/lexer2.cfp", dst: "sapl_compiler/lexer2.cfp" },
  { src: "sapl_compiler/ast.cfp", dst: "sapl_compiler/ast.cfp" },
  { src: "sapl_compiler/stage5_codegen.cfp", dst: "sapl_compiler/stage5_codegen.cfp" },
  { src: "sapl_compiler/stage_dump.cfp", dst: "sapl_compiler/stage_dump.cfp" },
  { src: "experiments/sapl_plus_demo/sapl_plus_showcase.spp", dst: "sapl_plus_demo/sapl_plus_showcase.spp", rewrite: [["experiments/parser_combinators/", "parser_combinators/"]] },
  { src: "experiments/saplsimple_direct/examples/list_demo.fp", dst: "selfinter/examples/list_demo.fp" },
  { src: "experiments/saplsimple_direct/examples/minimal_primes.fp", dst: "selfinter/examples/minimal_primes.fp" },
  { src: "experiments/saplsimple_direct/examples/self_interpreter.fp", dst: "selfinter/examples/self_interpreter.fp" },
  { src: "experiments/saplsimple_direct/examples/sieve.fp", dst: "selfinter/examples/sieve.fp" },
  { src: "typing/01_basis.cfp", dst: "typing/01_basis.cfp" },
  { src: "typing/02_lijsten.cfp", dst: "typing/02_lijsten.cfp" },
  { src: "typing/03_case.cfp", dst: "typing/03_case.cfp" },
  { src: "typing/04_adt.cfp", dst: "typing/04_adt.cfp" },
  { src: "typing/05_zf.spp", dst: "typing/05_zf.spp" },
  { src: "typing/06_guards_multiclause.spp", dst: "typing/06_guards_multiclause.spp" },
  { src: "typing/07_lambda.spp", dst: "typing/07_lambda.spp" },
  { src: "typing/08_try_throw.cfp", dst: "typing/08_try_throw.cfp" },
  { src: "typing/09_foutmeldingen.cfp", dst: "typing/09_foutmeldingen.cfp" },
  { src: "typing/10_beperkingen.cfp", dst: "typing/10_beperkingen.cfp" },
  { src: "typing/11_vm_primitieven.cfp", dst: "typing/11_vm_primitieven.cfp" },
  // The WASM compiler test bench; wasm_test/build/ itself is generated by
  // wasm_compiler/build_websapl_test.sh and so is not here.
  { src: "experiments/wasm_compiler/host.js", dst: "wasm_test/host.js" },
  // The language lab (taallab.html, 19 October 2026): the framework of taalproto/,
  // the hybrid route it runs on, the four example languages and their programs.
  { src: "docs/2026-10-19_language_prototyping_guide.md", dst: "docs/language_prototyping_guide.md" },
  // The factsheets (8 November 2026): the source is in docs/, the overview
  // factsheets/index.html is websapl's own. factsheet.html links to
  // performance_factsheet.html, so those names stay the same.
  { src: "docs/sapl_jmvm_clean_haskell_factsheet.html", dst: "factsheets/sapl_jmvm_clean_haskell_factsheet.html" },
  { src: "docs/factsheet.html", dst: "factsheets/factsheet.html" },
  { src: "docs/notebooks_factsheet.html", dst: "factsheets/notebooks_factsheet.html" },
  { src: "docs/performance_factsheet.html", dst: "factsheets/performance_factsheet.html" },
  { src: "docs/2026-11-07_clean_abc_to_jmvm_retag_factsheet.html", dst: "factsheets/clean_abc_to_jmvm_retag_factsheet.html" },
  { src: "docs/2026-11-08_retag_opt_factsheet.html", dst: "factsheets/retag_opt_factsheet.html" },
  { src: "docs/2026-11-11_sapl2c_native_factsheet.html", dst: "factsheets/sapl2c_native_factsheet.html" },
  { src: "docs/2026-11-13_superseded_experiments_factsheet.html", dst: "factsheets/superseded_experiments_factsheet.html" },
  { src: "docs/2026-11-13_toolchain_factsheet.html", dst: "factsheets/toolchain_factsheet.html" },
  { src: "docs/2026-12-08_toolchain_v2_factsheet.html", dst: "factsheets/toolchain_v2_factsheet.html" },
  { src: "docs/2026-11-13_retag_format_factsheet.html", dst: "factsheets/retag_format_factsheet.html" },
  { src: "docs/2026-11-13_sapl2c_translation_factsheet.html", dst: "factsheets/sapl2c_translation_factsheet.html" },
  { src: "docs/2026-11-27_retag2wasm_factsheet.html", dst: "factsheets/retag2wasm_factsheet.html" },
  { src: "docs/2026-11-13_sapl2c_competitive_performance_factsheet.html", dst: "factsheets/sapl2c_competitive_performance_factsheet.html" },
  { src: "docs/2026-11-13_sapl2c_secret_factsheet.html", dst: "factsheets/sapl2c_secret_factsheet.html" },
  { src: "docs/2026-11-13_top_advice_factsheet.html", dst: "factsheets/top_advice_factsheet.html" },
  { src: "docs/2026-11-14_clean_on_jmvm_factsheet.html", dst: "factsheets/clean_on_jmvm_factsheet.html" },
  { src: "docs/2026-11-16_jmvm_interpreter_factsheet.html", dst: "factsheets/jmvm_interpreter_factsheet.html" },
  { src: "docs/2026-11-16_sapl_toolchain_numbers_factsheet.html", dst: "factsheets/sapl_toolchain_numbers_factsheet.html" },
  { src: "docs/2026-11-16_top_talk_overview_factsheet.html", dst: "factsheets/top_talk_overview_factsheet.html" },
  { src: "docs/2026-11-17_notebook_protocol_factsheet.html", dst: "factsheets/notebook_protocol_factsheet.html" },
  { src: "docs/2026-11-17_repl_compile_link_run_factsheet.html", dst: "factsheets/repl_compile_link_run_factsheet.html" },
  { src: "docs/2026-11-21_building_with_a_model_meta_analysis_factsheet.html", dst: "factsheets/building_with_a_model_meta_analysis_factsheet.html" },
  // The guide of Haskell lite as a web page; until 8 November 2026 it was
  // websapl/haskell_lite.html (now a redirect, for old links).
  { src: "docs/haskell_lite_guide.html", dst: "factsheets/haskell_lite.html" },
  // The guide of Haskell lite (7 November 2026).
  { src: "docs/2026-11-07_haskell_lite_guide.md", dst: "docs/haskell_lite_guide.md" },
  { src: "sapl_naar_lc/hybride.cfp", dst: "sapl_naar_lc/hybride.cfp" },
  { src: "sapl_naar_lc/compiler.cfp", dst: "sapl_naar_lc/compiler.cfp" },
  { src: "sapl_naar_lc/seval.cfp", dst: "sapl_naar_lc/seval.cfp" },
  { src: "taalproto/taal.spp", dst: "taalproto/taal.spp" },
  { src: "taalproto/bnf.spp", dst: "taalproto/bnf.spp" },
  { src: "taalproto/naar_sapl.spp", dst: "taalproto/naar_sapl.spp" },
  { src: "taalproto/repl_taal.spp", dst: "taalproto/repl_taal.spp" },
  { src: "taalproto/grammatica.spp", dst: "taalproto/grammatica.spp" },
  { src: "taalproto/calc/calc.spp", dst: "taalproto/calc/calc.spp" },
  { src: "taalproto/while/while.spp", dst: "taalproto/while/while.spp" },
  { src: "taalproto/ml/ml.spp", dst: "taalproto/ml/ml.spp" },
  { src: "taalproto/tiny/tiny.spp", dst: "taalproto/tiny/tiny.spp" },
  { src: "taalproto/tiny/tiny_bnf.spp", dst: "taalproto/tiny/tiny_bnf.spp" },
  { src: "taalproto/tiny/progs/higher.tiny", dst: "taalproto/tiny/progs/higher.tiny" },
  { src: "taalproto/tiny/progs/primes.tiny", dst: "taalproto/tiny/progs/primes.tiny" },
  { src: "taalproto/tiny/progs/queens.tiny", dst: "taalproto/tiny/progs/queens.tiny" },
  { src: "taalproto/ml/progs/boom.ml", dst: "taalproto/ml/progs/boom.ml" },
  { src: "taalproto/ml/progs/lijsten.ml", dst: "taalproto/ml/progs/lijsten.ml" },
  { src: "taalproto/ml/progs/queens.ml", dst: "taalproto/ml/progs/queens.ml" },
  { src: "taalproto/ml/progs/vormen.ml", dst: "taalproto/ml/progs/vormen.ml" },
  { src: "taalproto/while/progs/collatz.while", dst: "taalproto/while/progs/collatz.while" },
  { src: "taalproto/while/progs/fib.while", dst: "taalproto/while/progs/fib.while" },
  { src: "taalproto/while/progs/ggd.while", dst: "taalproto/while/progs/ggd.while" },
  { src: "taalproto/while/progs/priemen.while", dst: "taalproto/while/progs/priemen.while" },
  { src: "taalproto/while/progs/priemen_groot.while", dst: "taalproto/while/progs/priemen_groot.while" },
];
// Haskell lite's library modules (haskell_lite/lib, Haskell 98
// section E): the whole tree, for Haskell cells that import them (worker.js,
// hliteLoad).
(function walkHliteLib(rel) {
  for (const e of fs.readdirSync(path.join(REPO, "haskell_lite/lib", rel), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const p = rel ? rel + "/" + e.name : e.name;
    if (e.isDirectory()) walkHliteLib(p);
    else if (e.name.endsWith(".hs")) ENTRIES.push({ src: "haskell_lite/lib/" + p, dst: "haskell_lite/lib/" + p });
  }
})("");

// The prebuilt pieces of the REPL in Sapl (repl_sapl/build/modules/,
// build_mini_repl.sh): the whole directory, so a new piece goes along by itself.
for (const f of (fs.existsSync(path.join(REPO, "repl_sapl/build/modules")) ? fs.readdirSync(path.join(REPO, "repl_sapl/build/modules")) : []).sort()) {
  ENTRIES.push({ src: "repl_sapl/build/modules/" + f, dst: "repl_sapl/build/modules/" + f });
}


// A .jvb (the binary load format, laadformaat/ANALYSE.md) belongs to the
// .jmvm next to it: its SRC section keeps the hash and length of that text. In
// WebSapl that .jmvm is not next to it (the worker loads only the .jvb), so
// the VM cannot check it there: this script does, and refuses a .jvb that
// no longer belongs to its .jmvm. The same hash as jvbHash in parser.cpp.
function jvbHash(buf) {
  const M = (1n << 64n) - 1n, P = 1099511628211n;
  let h = 1469598103934665603n;
  let i = 0;
  for (; i + 8 <= buf.length; i += 8) {
    h = ((h ^ buf.readBigUInt64LE(i)) * P) & M;
    h ^= h >> 29n;
  }
  for (; i < buf.length; i++) h = ((h ^ BigInt(buf[i])) * P) & M;
  return h ^ BigInt(buf.length);
}

// A piece of the REPL (repl_sapl/build/modules/, written as .jvb by the REPL
// itself) has no .jmvm next to it and so no SRC section: there is nothing to
// check there.
function checkJvbSource(src) {
  if (src.startsWith("toolchain/build/")) return;   // no .jmvm: see ensureToolchainBuild
  const jvb = fs.readFileSync(path.join(REPO, src));
  const jmvmPath = path.join(REPO, src.replace(/\.jvb$/, ".jmvm"));
  if (src.startsWith("repl_sapl/build/modules/") && !fs.existsSync(jmvmPath)) return;
  const fix = "(bash laadformaat/jvb_bijwerken.sh)";
  if (jvb.length < 16 || jvb.toString("latin1", 0, 4) !== "JVB0") throw new Error(`${src} is not a .jvb`);
  const ns = jvb.readUInt32LE(12);
  for (let k = 0; k < ns; k++) {
    if (jvb.readUInt32LE(16 + 12 * k) !== 7) continue;   // SRC
    const off = jvb.readUInt32LE(20 + 12 * k);
    const text = fs.readFileSync(jmvmPath);
    if (jvb.readBigUInt64LE(off + 8) !== BigInt(text.length) || jvb.readBigUInt64LE(off) !== jvbHash(text))
      throw new Error(`${src} no longer belongs to ${path.relative(REPO, jmvmPath)} ${fix}`);
    return;
  }
  throw new Error(`${src} has no SRC section ${fix}`);
}

// A .jvb that is not in git (derived, `*.jvb` in .gitignore) but can be made
// from its .jmvm is missing in a fresh checkout or worktree: then make it, as
// ./compile does (./jmvm2jvb x.jmvm x.jvb, with the SRC section).
function ensureJvb(src) {
  const jvbPath = path.join(REPO, src);
  if (fs.existsSync(jvbPath)) return;
  const jmvmPath = jvbPath.replace(/\.jvb$/, ".jmvm");
  if (!fs.existsSync(jmvmPath)) return;   // then the ordinary error comes when reading it
  const tool = path.join(REPO, "jmvm2jvb");
  if (!fs.existsSync(tool)) throw new Error(`${src} is missing and so is ./jmvm2jvb (make jmvm2jvb)`);
  const r = require("child_process").spawnSync(tool, [jmvmPath, jvbPath], { cwd: REPO });
  if (r.status !== 0 || !fs.existsSync(jvbPath)) throw new Error(`making ${src} from ${path.relative(REPO, jmvmPath)} failed`);
  console.log(`made      ${src}  (from ${path.relative(REPO, jmvmPath)}, derived)`);
}

// toolchain/build/ (Toolchain v2) is not in git; like ./compile, build it
// (bash toolchain/build.sh --no-check, from the committed seed) when it is
// missing or older than a .spp/.jvb under toolchain/. The build is
// deterministic, so the copies in WebSapl match any fresh build.
let toolchainChecked = false;
function ensureToolchainBuild() {
  if (toolchainChecked) return;
  toolchainChecked = true;
  const core = path.join(REPO, "toolchain/build/core.jvb");
  let stale = !fs.existsSync(core);
  if (!stale) {
    const t = fs.statSync(core).mtimeMs;
    const walk = (d) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const f = path.join(d, e.name);
        if (e.isDirectory()) { if (e.name !== "build") walk(f); }
        else if (/\.(spp|jvb)$/.test(e.name) && fs.statSync(f).mtimeMs > t) stale = true;
      }
    };
    walk(path.join(REPO, "toolchain"));
  }
  if (!stale) return;
  const r = require("child_process").spawnSync("bash", ["toolchain/build.sh", "--no-check"], { cwd: REPO, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`toolchain/build.sh failed:\n${r.stderr}`);
  console.log("built     toolchain/build/ (bash toolchain/build.sh --no-check)");
}

function expected(entry) {
  if (entry.src.startsWith("toolchain/build/")) ensureToolchainBuild();
  if (entry.src.endsWith(".jvb")) { ensureJvb(entry.src); checkJvbSource(entry.src); }
  const buf = fs.readFileSync(path.join(REPO, entry.src));
  if (!entry.rewrite) return buf;
  let text = buf.toString("utf8");
  for (const [from, to] of entry.rewrite) {
    if (!text.includes(from)) {
      throw new Error(`${entry.src}: rewrite pattern ${JSON.stringify(from)} no longer occurs`);
    }
    text = text.split(from).join(to);
  }
  return Buffer.from(text, "utf8");
}

// clean-sandbox/: the content must match the stamp BRON.txt. The same checksum
// as `inhoud` in tools/naar_websapl.sh of the fork: sha256 over the lines
// "<sha256 of the file>  <path>\n", sorted by path, without README.md,
// sapl-jmvm-logo.svg and BRON.txt (at the top) and .DS_Store.
// Returns null when everything matches, otherwise a message.
function checkCleanSandbox() {
  const dir = path.join(WEBSAPL, "clean-sandbox");
  if (!fs.existsSync(dir)) return null;
  const stamp = path.join(dir, "BRON.txt");
  if (!fs.existsSync(stamp)) return "clean-sandbox/BRON.txt is missing";
  const m = fs.readFileSync(stamp, "utf8").match(/^inhoud: ([0-9a-f]{64})$/m);
  if (!m) return "clean-sandbox/BRON.txt has no line 'inhoud:'";
  const files = [];
  (function walk(rel) {
    for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const p = rel ? rel + "/" + e.name : e.name;
      if (e.isDirectory()) walk(p);
      else if (e.name !== ".DS_Store" && !["README.md", "sapl-jmvm-logo.svg", "BRON.txt"].includes(p)) files.push(p);
    }
  })("");
  files.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const lines = files.map((p) =>
    crypto.createHash("sha256").update(fs.readFileSync(path.join(dir, p))).digest("hex") + "  " + p + "\n").join("");
  const som = crypto.createHash("sha256").update(lines).digest("hex");
  if (som === m[1]) return null;
  return "websapl/clean-sandbox/ was changed here directly (it does not match BRON.txt). " +
    "Its source is another repository: put the change back there with " +
    "`bash tools/naar_websapl.sh --terug`, commit there, and then run `bash tools/naar_websapl.sh`.";
}

// engine/r2w/rt.js + rt.wasm (the runtime of retag2wasm) are built by
// websapl/tools/build_r2w_runtime.sh with emcc from rt.h. The stamp
// engine/r2w/BRON.txt keeps the sha256 of the sources and of the built files;
// if one differs, the runtime no longer matches its source.
const R2W_BRONNEN = ["experiments/sapl2c/rt.h", "experiments/sapl2c/wasm/r2w/rt_wasm.c", "experiments/sapl2c/wasm/r2w/bouw.sh"];
const R2W_GEBOUWD = ["websapl/engine/r2w/rt.js", "websapl/engine/r2w/rt.wasm"];
function r2wStampLines() {
  return R2W_BRONNEN.concat(R2W_GEBOUWD).map((f) =>
    `sha256: ${crypto.createHash("sha256").update(fs.readFileSync(path.join(REPO, f))).digest("hex")} ${f}`);
}
function checkR2wRuntime() {
  const stamp = path.join(WEBSAPL, "engine", "r2w", "BRON.txt");
  if (!fs.existsSync(stamp)) return "websapl/engine/r2w/BRON.txt is missing (bash websapl/tools/build_r2w_runtime.sh)";
  const stamped = new Set(fs.readFileSync(stamp, "utf8").split("\n").filter((l) => l.startsWith("sha256: ")));
  let lines;
  try { lines = r2wStampLines(); } catch (e) { return `runtime of retag2wasm: ${e.message}`; }
  const differ = lines.filter((r) => !stamped.has(r)).map((r) => r.split(" ").pop());
  return differ.length ? `the runtime of retag2wasm no longer matches its source (${differ.join(", ")}); bash websapl/tools/build_r2w_runtime.sh` : null;
}

// engine/r2w/nb_base.{defs.txt,typedefs.txt,mk.*,mt.*} (the precompiled
// notebook base module) are built by websapl/tools/build_r2w_nb_base.sh.
// Its sources: nb_base.spp and everything it imports (sppImportClosure), plus
// the sources of the v2 programs that build it (frontend, core, codegen): a
// change to them can change nb_base (other helper names, other code).
const R2W_NB_BASE_SRC = "experiments/sapl2c/wasm/r2w/nb_base.spp";
const R2W_NB_BASE_BUILDERS = ["toolchain/frontend/spp_frontend.spp", "toolchain/compiler/core.spp", "toolchain/backend/codegen.spp"];
const R2W_NB_BASE_GEBOUWD = [
  "websapl/engine/r2w/nb_base.defs.txt",
  "websapl/engine/r2w/nb_base.typedefs.txt",
  "websapl/engine/r2w/nb_base.mk.wasm",
  "websapl/engine/r2w/nb_base.mk.json",
  "websapl/engine/r2w/nb_base.mt.wasm",
  "websapl/engine/r2w/nb_base.mt.json"
];
function r2wNbBaseStampLines() {
  const bronnen = new Set();
  for (const f of [R2W_NB_BASE_SRC, ...R2W_NB_BASE_BUILDERS]) sppImportClosure(f, bronnen);
  return [...bronnen].sort().concat(R2W_NB_BASE_GEBOUWD).map((f) =>
    `sha256: ${crypto.createHash("sha256").update(fs.readFileSync(path.join(REPO, f))).digest("hex")} ${f}`);
}
function checkR2wNbBase() {
  const stamp = path.join(WEBSAPL, "engine", "r2w", "nb_base.BRON.txt");
  if (!fs.existsSync(stamp)) return "websapl/engine/r2w/nb_base.BRON.txt is missing (bash websapl/tools/build_r2w_nb_base.sh)";
  const stamped = new Set(fs.readFileSync(stamp, "utf8").split("\n").filter((l) => l.startsWith("sha256: ")));
  let lines;
  try { lines = r2wNbBaseStampLines(); } catch (e) { return `nb_base of retag2wasm: ${e.message}`; }
  const differ = lines.filter((r) => !stamped.has(r)).map((r) => r.split(" ").pop());
  return differ.length ? `nb_base no longer matches its source (${differ.join(", ")}); bash websapl/tools/build_r2w_nb_base.sh` : null;
}

const R2W_TOOLS_NAMES = ["driver", "typecheck", "saplcomp_module", "sapl2c"];
// A Sapl+ file and everything it imports (`import "..."` and `#import "..."`),
// sorted: the sources of a tool built with Toolchain v2.
function sppImportClosure(rel, seen = new Set()) {
  if (seen.has(rel)) return seen;
  seen.add(rel);
  const text = fs.readFileSync(path.join(REPO, rel), "utf8");
  for (const m of text.matchAll(/^#?import\s+"([^"]+)"/gm)) sppImportClosure(m[1], seen);
  return seen;
}
function r2wToolsStampLines() {
  const bronnen = new Set();
  for (const t of R2W_TOOLS_NAMES) sppImportClosure(`experiments/sapl2c/wasm/r2w/tools/tool_${t}.spp`, bronnen);
  // and the v2 programs that build them (saplc: frontend and core; codegen)
  for (const f of R2W_NB_BASE_BUILDERS) sppImportClosure(f, bronnen);
  bronnen.add("toolchain/saplc");  // its options (kind hints, --target=rtb) shape the .rtb
  const srcRegels = [...bronnen].sort().map((f) =>
    `sha256: ${crypto.createHash("sha256").update(fs.readFileSync(path.join(REPO, f))).digest("hex")} ${f}`);
  const binRegels = [];
  for (const t of R2W_TOOLS_NAMES) {
    for (const ext of ["mk.wasm", "mk.json", "mt.wasm", "mt.json"]) {
      const f = `websapl/engine/r2w/tool_${t}.${ext}`;
      binRegels.push(`sha256: ${crypto.createHash("sha256").update(fs.readFileSync(path.join(REPO, f))).digest("hex")} ${f}`);
    }
  }
  return srcRegels.concat(binRegels);
}
function checkR2wTools() {
  const stamp = path.join(WEBSAPL, "engine", "r2w", "tools.BRON.txt");
  if (!fs.existsSync(stamp)) return "websapl/engine/r2w/tools.BRON.txt is missing (bash websapl/tools/build_r2w_tools.sh)";
  const stamped = new Set(fs.readFileSync(stamp, "utf8").split("\n").filter((l) => l.startsWith("sha256: ")));
  let lines;
  try { lines = r2wToolsStampLines(); } catch (e) { return `tools of retag2wasm: ${e.message}`; }
  const differ = lines.filter((r) => !stamped.has(r)).map((r) => r.split(" ").pop());
  return differ.length ? `the compiler tools of retag2wasm no longer match their source (${differ.join(", ")}); bash websapl/tools/build_r2w_tools.sh` : null;
}

function main() {
  if (process.argv.includes("--r2w-stamp")) { console.log(r2wStampLines().join("\n")); return; }
  if (process.argv.includes("--r2w-nb-base-stamp")) { console.log(r2wNbBaseStampLines().join("\n")); return; }
  if (process.argv.includes("--r2w-tools-stamp")) { console.log(r2wToolsStampLines().join("\n")); return; }
  const check = process.argv.includes("--check");
  // --available (the public export, websapl/tools/build_site.sh): only the
  // copies whose source is in this tree; the r2w modules are built after this.
  const available = process.argv.includes("--available");
  const sandbox = checkCleanSandbox();
  if (sandbox) console.log(`NOTE     ${sandbox}`);
  // each check on its own: one stale piece must not hide the others
  const r2w = available ? [] : [checkR2wRuntime(), checkR2wNbBase(), checkR2wTools()].filter(Boolean);
  for (const m of r2w) console.log(`NOTE     ${m}`);
  let drift = (sandbox ? 1 : 0) + r2w.length;
  let written = 0;
  let errors = 0;   // a source that must not be copied (e.g. an outdated .jvb)
  let skipped = 0;
  for (const entry of ENTRIES) {
    const dst = path.join(WEBSAPL, entry.dst);
    if (available && !fs.existsSync(path.join(REPO, entry.src))) { skipped++; continue; }
    let want;
    try {
      want = expected(entry);
    } catch (err) {
      console.error(`ERROR ${err.message}`);
      drift++;
      errors++;
      continue;
    }
    const have = fs.existsSync(dst) ? fs.readFileSync(dst) : null;
    if (have && have.equals(want)) continue;
    drift++;
    const what = have ? "differs" : "missing";
    if (check) {
      console.log(`${what.padEnd(9)} websapl/${entry.dst}  (source: ${entry.src})`);
    } else {
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.writeFileSync(dst, want);
      written++;
      console.log(`updated   websapl/${entry.dst}  (source: ${entry.src}, ${what})`);
    }
  }
  if (check) {
    console.log(drift ? `${drift} of ${ENTRIES.length} copies differ from their source.` : `All ${ENTRIES.length} copies in websapl/ are equal to their source.`);
    process.exit(drift ? 1 : 0);
  }
  console.log(written ? `${written} file(s) updated. A new file among them? Then also run: node websapl/tools/build_manifest.js` : `Nothing to do: all ${ENTRIES.length} copies are equal already.`);
  if (available) console.log(`${skipped} copies skipped: their source is not in this tree.`);
  if (errors || sandbox || r2w.length) process.exit(1);
}

main();
