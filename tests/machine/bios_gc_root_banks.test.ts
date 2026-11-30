import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { OpCode } from '../../machine/ts/spec/blua32/opcode';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { decodeBlua32InstructionAtPc } from '../../toolchain/ts/rompack/blua32_instruction_decode';
import { GlobalBankField, SYSTEM_GLOBAL_BANK_OFFSET, SYSTEM_EXECUTION_DOMAIN_MASK } from '../../machine/ts/spec/blua32/execution_domain';
import { CPU_FIXED_STACK_BASE, CPU_EXCEPTION_VALUE_ADDRESS } from '../../machine/ts/spec/bmsx/memory_map';
import { readStockGlobalSlotValue } from '../../toolchain/ts/firmware/stock_global_bank';
import { valueTag, ValueTag } from '../../machine/ts/machine/cpu/value';
import { runGuestToHalt } from '../helpers/cpu_execution';
import { bootManagedTestSystem, linkManagedTestSystem } from '../helpers/managed_system';

test('the BIOS root scan resumes after a relocated pair and does not trace an integer payload', () => {
	const path = 'gc-root-banks-probe';
	const image = linkManagedTestSystem(`
local banks<const> = require('kernel/gc_root_banks')
local globals<const> = require('kernel/global_bank')
local gc<const> = require('kernel/gc_control')
local layout<const> = require('kernel/gc_runtime_layout')
local kinds<const> = require('kernel/value_type')
bss old_bank: u32[10]
bss grown_bank: u32[20]
bss root_name: u32[4]
bss root_value: u32[4]
bss integer_payload: u32[4]
bss observed: u32[6]
local state<const> = layout.management_offset
local control<const> = state + layout.control_offset
local arena<const> = state + layout.arena_offset
local metadata<const> = state + layout.metadata_offset
local strings<const>: *string_metadata = layout.ram_base + metadata
strings.epoch = 1
local name_mark<const>: *u8 = root_name + 1
local value_mark<const>: *u8 = root_value + 1
local integer_mark<const>: *u8 = integer_payload + 1
local descriptor<const> = layout.ram_base + state + layout.system_global_bank_offset
local ns<const>: *namespace_bank = descriptor
ns.count = 0
globals.internal.grow(descriptor, old_bank, 2)
local names<const>: *u32 = old_bank
names[0] = root_name
names[1] = 0
ns.count = 2
local old_cells<const>: *namespace_value_pair = ns.values
old_cells[0].payload = root_value
old_cells[0].tag = kinds.string_tag
old_cells[1].payload = integer_payload
old_cells[1].tag = kinds.integer_tag
globals.internal.grow(descriptor, grown_bank, 4)
old_cells[0].payload = 0
old_cells[0].tag = kinds.nil_tag
old_cells[1].payload = 0
old_cells[1].tag = kinds.nil_tag
names[0] = 0
local cursor<const>: *u32 = layout.ram_base + control + gc.internal.root_cursor_offset
local output<const>: *u32 = observed
*cursor = 1 << 20
output[0] = banks.trace_root_banks(control, arena, metadata, state + layout.root_banks_offset, 1, 0, 2, 1)
output[1] = *cursor
output[2] = *name_mark | (*value_mark << 8)
output[3] = banks.trace_root_banks(control, arena, metadata, state + layout.root_banks_offset, 1, 0, 2, 1)
output[4] = *cursor
output[5] = *name_mark | (*value_mark << 8) | (*integer_mark << 16)
`, 3, [], [], path);
	const { cpu, memory } = bootManagedTestSystem(image, path);
	const symbol = image.object.sections.bss.symbols.find(symbol => symbol.name === `module:${path}/bss:observed`)!;
	const address = image.layout.header.bssAddress + symbol.offset;
	runGuestToHalt(cpu, 500_000);
	assert.deepEqual([0, 4, 8, 12, 16, 20].map(offset => memory.readMappedWord(address + offset)),
		[5, (1 << 20) | 1, 0x101, 3, 0, 0x101]);
	const descriptor = CPU_FIXED_STACK_BASE + SYSTEM_GLOBAL_BANK_OFFSET;
	const values = memory.readRamRecordWord(descriptor + GlobalBankField.Values);
	assert.equal(valueTag(readStockGlobalSlotValue(memory, values, 0)), ValueTag.String);
	assert.equal(valueTag(readStockGlobalSlotValue(memory, values, 1)), ValueTag.Integer);
});

