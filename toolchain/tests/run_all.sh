#!/bin/bash
# Run all enabled toolchain/ verification tests.
set -euo pipefail
cd "$(dirname "$0")/../.."

bash toolchain/tests/test_vm_cli.sh
bash toolchain/tests/test_core_parse.sh
if [ -f toolchain/tests/test_rtb.sh ]; then
    bash toolchain/tests/test_rtb.sh
fi
if [ -f toolchain/tests/test_low_ir.sh ]; then
    bash toolchain/tests/test_low_ir.sh
fi
if [ -f toolchain/tests/test_spp_frontend.sh ]; then
    bash toolchain/tests/test_spp_frontend.sh
fi
if [ -f toolchain/tests/test_vm_backend.sh ]; then
    bash toolchain/tests/test_vm_backend.sh
fi
bash toolchain/tests/test_link.sh
if [ -f toolchain/tests/test_cli.sh ]; then
    bash toolchain/tests/test_cli.sh
fi

echo "ALL TOOLCHAIN TESTS PASSED"
