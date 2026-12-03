#pragma once

#include <algorithm>
#include <array>
#include "machine/cpu/jit/runtime/block.h"
#include "sljitLir.h"

namespace bmsx {

struct NativeRegisterHost {
	sljit_s32 reg;
	bool calleeSaved;
};

// Every linked region shares this one native frame. Only the word/tag and
// main-RAM bases and the BMSX guest grant are pinned. Run state lives in the frame;
// S2/S3 remain available to guest values between actual exits.
struct NativeBlockAbi {
	// destination = host address of the main-RAM byte offset in `offset`.
	// Materialize only when the pointer itself is required.
	static void emitRamAddress(sljit_compiler*, sljit_s32 destination, sljit_s32 offset);
	// SLJIT memory operand for a single access at a mirrored RAM offset.
	// scratch may alias offset; non-pinned targets then materialize the address.
	static sljit_s32 ramOperand(sljit_compiler*, sljit_s32 scratch, sljit_s32 offset);
	static constexpr sljit_s32 words = SLJIT_S0, tags = SLJIT_S1, ram = SLJIT_S4, credit = SLJIT_S5;
	// The main-RAM base is pinned in S4 on every target. Each heap access is
	// then one indexed load. S2/S3 are guest-value registers.
	static constexpr int fixedSaved = 4;
	// destination = source & mask for a main-RAM offset mask. Thumb-2 cannot
	// encode these masks as immediates; a bitfield extract replaces the
	// movw/movt/and sequence.
	static void emitRamMask(sljit_compiler*, sljit_s32 destination, sljit_s32 source, u32 mask);
	// The gate pins three bases and the guest grant. All other ABI-preserved GPRs are available
	// to SSA payloads across an edge or a returning helper call.
	static constexpr int savedWords = SLJIT_NUMBER_OF_SAVED_REGISTERS - fixedSaved;
	static constexpr int scratchWords =
		std::min(std::max(0, 4 - savedWords), SLJIT_NUMBER_OF_REGISTERS - SLJIT_NUMBER_OF_SAVED_REGISTERS - 4);
	static constexpr int wordCount = savedWords + scratchWords;
	static_assert(fixedSaved + savedWords >= 6, "the shared frame must declare its pinned S5 credit");
#if defined(SLJIT_CONFIG_ARM_THUMB2) && SLJIT_CONFIG_ARM_THUMB2
	static_assert(savedWords >= 2, "Thumb-2 needs two callee-saved guest words beside words/tags/ram/credit");
#endif
	static constexpr int savedFloats = std::min(4, SLJIT_NUMBER_OF_SAVED_FLOAT_REGISTERS);
	static constexpr int scratchFloats =
		3 + std::min(4 - savedFloats, SLJIT_NUMBER_OF_FLOAT_REGISTERS - SLJIT_NUMBER_OF_SAVED_FLOAT_REGISTERS - 3);
	static constexpr int floatCount = savedFloats + scratchFloats - 3;
	static constexpr int registerCacheCapacity = wordCount + 4 + floatCount;
	static constexpr int scratches = (4 + scratchWords) | SLJIT_ENTER_FLOAT(scratchFloats);
	static constexpr int saveds = (fixedSaved + savedWords) | SLJIT_ENTER_FLOAT(savedFloats);
	// Cold exit snapshots save word lanes. Returning helpers reuse that
	// same space for caller-clobbered GPRs (including native pointers).
	static constexpr int callSaveBytes = (scratchWords + 4) * sizeof(void*) + (floatCount - savedFloats) * sizeof(u32);
	static constexpr int saveBytes = std::max<int>(registerCacheCapacity * sizeof(u32), callSaveBytes);
	static constexpr int fieldAddressOffset = (saveBytes + alignof(void*) - 1) & ~(alignof(void*) - 1);
	static constexpr int fieldAddressBytes = sizeof(void*);
	static constexpr int fieldNodeSpill(int home) { return fieldAddressOffset + home * fieldAddressBytes; }
	static constexpr int loopCaptureWords = fieldAddressOffset + (NATIVE_OWN_FIELD_TEMPORARIES + NATIVE_REGION_FIELD_HOMES) * fieldAddressBytes;
	static constexpr int loopCaptureTags = loopCaptureWords + NATIVE_LOOP_CAPTURE_HOMES * sizeof(u32);
	static constexpr int forwardedWords = loopCaptureTags + NATIVE_LOOP_CAPTURE_HOMES;
	static constexpr int forwardedTags = forwardedWords + NATIVE_FORWARDED_VALUE_HOMES * sizeof(u32);
	// One component owns these locations until it exits. Mutable fields
	// hold a host node pointer; immutable fields hold their raw Value lanes.
	static constexpr int loopFieldBase = (forwardedTags + NATIVE_FORWARDED_VALUE_HOMES + sizeof(void*) - 1) & ~(sizeof(void*) - 1);
	static constexpr int loopFieldStride = 8;
	static constexpr int helperResultOffset = loopFieldBase + NATIVE_LOOP_FIELD_HOMES * loopFieldStride;
	static constexpr int framesOffset = helperResultOffset + 64;
	static constexpr int topOffset = framesOffset + offsetof(NativeFrameHomes, tops);
	static constexpr int closureOffset = framesOffset + offsetof(NativeFrameHomes, closures);
	static constexpr int coldExitOffset = (framesOffset + sizeof(NativeFrameHomes) + alignof(void*) - 1) & ~(alignof(void*) - 1);
	static constexpr int stateOffset = coldExitOffset + sizeof(void*);
#if (defined(SLJIT_CONFIG_ARM_32) && SLJIT_CONFIG_ARM_32) \
	|| (defined(SLJIT_CONFIG_ARM_THUMB2) && SLJIT_CONFIG_ARM_THUMB2) \
	|| (defined(SLJIT_CONFIG_ARM_64) && SLJIT_CONFIG_ARM_64)
	static constexpr bool defaultNaN = true;
#else
	static constexpr bool defaultNaN = false;
#endif
	static constexpr int floatControlOffset = stateOffset + sizeof(void*);
	static constexpr int floatStatusOffset = floatControlOffset + sizeof(u32);
#if defined(SLJIT_CONFIG_ARM_64) && SLJIT_CONFIG_ARM_64
	static constexpr int floatEnvironmentBytes = 2 * sizeof(u32);
#else
	static constexpr int floatEnvironmentBytes = defaultNaN ? sizeof(u32) : 0;
#endif
	static constexpr int stackBytes = floatControlOffset + floatEnvironmentBytes;
	static void loadState(sljit_compiler* compiler, sljit_s32 destination) {
		sljit_emit_op1(compiler, SLJIT_MOV_P, destination, 0, SLJIT_MEM1(SLJIT_SP), stateOffset);
	}
	static constexpr int signature = SLJIT_ARGS3(P, P, P, P);
	static constexpr auto wordRegisters = [] {
		std::array<NativeRegisterHost, wordCount + 4> result{};
		for (int i = 0; i < wordCount; ++i)
			result[i] = {i < savedWords ? SLJIT_S(i < 2 ? i + 2 : i + 4) : SLJIT_R(4 + i - savedWords), i < savedWords};
		for (int i = 0; i < 4; ++i) result[wordCount + i] = {SLJIT_R(i), false};
		return result;
	}();
	// A transfer can call C++ after materializing the register cache. Keep
	// its exit only until the helper either admits the transfer or declines.
	static_assert(wordRegisters[0].calleeSaved);
	static constexpr sljit_s32 transitionExit = SLJIT_S3;
	static constexpr auto floatRegisters = [] {
		std::array<NativeRegisterHost, floatCount> result{};
		for (int i = 0; i < floatCount; ++i)
			result[i] = {i < savedFloats ? SLJIT_FS(i) : SLJIT_FR(3 + i - savedFloats), i < savedFloats};
		return result;
	}();
};

} // namespace bmsx