test('VBlank and allocation collection run on the exception backing and resume their caller', () => {
	const path = 'gc-vblank-backing-probe';
	const image = linkManagedTestSystem(`
local requests<const> = require('kernel/heap_control_ids')
local gc<const> = require('kernel/gc_control')
local collector<const> = require('kernel/gc_step')
local layout<const> = require('kernel/gc_runtime_layout')
bss observed: u32[3]
local output<const>: *u32 = observed
local before<const> = output[0]
blua32.svc_resumable(requests.collect_vblank)
output[0] = before < 1 and 1 or 0
output[1] = blua32.svc_resumable(requests.collect_allocation_epoch, 0)
local phase<const>: *u8 = layout.ram_base + layout.management_offset + layout.control_offset + gc.internal.phase_offset
*phase = 3 -- Atomic, at a mutator assist boundary.
collector.assist(layout.management_offset, 1, 0, 0, true)
output[2] = *phase
`, 3, [], [], path);
	const { layout, symbols } = image;
	const entry = symbols.metadata.functionIds.indexOf(`module:${path}/entry`);
	const { codeAddress, codeByteCount } = layout.functions[entry];
	let retainsProof = false;
	for (let pc = codeAddress; pc < codeAddress + codeByteCount;) {
		const decoded = decodeBlua32InstructionAtPc(layout.textBytes, layout.header.textAddress, pc);
		retainsProof ||= decoded.op === OpCode.ILT;
		pc = decoded.pc + INSTRUCTION_BYTES;
	}
	assert.ok(retainsProof, 'the integer comparison remains a word operation across the SVC');
	const { cpu, memory } = bootManagedTestSystem(image, path);
	const callerBacking = cpu.backingAddress;
	const collector = image.symbols.metadata.functionIds.findIndex(id =>
		id.startsWith('module:kernel/gc_maintenance/') && id.endsWith('vblank_maintenance'));
	assert.notEqual(collector, -1);
	const pc = image.layout.functions[collector].codeAddress;
	const epoch = image.symbols.metadata.functionIds.findIndex(id =>
		id.startsWith('module:kernel/gc_step/') && id.endsWith('finish_epoch'));
	assert.notEqual(epoch, -1);
	const epochPc = image.layout.functions[epoch].codeAddress;
	const atomic = image.symbols.metadata.functionIds.findIndex(id =>
		id.startsWith('module:kernel/gc_step/') && id.endsWith('finish_atomic'));
	assert.notEqual(atomic, -1);
	const atomicPc = image.layout.functions[atomic].codeAddress;
	let scannedOn = 0, recoveredOn = 0, finalizedOn = 0;
	cpu.setExecutionHook((_domain, address) => {
		if (address === pc) scannedOn = cpu.backingAddress;
		if (address === epochPc) recoveredOn = cpu.backingAddress;
		if (address === atomicPc && recoveredOn !== 0) finalizedOn = cpu.backingAddress;
		return false;
	}, SYSTEM_EXECUTION_DOMAIN_MASK, 0);
	runGuestToHalt(cpu, 4_000_000);
	assert.equal(scannedOn, CPU_EXCEPTION_VALUE_ADDRESS);
	assert.equal(recoveredOn, CPU_EXCEPTION_VALUE_ADDRESS);
	assert.equal(finalizedOn, CPU_EXCEPTION_VALUE_ADDRESS);
	assert.equal(cpu.backingAddress, callerBacking);
	const symbol = image.object.sections.bss.symbols.find(symbol => symbol.name === `module:${path}/bss:observed`)!;
	const address = image.layout.header.bssAddress + symbol.offset;
	assert.equal(memory.readMappedWord(address), 1);
	assert.ok(memory.readMappedWord(address + 4) > 0, 'the resumed caller receives the epoch work');
	assert.notEqual(memory.readMappedWord(address + 8), 3, 'the mutator resumes after atomic marking');
});

