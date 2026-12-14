import { OpCode } from './opcode';

export const enum BuiltinFunctionId {
	GetMetatable = 0,
	StringByte = 1,
	ToInteger = 2,
	Next = 3,
	RawGet = 4,
	RawSet = 5,
	Select = 6,
	Type = 7,
	StringChar = 8,
	Error = 9,
	PCall = 10,
	XPCall = 11,
	RawLen = 12,
	CoroutineCreate = 13,
	CoroutineResume = 14,
	CoroutineYield = 15,
	CoroutineStatus = 16,
	CoroutineRunning = 17,
	CoroutineClose = 18,
	CoroutineIsYieldable = 19,
	GetGlobal = 20,
	SetGlobal = 21,
	FrameCount = 22,
	GetFrameRegister = 23,
	SetFrameRegister = 24,
	GetFrameUpvalue = 25,
	SetFrameUpvalue = 26,
	FrameHeader = 27,
	NumberType = 28,
	SetMetatable = 29,
	StringSub = 30,
	TableCopy = 31,
	StringFromBytes = 32,
	CheckString = 33,
	RandomDraw = 34,
	RandomSeed = 35,
	AsString = 36,
	RawEqual = 37,
	Presentation = 38,
	ScalarLiteral = 39,
	ParseNumber = 40,
	TablePack = 41,
	Metafield = 42,
	TableJoin = 43,
	StringReplacement = 44,
	TableCreate = 45,
	Abs = 46,
	Floor = 47,
	Ceil = 48,
	Round = 49,
}

// A first-class library function and its single-operand instruction have
// the same numeric semantics, including result tags and string coercion.
export function unaryMathOperation(id: BuiltinFunctionId): OpCode | undefined {
	switch (id) {
		case BuiltinFunctionId.Abs: return OpCode.ABS;
		case BuiltinFunctionId.Floor: return OpCode.FLOOR;
		case BuiltinFunctionId.Ceil: return OpCode.CEIL;
		case BuiltinFunctionId.Round: return OpCode.ROUND;
	}
}

export const BUILTIN_FUNCTION_COUNT = 50;

export const BUILTIN_CYCLES = new Uint8Array([
	52, 39, 48, 66, 66, 67, 75, 118,
	100, 48, 44, 44, 48, 160, 64, 64,
	48, 48, 64, 48, 48, 48, 48, 48,
	48, 48, 48, 48, 48, 32, 111, 255,
	128, 48, 48, 96, 48, 48, 64, 64,
	128, 128, 48, 255, 128, 160, 48, 48,
	48, 48,
]);

export interface LuaBootPrimitive {
	readonly name: string;
	readonly id: BuiltinFunctionId;
}

export const LUA_BOOT_PRIMITIVES: ReadonlyArray<LuaBootPrimitive> = [
	{ name: '__bmsx_next', id: BuiltinFunctionId.Next },
	{ name: '__bmsx_type', id: BuiltinFunctionId.Type },
	{ name: '__bmsx_setmetatable', id: BuiltinFunctionId.SetMetatable },
	{ name: '__bmsx_getmetatable', id: BuiltinFunctionId.GetMetatable },
	{ name: '__bmsx_rawget', id: BuiltinFunctionId.RawGet },
	{ name: '__bmsx_rawset', id: BuiltinFunctionId.RawSet },
	{ name: '__bmsx_select', id: BuiltinFunctionId.Select },
	{ name: '__bmsx_string_byte', id: BuiltinFunctionId.StringByte },
	{ name: '__bmsx_string_char', id: BuiltinFunctionId.StringChar },
	{ name: '__bmsx_error', id: BuiltinFunctionId.Error },
	{ name: '__bmsx_pcall', id: BuiltinFunctionId.PCall },
	{ name: '__bmsx_xpcall', id: BuiltinFunctionId.XPCall },
	{ name: '__bmsx_coroutine_create', id: BuiltinFunctionId.CoroutineCreate },
	{ name: '__bmsx_coroutine_resume', id: BuiltinFunctionId.CoroutineResume },
	{ name: '__bmsx_coroutine_yield', id: BuiltinFunctionId.CoroutineYield },
	{ name: '__bmsx_coroutine_status', id: BuiltinFunctionId.CoroutineStatus },
	{ name: '__bmsx_coroutine_running', id: BuiltinFunctionId.CoroutineRunning },
	{ name: '__bmsx_coroutine_close', id: BuiltinFunctionId.CoroutineClose },
	{ name: '__bmsx_coroutine_isyieldable', id: BuiltinFunctionId.CoroutineIsYieldable },
	{ name: '__bmsx_getglobal', id: BuiltinFunctionId.GetGlobal },
	{ name: '__bmsx_setglobal', id: BuiltinFunctionId.SetGlobal },
	{ name: '__bmsx_frame_count', id: BuiltinFunctionId.FrameCount },
	{ name: '__bmsx_get_frame_register', id: BuiltinFunctionId.GetFrameRegister },
	{ name: '__bmsx_set_frame_register', id: BuiltinFunctionId.SetFrameRegister },
	{ name: '__bmsx_get_frame_upvalue', id: BuiltinFunctionId.GetFrameUpvalue },
	{ name: '__bmsx_set_frame_upvalue', id: BuiltinFunctionId.SetFrameUpvalue },
	{ name: '__bmsx_frame_header', id: BuiltinFunctionId.FrameHeader },
	{ name: '__bmsx_number_type', id: BuiltinFunctionId.NumberType },
	{ name: '__bmsx_tointeger', id: BuiltinFunctionId.ToInteger },
	{ name: '__bmsx_string_sub', id: BuiltinFunctionId.StringSub },
	{ name: '__bmsx_table_copy', id: BuiltinFunctionId.TableCopy },
	{ name: '__bmsx_table_pack', id: BuiltinFunctionId.TablePack },
	{ name: '__bmsx_table_create', id: BuiltinFunctionId.TableCreate },
	{ name: '__bmsx_abs', id: BuiltinFunctionId.Abs },
	{ name: '__bmsx_floor', id: BuiltinFunctionId.Floor },
	{ name: '__bmsx_ceil', id: BuiltinFunctionId.Ceil },
	{ name: '__bmsx_round', id: BuiltinFunctionId.Round },
	{ name: '__bmsx_table_join', id: BuiltinFunctionId.TableJoin },
	{ name: '__bmsx_string_replacement', id: BuiltinFunctionId.StringReplacement },
	{ name: '__bmsx_string_from_bytes', id: BuiltinFunctionId.StringFromBytes },
	{ name: '__bmsx_checkstring', id: BuiltinFunctionId.CheckString },
	{ name: '__bmsx_randomdraw', id: BuiltinFunctionId.RandomDraw },
	{ name: '__bmsx_randomseed', id: BuiltinFunctionId.RandomSeed },
	{ name: '__bmsx_asstring', id: BuiltinFunctionId.AsString },
	{ name: '__bmsx_rawequal', id: BuiltinFunctionId.RawEqual },
	{ name: '__bmsx_rawlen', id: BuiltinFunctionId.RawLen },
	{ name: '__bmsx_presentation', id: BuiltinFunctionId.Presentation },
	{ name: '__bmsx_metafield', id: BuiltinFunctionId.Metafield },
	{ name: '__bmsx_parsenumber', id: BuiltinFunctionId.ParseNumber },
	{ name: '__bmsx_scalar_literal', id: BuiltinFunctionId.ScalarLiteral },
];
