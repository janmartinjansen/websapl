// parser_convert.cpp: the native VM no longer reads .jmvm text (11 October
// 2026). If it gets a .jmvm without a matching .jvb next to it,
// ./jmvm2jvb converts the text and the VM loads the result; the text reader itself
// (parser_text.cpp) is only in jmvm2jvb (and in the WebSapl tool wasm;
// the wasm VM itself uses parser_no_text.cpp).
//
// - x.jmvm: the .jvb goes next to it (x.jvb), via a temporary file and a
//   rename, so that two processes at once never see a half file. On stderr
//   a line saying that this happened.
// - JMVM_NO_JVB=1 ("read the text"), another extension, or a directory that
//   cannot be written: to a temporary file, which is gone again after
//   reading.
// - jmvm2jvb is looked for via JMVM_JMVM2JVB, then next to the program itself,
//   then ./jmvm2jvb.
#include <cstdint>
#include <stdio.h>
#include <string.h>
#include <stdlib.h>
#include <string>
#ifdef _WIN32
#include <windows.h>
#include <io.h>
#include <process.h>
#include <sys/stat.h>
#define access _access
#define unlink _unlink
#define getpid _getpid
#ifndef R_OK
#define R_OK 4
#endif
#else
#include <unistd.h>
#include <fcntl.h>
#include <spawn.h>
#include <sys/wait.h>
#include <sys/stat.h>
extern char** environ;
#endif
#include "simtypes.h"
#include "parser.h"

#ifdef __APPLE__
// From <mach-o/dyld.h>; declared here, because runfast-big defines
// -Dstacksize=..., and mach-o/loader.h has a field with that name.
extern "C" int _NSGetExecutablePath(char* buf, uint32_t* bufsize);
#endif
extern int parser_quiet;

#ifdef _WIN32
static bool isExecutable(const std::string& p) { return !p.empty() && _access(p.c_str(), 0) == 0; }
#else
static bool isExecutable(const std::string& p) { return !p.empty() && access(p.c_str(), X_OK) == 0; }
#endif

static std::string findJmvm2jvb() {
    if (const char* e = getenv("JMVM_JMVM2JVB")) return e;
    char buf[4096];
    std::string exe;
#ifdef _WIN32
    DWORD n = GetModuleFileNameA(NULL, buf, sizeof buf - 1);
    if (n > 0 && n < sizeof buf) { buf[n] = 0; exe = buf; }
    size_t slash = exe.find_last_of("\\/");
    if (slash != std::string::npos) {
        std::string nextTo = exe.substr(0, slash + 1) + "jmvm2jvb.exe";
        if (isExecutable(nextTo)) return nextTo;
    }
    return "jmvm2jvb.exe";
#else
#ifdef __APPLE__
    uint32_t n = sizeof buf;
    if (_NSGetExecutablePath(buf, &n) == 0) exe = buf;
#else
    ssize_t n = readlink("/proc/self/exe", buf, sizeof buf - 1);
    if (n > 0) { buf[n] = 0; exe = buf; }
#endif
    size_t slash = exe.rfind('/');
    if (slash != std::string::npos) {
        std::string nextTo = exe.substr(0, slash) + "/jmvm2jvb";
        if (isExecutable(nextTo)) return nextTo;
    }
    return "./jmvm2jvb";
#endif
}

static bool endsWith(const std::string& s, const char* e) {
    size_t k = strlen(e);
    return s.size() > k && s.compare(s.size() - k, k, e) == 0;
}

