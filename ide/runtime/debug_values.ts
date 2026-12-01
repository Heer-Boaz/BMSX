import type { RegisterWords } from '../../machine/ts/machine/cpu/register_words';
import type { Memory } from '../../machine/ts/machine/memory/memory';
import { valueBool, valueFromTag, valueNil } from '../../machine/ts/machine/cpu/value';
import { Blua32DebugValueKind as Kind, type Blua32DebugValueLocation } from '../../machine/ts/spec/blua32/debug_value';
import { observeUnsigned, type ObservedValue } from '../../toolchain/ts/firmware/observed_value';
import { Blua32TypeRefKind } from '../../machine/ts/spec/blua32/type_format';

/** Bind a source declaration once when a shared physical home has broader SSA facts. */
export function typedDebugValueLocation(location: Blua32DebugValueLocation, scalarType?: Blua32TypeRefKind.U32): Blua32DebugValueLocation {
	if (scalarType !== Blua32TypeRefKind.U32 || location.kind === Kind.Unsigned || location.kind === Kind.UnsignedConstant) return location;
	return location.kind === Kind.Constant ? { kind: Kind.UnsignedConstant, word: location.word }
		: { kind: Kind.Unsigned, registerIndex: location.registerIndex };
}

/** Only compiler-proved payload/tag words are read; hardware tag planes are not Lua types. */
export function readDebugRegisterValue(registers: RegisterWords, location: Blua32DebugValueLocation, scalarType?: Blua32TypeRefKind.U32): ObservedValue {
	if (scalarType === Blua32TypeRefKind.U32) return observeUnsigned(location.kind === Kind.Constant || location.kind === Kind.UnsignedConstant
		? location.word : registers.readWord(location.registerIndex));
	switch (location.kind) {
		case Kind.UnsignedConstant: return observeUnsigned(location.word);
		case Kind.Unsigned: return observeUnsigned(registers.readWord(location.registerIndex));
		case Kind.Constant: return valueFromTag(location.tag, location.word);
		case Kind.Boolean: return valueBool(registers.readWord(location.registerIndex) !== 0);
		case Kind.Pair: return valueFromTag(registers.readWord(location.tagRegisterIndex), registers.readWord(location.registerIndex));
		case Kind.Scalar: {
			const word = registers.readWord(location.registerIndex);
			return location.zeroIsNil && word === 0 ? valueNil() : valueFromTag(location.tag, word);
		}
	}
}

export function readDebugFrameValue(memory: Memory, words: number, location: Blua32DebugValueLocation, scalarType?: Blua32TypeRefKind.U32): ObservedValue {
	if (scalarType === Blua32TypeRefKind.U32) return observeUnsigned(location.kind === Kind.Constant || location.kind === Kind.UnsignedConstant
		? location.word : memory.readRamRecordWord(words + location.registerIndex * 4));
	switch (location.kind) {
		case Kind.UnsignedConstant: return observeUnsigned(location.word);
		case Kind.Unsigned: return observeUnsigned(memory.readRamRecordWord(words + location.registerIndex * 4));
		case Kind.Constant: return valueFromTag(location.tag, location.word);
		case Kind.Boolean: return valueBool(memory.readRamRecordWord(words + location.registerIndex * 4) !== 0);
		case Kind.Pair: return valueFromTag(memory.readRamRecordWord(words + location.tagRegisterIndex * 4), memory.readRamRecordWord(words + location.registerIndex * 4));
		case Kind.Scalar: {
			const word = memory.readRamRecordWord(words + location.registerIndex * 4);
			return location.zeroIsNil && word === 0 ? valueNil() : valueFromTag(location.tag, word);
		}
	}
}
