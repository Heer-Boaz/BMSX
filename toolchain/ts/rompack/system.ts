import type { Blua32BiosFunctionExport } from './blua32_bios_imports';
import type { Blua32StaticExport } from './blua32_image_builder';
import type { ManagedEntry } from '../lua/compiler';
import { STOCK_UNSIGNED_EXPORTS } from '../lua/compiler/program';
import { STOCK_GLOBAL_READ, STOCK_SYSTEM_GLOBAL_READ, STOCK_GLOBAL_WRITE, STOCK_SYSTEM_GLOBAL_WRITE, STOCK_CAPTURE_READ, STOCK_CAPTURE_WRITE, STOCK_INDIRECT_ENTRY, STOCK_CONCAT, STOCK_TABLE_INDEX, STOCK_LENGTH, STOCK_POWER, STOCK_FLOAT_DECODE, STOCK_BINARY32_ENCODE, STOCK_BINARY64_ENCODE, STOCK_ARITHMETIC_EXPORTS, STOCK_EQUAL, STOCK_ORDER, STOCK_FUNCTION_BINDING, STOCK_SCOPE_CLOSE, STOCK_TABLE_ASSIGNMENT, STOCK_TABLE_CONSTRUCTOR, STOCK_MANAGED_RESERVE, STOCK_MANAGED_PUBLISH, STOCK_MANAGED_BARRIER } from '../lua/compiler/program';
import { BIOS_FUNCTION_SLOTS } from '../../../machine/ts/spec/bmsx/bios';

export const SYSTEM_ROM_NAME = 'bmsx-bios';

export const SYSTEM_BLUA32_IMAGE_OFFSET = 0x00000100;
/** Build-time program budget, not a file offset at which assets must begin. */
export const SYSTEM_BLUA32_IMAGE_LIMIT = 0x00400000;
/** Bounded growth headroom keeps system RODATA stable during Hot Resume. */
export const SYSTEM_BLUA32_FUNCTION_TABLE_ALIGNMENT = 0x00004000;

export const BIOS_FUNCTION_EXPORTS: ReadonlyArray<Blua32BiosFunctionExport> = [
	...STOCK_UNSIGNED_EXPORTS,
	...BIOS_FUNCTION_SLOTS, STOCK_FLOAT_DECODE, STOCK_TABLE_CONSTRUCTOR, STOCK_CONCAT, STOCK_LENGTH, STOCK_POWER, STOCK_BINARY32_ENCODE, STOCK_BINARY64_ENCODE, ...STOCK_ARITHMETIC_EXPORTS, STOCK_FUNCTION_BINDING,
	{ path: 'kernel/gc_full', exportPathKey: 'collect_full', softwareResults: 0 },
	STOCK_TABLE_ASSIGNMENT, STOCK_SCOPE_CLOSE, STOCK_TABLE_INDEX, STOCK_MANAGED_RESERVE, STOCK_MANAGED_PUBLISH, STOCK_MANAGED_BARRIER,
	{ path: 'kernel/vblank_irq', exportPathKey: 'dispatch' },
	{ path: 'kernel/named_global', exportPathKey: 'read', softwareResults: 2, softwareLinkSymbol: 'read_named_global' },
	{ path: 'kernel/named_global', exportPathKey: 'write', softwareResults: 0, softwareLinkSymbol: 'write_named_global' },
	STOCK_GLOBAL_READ, STOCK_SYSTEM_GLOBAL_READ, STOCK_GLOBAL_WRITE, STOCK_SYSTEM_GLOBAL_WRITE, STOCK_CAPTURE_READ, STOCK_CAPTURE_WRITE, STOCK_INDIRECT_ENTRY,
	STOCK_ORDER, STOCK_EQUAL,
];

// The firmware creates this initial frame before its regular startup.
export const BIOS_PREPARED_ENTRY: Blua32StaticExport = {
	path: 'kernel/managed_reset', exportPathKey: 'enter',
};

export const BIOS_USER_IRQ_ENTRY: Blua32StaticExport = {
	path: 'kernel/vblank_irq', exportPathKey: 'user_irq',
};

export const BIOS_EXCEPTION_BRIDGE: Blua32StaticExport = {
	path: 'kernel/exception_bridge', exportPathKey: 'enter',
};

