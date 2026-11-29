#pragma once

#include <iosfwd>

namespace bmsx {

class NativeIrRegion;

// Deterministic diagnostic view of the IR, without host addresses or caches.
void dumpNativeIr(std::ostream& out, const NativeIrRegion& region);
#if defined(BMSX_NATIVE_IR_TRACE)
struct NativeInstruction;
const char* nativeIrOperationName(const NativeInstruction& row);
bool nativeIrSelected(const NativeIrRegion& region, const char* selection);
void traceNativeIr(const NativeIrRegion& region);
#endif

} // namespace bmsx