test('heap marking leaves an open capture payload to its owner stack scan', () => {
	const path = 'gc-open-capture-probe';
	const image = linkManagedTestSystem(`
local captures<const> = require('kernel/gc_capture_trace')
local trace<const> = require('kernel/gc_trace')
local gc<const> = require('kernel/gc_control')
local layout<const> = require('kernel/gc_runtime_layout')
local tags<const> = require('kernel/value_type')
bss thread_record: new_thread_record
bss cell_record: capture_cell
bss inactive_backing: u32[2]
bss root_string: u32[4]
bss observed: u32[6]
local control<const> = layout.management_offset + layout.control_offset
local arena<const> = layout.management_offset + layout.arena_offset
local metadata<const> = layout.management_offset + layout.metadata_offset
local strings<const>: *string_metadata = layout.ram_base + metadata
strings.epoch = 1
local white<const>: *u8 = layout.ram_base + control + gc.internal.white_offset
local root_mark<const>: *u8 = root_string + 1
local backing<const>: *u32 = inactive_backing
backing[0], backing[1] = root_string, tags.string_tag
local owner<const>: *new_thread_record = thread_record
owner.header = 4 -- Thread object kind
owner.stack_block, owner.stack_capacity = inactive_backing, 1
local cell<const>: *capture_cell = cell_record
cell.flags, cell.color, cell.owner = 1, *white & 1, thread_record
local output<const>: *u32 = observed
captures.mark_cell(control, arena, metadata, cell_record, 1)
output[0], output[1] = cell.color, *root_mark
local frontier<const>: *trace_frontier = layout.ram_base + control + gc.internal.trace_record_offset
frontier.record, frontier.cursor = thread_record, 0
local context<const> = layout.management_offset + layout.trace_context_offset
local quantum<const>: *trace_quantum_state = layout.ram_base + context
quantum.work, quantum.limit, quantum.atomic = 0, 128, 1
local work<const>, suspended<const> = trace.trace_quantum(control, arena, metadata, context, 0, 1, true)
output[2] = suspended and work == 0 and frontier.record == thread_record and 1 or 0
output[3] = *root_mark
trace.trace_quantum(control, arena, metadata, context, 0, 1, false)
output[4], output[5] = *root_mark, frontier.record
`, 3, [], [], path);
	const { cpu, memory } = bootManagedTestSystem(image, path);
	runGuestToHalt(cpu, 500_000);
	const symbol = image.object.sections.bss.symbols.find(symbol => symbol.name === `module:${path}/bss:observed`)!;
	const address = image.layout.header.bssAddress + symbol.offset;
	assert.deepEqual([0, 4, 8, 12, 16, 20].map(offset => memory.readMappedWord(address + offset)), [3, 0, 1, 0, 1, 0]);
});