export const BIOS_MANAGED_ENTRIES: readonly ManagedEntry[] = [
	{ symbol: 'managed_exception', path: 'kernel/managed_exception', hardware: true },
	{ symbol: 'bind_image', path: 'kernel/bind_image_entry', callable: true },
	{ symbol: 'protected_call', path: 'kernel/protected_call', callable: true },
	{ symbol: 'protected_body', path: 'kernel/protected_body', callable: true, activationRecord: 'protected_scope_record' },
	{ symbol: 'protected_xcall', path: 'kernel/protected_xcall', callable: true },
	{ symbol: 'coroutine_resume', path: 'kernel/coroutine_resume', callable: true },
	{ symbol: 'coroutine_yield', path: 'kernel/coroutine_yield', callable: true },
	{ symbol: 'coroutine_entry', path: 'kernel/coroutine_entry' },
];

export const SYSTEM_KERNEL_MODULES = [
	'kernel/capture_access', 'kernel/heap_control_ids', 'kernel/fault_control', 'kernel/current_thread', 'kernel/raise', 'kernel/image_control_call', 'kernel/gc_collect_step', 'kernel/gc_full',
	'kernel/heap_floor', 'kernel/system_image_bind', 'kernel/live_image_bind', 'kernel/thread_frame_storage',
	'kernel/image_layout', 'kernel/image_type_address', 'kernel/image_type_descriptor', 'kernel/image_type_graph',
	'kernel/image_type_manifest', 'kernel/image_imports', 'kernel/image_types', 'kernel/image_type_retention',
	'kernel/managed_object', 'kernel/managed_record_layout', 'kernel/gc_managed_trace',
	'kernel/bios_create_table', 'kernel/bios_concat', 'kernel/function_binding', 'kernel/allocate_record',
	'kernel/table_next', 'kernel/table_read', 'kernel/value_length', 'kernel/value_order', 'kernel/bios_copy_table', 'kernel/bios_table_store', 'kernel/gc_barrier',
	'kernel/table_grow', 'kernel/set_global', 'kernel/named_global', 'kernel/set_global_entry', 'kernel/get_global_entry', 'kernel/set_metatable', 'kernel/get_metatable', 'kernel/rawget',
	'kernel/byte_string_input', 'number/power', 'number/binary_decode', 'number/binary64_encode', 'number/remainder', 'number/rounding', 'number/arithmetic', 'number/compare_mixed', 'number/exact_integer',
	'kernel/coroutine_control_ids', 'kernel/coroutine_close', 'kernel/coroutine_yieldable',
	'kernel/thread_create',
	'kernel/dlmalloc', 'kernel/dlmalloc_record', 'kernel/gc_strings',
	'kernel/gc_control', 'kernel/thread_retire', 'kernel/gc_objects', 'kernel/table_create',
	'kernel/gc_mark', 'kernel/gc_operand_roots', 'kernel/gc_capture_trace', 'kernel/runtime_code', 'kernel/gc_stack_map', 'kernel/gc_thread_trace', 'kernel/gc_table_head', 'kernel/gc_table_trace',
	'kernel/gc_table_mode', 'kernel/gc_weak_mode', 'kernel/string_record', 'kernel/image_string_bindings', 'kernel/gc_trace',
	'kernel/gc_weak_table', 'kernel/gc_weak_quantum', 'kernel/gc_remark', 'kernel/gc_root_banks',
	'kernel/closure_create', 'kernel/canonical_closure_index', 'kernel/table_reserve_growth', 'kernel/table_prepare_rebuild',
	'kernel/table_publish_growth', 'kernel/table_finish_resize', 'kernel/table_reinsert',
	'kernel/table_assignment', 'kernel/table_resize', 'kernel/table_plan', 'kernel/table_insert_existing',
	'kernel/allocate_captured_closure', 'kernel/closure_capture_create', 'kernel/vblank_irq', 'kernel/gc_maintenance', 'kernel/gc_vblank', 'kernel/gc_step',
	'kernel/gc_mark_quantum', 'kernel/gc_atomic_quantum', 'kernel/gc_sweep_quantum', 'kernel/gc_epoch',
	'kernel/gc_runtime_layout', 'kernel/global_bank', 'kernel/gc_root_inputs', 'kernel/gc_pace', 'kernel/heap_admission', 'kernel/word_arithmetic', 'kernel/word_unsigned', 'kernel/value_type',
	'kernel/allocate_string_slice', 'kernel/string_slice', 'kernel/string_char_bytes', 'kernel/number_bytes', 'kernel/boot_image_admission', 'kernel/gc_stopped_roots',
] as const;

export function assertSystemBlua32ImageFits(imageEndOffset: number): void {
	if (imageEndOffset > SYSTEM_BLUA32_IMAGE_LIMIT) {
		throw new Error(
			`System BLua32 image ends at ROM offset 0x${imageEndOffset.toString(16)}, `
			+ `beyond the program budget at 0x${SYSTEM_BLUA32_IMAGE_LIMIT.toString(16)}.`,
		);
	}
}
