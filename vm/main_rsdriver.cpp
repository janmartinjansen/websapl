// rs-driver (and rs-driver-prof): the REPL in Sapl as a resident program,
// with pausing at readLine; the same entry point as in WebSapl
// (jmvm_rs_start/jmvm_rs_feed). Reads the input lines from stdin itself. Until
// 11 October 2026 behind #ifdef RS_DRIVER in vm.cpp.
#include "vm.cpp"

// The profile per function to stderr: the instructions per function (the
// nearest function entry at or before the address), the top 40.
static void profDump() {
    std::vector<std::pair<long, const char*>> starts;
    for (int k = 0; k < num_functions; k++) starts.push_back({(long)function_table[k].label_idx, function_table[k].name});
    std::sort(starts.begin(), starts.end());
    std::map<std::string, unsigned long> per;
    unsigned long total = 0;
    for (long a = 0; a < g_pcHistN; a++) {
        if (!g_pcHist[a]) continue;
        total += g_pcHist[a];
        auto it = std::upper_bound(starts.begin(), starts.end(), std::make_pair(a, (const char*)"\xff\xff"),
                                   [](const std::pair<long, const char*>& x, const std::pair<long, const char*>& y) { return x.first < y.first; });
        per[it == starts.begin() ? std::string("?") : std::string((it - 1)->second)] += g_pcHist[a];
    }
    std::vector<std::pair<std::string, unsigned long>> v(per.begin(), per.end());
    std::sort(v.begin(), v.end(), [](auto& x, auto& y) { return x.second > y.second; });
    fprintf(stderr, "profile: %lu instructions\n", total);
    // Per component: the module prefix (pp_flat__, tc_flat__,
    // sm_flat__), lk (laadformaat/link.cfp), and the rest.
    std::map<std::string, unsigned long> parts;
    for (auto& kv : v) {
        const std::string& n = kv.first;
        size_t m = n.find("__");
        std::string part = (m != std::string::npos && m >= 5 && n.compare(m - 5, 5, "_flat") == 0) ? n.substr(0, m) : (n.compare(0, 2, "lk") == 0 ? "lk (link.cfp)" : "overig");
        parts[part] += kv.second;
    }
    for (auto& kv : parts) fprintf(stderr, "  deel %-14s %5.1f%%  %lu\n", kv.first.c_str(), 100.0 * kv.second / total, kv.second);
    for (size_t i = 0; i < v.size() && i < 40; i++) fprintf(stderr, "  %5.1f%%  %10lu  %s\n", 100.0 * v[i].second / total, v[i].second, v[i].first.c_str());
}

// Native test of pause/resume: reads lines from stdin itself and passes
// them one by one with jmvm_rs_feed (end of input: an empty line).
int rsDriverMain(int argc, char** argv) {
    if (argc < 2) { printf("usage: rs-driver prog.jmvm\n"); return 1; }
    rsMakeWorkDir();
    int st = jmvm_rs_start(argv[1]);
    static char buf[65536];
    while (st == 1) {
        const char* l = "";
        if (fgets(buf, sizeof(buf), stdin)) {
            size_t n = strlen(buf);
            while (n > 0 && (buf[n - 1] == '\n' || buf[n - 1] == '\r')) buf[--n] = '\0';
            l = buf;
        }
        st = jmvm_rs_feed(l);
    }
    if (VM_PROFILE) profDump();
    return st < 0 ? 1 : 0;
}

int main(int argc, char** argv) {
   open_files[0] = stdin;
   open_files[1] = stdout;
   return rsDriverMain(argc, argv);
}
