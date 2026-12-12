#!/bin/bash
# r2w/bouw.sh OUTDIR [HEAPCELLS [NAME]] -- the runtime for retag2wasm (rt_wasm.c, so rt.h) with emcc
# to OUTDIR/NAME.js + NAME.wasm (default rt; EXPORT_NAME maak_NAME). The same flags as ../bouw.sh (tail calls, multivalue ABI).
# From the repo root, with emsdk.
set -e
U=$1; H=${2:-8000000}; N=${3:-rt}
mkdir -p "$U"
[ -n "$EMSDK" ] || source ~/emsdk/emsdk_env.sh > /dev/null 2>&1
emcc -O2 -mtail-call -mmultivalue -Xclang -target-abi -Xclang experimental-mv -DHEAPCELLS=$H -DSTACKCELLS=${STACKCELLS:-16000000} \
  -sALLOW_MEMORY_GROWTH=1 -sMAXIMUM_MEMORY=4GB -sINITIAL_MEMORY=20MB -sSTACK_SIZE=4MB -sALLOW_TABLE_GROWTH=1 \
  -sMODULARIZE=1 -sEXPORT_NAME=maak_$N -sINVOKE_RUN=0 -sEXIT_RUNTIME=0 -sEXPORTED_FUNCTIONS=_main,_malloc,_free \
  -sEXPORTED_RUNTIME_METHODS=callMain,FS -sFORCE_FILESYSTEM=1 -sENVIRONMENT=web,worker,node \
  experiments/sapl2c/wasm/r2w/rt_wasm.c -o "$U/$N.js"
echo "$N.wasm: $(wc -c < "$U/$N.wasm") bytes"
