import { MAX_FUNCTION_SLOTS } from '../../../../../machine/ts/spec/blua32/instruction_format';
import { OpCode, ValueMoveKind } from '../../../../../machine/ts/spec/blua32/opcode';
import { integerConstant, numberConstantInteger } from '../../number';
import { buildBasicBlocks, buildBlockGraph, getJumpTarget, isJump, isSkipInstruction, type Block, type BlockGraph } from '../control_flow';
import type { ProgramConstant, ProgramTableTemplate } from '../program';
import type { Instruction, InstructionSet, OptimizationContext } from './index';
import { cloneInstruction, computeMaxRegister } from './instructions';
import { computeInstructionLivenessAt, visitInstructionDefs, visitInstructionOpenUpvalueRegisters, visitInstructionUses } from './liveness';
import { constPoolValueForOptimization, loadKConstValueForOptimization, readImmediateValue, replaceWithConst, replaceWithMov } from './values';

type Field = { table: VirtualTable; key: number; array: boolean; read: boolean; register: number };
type VirtualTable = {
	escaped: boolean;
	references: boolean;
	fields: Map<number, Field>;
	elements: Map<number, Field>;
	length: number;
	// TDUP copies its template: the fields start with its values.
	template: ProgramTableTemplate | undefined;
	initialLength: number;
};
type Operation =
	| { kind: 'new' | 'copy'; table: VirtualTable }
	| { kind: 'read'; table: VirtualTable; field: Field }
	| { kind: 'write'; table: VirtualTable; field: Field; constant: ProgramConstant | undefined }
	| { kind: 'length'; table: VirtualTable; value: number };
type Aliases = Map<number, VirtualTable>;
type Scan = { aliases: Aliases; constants: Array<ProgramConstant | undefined>; subject: number };

function markCapture(captured: Uint8Array, register: number): void { captured[register] = 1; }
function clearAlias(aliases: Aliases, register: number): void { aliases.delete(register); }
function redefine(state: Scan, register: number): void {
	state.aliases.delete(register);
	state.constants[register] = undefined;
}
function observeTableUse(state: Scan, register: number): void {
	if (register === state.subject) { state.subject = -1; return; }
	const table = state.aliases.get(register);
	if (table !== undefined) table.escaped = true;
}
function escapeAlias(aliases: Aliases, register: number): void {
	const table = aliases.get(register);
	if (table !== undefined) table.escaped = true;
}
function sameAliases(left: Aliases | undefined, right: Aliases): boolean {
	if (left === undefined || left.size !== right.size) return false;
	for (const [register, table] of left) if (right.get(register) !== table) return false;
	return true;
}

/** A join retains an allocation only when every reachable input names it. */
function mergeAliases(block: number, graph: BlockGraph, outgoing: Array<Aliases | undefined>, live: Uint8Array): Aliases | undefined {
	let incoming: Aliases | undefined = block === 0 ? new Map() : undefined;
	for (const predecessor of graph.predecessors[block]) {
		const previous = outgoing[predecessor];
		if (previous === undefined) continue;
		if (incoming === undefined) {
			incoming = new Map();
			for (const [register, table] of previous) if (live[register] !== 0) incoming.set(register, table);
			continue;
		}
		for (const [register, table] of incoming) if (previous.get(register) !== table) {
			table.escaped = true;
			incoming.delete(register);
		}
		for (const [register, table] of previous)
			if (live[register] !== 0 && incoming.get(register) !== table) table.escaped = true;
	}
	return incoming;
}

function analyzeAliases(instructions: Instruction[], blocks: Block[], graph: BlockGraph,
	allocations: Map<number, VirtualTable>, liveAt: Map<number, Uint8Array>, maxRegister: number): Array<Aliases | undefined> {
	const incoming: Array<Aliases | undefined> = new Array(blocks.length);
	const outgoing: Array<Aliases | undefined> = new Array(blocks.length);
	const pending = [0], queued = new Uint8Array(blocks.length);
	queued[0] = 1;
	while (pending.length !== 0) {
		const block = pending.pop()!;
		queued[block] = 0;
		const aliases = mergeAliases(block, graph, outgoing, liveAt.get(blocks[block].start)!);
		if (aliases === undefined) continue;
		incoming[block] = new Map(aliases);
		for (let index = blocks[block].start; index < blocks[block].end; ++index) {
			const instruction = instructions[index];
			const copied = instruction.op === OpCode.MOV && instruction.c === ValueMoveKind.Copy
				? aliases.get(instruction.b) : undefined;
			visitInstructionDefs(instruction, maxRegister, aliases, clearAlias);
			const created = allocations.get(index);
			if (created !== undefined) aliases.set(instruction.a, created);
			else if (copied !== undefined) aliases.set(instruction.a, copied);
		}
		if (sameAliases(outgoing[block], aliases)) continue;
		outgoing[block] = aliases;
		for (const next of graph.successors[block]) if (queued[next] === 0) { queued[next] = 1; pending.push(next); }
	}
	return incoming;
}

