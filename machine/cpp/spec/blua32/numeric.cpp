#include "spec/blua32/numeric.h"

namespace bmsx {

uint32_t luaFloatFloorDivideBits(uint32_t left, uint32_t right) {
	const float quotient = f32BitsToNumber(left) / f32BitsToNumber(right);
	const float integer = std::trunc(quotient);
	return luaFloatResultBits(integer > quotient ? integer - 1.0f : integer);
}
uint32_t luaFloatModuloBits(uint32_t left, uint32_t right) {
	const float divisor = f32BitsToNumber(right);
	float remainder = std::fmod(f32BitsToNumber(left), divisor);
	if (remainder > 0.0f ? divisor < 0.0f : remainder < 0.0f && divisor > 0.0f) remainder += divisor;
	return luaFloatResultBits(remainder);
}

} // namespace bmsx
