#include "machine/cpu/value_slots.h"
#include "machine/cpu/builtin_values.h"
#include "machine/cpu/numeral.h"
#include "machine/cpu/cpu.h"
#include "machine/devices/irq/controller.h"
#include "spec/bmsx/model.h"
#include "common/number_format.h"
#include <iostream>
#include <stdexcept>
#include <string_view>

namespace {
using namespace bmsx;
void require(bool value, const char* message) { if (!value) throw std::runtime_error(message); }
void storageAndFrames() {
	ValueSlots empty;
	auto nothing = empty.view().subspan(0, 0); nothing.clear(0, 0); nothing.copyFrom(nothing, 0, 0, 0);
	ValueSlots slots(17);
	slots.set(0, valueInteger(-1)); slots.set(1, valueFloatBits(0xffa12345));
	const BuiltinArgsView args(slots.view().subspan(0, 3));
	require(args[0] == valueInteger(-1) && isNil(args[3]), "builtin arguments read compact planes and supply missing nil");
	require(args.tailFrom(1)[0] == valueFloatBits(0xffa12345) && args.tailFrom(4).empty(), "builtin tails retain word/tag ownership");
	const Value transported[] = {valueInteger(7), valueBool(true)};
	const BuiltinArgsView external(transported, 2);
	require(valueTag(external.tailFrom(1)[0]) == ValueTag::True, "temporary transport arguments do not become persistent slots");
	auto borrowed = slots.view().subspan(1, 5);
	require(borrowed.get(0) == valueFloatBits(0xffa12345), "borrowed raw NaN bits");
	borrowed.copyFrom(slots.view(), 1, 0, 3);
	require(slots.get(2) == valueInteger(-1) && slots.get(3) == valueFloatBits(0xffa12345), "overlap copies both planes");
	slots.resize(29); require(isNil(slots.get(28)), "new slots are nil");
	require(slots.get(1) == valueFloatBits(0xffa12345), "resize does not materialize a Float");
	Memory memory(MemoryInit{}, PSX_MACHINE_SPEC.ramBytes);
	// An overlapping return moves its prefix before padding the destination.
	ValueSpan window(memory, 0x400u, 0x800u, 6);
	for (int i = 0; i < 6; ++i) window.set(i, valueInteger(i + 1));
	auto target = window.subspan(1, 4);
	target.copyFrom(window, 0, 0, 2, 2);
	require(window.get(0) == valueInteger(1) && window.get(1) == valueInteger(1)
		&& window.get(2) == valueInteger(2) && isNil(window.get(3))
		&& isNil(window.get(4)) && window.get(5) == valueInteger(6),
		"return moves overlapping values and pads only the requested tail");
	IrqController irq(memory);
	ExecutionAddressSpace addresses(memory);
	CPU cpu(memory, irq, addresses);
	auto& thread = *cpu.rootThread();
	thread.reserveFrame(thread.stackCapacity);
	auto* first = thread.acquireFrame(); first->writeControl(bmsx::FrameField::StackBase, 0); first->writeControl(bmsx::FrameField::StackCapacity, 8);
	thread.enterFrame(first, 8); first->registers = thread.stack.subspan(0, 8);
	first->registers.set(3, valueFloatBits(0xffc00000));
	thread.resizeStack(64);
	require(first->registers.get(3) == valueFloatBits(0xffc00000), "thread growth rebinds compact frame windows");
	thread.reserveFrame(thread.stackCapacity);
	auto* second = thread.acquireFrame(); second->writeControl(bmsx::FrameField::StackBase, 4); second->writeControl(bmsx::FrameField::StackCapacity, 4);
	thread.enterFrame(second, 8); second->registers = thread.stack.subspan(4, 4);
	second->registers.set(0, valueInteger(123)); thread.resizeStack(96);
	require(second->registers.get(0) == valueInteger(123) && first->registers.get(3) == valueFloatBits(0xffc00000), "nested frame windows survive relocation");
	thread.leaveFrame(); require(thread.currentFrame == first, "ordinary return retains caller");
}
std::string checkedFloatText(uint32_t word) {
	const auto text = formatFloatBits(word);
	const auto magnitude = word & 0x7fffffffu;
	if (magnitude < 0x7f800000u) {
		const Value read = scanNumeral(text);
		require(text.find_first_of("xX") == std::string::npos && valuesEqual(read, valueFloatBits(word)), "decimal number read-back");
		if (magnitude == 0) require(numberToF32Bits(numberAsFloat(read)) == word, "zero sign survives display");
	}
	return text;
}
void valuesAndText() {
	require(!isTruthy(valueNil()) && !isTruthy(valueBool(false)) && isTruthy(valueInteger(0)), "truth is by tag");
	require(valuesEqual(valueInteger(2), valueFloat(2.0f)), "cross-subtype equality");
	require(!valuesEqual(valueInteger(16777217), valueFloat(16777216.0f)), "Integer precision retained");
	require(!valuesEqual(valueFloatBits(BLUA32_FLOAT_NAN), valueFloatBits(BLUA32_FLOAT_NAN)), "NaN is not equal to itself");
	require(valueIsNaN(valueFloatBits(0xffa12345)) && !valueIsNaN(valueFloatBits(0x7f800000)),
		"the raw Float discriminator rejects NaN keys without rejecting infinity");
	require(ValueEq{}(valueInteger(0), valueFloatBits(0x80000000)), "zero keys canonicalize");
	require(hashCanonicalTableKey(valueInteger(2)) == hashCanonicalTableKey(canonicalTableKey(valueFloat(2.0f))), "equal numeric keys share hash");
	require(formatInteger(-2147483647 - 1) == "-2147483648", "signed Integer text");
	for (const uint32_t bits : {0u, 0x80000000u, 1u, 0x007fffffu, 0x00800000u,
		numberToF32Bits(1234566.5f), numberToF32Bits(1234567.5f), 0x39e28e30u, 0x7f7fffffu, 0xff7fffffu}) {
		checkedFloatText(bits);
	}
}
void vectors() {
	uint32_t word;
	while (std::cin >> std::hex >> word) {
		std::cout << formatInteger(static_cast<i32>(word)) << ' ' << checkedFloatText(word) << '\n';
	}
}
}
int main(int argc, char** argv) {
	try {
		storageAndFrames(); valuesAndText();
		if (argc == 2 && std::string_view(argv[1]) == "--vectors") vectors();
		else std::cout << "compact Value/frame tests passed\n";
		return 0;
	} catch (const std::exception& error) { std::cerr << error.what() << '\n'; return 1; }
}
