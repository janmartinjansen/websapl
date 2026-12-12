// jvbtool_wasm.cpp: jmvm2jvb and jvb2jmvm together in one wasm for WebSapl (11
// October 2026). The VM wasm reads only .jvb (parser_no_text.cpp); with this the
// worker converts .jmvm text that exists only as text (an edited tab, a .jmvm
// from the file tree), and makes the text for the jmvm tab from the .jvb that
// gen1 or retagcomp wrote. The same division of roles as native: the text
// reader is in the converter, not in the VM.
//   jvbtool jmvm2jvb [--nosrc] in.jmvm out.jvb
//   jvbtool jvb2jmvm in.jvb out.jmvm
// jmvm2jvb.cpp and jvb2jmvm.cpp are built with -Dmain=main_jmvm2jvb and
// -Dmain=main_jvb2jmvm (websapl/tools/build_wasm.sh).
#include <stdio.h>
#include <string.h>

int main_jmvm2jvb(int argc, char** argv);
int main_jvb2jmvm(int argc, char** argv);

int main(int argc, char** argv) {
    if (argc > 1 && strcmp(argv[1], "jmvm2jvb") == 0) return main_jmvm2jvb(argc - 1, argv + 1);
    if (argc > 1 && strcmp(argv[1], "jvb2jmvm") == 0) return main_jvb2jmvm(argc - 1, argv + 1);
    fprintf(stderr, "usage: jvbtool jmvm2jvb|jvb2jmvm ...\n");
    return 2;
}
