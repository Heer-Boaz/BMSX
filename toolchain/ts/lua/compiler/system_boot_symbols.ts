import { LUA_BOOT_PRIMITIVES } from '../../../../machine/ts/spec/blua32/builtin';

export type ProgramCompileDomain = 'cart' | 'system';

export const SYSTEM_ROM_BOOT_PRIMITIVE_NAMES: ReadonlyArray<string> = LUA_BOOT_PRIMITIVES.map(primitive => primitive.name);

/** The builtin each boot primitive name holds: the machine installs it at reset and nothing assigns it. */
export const SYSTEM_ROM_BOOT_PRIMITIVE_IDS: ReadonlyMap<string, number> = new Map(LUA_BOOT_PRIMITIVES.map(primitive => [primitive.name, primitive.id]));

/** Ambient names supplied by the machine at system initialization, not cart globals. */
export const PROGRAM_BOOT_GLOBAL_NAMES: Readonly<Record<ProgramCompileDomain, readonly string[]>> = {
	// FFH_TAILCALL vectors in the system bank, in BuiltinFunctionId.Min..ToString order.
	system: ['__ff_min', '__ff_max', '__ff_pairs', '__ff_ipairs_aux', '__ff_tostring', '__ff_coroutine_entry', '__ff_coroutine_wrap_err', ...SYSTEM_ROM_BOOT_PRIMITIVE_NAMES],
	cart: [],
};

export const SYSTEM_ROM_VECTOR_HANDLER_NAME_SET: ReadonlySet<string> = new Set([
	'irq',
	'exception',
]);
