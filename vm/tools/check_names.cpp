// Checks that the text names of the instructions (instructionnames[] in
// parser.cpp, with which the text reader reads a .jmvm) match the instruction table
// (vm/gen/names.inc, from vm/instructions.tab). instructionnames has a
// layout of its own: the opcodes 0..49, then the subcodes of _AUX 0..20 (from slot
// _AUX), then "eop" and "ccreatet". The other names (force, pushcaf, ...) are known to
// parser_text.cpp as separate aliases. Run by bash vm/generate.sh --check.
#include <stdio.h>
#include <string.h>
#include "../simtypes.h"
#include "../gen/names.inc"
extern const char* instructionnames[];
extern const int num_instructionnames;
int main() {
    int errors = 0;
    for (int k = 0; k < _AUX; k++)
        if (strcmp(instructionnames[k], jmvm_op_names[k]) != 0) {
            printf("opcode %d: parser.cpp \"%s\", table \"%s\"\n", k, instructionnames[k], jmvm_op_names[k]); errors++;
        }
    for (int k = 0; _AUX + k < num_instructionnames - 2; k++)
        if (k >= JMVM_NUM_AUX || strcmp(instructionnames[_AUX + k], jmvm_aux_names[k]) != 0) {
            printf("subcode %d: parser.cpp \"%s\", table \"%s\"\n", k, instructionnames[_AUX + k], k < JMVM_NUM_AUX ? jmvm_aux_names[k] : "?"); errors++;
        }
    if (errors) printf("check_names: %d difference(s) between instructionnames (parser.cpp) and vm/instructions.tab\n", errors);
    return errors != 0;
}