function fieldFor(table: VirtualTable, array: boolean, key: number): Field {
	const fields = array ? table.elements : table.fields;
	let field = fields.get(key);
	if (field === undefined) {
		field = { table, key, array, read: false, register: -1 };
		fields.set(key, field);
	}
	return field;
}

function collectOperations(instructions: Instruction[], blocks: Block[], incoming: Array<Aliases | undefined>,
	allocations: Map<number, VirtualTable>, liveAt: Map<number, Uint8Array>, maxRegister: number,
	captured: Uint8Array, context: OptimizationContext): Array<Operation | undefined> {
	const operations: Array<Operation | undefined> = new Array(instructions.length);
	for (let block = 0; block < blocks.length; ++block) {
		const input = incoming[block];
		if (input === undefined) continue;
		const state: Scan = { aliases: new Map(input), constants: new Array(maxRegister + 1), subject: -1 };
		for (let index = blocks[block].start; index < blocks[block].end; ++index) {
			const instruction = instructions[index], { op, a, b, c } = instruction;
			const copy = op === OpCode.MOV && c === ValueMoveKind.Copy;
			const read = op === OpCode.GETI || op === OpCode.GETFIELD;
			const write = op === OpCode.SETI || op === OpCode.SETFIELD;
			state.subject = copy || read || op === OpCode.LEN ? b : write ? a : -1;
			const table = state.aliases.get(state.subject);
			const copiedConstant = copy ? state.constants[b] : undefined;
			visitInstructionUses(instruction, maxRegister, context.getClosureUpvalues, state, observeTableUse);
			// The declining iterator edge retains its previous destination values.
			if (op === OpCode.ITERN) visitInstructionDefs(instruction, maxRegister, state.aliases, escapeAlias);
			if (table !== undefined) {
				if (copy) {
					if (captured[a] !== 0) table.escaped = true;
					operations[index] = { kind: 'copy', table };
				} else if (read || write) {
					const field = fieldFor(table, op === OpCode.GETI || op === OpCode.SETI, write ? b : c);
					if (read) { field.read = true; operations[index] = { kind: 'read', table, field }; }
					else {
						const constant = c < 0 ? constPoolValueForOptimization(context, -1 - c)?.value : state.constants[c];
						if (constant === undefined) table.references = true;
						operations[index] = { kind: 'write', table, field, constant };
					}
				} else if (op === OpCode.LEN) {
					table.length = 0;
					operations[index] = { kind: 'length', table, value: -1 };
				}
			}
			const created = allocations.get(index);
			if (created !== undefined) {
				// One allocation site can execute repeatedly, but two simultaneously
				// live generations cannot share its scalar locations.
				const live = liveAt.get(index)!;
				for (const [register, previous] of state.aliases)
					if (previous === created && live[register] !== 0) created.escaped = true;
				operations[index] = { kind: 'new', table: created };
			}
			visitInstructionDefs(instruction, maxRegister, state, redefine);
			if (created !== undefined) state.aliases.set(a, created);
			else if (copy && table !== undefined) state.aliases.set(a, table);
			if (captured[a] === 0 && !context.closureWrittenRegisters.has(a)) {
				const constant = copy ? copiedConstant : op === OpCode.LOADK
					? loadKConstValueForOptimization(instruction, context)?.value : readImmediateValue(instruction);
				if (constant !== undefined) state.constants[a] = constant;
			}
		}
	}
	return operations;
}

function nextLength(length: number, key: number, value: ProgramConstant | undefined): number {
	if (length < 0 || key < 1) return length;
	if (value === undefined) return -1;
	if (value === null) return key < length ? -1 : key === length ? length - 1 : length;
	return key === length + 1 ? length + 1 : key > length + 1 ? -1 : length;
}

