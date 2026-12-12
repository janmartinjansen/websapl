#!/bin/bash
# Makes vm/gen/ from vm/instructions.tab with the generator in Sapl (vm/generate.cfp,
# compiled as vm/generate.jmvm/.jvb, committed).
#   bash vm/generate.sh            write vm/gen/ again
#   bash vm/generate.sh --check    check that vm/gen/ belongs to the table
# The generator runs on the generator VM vm/tools/genvm: a copy of the
# last good runfast, so that a broken new VM cannot break its own generator
# (bash vm/tools/genvm_update.sh). After a change to
# vm/generate.cfp itself: ./compile vm/generate.cfp (with a working VM).
# docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md, §2.2.
set -euo pipefail
cd "$(dirname "$0")/.."
VM=vm/tools/genvm
# the files with a generated block (between BEGIN/EINDE GEGENEREERD)
BLOCKS="laadformaat/link.cfp sapl_compiler/jvb_asm.cfp lib/codehash.spp"
# Outside the private repository only some of these files exist.
BLOCKS=$(for f in $BLOCKS; do [ -f "$f" ] && echo "$f"; done)
# The compiled generator is committed in the private repository; elsewhere it is
# built from vm/generate.cfp with the toolchain.
if [ ! -f vm/generate.jmvm ]; then
  toolchain/saplc vm/generate.cfp --target=jmvm-legacy -o vm/generate.jmvm -q >&2 || { echo "generate: cannot build vm/generate.jmvm" >&2; exit 1; }
fi
if [ ! -x "$VM" ]; then
  echo "generate: no $VM; make it with: bash vm/tools/genvm_update.sh" >&2
  exit 2
fi
run_generator() {  # $1: directory for vm/gen, $2: root for the files with a generated block
  local out
  out=$(printf '%s\n%s\n' "$1" "$2" | "$VM" vm/generate.jmvm 2>&1) || true
  if ! grep -q '^generate: wrote ' <<< "$out"; then
    echo "generate: the generator failed:" >&2
    grep -vE '^VM starting|^Reading file|instr read|^execution started|^stop$|^Elapsed time|^nr gc|^$' <<< "$out" >&2
    exit 1
  fi
}
if [ "${1:-}" = "--check" ]; then
  T=$(mktemp -d)
  trap 'rm -rf "$T"' EXIT
  mkdir -p "$T/gen" "$T/root/laadformaat" "$T/root/sapl_compiler" "$T/root/lib"
  run_generator "$T/gen" "$T/root"
  ok=1
  diff -r vm/gen "$T/gen" > /dev/null || { echo "generate --check: vm/gen/ does NOT belong to vm/instructions.tab:" >&2; diff -r vm/gen "$T/gen" >&2; ok=0; }
  for f in $BLOCKS; do
    cmp -s "$f" "$T/root/$f" || { echo "generate --check: the generated block in $f does NOT belong to vm/instructions.tab:" >&2; diff "$f" "$T/root/$f" >&2; ok=0; }
  done
  # the text names in vm/parser.cpp (by hand) against the table
  c++ -I. -w vm/tools/check_names.cpp vm/parser.cpp vm/parser_convert.cpp -o "$T/check_names" && "$T/check_names" >&2 || { echo "generate --check: instructionnames in vm/parser.cpp does not match the table" >&2; ok=0; }
  [ $ok = 1 ] || { echo "(to update: bash vm/generate.sh)" >&2; exit 1; }
  echo "generate --check: vm/gen/ and the blocks in $BLOCKS belong to vm/instructions.tab"
else
  mkdir -p vm/gen
  run_generator vm/gen .
  echo "generate: updated vm/gen/ and the blocks in $BLOCKS"
fi
