#!/usr/bin/env python3
"""Step 2 of docs/2026-11-10_haskell_notebook_via_nb_plan.md: every test
program, cut into notebook cells, must print the same through the `:nb`
session as through hlite.sh.

    python3 haskell_lite/test_hlite_cells.py [files...]   (repo root)

A program is cut at each top-level paragraph (a line at column 0 after a
blank line) into definition cells; the header (module, imports) stays in
front; a last IO cell runs `main`. The printed output of that cell is
compared with `bash haskell_lite/hlite.sh X.hs`.
"""
import glob, os, re, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(__file__))
import hs_to_nb as H

DEFAULT = ["haskell_lite/tests/ok/types", "haskell_lite/tests/ok/classes", "haskell_lite/tests/ok/record",
           "haskell_lite/tests/ok/list", "haskell_lite/tests/ok/monad", "haskell_lite/tests/ok/map",
           "haskell_lite/tests/ok/double", "haskell_lite/tests/ok/h98", "haskell_lite/tests/ok/m0", "haskell_lite/tests/ok/m1", "haskell_lite/tests/ok/compare",
           "haskell_lite/tests/ok/benchmarks", "haskell_lite/tests/ok/stage2"]
HEADER = re.compile(r"^(module\s|import\s|--|\{-|\s*$)")


def cut(src):
    """The program with `-- @@cel K kind` markers; returns (text, cell of main)."""
    lines = src.split("\n")
    out, k, i = [], 0, 0
    while i < len(lines) and HEADER.match(lines[i]) and not lines[i].startswith("{-#") or (i < len(lines) and lines[i].startswith("{-#")):
        out.append(lines[i]); i += 1
    first = True
    prev_blank = True
    for l in lines[i:]:
        starts = l and not l[0].isspace() and not l.startswith("--") and not l.startswith("{-")
        if starts and (first or prev_blank):
            out.append(f"-- @@cel {k} def"); k += 1; first = False
        out.append(l)
        prev_blank = l.strip() == ""
    out += [f"-- @@cel {k} io", f"nbCel{k} =", "  main", ""]
    return "\n".join(out), k


def session_output(nb_file, cell):
    p = subprocess.run(["perl", "-e", "alarm 120; exec @ARGV", "./rs-driver", "repl_sapl/build/mini_repl.jmvm"],
                       input=f":nb {nb_file}\nquit\n", capture_output=True, text=True)
    lines = [l[6:] if l.startswith("repl> ") else l for l in p.stdout.split("\n")]
    errs = [l for l in lines if l.startswith("@@deferror") or l.startswith("@@error") or "fout:" in l]
    try:
        a = lines.index(f"@@begin {cell}")
    except ValueError:
        return None, errs or [p.stdout[-300:]]
    got = []
    for l in lines[a + 1:]:
        if l == "@@value" or l == f"@@end {cell}" or l.startswith("@@error"):
            break
        got.append(l)
    return "\n".join(got), errs


def one(path, tmp):
    key = re.sub(r"[/.]", "_", path)
    inp_path = path[:-3] + ".in"
    stdin = open(inp_path).read() if os.path.exists(inp_path) else ""
    # library modules (haskell_lite/lib) work in a notebook; an own
    # module next to the program is not copied along to the notebook here
    for m in re.findall(r"^import +(?:qualified +)?([A-Z][A-Za-z0-9.]*)", open(path).read(), re.M):
        if os.path.exists(os.path.join(os.path.dirname(path), m.replace(".", "/") + ".hs")):
            return "skip", path, "imports own module " + m
    want = subprocess.run(["bash", "haskell_lite/hlite.sh", path], input=stdin, capture_output=True, text=True)
    if want.returncode != 0:
        return "skip", path, "hlite.sh fails"
    text, cell = cut(open(path).read())
    hs = os.path.join(tmp, key + ".hs")
    open(hs, "w").write(text)
    try:
        cells, gen = H.blocks(H.hs2spp(hs))
    except RuntimeError as e:
        return "FAIL", path, "hs2spp: " + str(e)[:200]
    nb = os.path.join(tmp, key + ".nb")
    open(nb, "w").write(H.nb_input(cells, gen, stdin))
    # `@@begin n` counts the expression cells (n), not the cell number
    n = [k for k, kind, _ in cells if kind != "def"].index(cell) + 1
    got, errs = session_output(nb, n)
    if got is None:
        return "FAIL", path, "session: " + " | ".join(errs)[:300]
    if got.rstrip() == want.stdout.rstrip():
        return "equal", path, ""
    return "DIFF", path, f"wanted {want.stdout[:60]!r} got {got[:60]!r} {' | '.join(errs)[:200]}"


def main():
    files = sys.argv[1:] or sorted(f for d in DEFAULT for f in glob.glob(d + "/*.hs"))
    tmp = tempfile.mkdtemp(prefix="hlite_cellen_")
    with ThreadPoolExecutor(4) as ex:
        res = list(ex.map(lambda f: one(f, tmp), files))
    for st, f, msg in res:
        if st != "equal":
            print(st, f, msg)
    c = lambda s: sum(1 for r in res if r[0] == s)
    print(f"{c('equal')} equal, {c('DIFF')} different, {c('FAIL')} failed, {c('skip')} skipped (hlite.sh fails, or a program with modules)")


if __name__ == "__main__":
    main()