/** Only a proved dense sequence has a unique positive-key length boundary. */
function analyzeLengths(operations: Array<Operation | undefined>, tables: VirtualTable[], blocks: Block[], graph: BlockGraph): void {
	const tracked = tables.filter(table => !table.escaped && table.length === 0);
	if (tracked.length === 0) return;
	for (let index = 0; index < tracked.length; ++index) tracked[index].length = index;
	const outgoing: Array<Int32Array | undefined> = new Array(blocks.length);
	const pending = [0], queued = new Uint8Array(blocks.length);
	queued[0] = 1;
	while (pending.length !== 0) {
		const block = pending.pop()!;
		queued[block] = 0;
		let lengths: Int32Array | undefined = block === 0 ? new Int32Array(tracked.length).fill(-1) : undefined;
		for (const previous of graph.predecessors[block]) {
			const input = outgoing[previous];
			if (input === undefined) continue;
			if (lengths === undefined) lengths = input.slice();
			else for (let index = 0; index < tracked.length; ++index) if (lengths[index] !== input[index]) lengths[index] = -1;
		}
		if (lengths === undefined) continue;
		for (let index = blocks[block].start; index < blocks[block].end; ++index) {
			const operation = operations[index];
			if (operation === undefined || operation.table.escaped || operation.table.length < 0) continue;
			const slot = operation.table.length;
			if (operation.kind === 'new') lengths[slot] = operation.table.initialLength;
			else if (operation.kind === 'write' && operation.field.array)
				lengths[slot] = nextLength(lengths[slot], operation.field.key, operation.constant);
			else if (operation.kind === 'length') operation.value = lengths[slot];
		}
		const previous = outgoing[block];
		if (previous !== undefined && lengths.every((length, index) => previous[index] === length)) continue;
		outgoing[block] = lengths;
		for (const next of graph.successors[block]) if (queued[next] === 0) { queued[next] = 1; pending.push(next); }
	}
	for (const operation of operations) if (operation?.kind === 'length' && operation.value < 0) operation.table.escaped = true;
}

function sameSet<T>(left: Set<T>, right: Set<T>): boolean {
	if (left.size !== right.size) return false;
	for (const field of left) if (!right.has(field)) return false;
	return true;
}

function canObserveRoots(instruction: Instruction, operation: Operation | undefined): boolean {
	if (operation !== undefined && !operation.table.escaped && operation.kind !== 'new') return false;
	switch (instruction.op) {
		case OpCode.CALL:
		case OpCode.ITERN:

		case OpCode.GETGL:
		case OpCode.GETT:
		case OpCode.GETI:
		case OpCode.GETFIELD:
		case OpCode.SELF:
		case OpCode.LEN:

		case OpCode.SETGL:
		case OpCode.SETUP:
		case OpCode.SETT:
		case OpCode.SETLIST:
		case OpCode.SETI:
		case OpCode.SETFIELD:
		case OpCode.NEWT:
		case OpCode.TDUP:
		case OpCode.CLOSURE:
		case OpCode.CONCAT:
		case OpCode.CONCATN:
		case OpCode.LOAD_MEM_D:
		case OpCode.STORE_MEM_D:
		case OpCode.STORE_MEM_WORDS:

		case OpCode.HALT:
			return true;
		default: return false;
	}
}

/**
 * A live container also retains fields that are never explicitly loaded. A
 * collection/weak lookup may observe those referents, even when only #t is read
 * afterwards. Keep the aggregate across such observations instead of silently
 * shortening its strong-reference lifetime. Only queried aliases are retained
 * here; the liveness visitor borrows its working vector rather than copying one
 * register vector for every instruction.
 */
function excludeObservableRoots(instructions: Instruction[], operations: Array<Operation | undefined>, blocks: Block[], graph: BlockGraph,
	incoming: Array<Aliases | undefined>, allocations: Map<number, VirtualTable>, maxRegister: number, context: OptimizationContext): void {
	if (![...allocations.values()].some(table => table.references && !table.escaped)) return;
	const observations = new Map<number, Array<[number, VirtualTable]>>();
	const outgoing = blocks.map(() => new Set<VirtualTable>());
	const pending = blocks.map((_block, index) => index), queued = new Uint8Array(blocks.length).fill(1);
	while (pending.length !== 0) {
		const block = pending.pop()!;
		queued[block] = 0;
		if (incoming[block] === undefined) continue;
		const references = new Set<VirtualTable>();
		for (const previous of graph.predecessors[block]) for (const table of outgoing[previous]) references.add(table);
		const aliases = new Map(incoming[block]);
		for (let index = blocks[block].start; index < blocks[block].end; ++index) {
			const instruction = instructions[index], operation = operations[index];
			if (canObserveRoots(instruction, operation)) {
				const retained: Array<[number, VirtualTable]> = [];
				for (const [register, table] of aliases)
					if (references.has(table) && !table.escaped) retained.push([register, table]);
				if (retained.length !== 0) observations.set(index, retained);
			}
			if (operation?.kind === 'new') references.delete(operation.table);
			else if (operation?.kind === 'write' && operation.constant === undefined) references.add(operation.table);
			const copied = instruction.op === OpCode.MOV && instruction.c === ValueMoveKind.Copy
				? aliases.get(instruction.b) : undefined;
			visitInstructionDefs(instruction, maxRegister, aliases, clearAlias);
			const created = allocations.get(index);
			if (created !== undefined) aliases.set(instruction.a, created);
			else if (copied !== undefined) aliases.set(instruction.a, copied);
		}
		if (sameSet(outgoing[block], references)) continue;
		outgoing[block] = references;
		for (const next of graph.successors[block]) if (queued[next] === 0) { queued[next] = 1; pending.push(next); }
	}
	if (observations.size === 0) return;
	computeInstructionLivenessAt(instructions, maxRegister, [], context.getClosureUpvalues, 'out', (index, live) => {
		const retained = observations.get(index);
		if (retained !== undefined) for (const [register, table] of retained) if (live[register] !== 0) table.escaped = true;
	});
}