// ./jmvm2jvb in out, with its output in `log`. Returns true if `out` is there.
static bool convertText(const std::string& tool, const char* in, const std::string& outPath, const std::string& log) {
#ifdef _WIN32
    SECURITY_ATTRIBUTES sa = { sizeof(SECURITY_ATTRIBUTES), NULL, TRUE };
    HANDLE hLog = CreateFileA(log.c_str(), GENERIC_WRITE, FILE_SHARE_READ, &sa, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, NULL);
    STARTUPINFOA si;
    ZeroMemory(&si, sizeof si);
    si.cb = sizeof si;
    if (hLog != INVALID_HANDLE_VALUE) {
        si.dwFlags = STARTF_USESTDHANDLES;
        si.hStdOutput = hLog;
        si.hStdError = hLog;
        si.hStdInput = GetStdHandle(STD_INPUT_HANDLE);
    }
    PROCESS_INFORMATION pi;
    ZeroMemory(&pi, sizeof pi);
    std::string cmd = "\"" + tool + "\" \"" + in + "\" \"" + outPath + "\"";
    BOOL ok = CreateProcessA(NULL, &cmd[0], NULL, NULL, TRUE, 0, NULL, NULL, &si, &pi);
    if (hLog != INVALID_HANDLE_VALUE) CloseHandle(hLog);
    if (!ok) return false;
    WaitForSingleObject(pi.hProcess, INFINITE);
    DWORD exitCode = 1;
    GetExitCodeProcess(pi.hProcess, &exitCode);
    CloseHandle(pi.hProcess);
    CloseHandle(pi.hThread);
    struct stat st;
    return exitCode == 0 && stat(outPath.c_str(), &st) == 0 && st.st_size > 0;
#else
    posix_spawn_file_actions_t fa;
    posix_spawn_file_actions_init(&fa);
    posix_spawn_file_actions_addopen(&fa, 1, log.c_str(), O_WRONLY | O_CREAT | O_TRUNC, 0644);
    posix_spawn_file_actions_adddup2(&fa, 1, 2);
    const char* args[] = { tool.c_str(), in, outPath.c_str(), NULL };
    pid_t pid;
    int r = posix_spawn(&pid, tool.c_str(), &fa, NULL, (char* const*)args, environ);
    posix_spawn_file_actions_destroy(&fa);
    if (r != 0) return false;
    int status = 0;
    waitpid(pid, &status, 0);
    struct stat st;
    return WIFEXITED(status) && WEXITSTATUS(status) == 0 && stat(outPath.c_str(), &st) == 0 && st.st_size > 0;
#endif
}

static void showLog(const std::string& log) {
    FILE* f = fopen(log.c_str(), "r");
    if (!f) return;
    char line[1024];
    while (fgets(line, sizeof line, f))
        if (!strstr(line, "Reading file") && !strstr(line, "instr read") && line[0] != '\n') fputs(line, stderr);
    fclose(f);
}

CodeWord* Parser::readProgramText(const char* filename) {
    if (access(filename, R_OK) != 0) { printf("File doesn't exist: %s\n", filename); fflush(stdout); exit(1); }
    std::string tool = findJmvm2jvb();
    if (!isExecutable(tool)) {
        fprintf(stderr, "%s: no matching .jvb, and %s is not there to convert the text (make jmvm2jvb)\n", filename, tool.c_str());
        exit(1);
    }
    std::string in = filename;
#ifdef _WIN32
    const char* tmpdir = getenv("TEMP");
    if (!tmpdir || !*tmpdir) tmpdir = getenv("TMP");
    std::string tmp = std::string(tmpdir && *tmpdir ? tmpdir : ".") + "\\jmvm_" + std::to_string(getpid());
#else
    const char* tmpdir = getenv("TMPDIR");
    std::string tmp = std::string(tmpdir && *tmpdir ? tmpdir : "/tmp") + "/jmvm_" + std::to_string(getpid());
#endif
    std::string log = tmp + ".log";
    // Next to the .jmvm, unless the text is forced or the directory is not writable.
    bool nextTo = !getenv("JMVM_NO_JVB") && endsWith(in, ".jmvm");
    std::string target = nextTo ? in.substr(0, in.size() - 5) + ".jvb" : tmp + ".jvb";
    std::string busy = nextTo ? target + ".busy." + std::to_string(getpid()) : target;
    bool ok = convertText(tool, filename, busy, log);
    if (!ok && nextTo) {   // e.g. a directory without write permission: then temporary
        unlink(busy.c_str());
        nextTo = false; target = busy = tmp + ".jvb";
        ok = convertText(tool, filename, busy, log);
    }
    if (!ok) {
        fprintf(stderr, "%s: converting with %s failed:\n", filename, tool.c_str());
        showLog(log);
        unlink(log.c_str()); unlink(busy.c_str());
        exit(1);
    }
    showLog(log);   // messages of the text reader (parse error, unknown instruction), as before
    unlink(log.c_str());
    if (nextTo) {
#ifdef _WIN32
        remove(target.c_str());
#endif
        if (rename(busy.c_str(), target.c_str()) != 0) { unlink(busy.c_str()); nextTo = false; }
        else fprintf(stderr, "note: %s made from %s (./jmvm2jvb)\n", target.c_str(), filename);
    }
    // Read as .jvb; the messages ("Reading file", "instr read") with the
    // name of the .jmvm, as scripts expect them.
    if (!parser_quiet) printf("Reading file %s\n", filename);
    fflush(stdout);
    int q = parser_quiet;
    parser_quiet = 1;
    CodeWord* prog = readProgramLabels(nextTo ? target.c_str() : busy.c_str());
    parser_quiet = q;
    if (!nextTo) unlink(busy.c_str());
    if (!parser_quiet) printf("%d instr read\n\n", progsize - 1);
    return prog;
}
