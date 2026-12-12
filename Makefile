# Sapl & JMVM
#
#   make            the VM programs, the toolchain and Haskell lite (= make all)
#   make vm         the VM programs only
#   make bootstrap  Toolchain v2 from the seed, with the fixpoint check
#   make hlite      the Haskell lite translator
#   make test       the test suite (testsuite/run.sh)
#   make clean
#
# Each VM program is vm/main_*.cpp (which includes vm/vm.cpp) plus a variant,
# -include vm/variant/<name>.h: the dispatch form, counters, profile, debug.
#
# Cross-compiling with Zig: make ZIG_TARGET=x86_64-linux-musl (or
# aarch64-linux-musl, x86_64-windows-gnu, native); see vm/README.md.

ifdef ZIG_TARGET
CXX = zig c++
ifeq ($(ZIG_TARGET),native)
CXXFLAGS = -O3 -mcpu=native -falign-functions=64
else
CXXFLAGS = -O3 -target $(ZIG_TARGET) -falign-functions=64
endif
else
# Clang gives musttail dispatch (vm/dispatch_default.h); GCC falls back to
# computed goto.
CXX := $(shell command -v clang++ >/dev/null 2>&1 && echo clang++ || echo g++)
# Tune for this CPU where that is safe: -mcpu=native on Apple silicon,
# -march=native on x86-64. Not on aarch64 Linux: GCC refuses -march/-mcpu=native
# there on some CPUs (e.g. SME without SVE2 under virtualization). Override with
# make CPU_FLAGS=...
ifeq ($(shell uname -m),arm64)
CPU_FLAGS ?= -mcpu=native
else ifeq ($(shell uname -m),x86_64)
CPU_FLAGS ?= -march=native
else
CPU_FLAGS ?=
endif
# -falign-functions=64 keeps the layout of the dispatch loop stable when a
# function elsewhere in the VM changes size.
CXXFLAGS = -O3 $(CPU_FLAGS) -falign-functions=64
endif

VM_GEN = $(wildcard vm/gen/*)
VM_SRC = vm/vm.cpp vm/printdebug.cpp vm/parser.cpp vm/parser_convert.cpp vm/simtypes.h vm/parser.h \
         $(wildcard vm/*.h) $(wildcard vm/variant/*.h) $(wildcard vm/instr/*.c) $(VM_GEN)
VM_RUN = vm/parser.cpp vm/parser_convert.cpp vm/main_run.cpp

VM_PROGRAMS = run runfast runswitch runswitchfast runfast-big run-loadcode rs-driver jmvm2jvb jvb2jmvm

.PHONY: all vm bootstrap hlite test clean

all: vm bootstrap hlite

vm: $(VM_PROGRAMS)

# The default: musttail (with Clang), otherwise computed goto; with statistics.
run: $(VM_SRC) vm/main_run.cpp | jmvm2jvb
	$(CXX) $(CXXFLAGS) -include vm/variant/run.h $(VM_RUN) -o $@

# The same without counters: the fastest build.
runfast: $(VM_SRC) vm/main_run.cpp | jmvm2jvb
	$(CXX) $(CXXFLAGS) -include vm/variant/runfast.h $(VM_RUN) -o $@

# Switch dispatch (the form of the WebAssembly VM).
runswitch: $(VM_SRC) vm/main_run.cpp | jmvm2jvb
	$(CXX) $(CXXFLAGS) -include vm/variant/runswitch.h $(VM_RUN) -o $@

runswitchfast: $(VM_SRC) vm/main_run.cpp | jmvm2jvb
	$(CXX) $(CXXFLAGS) -include vm/variant/runswitchfast.h $(VM_RUN) -o $@

# The same as run, under the name the REPL scripts use.
run-loadcode: $(VM_SRC) vm/main_run.cpp | jmvm2jvb
	$(CXX) $(CXXFLAGS) -include vm/variant/run.h $(VM_RUN) -o $@

# runfast with a larger heap and stack: runs the compiler itself.
runfast-big: $(VM_SRC) vm/main_run.cpp | jmvm2jvb
	$(CXX) $(CXXFLAGS) -include vm/variant/runfast_big.h $(VM_RUN) -o $@

# Switch dispatch with a trace of the last instructions on a crash, a hang
# (JMVM_HANG_TIMEOUT, default 30 s) or a stack-bounds violation.
runswitch-debug: $(VM_SRC) vm/main_run.cpp debugger/debug_checks.h debugger/trace.cpp | jmvm2jvb
	$(CXX) -O0 -g -include vm/variant/debug.h $(VM_RUN) -o $@

# The REPL host: reads input lines itself and pauses at readLine.
rs-driver: $(VM_SRC) vm/main_rsdriver.cpp | jmvm2jvb
	$(CXX) $(CXXFLAGS) -include vm/variant/runfast.h vm/parser.cpp vm/parser_convert.cpp vm/main_rsdriver.cpp -o $@

# The binary load format: .jmvm text to .jvb and back.
jmvm2jvb: vm/parser.cpp vm/parser_text.cpp vm/simtypes.h vm/parser.h $(VM_GEN) laadformaat/jmvm2jvb.cpp laadformaat/jvb_write.cpp
	$(CXX) $(CXXFLAGS) -I. laadformaat/jmvm2jvb.cpp laadformaat/jvb_write.cpp vm/parser.cpp vm/parser_text.cpp -o $@

jvb2jmvm: vm/parser.cpp vm/parser_convert.cpp vm/simtypes.h vm/parser.h $(VM_GEN) laadformaat/jvb2jmvm.cpp
	$(CXX) $(CXXFLAGS) -I. laadformaat/jvb2jmvm.cpp vm/parser.cpp vm/parser_convert.cpp -o $@

# Toolchain v2: the seed builds the four programs, they build themselves again,
# and both rounds must be byte-identical.
bootstrap: runfast-big jmvm2jvb
	bash toolchain/build.sh

# The translator hs2spp, built from its Sapl+ sources (saplc runs .hs files with it).
hlite: bootstrap runfast
	toolchain/saplc haskell_lite/hs2spp.spp --target=jmvm-legacy -o haskell_lite/hs2spp.jmvm -q
	./jmvm2jvb haskell_lite/hs2spp.jmvm haskell_lite/hs2spp.jvb
	bash haskell_lite/prelude_pack.sh

# The test suite (testsuite/README.md): toolchain, benchmarks on the VM and
# native, Haskell lite against GHC's output, the REPL.
test: all
	bash testsuite/run.sh

clean:
	rm -f $(VM_PROGRAMS) runswitch-debug *.exe *.pdb
	rm -rf toolchain/build
