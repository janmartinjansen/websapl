#!/usr/bin/env python3
"""Generate toolchain/compiler/vm_tables.spp from vm/instructions.tab.

Parses primary opcodes (`op ...`) and aux subcodes (`aux ...`) in
`vm/instructions.tab`, validates contiguous numbering, and emits an English
Sapl+ module (`TcVmTables`) containing opcode constants, mnemonic lookups,
float-op constants, and syscall constants.

Usage:
  python3 toolchain/tools/gen_vm_tables.py         # write vm_tables.spp
  python3 toolchain/tools/gen_vm_tables.py --check # exit 1 if out of sync
"""
import argparse
import os
import sys


REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
TAB_PATH = os.path.join(REPO_ROOT, "vm", "instructions.tab")
OUT_PATH = os.path.join(REPO_ROOT, "toolchain", "compiler", "vm_tables.spp")


def parse_instructions_tab(path):
    ops = []
    auxs = []
    with open(path, "r", encoding="utf-8") as f:
        for lineno, raw in enumerate(f, 1):
            line = raw.split("--", 1)[0].strip()
            if not line or line.startswith("#"):
                continue
            parts = line.split()
            kind = parts[0]
            if kind == "op":
                if len(parts) < 5:
                    raise ValueError(f"{path}:{lineno}: malformed op row: {raw!r}")
                nr = int(parts[1])
                enum_name = parts[2]
                c_label = parts[3]
                mnemonic = parts[4]
                rest = parts[5:]
                flags = [x for x in rest if x.startswith("@")]
                ops.append((nr, enum_name, c_label, mnemonic, flags))
            elif kind == "aux":
                if len(parts) < 4:
                    raise ValueError(f"{path}:{lineno}: malformed aux row: {raw!r}")
                nr = int(parts[1])
                enum_name = parts[2]
                mnemonic = parts[3]
                rest = parts[4:]
                flags = [x for x in rest if x.startswith("@")]
                auxs.append((nr, enum_name, mnemonic, flags))
            else:
                raise ValueError(f"{path}:{lineno}: unknown row kind {kind!r}")

    for idx, row in enumerate(ops):
        if row[0] != idx:
            raise ValueError(f"Non-contiguous op number: expected {idx}, got {row[0]} ({row[1]})")
    for idx, row in enumerate(auxs):
        if row[0] != idx:
            raise ValueError(f"Non-contiguous aux number: expected {idx}, got {row[0]} ({row[1]})")
    return ops, auxs


FLOAT_OPS = [
    ("Sin", 0), ("Cos", 1), ("Tan", 2), ("Asin", 3), ("Acos", 4), ("Atan", 5),
    ("Log", 6), ("Log10", 7), ("Exp", 8), ("Sqrt", 9), ("Floor", 10), ("Ceil", 11),
    ("Round", 12), ("Fabs", 13), ("Itof", 14), ("Ftoi", 15), ("Atof", 16), ("Ftoa", 17),
    ("Atan2", 25), ("PushF", 26),
]

SYSCALLS = [
    ("ReadFile", 0), ("WriteFile", 1), ("ReadLine", 2), ("PrintString", 3),
    ("OpenFile", 4), ("CloseFile", 5), ("ReadChar", 6), ("WriteChar", 7),
    ("Error", 8), ("SysClock", 9), ("SysArg", 10),
]

TEXT_ALIASES = {
    "ArrAppend": "strop 0",
    "ArrSlice": "strop 1",
    "ArrCopy": "strop 5",
    "CCREATE": "ccreatet",
}


def render_spp(ops, auxs):
    lines = [
        "// Auto-generated from vm/instructions.tab by toolchain/tools/gen_vm_tables.py.",
        "// Do not edit by hand; re-run gen_vm_tables.py after modifying vm/instructions.tab.",
        "module TcVmTables",
        "",
        'import "toolchain/common/containers.spp" as C',
        "",
        "::list = Nil | Cons !x xs",
        "",
        "// == Primary JMVM opcodes ====================================================",
    ]
    for nr, enum_name, c_label, _mnem, _flags in ops:
        suffix = ""
        if c_label == "-":
            suffix = " // retired"
        elif c_label.startswith("fu_"):
            suffix = " // superinstruction"
        lines.append(f"op_{enum_name} =: {nr}{suffix}")

    lines += [
        "",
        "// == _AUX subcodes ===========================================================",
    ]
    for nr, enum_name, _mnem, _flags in auxs:
        lines.append(f"aux_{enum_name} =: {nr}")

    lines += [
        "",
        "// == Float operations (FLOATOP operand 0) ===================================",
    ]
    for name, code in FLOAT_OPS:
        lines.append(f"fl_{name} =: {code}")

    lines += [
        "",
        "// == Syscalls (_AUX SysCall operand) ========================================",
    ]
    for name, code in SYSCALLS:
        lines.append(f"sc_{name} =: {code}")

    lines += [
        "",
        "// == Mnemonic tables for .jmvm text emission ================================",
        "opName !op",
    ]
    for nr, enum_name, c_label, mnem, _flags in ops:
        if c_label == "-" or c_label.startswith("fu_") or mnem == "-":
            continue
        text_name = TEXT_ALIASES.get(enum_name, mnem)
        lines.append(f'  | eqnum op {nr} = "{text_name}"')
    lines.append('  | otherwise = "unknown_op"')

    lines += [
        "",
        "auxName !sub",
    ]
    for nr, enum_name, mnem, _flags in auxs:
        text_name = TEXT_ALIASES.get(enum_name, mnem)
        lines.append(f'  | eqnum sub {nr} = "{text_name}"')
    lines.append('  | otherwise = "unknown_aux"')
    lines.append("")
    return "\n".join(lines)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true", help="Check that vm_tables.spp is up to date")
    args = ap.parse_args()

    ops, auxs = parse_instructions_tab(TAB_PATH)
    content = render_spp(ops, auxs)

    if args.check:
        if not os.path.exists(OUT_PATH):
            print(f"gen_vm_tables.py: missing {OUT_PATH}", file=sys.stderr)
            return 1
        with open(OUT_PATH, "r", encoding="utf-8") as f:
            existing = f.read()
        if existing != content:
            print(f"gen_vm_tables.py: {OUT_PATH} is out of date", file=sys.stderr)
            return 1
        return 0

    os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)
    with open(OUT_PATH, "w", encoding="utf-8") as f:
        f.write(content)
    print(f"generated {OUT_PATH} ({len(ops)} ops, {len(auxs)} auxs)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
