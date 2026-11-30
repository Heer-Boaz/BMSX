#pragma once

#include "machine/cpu/errors.h"
#include "spec/blua32/numeric.h"

namespace bmsx {
inline i32 integerOperand(Value value) {
	i32 integer;
	if (!valueToInteger(value, integer)) throw OperandTrap{};
	return integer;
}
} // namespace bmsx
