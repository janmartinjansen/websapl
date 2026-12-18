#!/bin/bash
# Verify VM quiet mode (-q), --stats, print 5, print 6, syscall 10 (sysArg), and syscall 8 under -q.
set -euo pipefail
cd "$(dirname "$0")/../.."

T=$(mktemp -d /tmp/test_vm_cli.XXXXXX)
trap 'rm -rf "$T"' EXIT

# 1. Test print 5 (clean value print without "res: ") and -q + --stats
cat > "$T/p5.jmvm" << 'EOF'
start #
            call 0                                   || start
            print 5
            stop
0           push 42                                  || start
            return 0
.metadata
functions 1
  func 0 start 0 0
.endmetadata
EOF

# 2. Test print 6 (silent exit code capture)
cat > "$T/p6.jmvm" << 'EOF'
start #
            call 0                                   || start
            print 6
            stop
0           push 7                                   || start
            return 0
.metadata
functions 1
  func 0 start 0 0
.endmetadata
EOF

# 3. Test syscall 10 (sysArg): prints argc, arg 0, arg 1, and out-of-bounds arg 5 (empty)
cat > "$T/args.jmvm" << 'EOF'
start #
            call 0                                   || start
            print 6
            stop
0           push -1                                  || start
            syscall 10
            print 0
            push 0
            syscall 10
            print 3
            push 1
            syscall 10
            print 3
            push 5
            syscall 10
            strop 2
            print 0
            push 0
            return 0
.metadata
functions 1
  func 0 start 0 0
.endmetadata
EOF

# 4. Test uncaught syscall 8 under -q (should write to stderr, nothing on stdout, exit 1)
cat > "$T/err.jmvm" << 'EOF'
start #
            call 0                                   || start
            print 6
            stop
0           push "boom\n"                            || start
            syscall 8
            return 0
.metadata
functions 1
  func 0 start 0 0
.endmetadata
EOF

for f in p5 p6 args err; do
    ./jmvm2jvb "$T/$f.jmvm" "$T/$f.jvb" >/dev/null
done

for VM in ./runfast ./runswitchfast ./run; do
    out=$($VM -q "$T/p5.jvb")
    [ "$out" = "42" ] || { echo "FAIL ($VM p5): got '$out'" >&2; exit 1; }

    rc=0
    out=$($VM -q "$T/p6.jvb") || rc=$?
    [ "$rc" -eq 7 ] || { echo "FAIL ($VM p6 rc): got $rc" >&2; exit 1; }
    [ -z "$out" ] || { echo "FAIL ($VM p6 stdout): got '$out'" >&2; exit 1; }

    out=$($VM -q "$T/args.jvb" -- hello world)
    [ "$out" = "2 hello world 0 " ] || { echo "FAIL ($VM args): got '$out'" >&2; exit 1; }

    err_out=$($VM -q --stats "$T/p5.jvb" 2>"$T/stats.txt")
    [ "$err_out" = "42" ] || { echo "FAIL ($VM --stats stdout): got '$err_out'" >&2; exit 1; }
    grep -q "^time " "$T/stats.txt" || { echo "FAIL ($VM --stats stderr): missing time" >&2; exit 1; }

    rc=0
    out=$($VM -q "$T/err.jvb" 2>"$T/err.txt") || rc=$?
    [ "$rc" -eq 1 ] || { echo "FAIL ($VM err rc): got $rc" >&2; exit 1; }
    [ -z "$out" ] || { echo "FAIL ($VM err stdout): got '$out'" >&2; exit 1; }
    [ "$(cat "$T/err.txt")" = "boom" ] || { echo "FAIL ($VM err stderr): got '$(cat "$T/err.txt")'" >&2; exit 1; }
done

# 5. Verify legacy behavior (without -q) still emits "res: " on print 4
# (built here: the public repository commits no .jvb outside the seed)
./toolchain/saplc benchmarks/fib.cfp --target=jvb-legacy -o "$T/fib_legacy.jvb" -q
leg_out=$(./runfast "$T/fib_legacy.jvb" | grep "^res:") || true
[ "$leg_out" = "res: 126491971" ] || { echo "FAIL (legacy print 4): got '$leg_out'" >&2; exit 1; }

echo "test_vm_cli: PASS (runfast, runswitchfast, run)"
