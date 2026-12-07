#!/bin/bash
# Builds the wasm modules of WebSapl (from the repo root, with emsdk):
#   websapl/engine/jmvm.{js,wasm}     the VM; reads only .jvb (vm/parser_no_text.cpp)
#   websapl/engine/jvbtool.{js,wasm}  jmvm2jvb + jvb2jmvm (laadformaat/jvbtool_wasm.cpp)
#   websapl/engine/jmvm_tel.wasm      the VM that also counts every instruction (variant
#                                     runswitch; `?tellen=1` on a page). jmvm.wasm
#                                     counts only calls and creates (variant websapl):
#                                     counting instructions cost ~8% warm.
# The tool needs a large stack: main puts a Parser on the stack.
# Then: the WebSapl tests (websapl/tools/README.md).
set -e
cd "$(dirname "$0")/../.."
[ -n "$EMSDK" ] || source ~/emsdk/emsdk_env.sh > /dev/null 2>&1
E=websapl/engine
em++ -O3 -fwasm-exceptions -sALLOW_MEMORY_GROWTH=1 -sFORCE_FILESYSTEM=1 -sMODULARIZE=1 \
     -sEXPORT_NAME=createJMVMModule \
     -sEXPORTED_RUNTIME_METHODS='["FS","callMain","stringToUTF8","UTF8ToString","ccall","cwrap"]' \
     -lidbfs.js -include vm/variant/websapl.h vm/parser.cpp vm/parser_no_text.cpp vm/main_run.cpp -o $E/jmvm.js
T=$(mktemp -d)
em++ -O3 -I. -Dmain=main_jmvm2jvb -c laadformaat/jmvm2jvb.cpp -o $T/a.o
em++ -O3 -I. -Dmain=main_jvb2jmvm -c laadformaat/jvb2jmvm.cpp -o $T/b.o
em++ -O3 -sALLOW_MEMORY_GROWTH=1 -sFORCE_FILESYSTEM=1 -sMODULARIZE=1 -sEXPORT_NAME=createJvbTool -sINVOKE_RUN=0 -sSTACK_SIZE=8388608 \
     -sEXPORTED_RUNTIME_METHODS='["FS","callMain"]' -I. \
     laadformaat/jvbtool_wasm.cpp $T/a.o $T/b.o laadformaat/jvb_write.cpp vm/parser.cpp vm/parser_text.cpp -o $E/jvbtool.js
# The counting VM: the same glue code (jmvm.js must be equal), only the wasm.
em++ -O3 -fwasm-exceptions -sALLOW_MEMORY_GROWTH=1 -sFORCE_FILESYSTEM=1 -sMODULARIZE=1 \
     -sEXPORT_NAME=createJMVMModule \
     -sEXPORTED_RUNTIME_METHODS='["FS","callMain","stringToUTF8","UTF8ToString","ccall","cwrap"]' \
     -lidbfs.js -include vm/variant/runswitch.h vm/parser.cpp vm/parser_no_text.cpp vm/main_run.cpp -o $T/jmvm.js
cmp -s $T/jmvm.js $E/jmvm.js || { echo "jmvm.js of the counting VM differs"; exit 1; }
cp $T/jmvm.wasm $E/jmvm_tel.wasm
rm -rf $T
ls -l $E/jmvm.wasm $E/jmvm_tel.wasm $E/jvbtool.wasm
