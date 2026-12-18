#!/bin/bash
# The tokens of MicroHs' lexer for a file (see Tokens.hs).
#   bash haskell_lite/oracle/tokens.sh X.hs
D=$(cd "$(dirname "$0")" && pwd)
MHS=${MHS:-$HOME/MicroHs}
[ -x "$D/tokens" ] && [ "$D/tokens" -nt "$D/Tokens.hs" ] || (cd "$D" && MHSDIR=$MHS $MHS/bin/mhs -i$MHS/src -i$MHS/mhs Tokens -otokens >/dev/null)
"$D/tokens" "$1"
