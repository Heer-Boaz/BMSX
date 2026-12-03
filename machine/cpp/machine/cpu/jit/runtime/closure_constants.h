#pragma once

#include <array>
#include <unordered_map>

#include "common/primitives.h"
#include "machine/cpu/gc_object.h"

namespace bmsx {

// func_newL / rec_call_specialize: after the third instance, record a
// prototype guard instead. The count belongs to a mounted ROM prototype.
inline constexpr u8 NATIVE_POLYMORPHIC_CLOSURES = 3;

// An image owns at most two one-shot weak constants per actually specialized
// prototype. Generated code compares a normalized record offset. Sweep
// poisons its literal before reuse, without rooting a guest object, changing
// its GC tariff, or touching executable code on a compiler worker.
class NativeClosureConstants {
public:
	const u32* bind(u32 prototype, u32 closure);
	void release(u32 prototype, u32 closure);
	bool empty() const { return m_constants.empty(); }
private:
	// Neither sentinel is an aligned record offset. An issued slot is never
	// reassigned, even if a new closure gets the identical guest address.
	static constexpr u32 unused = 1u, collected = 2u;
	struct Instances { std::array<u32, NATIVE_POLYMORPHIC_CLOSURES - 1> offsets{unused, unused}; };
	std::unordered_map<u32, Instances> m_constants; // element addresses survive rehash
};

} // namespace bmsx
