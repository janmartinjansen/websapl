# Toolchain v2 seed

`spp_frontend.jvb` and `core.jvb` are the two programs that start the build of
Toolchain v2 (`bash toolchain/build.sh`). They are compiled Sapl+ (JMVM
bytecode): the seed builds the four v2 programs from source, the result builds
them again, and the two rounds must be byte-identical.

Do not edit or replace these files by hand. Refresh them with
`bash toolchain/tools/update_seed.sh`, which accepts a new seed only if it
reproduces itself and (in the private repository) the independent GHC route
reproduces it too.

| | |
|---|---|
| Made | 2026-12-10 |
| From sources at commit | `a67f1431` (with uncommitted changes in toolchain/) |
| `spp_frontend.jvb` | 1442364 B, sha256 `63aacaa1243ab61d58b6aa5df4bd0b9feb5bf1db812e736bb7fa7a748e1273a4` |
| `core.jvb` | 1457204 B, sha256 `e31bb918888f271c955ffcc64c89d6b9b9c12eeabce477be3b0b0ffaa330d70f` |
| Self-reproduction | yes (`toolchain/build.sh`: round 1 == round 2) |
| GHC route | yes: toolchain/tools/check_seed_ghc.sh reproduced all four programs byte for byte |
