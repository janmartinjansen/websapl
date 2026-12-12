#!/usr/bin/env python3
"""Haskell notebook cells -> `:nb` input (step 2 of
docs/2026-11-10_haskell_notebook_via_nb_plan.md).

    python3 haskell_lite/hs_to_nb.py X.hs     (repo root)

X.hs is a program with `-- @@cel K def|expr|io` markers. Runs the cell mode
of hs2spp and prints `:nb` input: the Prelude as an imported module (cell
PRELUDE_CELL), the generated block (cell GEN_CELL), then the cells.
"""
import subprocess, sys

PRELUDE_CELL = 900000
GEN_CELL = 900001
PRELUDE_IMPORT = 'import "haskell_lite/hprelude.spp" as HP (..)'


def hs2spp(path):
    p = subprocess.run(["./runfast", "haskell_lite/hs2spp.jmvm"], input=path + "\n",
                       capture_output=True, text=True)
    out = p.stdout
    i = out.find("@@hscel ")
    if i < 0:
        raise RuntimeError((out + p.stderr).strip()[:400])
    # the VM's own lines at the end ("res: 0", statistics)
    return out[i:].split("\nres: ")[0]


def blocks(text):
    """[(cell, kind, text)] and the generated block."""
    cells, gen, cur = [], [], None
    for line in text.split("\n"):
        if line.startswith("@@hscel "):
            _, k, kind = line.split()
            cur = [int(k), kind, []]
            cells.append(cur)
        elif line == "@@hsgen":
            cur = None
        elif cur is None:
            gen.append(line)
        else:
            cur[2].append(line)
    return [(k, kind, "\n".join(ls).strip()) for k, kind, ls in cells], "\n".join(gen).strip()


def sapl_string(s):
    return '"' + s.replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n").replace("\t", "\\t").replace("\r", "") + '"'


def nb_input(cells, gen, stdin=""):
    """An IO cell runs with `stdin` as its input (hp_runWithInput), never with
    the session's own input (as the notebook page does)."""
    out = ["@@mode any", f"@@def {PRELUDE_CELL}", PRELUDE_IMPORT]
    if gen:
        out += [f"@@def {GEN_CELL}", gen]
    n = 0
    for k, kind, text in cells:
        if kind == "def":
            if text:
                out += [f"@@def {k}", text]
        else:
            n += 1
            if kind == "io" and text.startswith("hp_runMain ("):
                text = "hp_runWithInput " + sapl_string(stdin) + " (" + text[len("hp_runMain ("):]
            out += [f"@@expr {k} {n}", text]
    return "\n".join(out) + "\n"


if __name__ == "__main__":
    cells, gen = blocks(hs2spp(sys.argv[1]))
    sys.stdout.write(nb_input(cells, gen))