test('a mutator assist resumes a pending thread visit on XBACKING', () => {
	const path = 'gc-assist-stop-probe';
	const image = linkManagedTestSystem(`
local collector<const> = require('kernel/gc_step')
local gc<const> = require('kernel/gc_control')
local epoch<const> = require('kernel/gc_epoch')
local admission<const> = require('kernel/heap_admission')
local layout<const> = require('kernel/gc_runtime_layout')
bss observed: u32[2]
local management<const> = layout.management_offset
local control<const> = layout.ram_base + management + layout.control_offset
local cursor<const>: *u32 = control + gc.internal.root_cursor_offset
local frontier<const>: *trace_frontier = control + gc.internal.trace_record_offset
local active<const>: *addr = layout.current_thread_address
local output<const>: *u32 = observed
local arena<const> = management + layout.arena_offset
epoch.begin_mark(management + layout.control_offset, management + layout.metadata_offset)
epoch.begin_initial_banks(management + layout.control_offset, arena, admission.heap_capacity(arena))
*cursor = 0 -- The other root banks were already visited.
frontier.record, frontier.cursor = *active, 0
output[0] = collector.assist(management, 128, 0, 0, true)
output[1] = frontier.cursor
`, 3, [], [], path);
	const { cpu, memory } = bootManagedTestSystem(image, path);
	const originalBacking = cpu.backingAddress;
	const trace = image.symbols.metadata.functionIds.findIndex(id =>
		id.startsWith('module:kernel/gc_thread_trace/') && id.endsWith('trace_thread'));
	assert.notEqual(trace, -1);
	const tracePc = image.layout.functions[trace].codeAddress;
	let visits = 0;
	cpu.setExecutionHook((_domain, pc) => {
		if (pc === tracePc) {
			assert.equal(cpu.backingAddress, CPU_EXCEPTION_VALUE_ADDRESS);
			++visits;
		}
		return false;
	}, SYSTEM_EXECUTION_DOMAIN_MASK, 0);
	runGuestToHalt(cpu, 1_000_000);
	const result = image.object.sections.bss.symbols.find(symbol => symbol.name === `module:${path}/bss:observed`)!;
	const address = image.layout.header.bssAddress + result.offset;
	assert.ok(visits > 0);
	assert.ok(memory.readMappedWord(address) > 0, 'the caller receives the stopped mark work');
	assert.notEqual(memory.readMappedWord(address + 4), 0, 'the collector advances its saved cursor');
	assert.equal(cpu.backingAddress, originalBacking);
});

test('table and byte-string allocations under heap pressure collect on XBACKING', () => {
	const path = 'gc-record-pressure-probe';
	const image = linkManagedTestSystem(`
local records<const> = require('kernel/allocate_record')
local layout<const> = require('kernel/gc_runtime_layout')
local admission<const> = require('kernel/heap_admission')
local bytes<const> = require('kernel/byte_string_input').internal
local threads<const> = require('kernel/thread_create')
local entries<const> = require('bmsx/startup')
bss observed: u32[4]
bss string_source: u8[0x40000]
local target<const>: *u32 = layout.ram_base + layout.management_offset + admission.internal.target_offset
*target = admission.heap_capacity(layout.management_offset + layout.arena_offset)
local completed = 0
for i = 1, 80 do
	local offset<const> = records.allocate_record(layout.management_offset, 0,
		0x4000, 0, records.direct_mode, cop0.event_cycles, 0)
	if offset == 0 then break end
	completed = i
end
local output<const>: *u32 = observed
output[0] = completed
local arena<const> = layout.management_offset + layout.arena_offset
local occupied<const>: *u32 = layout.ram_base + layout.management_offset + layout.occupied_offset
while admission.heap_capacity(arena) - *occupied > 0x30000 do
	local offset<const> = records.allocate_record(layout.management_offset, 0,
		0x4000, 0, records.direct_mode, cop0.event_cycles, 0)
	if offset == 0 then break end
end
output[1] = 1
local id<const> = bytes.intern(string_source, 0x40000)
output[2] = id ~= nil and id or 0
local entry<const> = blua32.code_function(entries.coroutine_yield)
local payload<const> = blua32.payload(entry)
local thread<const>, reason<const> = threads.create_from_value(payload, blua32.tag(entry), cop0.event_cycles)
if thread ~= 0 and reason == nil then
	local record<const>: *new_thread_record = thread
	output[3] = record.entry == (payload | layout.thread_entry_code_bit) and 1 or 0
end
`, 3, [], [], path);
	const { cpu, memory } = bootManagedTestSystem(image, path);
	const callerBacking = cpu.backingAddress;
	const epoch = image.symbols.metadata.functionIds.findIndex(id =>
		id.startsWith('module:kernel/gc_step/') && id.endsWith('finish_epoch'));
	assert.notEqual(epoch, -1);
	const epochPc = image.layout.functions[epoch].codeAddress;
	const result = image.object.sections.bss.symbols.find(symbol => symbol.name === `module:${path}/bss:observed`)!;
	const address = image.layout.header.bssAddress + result.offset;
	let tableCollections = 0, stringCollections = 0;
	cpu.setExecutionHook((_domain, pc) => {
		if (pc === epochPc) {
			assert.equal(cpu.backingAddress, CPU_EXCEPTION_VALUE_ADDRESS);
			if (memory.readMappedWord(address + 4) === 0) ++tableCollections;
			else ++stringCollections;
		}
		return false;
	}, SYSTEM_EXECUTION_DOMAIN_MASK, 0);
	runGuestToHalt(cpu, 120_000_000);
	assert.ok(tableCollections > 0 && stringCollections > 0, 'both allocation paths reached the collector');
	assert.equal(cpu.backingAddress, callerBacking);
	assert.equal(memory.readMappedWord(address), 80);
	assert.notEqual(memory.readMappedWord(address + 8), 0);
	assert.equal(memory.readMappedWord(address + 12), 1, 'the new coroutine retains its ROM entry');
});

