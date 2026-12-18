// Small byte code interpreter experiment
// Jan Martin Jansen
// October 2015 - May 2016, Nov 2020


#include <stdio.h>
#include <stdarg.h>
#include <time.h>
#include <cstdint>
#include "simtypes.h"
#include "parser.h"
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include <map>
#include <set>
#include <string>
#include <vector>
#include <unordered_map>
#include <algorithm>
#include <sstream>
#include <fstream>
#include <unistd.h>
#include <fcntl.h>
#include <dirent.h>
#include <sys/stat.h>
#include <signal.h>

// The VM itself is in vm/, in parts that are included here in this
// order: it is one translation unit, because computed goto needs all
// labels in one function and the helpers must be inlinable in the dispatch
// loop. A program (main) is in vm/main_*.cpp and includes this file.
// Split up on 11 October 2026 (docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md).
#include "values.h"         // values and tags (2-bit tagging, floats, chars), the arithmetic slow paths
#include "makecode.h"       // makeCode: opcodes to jump addresses, relative addresses to absolute ones
#include "state.h"          // the global state (heap, stack, counters, parser, handlers) and the CAF table
#include "faults.h"         // catchable faults: vmFault and the catch-all handler
#include "heap.h"           // the stack, the copying GC and creating heap objects and strings
#include "dynamics.h"       // walking a value without forcing it: lookup "@sprint:"/"@pack:" (phase F)
#include "meta.h"           // metadata for Sapl (@meta:...), the helpers for @install, extractCString
#include "arrays.h"         // packed arrays (strappend/strslice/strcpy, get/set/size) and get/update/boxupdate
#include "loop_support.h"   // what the dispatch loop needs around it: debug, float macros, next, run state
#include "loop.h"           // the dispatch loop runLoop and the wrapper run()
#include "loading.h"        // installLinked: putting a linked chunk after the running program
#include "rs_entry.h"       // the entry point for the REPL in Sapl (jmvm_rs_start/feed) and the work directory per process
