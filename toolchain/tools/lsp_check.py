#!/usr/bin/env python3
"""LSP diagnostics wrapper over toolchain/build/spp_frontend.jvb (--check-only)."""

import argparse
import json
import os
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DIAG_RE = re.compile(r"^([^:\s]+):\s*(ERROR|WARNING):\s*(.*)$")
SIG_RE = re.compile(r"^([^\s:]+)\s*::\s*(.+)$")


def parse_report(stdout_text: str):
    diagnostics = []
    signatures = []
    for raw_line in stdout_text.splitlines():
        line = raw_line.strip()
        if not line:
            continue
        m_diag = DIAG_RE.match(line)
        if m_diag:
            sym, sev, msg = m_diag.groups()
            diagnostics.append(
                {
                    "symbol": sym,
                    "severity": "error" if sev == "ERROR" else "warning",
                    "message": msg,
                }
            )
            continue
        m_sig = SIG_RE.match(line)
        if m_sig:
            sym, ty = m_sig.groups()
            signatures.append({"symbol": sym, "type": ty})
    has_errors = any(d["severity"] == "error" for d in diagnostics)
    return diagnostics, signatures, has_errors


def main():
    ap = argparse.ArgumentParser(
        description="Emit LSP-friendly JSON diagnostics & inferred signatures for a .spp file."
    )
    ap.add_argument("file", help="Path to .spp file to check")
    ap.add_argument(
        "--fail-on-error",
        action="store_true",
        help="Exit with status 1 if any diagnostic has severity 'error'",
    )
    args = ap.parse_args()

    file_abs = Path(os.path.abspath(args.file))
    if not file_abs.is_file():
        print(f"lsp_check: file not found: {args.file}", file=sys.stderr)
        return 2

    fe_bin = ROOT / "toolchain/build/spp_frontend.jvb"
    if not fe_bin.is_file():
        subprocess.run(["bash", "toolchain/build.sh"], cwd=ROOT, check=True, stdout=sys.stderr)

    proc = subprocess.run(
        [
            str(ROOT / "runfast-big"),
            "-q",
            str(fe_bin),
            "--",
            str(file_abs),
            "--mode=check-only",
        ],
        cwd=ROOT,
        text=True,
        capture_output=True,
        check=True,
    )
    diagnostics, signatures, has_errors = parse_report(proc.stdout)
    payload = {
        "file": str(file_abs),
        "diagnostics": diagnostics,
        "signatures": signatures,
        "hasErrors": has_errors,
    }
    print(json.dumps(payload, indent=2))
    return 1 if (args.fail_on_error and has_errors) else 0


if __name__ == "__main__":
    sys.exit(main())
