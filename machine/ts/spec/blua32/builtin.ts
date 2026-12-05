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
	SetStringIndex = 12,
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
}

export const BUILTIN_FUNCTION_COUNT = 44;

export const BUILTIN_CYCLES = new Uint8Array([
	2, 2, 1, 1, 1, 1, 1, 1, // GetMetatable .. Type
	2, 2, 4, 4, 1, 4, 4, 4, // StringChar .. CoroutineYield
	4, 4, 4, 4, 1, 1, 1, 1, // CoroutineStatus .. GetFrameRegister
	1, 1, 1, 1, 1, 2, 2, 2, // SetFrameRegister .. TableCopy
	2, 1, 4, 16 * 4, 1, 1, 1, 1, // StringFromBytes .. ScalarLiteral (RandomSeed warms up sixteen rounds)
	4, 2, 2, 2, // ParseNumber, TablePack, Metafield, TableJoin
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
	{ name: '__bmsx_set_string_index', id: BuiltinFunctionId.SetStringIndex },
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
	{ name: '__bmsx_table_join', id: BuiltinFunctionId.TableJoin },
	{ name: '__bmsx_string_from_bytes', id: BuiltinFunctionId.StringFromBytes },
	{ name: '__bmsx_checkstring', id: BuiltinFunctionId.CheckString },
	{ name: '__bmsx_randomdraw', id: BuiltinFunctionId.RandomDraw },
	{ name: '__bmsx_randomseed', id: BuiltinFunctionId.RandomSeed },
	{ name: '__bmsx_asstring', id: BuiltinFunctionId.AsString },
	{ name: '__bmsx_rawequal', id: BuiltinFunctionId.RawEqual },
	{ name: '__bmsx_presentation', id: BuiltinFunctionId.Presentation },
	{ name: '__bmsx_metafield', id: BuiltinFunctionId.Metafield },
	{ name: '__bmsx_parsenumber', id: BuiltinFunctionId.ParseNumber },
	{ name: '__bmsx_scalar_literal', id: BuiltinFunctionId.ScalarLiteral },
];