/** Appended scalar locations must never survive a call that truncates its tail. */
function excludeCallCrossings(instructions: Instruction[], operations: Array<Operation | undefined>, blocks: Block[], graph: BlockGraph): void {
	const liveIn = blocks.map(() => new Set<Field>());
	const pending = blocks.map((_block, index) => index), queued = new Uint8Array(blocks.length).fill(1);
	while (pending.length !== 0) {
		const block = pending.pop()!;
		queued[block] = 0;
		const live = new Set<Field>();
		for (const next of graph.successors[block]) for (const field of liveIn[next]) live.add(field);
		for (let index = blocks[block].end - 1; index >= blocks[block].start; --index) {
			if (instructions[index].op === OpCode.CALL) for (const field of live) field.table.escaped = true;
			const operation = operations[index];
			if (operation === undefined) continue;
			if (operation.kind === 'read') live.add(operation.field);
			else if (operation.kind === 'write') live.delete(operation.field);
			else if (operation.kind === 'new') for (const field of live) if (field.table === operation.table) live.delete(field);
		}
		if (sameSet(liveIn[block], live)) continue;
		liveIn[block] = live;
		for (const previous of graph.predecessors[block]) if (queued[previous] === 0) { queued[previous] = 1; pending.push(previous); }
	}
}

// lj_tab_len: a template with a full array part and no positive Integer key in
// its hash part has the array size as its border; otherwise it is not proved.
function templateLength(template: ProgramTableTemplate, constPool: ReadonlyArray<ProgramConstant>): number {
	for (const index of template.array) if (constPool[index] === null) return -1;
	for (let index = 0; index < template.entries.length; index += 2) {
		const key = constPool[template.entries[index]];
		if (typeof key === 'object' && key !== null && (numberConstantInteger(key) ?? 0) > 0) return -1;
	}
	return template.array.length;
}

function templateValue(template: ProgramTableTemplate, field: Field, constPool: ReadonlyArray<ProgramConstant>): ProgramConstant {
	if (field.array && field.key >= 1 && field.key <= template.array.length) return constPool[template.array[field.key - 1]];
	for (let index = 0; index < template.entries.length; index += 2) {
		const key = template.entries[index];
		if (field.array ? numberKeyIs(constPool[key], field.key) : key === field.key) return constPool[template.entries[index + 1]];
	}
	return null;
}

function numberKeyIs(key: ProgramConstant, integer: number): boolean {
	return typeof key === 'object' && key !== null && numberConstantInteger(key) === integer;
}

/**
 * Promote the fixed fields of a nonescaping allocation into ordinary compiler
 * registers. Stores snapshot their RHS at the original point; control-flow joins
 * and loop backedges then use the existing register SSA and frame allocator.
 * Inlined callees participate in the same proof, without callee-name assumptions.
 */
