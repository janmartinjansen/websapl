#!/bin/bash
# The cache of the parsed typed Prelude for hs2spp (hprelude_types.pack, see
# "The Prelude cache" in hs2spp.spp): made from hprelude_types.hs by
# `echo @cache | ./runfast haskell_lite/hs2spp.jmvm`. hlite.sh and
# test_hlite.sh remake it when it is older than hs2spp.jmvm or the Prelude.
# A stale cache only costs time (hs2spp then parses the Prelude itself), but
# after a change to the parser's types it must be remade.
#   bash haskell_lite/prelude_pack.sh            remake
#   bash haskell_lite/prelude_pack.sh --check    is the committed one up to date?
cd "$(dirname "$0")/.."
H=haskell_lite
if [ "$1" = "--check" ]; then
  T=$(mktemp); cp $H/hprelude_types.pack $T 2>/dev/null
  echo @cache | ./runfast $H/hs2spp.jmvm > /dev/null 2>&1
  if cmp -s $T $H/hprelude_types.pack; then echo "ok    $H/hprelude_types.pack"; rm -f $T; exit 0; fi
  cp $T $H/hprelude_types.pack; rm -f $T; touch $H/hprelude_types.pack
  echo "STALE $H/hprelude_types.pack: bash $H/prelude_pack.sh"; exit 1
fi
echo @cache | ./runfast $H/hs2spp.jmvm 2>&1 | grep -q "cache written" || { echo "prelude_pack: hs2spp wrote no cache"; exit 1; }
