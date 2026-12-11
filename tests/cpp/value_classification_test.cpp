#include "machine/cpu/value_slots.h"

#include <cstring>
#include <iostream>
#include <stdexcept>

namespace {
using namespace bmsx;

void checkKinds() {
	ValueSlots slots(1);
	for (const auto kind : {ValueTag::Nil, ValueTag::False, ValueTag::True, ValueTag::Integer, ValueTag::Float,
		ValueTag::String, ValueTag::Table, ValueTag::Closure, ValueTag::BuiltinFunction, ValueTag::Thread, ValueTag::RomFunction}) {
		for (uint32_t payload : {0u, 1u, 0x80000000u, 0x7fc00001u, 0xffffffffu}) {
			// Write the slot's two words as the JIT does, then read the Value.
			auto* bytes = reinterpret_cast<u8*>(slots.slots());
			const u32 header = static_cast<u8>(kind);
			std::memcpy(bytes + VALUE_LOW_WORD_BYTE_OFFSET, &payload, sizeof(u32));
			std::memcpy(bytes + VALUE_HEADER_BYTE_OFFSET, &header, sizeof(u32));
			const Value v = slots.get(0);
			if (valueTag(v) != kind || valuePayload(v) != payload || v != valueFromTag(kind, payload)
				|| valueIsNumber(v) != (kind == ValueTag::Integer || kind == ValueTag::Float)
				|| valueIsInteger(v) != (kind == ValueTag::Integer) || valueIsFloat(v) != (kind == ValueTag::Float)
				|| isNil(v) != (kind == ValueTag::Nil) || isTruthy(v) != (kind != ValueTag::Nil && kind != ValueTag::False)
				|| valueIsBool(v) != (kind == ValueTag::False || kind == ValueTag::True) || valueToBool(v) != (kind == ValueTag::True)
				|| valueIsString(v) != (kind == ValueTag::String) || valueIsTable(v) != (kind == ValueTag::Table)
				|| valueIsClosure(v) != (kind == ValueTag::Closure) || valueIsThread(v) != (kind == ValueTag::Thread)
				|| valueIsBuiltinFunction(v) != (kind == ValueTag::BuiltinFunction)
				|| valueTagIsFunction(valueTag(v)) != (kind == ValueTag::Closure || kind == ValueTag::BuiltinFunction || kind == ValueTag::RomFunction))
				throw std::runtime_error("Classification must follow the tag word, not the payload");
		}
	}
}
}
int main() {
	try { checkKinds(); std::cout << "Value classification tests passed\n"; return 0; }
	catch (const std::exception& error) { std::cerr << error.what() << '\n'; return 1; }
}