export function scalarReplacePrivateTables(set: InstructionSet, context: OptimizationContext): InstructionSet {
	const { instructions, ranges } = set;
	const isAllocation = (instruction: Instruction): boolean => instruction.op === OpCode.NEWT || instruction.op === OpCode.TDUP;
	if (!instructions.some(isAllocation)) return set;
	const maxRegister = computeMaxRegister(instructions), captured = new Uint8Array(maxRegister + 1);
	if (context.retainedCaptureSlots) for (const slot of context.retainedCaptureSlots) captured[slot] = 1;
	for (const instruction of instructions) {
		if (instruction.closureAddressRegister) return set;
		visitInstructionOpenUpvalueRegisters(instruction, maxRegister, context.getClosureUpvalues, captured, markCapture);
	}
	const allocations = new Map<number, VirtualTable>(), tables: VirtualTable[] = [];
	for (let index = 0; index < instructions.length; ++index) if (isAllocation(instructions[index])) {
		const instruction = instructions[index];
		const template = instruction.op === OpCode.TDUP ? context.tableTemplates[instruction.b] : undefined;
		const table: VirtualTable = { references: false, escaped: captured[instruction.a] !== 0
			|| (index > 0 && isSkipInstruction(instructions[index - 1])), fields: new Map(), elements: new Map(), length: -1,
			template, initialLength: template === undefined ? 0 : templateLength(template, context.constPool) };
		allocations.set(index, table);
		tables.push(table);
	}
	const blocks = buildBasicBlocks(instructions), graph = buildBlockGraph(instructions, blocks);
	const points = Array.from(new Set([...blocks.map(block => block.start), ...allocations.keys()])).sort((a, b) => a - b);
	const liveness = computeInstructionLivenessAt(instructions, maxRegister, points, context.getClosureUpvalues, 'in');
	const liveAt = new Map(points.map((point, index) => [point, liveness[index]]));
	const incoming = analyzeAliases(instructions, blocks, graph, allocations, liveAt, maxRegister);
	const operations = collectOperations(instructions, blocks, incoming, allocations, liveAt, maxRegister, captured, context);
	analyzeLengths(operations, tables, blocks, graph);
	excludeCallCrossings(instructions, operations, blocks, graph);
	excludeObservableRoots(instructions, operations, blocks, graph, incoming, allocations, maxRegister, context);
	const dynamicTop = instructions.some(instruction => instruction.op === OpCode.CALL && (instruction.b === 0 || instruction.c === 0)
		|| instruction.op === OpCode.RET && instruction.b === 0 || instruction.op === OpCode.VARARG && instruction.b === 0);
	let nextRegister = maxRegister + 1;
	for (const table of tables) {
		if (table.escaped) continue;
		const fields = [...table.elements.values(), ...table.fields.values()].filter(field => field.read);
		if (fields.length !== 0 && (dynamicTop || nextRegister + fields.length > MAX_FUNCTION_SLOTS)) {
			table.escaped = true;
			continue;
		}
		for (const field of fields) field.register = nextRegister++;
	}
	if (tables.every(table => table.escaped)) return set;
	const nextInstructions: Instruction[] = [], nextRanges: typeof ranges = [], indexMap = new Array<number>(instructions.length + 1);
	for (let index = 0; index < instructions.length; ++index) {
		indexMap[index] = nextInstructions.length;
		const instruction = instructions[index], operation = operations[index];
		if (operation === undefined || operation.table.escaped) {
			nextInstructions.push(instruction); nextRanges.push(ranges[index]);
			continue;
		}
		let replacement: Instruction | undefined;
		if (operation.kind === 'new') {
			for (const field of [...operation.table.elements.values(), ...operation.table.fields.values()]) if (field.register >= 0) {
				const initial = cloneInstruction(instruction), template = operation.table.template;
				replaceWithConst(initial, field.register, template === undefined ? null : templateValue(template, field, context.constPool), context);
				nextInstructions.push(initial); nextRanges.push(ranges[index]);
			}
		} else if (operation.kind === 'read') {
			replacement = cloneInstruction(instruction);
			replaceWithMov(replacement, instruction.a, operation.field.register);
		} else if (operation.kind === 'length') {
			replacement = cloneInstruction(instruction);
			replaceWithConst(replacement, instruction.a, integerConstant(operation.value), context);
		} else if (operation.kind === 'write' && operation.field.register >= 0) {
			replacement = cloneInstruction(instruction);
			if (instruction.c >= 0) replaceWithMov(replacement, operation.field.register, instruction.c);
			else {
				replacement.op = OpCode.LOADK; replacement.a = operation.field.register; replacement.b = -1 - instruction.c;
				replacement.c = 0; replacement.format = 'ABx'; replacement.rkMask = 0; replacement.target = null;
			}
		}
		if (replacement === undefined && index > 0 && isSkipInstruction(instructions[index - 1])) {
			replacement = cloneInstruction(instruction);
			replaceWithMov(replacement, 0, 0);
		}
		if (replacement !== undefined) { nextInstructions.push(replacement); nextRanges.push(ranges[index]); }
	}
	indexMap[instructions.length] = nextInstructions.length;
	for (const instruction of nextInstructions) if (isJump(instruction)) instruction.target = indexMap[getJumpTarget(instruction)];
	return { ...set, instructions: nextInstructions, ranges: nextRanges };
}
