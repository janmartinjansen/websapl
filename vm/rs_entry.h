// Part of vm.cpp: the entry point for the REPL in Sapl (jmvm_rs_start/feed) and the work directory per process.
// Not a separate header: vm.cpp includes the parts in a fixed order (one
// translation unit), see vm.cpp and docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md.

// The REPL in Sapl as a resident program (step 6, 7 October 2026): load
// (with room for the loader) and run until the first pause at readLine;
// then jmvm_rs_feed per input line. Both return 1 if the program is waiting for
// input, 0 if it is done, -1 on an error. In wasm (WebSapl)
// this session has an instance of its own: the paused run owns all
// global state (heap, CAF table, function_table, ...).
#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#define RS_EXPORT EMSCRIPTEN_KEEPALIVE
#else
#define RS_EXPORT
#endif
static CodeWord* g_rsProgram = NULL;
extern "C" {
RS_EXPORT int jmvm_rs_start(const char* path) {
    FILE* f = fopen(path, "r");
    if (!f) return -1;
    fclose(f);
    // Like main(): heap and standard files (in wasm main does not run
    // for this entry point).
    if (!heap) { heap = heapNewStart(heapsize); oldheap = heapNewStart(heapsize); }
    open_files[0] = stdin;
    open_files[1] = stdout;
    open_files[2] = stderr;
    parser_quiet = 1;
    CodeWord* prog = parser.readProgramLabels(path);
    parser_quiet = 0;
    g_progCap = parser.progsize + 4000000;
    g_rsProgram = new CodeWord[g_progCap];
    g_codeArr = g_rsProgram;   // for the code hash (vm/dynamics.h)
    if (VM_PROFILE) {
        g_pcHistN = g_progCap;
        g_pcHist = (uint32_t*)calloc(g_pcHistN, sizeof(uint32_t));
    }
    for (int i = 0; i < parser.progsize; i++) g_rsProgram[i] = prog[i];
    g_progEnd = parser.progsize - 1;
    g_numStrings = parser.no_strings;
    strings = parser.strings;
    g_codeHash = codeHashOf(prog, parser.progsize, parser.strings, parser.no_strings);
    g_pauseOnReadLine = 1;
    g_feedReady = 0;
    vmPause.active = 0;
    run(g_rsProgram);
    fflush(stdout);
    return vmPause.active ? 1 : 0;
}
RS_EXPORT int jmvm_rs_feed(const char* line) {
    if (!g_rsProgram || !vmPause.active) return 0;
    strncpy(g_feedBuf, line, sizeof(g_feedBuf) - 1);
    g_feedBuf[sizeof(g_feedBuf) - 1] = '\0';
    g_feedReady = 1;
    run(g_rsProgram);
    fflush(stdout);
    return vmPause.active ? 1 : 0;
}
}

// A work directory of its own per native process (see g_workDir), cleaned up at
// exit. Only flat files in it (the units per line).
static std::string g_ownWorkDir;
static void rsRemoveWorkDir() {
    if (g_ownWorkDir.empty()) return;
    DIR* d = opendir(g_ownWorkDir.c_str());
    if (d) {
        struct dirent* ent;
        while ((ent = readdir(d)) != NULL) {
            if (strcmp(ent->d_name, ".") == 0 || strcmp(ent->d_name, "..") == 0) continue;
            remove((g_ownWorkDir + "/" + ent->d_name).c_str());
        }
        closedir(d);
    }
    rmdir(g_ownWorkDir.c_str());
}
#ifdef _WIN32
#include <direct.h>
#include <process.h>
#endif
static void rsOnSignal(int sig) {
    rsRemoveWorkDir();
    _exit(128 + sig);
}

void rsMakeWorkDir() {
    static bool done = false;   // also lazily from lookup "@workdir"
    if (done) return;
    done = true;
#ifndef __EMSCRIPTEN__
    // Also clean up on SIGTERM/SIGINT/SIGHUP (the Workbench stops the REPL
    // with kill; atexit does not run then).
    signal(SIGTERM, rsOnSignal);
    signal(SIGINT, rsOnSignal);
#ifdef _WIN32
    _mkdir("repl_sapl");
    _mkdir("repl_sapl/gen");
    char tmpl[64];
    snprintf(tmpl, sizeof tmpl, "repl_sapl/gen/sessie_%d", _getpid());
    if (_mkdir(tmpl) == 0) {
        g_ownWorkDir = tmpl;
        g_workDir = tmpl;
        atexit(rsRemoveWorkDir);
    }
#else
    signal(SIGHUP, rsOnSignal);
    mkdir("repl_sapl", 0755);
    mkdir("repl_sapl/gen", 0755);
    char tmpl[] = "repl_sapl/gen/sessie_XXXXXX";
    if (mkdtemp(tmpl)) {
        g_ownWorkDir = tmpl;
        g_workDir = tmpl;
        atexit(rsRemoveWorkDir);
    }
#endif
#endif
}
