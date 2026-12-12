// The ordinary VM (run, runswitch, runfast, runswitch-debug, run-loadcode, the
// WebSapl wasm, ...): reads a program, runs it and prints the counts.
// One translation unit with vm.cpp (computed goto and inlining the
// helpers require that). Until 11 October 2026 this main was at the bottom of vm.cpp,
// with the other two behind #ifdef (docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md).
#include "vm.cpp"

int main(int argc, char** argv) {
   const char* env_quiet = getenv("JMVM_QUIET");
   if (env_quiet && strcmp(env_quiet, "1") == 0) g_vmQuiet = 1;
   const char* progPath = NULL;
   for (int i = 1; i < argc; i++) {
      if (strcmp(argv[i], "--") == 0) {
         g_progArgc = argc - (i + 1);
         g_progArgv = argv + (i + 1);
         break;
      } else if (!progPath && (strcmp(argv[i], "-q") == 0 || strcmp(argv[i], "--quiet") == 0)) {
         g_vmQuiet = 1;
      } else if (!progPath && strcmp(argv[i], "--stats") == 0) {
         g_vmStatsStderr = 1;
      } else if (!progPath) {
         progPath = argv[i];
      }
   }
   if (g_vmQuiet) parser_quiet = 1;
   if (progPath && !g_vmQuiet) printf("VM starting for %s\n", progPath);
   open_files[0] = stdin;
   open_files[1] = stdout;
   open_files[2] = stderr;
   heap    = heapNewStart(heapsize);
   oldheap = heapNewStart(heapsize);
   end = heap + heapsize;
   cur = heap;
   parser = Parser();
   CodeWord* prog;
   if (progPath)
     prog = parser.readProgramLabels(progPath);
   else {
    printf("usage: simgoto [-q|--quiet] [--stats] file.lijvm [-- args...]\n");
    return 0;
    }
    if (!g_vmQuiet) {
       printf("execution started, progsize=%d\n", parser.progsize);
       fflush(stdout);
    }
    // Room for chunks the program loads later itself (lookup
    // "@install:..."): only reserved, written only when used.
    g_progCap = parser.progsize + 4000000;
    CodeWord* program = new CodeWord[g_progCap];
    g_codeArr = program;   // for the code hash (vm/dynamics.h)
    g_progEnd = parser.progsize - 1;
    g_numStrings = parser.no_strings;
   for(int i=0;i<parser.progsize;i++) program[i] = prog[i];
   g_codeHash = codeHashOf(prog, parser.progsize, parser.strings, parser.no_strings);
   //parser.printCode(program,parser.progsize);  // legacy debug dump, no longer needed
   strings = parser.strings;
   clock_t start, end;
        nrgc = 0;
        if (VM_COUNTS) {
            instrCount = 0;
            callCount = 0;
            createCount = 0;
        }
        if (VM_DEBUG) {
        DEBUG_INSTALL_SIGNAL_HANDLERS();
        {
            int hang_timeout = 30;
            const char* env_timeout = getenv("JMVM_HANG_TIMEOUT");
            if (env_timeout) hang_timeout = atoi(env_timeout);
            DEBUG_ARM_HANG_TIMER(hang_timeout);
        }
        }
        start = clock();
        run(program);
        end = clock();
        if (!g_vmQuiet) {
            printTime(end-start);
            printf("nr gc: %d\n",nrgc);
#ifdef HEAP_GROW
            printf("heap: %d cells after growing %d times\n", heapsize, nrGrow);
#endif
            if (VM_COUNTS) {
                // Only if counted: the websapl variant (VM_COUNTS 2) does not count
                // instructions. Deliberately instrCount > 0 and not VM_COUNTS == 1: this way
                // instrCount keeps existing, and without that global variable the wasm warm
                // in Chrome was 14% slower on fib (a different layout of the globals,
                // 28 October 2026).
                if (instrCount > 0) printf("instr executed: %ld\n", instrCount);
                printf("calls: %ld\n", callCount);
                printf("creates: %ld\n", createCount);
            }
        } else if (g_vmStatsStderr) {
            clock_t dt = end - start;
            fprintf(stderr, "time %ld.%02ld s, gc %d", dt / 1000000, (dt / 10000) % 100, nrgc);
#ifdef HEAP_GROW
            fprintf(stderr, ", heap %d (%d grows)", heapsize, nrGrow);
#endif
            if (VM_COUNTS) {
                if (instrCount > 0) fprintf(stderr, ", instr %ld", instrCount);
                fprintf(stderr, ", calls %ld, creates %ld", callCount, createCount);
            }
            fprintf(stderr, "\n");
        }
        return g_vmExitCode;
}
