// The default dispatch form (since 24 October 2026): musttail (tail-call
// direct threading, dispatch_musttail.h) if the compiler supports it (Clang),
// otherwise computed goto (dispatch_goto.h, e.g. GCC's g++). Measurement and
// background: docs/2026-10-24_proef_dispatch_musttail_verslag.md.
#if defined(__clang__) && defined(__has_cpp_attribute)
#if __has_cpp_attribute(clang::musttail)
#define VM_DEFAULT_MUSTTAIL 1
#endif
#endif
#ifdef VM_DEFAULT_MUSTTAIL
#include "dispatch_musttail.h"
#else
#include "dispatch_goto.h"
#endif
