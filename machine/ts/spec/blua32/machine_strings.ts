import { SYSTEM_BLUA32_IMAGE_ADDRESS } from '../bmsx/memory_map';
import {
	BLUA32_FUNCTION_ALIGNMENT, BLUA32_IMAGE_HEADER_SIZE, BLUA32_STRING_RECORD_ALIGNMENT, BLUA32_STRING_RECORD_HEADER_SIZE,
} from './image_format';
import { OpCode } from './opcode';
import { ValueTag } from './value';

// The strings the machine itself names: metamethod and protocol keys, fault
// messages, Lua type names, coroutine messages and the empty string. They are
// ordinary system ROM String records in the system directory. The system link
// writes them directly after the image header, in this order, so both
// runtimes name them by address and never intern them.
export const enum MachineString {
	IndexKey, NewIndexKey, LengthKey, CallKey, CloseKey, ConcatKey, EqualKey, LessKey, LessEqualKey,
	MetatableKey, ToStringKey, NameKey, ModeKey, PackCountKey,
	// Arithmetic events in OpCode order ADD..SHR, then the unary events.
	AddKey, SubKey, MulKey, DivKey, ModKey, IdivKey, PowKey, BandKey, BorKey, BxorKey, ShlKey, ShrKey, UnmKey, BnotKey,
	ErrorInErrorHandling,
	// One message per LUA_FAULT_REASON, in reason order.
	LuaFault,
	TypeNil = LuaFault + 16, TypeBoolean, TypeNumber, TypeString, TypeTable, TypeFunction, TypeThread, TypeUserdata,
	TypeInteger, TypeFloat,
	ResumeAcrossException, ResumeNonSuspended,
	Empty,
	Count,
}

export const MACHINE_STRING_TEXTS: readonly string[] = [
	'__index', '__newindex', '__len', '__call', '__close', '__concat', '__eq', '__lt', '__le',
	'__metatable', '__tostring', '__name', '__mode', 'n',
	'__add', '__sub', '__mul', '__div', '__mod', '__idiv', '__pow', '__band', '__bor', '__bxor', '__shl', '__shr', '__unm', '__bnot',
	'error in error handling',
	'Attempted to get length of an unsupported value.',
	'Attempted to call a non-function value.',
	'Attempted to index field on a non-table value.',
	'Attempted to assign to a non-table value.',
	'Table index is nil.',
	'Metatable index chain too long.',
	'Attempted to iterate a non-table value.',
	'xpcall error handler must be a function.',
	'<no error object>',
	'Out of memory.',
	'Invalid argument.',
	"invalid key to 'next'",
	'Table index is NaN.',
	'global already defined',
	'attempt to assign to const variable',
	'attempt to modify a read-only table',
	'nil', 'boolean', 'number', 'string', 'table', 'function', 'thread', 'userdata',
	'integer', 'float',
	'cannot resume coroutine across a hardware exception',
	'cannot resume non-suspended coroutine',
	'',
];

function alignAddress(address: number, alignment: number): number {
	return (address + alignment - 1) & -alignment;
}

// Record i sits at the base plus align8(16 + length) of every record before it.
export const MACHINE_STRINGS_ADDRESS = alignAddress(SYSTEM_BLUA32_IMAGE_ADDRESS + BLUA32_IMAGE_HEADER_SIZE, BLUA32_STRING_RECORD_ALIGNMENT);
const machineStringAddresses = new Uint32Array(MachineString.Count + 1);
for (let index = 0, address = MACHINE_STRINGS_ADDRESS; index <= MachineString.Count; ++index) {
	machineStringAddresses[index] = address;
	if (index < MachineString.Count) {
		address = alignAddress(address + BLUA32_STRING_RECORD_HEADER_SIZE + MACHINE_STRING_TEXTS[index].length, BLUA32_STRING_RECORD_ALIGNMENT);
	}
}
export function machineString(name: MachineString): number { return machineStringAddresses[name]; }
export const MACHINE_STRINGS_END_ADDRESS = machineStringAddresses[MachineString.Count];
// The system function table follows the machine strings, so the BIOS export
// addresses the cart links against stay at one place.
export const SYSTEM_BLUA32_FUNCTION_TABLE_ADDRESS = alignAddress(MACHINE_STRINGS_END_ADDRESS, BLUA32_FUNCTION_ALIGNMENT);

export const INDEX_KEY = machineString(MachineString.IndexKey);
export const NEW_INDEX_KEY = machineString(MachineString.NewIndexKey);
export const LENGTH_KEY = machineString(MachineString.LengthKey);
export const CALL_KEY = machineString(MachineString.CallKey);
export const CLOSE_KEY = machineString(MachineString.CloseKey);
export const CONCAT_KEY = machineString(MachineString.ConcatKey);
export const EQUAL_KEY = machineString(MachineString.EqualKey);
export const LESS_KEY = machineString(MachineString.LessKey);
export const LESS_EQUAL_KEY = machineString(MachineString.LessEqualKey);
export const METATABLE_KEY = machineString(MachineString.MetatableKey);
export const TO_STRING_KEY = machineString(MachineString.ToStringKey);
export const NAME_KEY = machineString(MachineString.NameKey);
export const MODE_KEY = machineString(MachineString.ModeKey);
export const PACK_COUNT_KEY = machineString(MachineString.PackCountKey);
export const ERROR_IN_ERROR_HANDLING_STRING = machineString(MachineString.ErrorInErrorHandling);
export const EMPTY_STRING = machineString(MachineString.Empty);

// lua_Event of an arithmetic or bitwise operation (ltm.h TM_ADD..TM_BNOT).
export function arithmeticEventKey(operation: OpCode): number {
	switch (operation) {
		case OpCode.UNM: return machineStringAddresses[MachineString.UnmKey];
		case OpCode.BNOT: return machineStringAddresses[MachineString.BnotKey];
		default: return machineStringAddresses[MachineString.AddKey + operation - OpCode.ADD];
	}
}

export function luaFaultMessageString(reason: number): number { return machineStringAddresses[MachineString.LuaFault + reason]; }

// Lua 5.5 type(): Integer and Float are both "number", the KeyIndex cursor and
// library buffers are "userdata".
export function luaTypeName(tag: ValueTag): MachineString {
	switch (tag) {
		case ValueTag.Nil: return MachineString.TypeNil;
		case ValueTag.False: case ValueTag.True: return MachineString.TypeBoolean;
		case ValueTag.Integer: case ValueTag.Float: return MachineString.TypeNumber;
		case ValueTag.String: return MachineString.TypeString;
		case ValueTag.Table: case ValueTag.RomTable: return MachineString.TypeTable;
		case ValueTag.Thread: return MachineString.TypeThread;
		case ValueTag.Buffer: case ValueTag.KeyIndex: return MachineString.TypeUserdata;
		case ValueTag.Closure: case ValueTag.BuiltinFunction: case ValueTag.RomFunction: return MachineString.TypeFunction;
		default: throw new Error('Internal table metadata is not a language value.');
	}
}