test('runtime concatenation and string.char read the suspended argument backing', () => {
	const path = 'concat-backing-probe';
	const image = linkManagedTestSystem(`
local strings<const> = require('kernel/string_record')
local char<const> = require('string/char')
rodata operand: u32 = 729
bss observed: u32[3]
local input<const>: *u32 = operand
local result<const> = '[' .. *input .. ']'
local id<const> = blua32.payload(result)
local output<const>: *u32 = observed
if strings.byte_length(id) == 5 and strings.byte_at(id, 0) == 91
	and strings.byte_at(id, 1) == 55 and strings.byte_at(id, 2) == 50
	and strings.byte_at(id, 3) == 57 and strings.byte_at(id, 4) == 93 then output[0] = 1 end
local chars<const> = blua32.payload(char(65, 0, 255))
if strings.byte_length(chars) == 3 and strings.byte_at(chars, 0) == 65
	and strings.byte_at(chars, 1) == 0 and strings.byte_at(chars, 2) == 255 then output[1] = 1 end
local empty<const> = blua32.payload(char())
if strings.byte_length(empty) == 0 then output[2] = 1 end
`, 3, [{ path: 'string/char', source: readFileSync('machine/bios/string/char.lua', 'utf8') }], [], path);
	const { cpu, memory } = bootManagedTestSystem(image, path);
	const intern = image.symbols.metadata.functionIds.findIndex(id =>
		id.startsWith('module:kernel/allocate_string_slice/') && id.endsWith('intern_value_window'));
	assert.notEqual(intern, -1);
	const internPc = image.layout.functions[intern].codeAddress;
	let calls = 0;
	cpu.setExecutionHook((_domain, pc) => {
		if (pc === internPc) {
			assert.equal(cpu.backingAddress, CPU_EXCEPTION_VALUE_ADDRESS);
			++calls;
		}
		return false;
	}, SYSTEM_EXECUTION_DOMAIN_MASK, 0);
	runGuestToHalt(cpu, 500_000);
	assert.equal(calls, 3);
	const result = image.object.sections.bss.symbols.find(symbol => symbol.name === `module:${path}/bss:observed`)!;
	const address = image.layout.header.bssAddress + result.offset;
	assert.deepEqual([0, 4, 8].map(offset => memory.readMappedWord(address + offset)), [1, 1, 1]);
});
