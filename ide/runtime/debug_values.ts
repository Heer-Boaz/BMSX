import type { RegisterWords } from '../../machine/ts/machine/cpu/register_words';
import type { Memory } from '../../machine/ts/machine/memory/memory';
import { valueBool, valueFromTag, valueNil, type Value } from '../../machine/ts/machine/cpu/value';
import { Blua32DebugValueKind as Kind, type Blua32DebugValueLocation } from '../../machine/ts/spec/blua32/debug_value';

/** Only compiler-proved payload/tag words are read; hardware tag planes are not Lua types. */
export function readDebugRegisterValue(registers: RegisterWords, location: Blua32DebugValueLocation): Value {
	switch (location.kind) {
		case Kind.Constant: return valueFromTag(location.tag, location.word);
		case Kind.Boolean: return valueBool(registers.readWord(location.registerIndex) !== 0);
		case Kind.Pair: return valueFromTag(registers.readWord(location.tagRegisterIndex), registers.readWord(location.registerIndex));
		case Kind.Scalar: {
			const word = registers.readWord(location.registerIndex);
			return location.zeroIsNil && word === 0 ? valueNil() : valueFromTag(location.tag, word);
		}
	}
}

export function readDebugFrameValue(memory: Memory, words: number, location: Blua32DebugValueLocation): Value {
	switch (location.kind) {
		case Kind.Constant: return valueFromTag(location.tag, location.word);
		case Kind.Boolean: return valueBool(memory.readRamRecordWord(words + location.registerIndex * 4) !== 0);
		case Kind.Pair: return valueFromTag(memory.readRamRecordWord(words + location.tagRegisterIndex * 4), memory.readRamRecordWord(words + location.registerIndex * 4));
		case Kind.Scalar: {
			const word = memory.readRamRecordWord(words + location.registerIndex * 4);
			return location.zeroIsNil && word === 0 ? valueNil() : valueFromTag(location.tag, word);
		}
	}
}
