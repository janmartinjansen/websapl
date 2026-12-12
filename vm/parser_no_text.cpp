// parser_no_text.cpp: the WebSapl wasm VM does not read .jmvm text (11
// October 2026), like the native VM (parser_convert.cpp). There the VM
// converts the text itself with ./jmvm2jvb; in the browser the worker does that beforehand,
// with the tool wasm (websapl/engine/jvbtool.js, laadformaat/jvbtool_wasm.cpp),
// and the VM only gets .jvb. If text arrives here anyway, a
// clear error instead of a silent one.
#include <stdio.h>
#include <stdlib.h>
#include "simtypes.h"
#include "parser.h"

CodeWord* Parser::readProgramText(const char* filename) {
    fprintf(stderr, "%s: this VM does not read .jmvm text, only .jvb (convert the text with jmvm2jvb)\n", filename);
    exit(1);
}
