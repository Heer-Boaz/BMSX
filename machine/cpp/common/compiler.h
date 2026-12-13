#pragma once

// Compiler facilities shared by the native runtimes. Reaching an existing
// unreachable site remains undefined behavior; these emit no runtime check.
#if defined(_MSC_VER)
#define BMSX_UNREACHABLE() __assume(0)
#define BMSX_NOINLINE __declspec(noinline)
#define BMSX_ALWAYS_INLINE __forceinline
#elif defined(__GNUC__) || defined(__clang__)
#define BMSX_UNREACHABLE() __builtin_unreachable()
#define BMSX_NOINLINE [[gnu::noinline]]
#define BMSX_ALWAYS_INLINE [[gnu::always_inline]] inline
#else
#error Unsupported compiler
#endif

// GCC factors every computed goto of a function into one block. Handlers that
// re-dispatch without passing the instruction head then form an inner loop
// whose preheader is that head, and loop-invariant motion moves their
// operands there: every instruction would compute and spill them. LuaJIT's
// assembly interpreter has no such loop; keep the head equally lean.
#if defined(__GNUC__) && !defined(__clang__)
#define BMSX_DISPATCH_LOOP [[gnu::optimize("no-tree-loop-im", "no-move-loop-invariants")]]
#else
#define BMSX_DISPATCH_LOOP
#endif
