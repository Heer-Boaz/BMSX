import { ValueMoveKind } from '../../../../machine/ts/spec/blua32/instruction_format';
import { MEMORY_ACCESS_KIND_BYTE_SIZES, VALUE_MEMORY_SIZE } from '../../../../machine/ts/spec/blua32/memory_access_kind';
import { OpCode } from '../../../../machine/ts/spec/blua32/opcode';
import { ValueTag } from '../../../../machine/ts/spec/blua32/value_tag';
import { numberConstantInteger } from '../number';
import { CallOperation, MemoryOperation, NumericOperation, TableOperation } from './ir_opcode';
import { constantValueTag, type ProgramConstant } from './program';
import type { Instruction, OptimizationContext } from './optimizer';
import { computeMaxRegister, createsTable } from './optimizer/instructions';
import { visitInstructionOpenUpvalueRegisters, visitInstructionUses } from './optimizer/liveness';
import { SsaValueType, type inferSsaValueTypes } from './optimizer/value_types';
import { constPoolValueForOptimization } from './optimizer/values';
import { visitSsaReachingValues } from './optimizer/ssa';
import { buildSparseEffectSsa, effectEpochSolver, sparseEffectDependencies, type EffectDefinition, type EffectUse } from './optimizer/sparse_effect_ssa';
import { sparseFactSolver } from './optimizer/sparse_fact_solver';
import { tableValueFacts } from './table_value_facts';
import type { TableAccessFacts } from './table_operations';

export type FixedTableSlot = {
	kind: 'array' | 'hash';
	index: number;
	capacity: number;
	/** Exact software tags remain distinct, including False and True. */
	tagMask: number;
	valueTag?: ValueTag;
	storeTag?: true;
	lengthAfter?: number;
	checkLength?: true;
};

export type FreshTableStore = { arrayCapacity: number; hashCapacity: number };

const enum CellKind { Effect, Flags, Tags, Length }
const enum DefinitionKind { Constant, Tags, Presence, Length, Opaque, TableEffect, NumericEffect }
const enum TypeUseKind { Fact, Effect, Access }
const present = 1, absent = 2, nilMask = 1 << ValueTag.Nil;
const scalarMask = (1 << ValueTag.False) | (1 << ValueTag.True) | (1 << ValueTag.Integer) | (1 << ValueTag.Float);

type Slot = { kind: 'array' | 'hash'; index: number; presence: number; tags: number };
type Constructor = FreshTableStore & {
	owner: number; layout: number; length: number; worldUse: number;
	slots: Map<string | number, Slot>; writtenFields: Set<string>;
};
type Access = { pc: number; read: boolean; object: Constructor | undefined;
	slot?: Slot; use: number; constant: ProgramConstant | undefined };
type Definition = EffectDefinition & { kind: DefinitionKind; value?: number; access?: Access };

function integer(value: ProgramConstant | undefined): number | undefined {
	if (value === null || typeof value !== 'object') return;
	const result = numberConstantInteger(value);
	return result === null ? undefined : result;
}

function tagsForType(type: SsaValueType): number {
	let mask = 0;
	if (type & SsaValueType.Nil) mask |= nilMask;
	if (type & SsaValueType.Boolean) mask |= (1 << ValueTag.False) | (1 << ValueTag.True);
	if (type & SsaValueType.Integer) mask |= 1 << ValueTag.Integer;
	if (type & SsaValueType.Float) mask |= 1 << ValueTag.Float;
	if (type & SsaValueType.String) mask |= 1 << ValueTag.String;
	if (type & SsaValueType.Table) mask |= 1 << ValueTag.Table;
	if (type & SsaValueType.Closure) mask |= 1 << ValueTag.Closure;
	if (type & SsaValueType.Thread) mask |= 1 << ValueTag.Thread;
	if (type & SsaValueType.CodeFunction) mask |= 1 << ValueTag.CodeFunction;
	if (type & SsaValueType.Record) mask |= 1 << ValueTag.Record;
	if (type & SsaValueType.Array) mask |= 1 << ValueTag.Array;
	return mask;
}

function typeForTags(mask: number): SsaValueType {
	let type = SsaValueType.Unreached;
	if (mask & nilMask) type |= SsaValueType.Nil;
	if (mask & ((1 << ValueTag.False) | (1 << ValueTag.True))) type |= SsaValueType.Boolean;
	if (mask & (1 << ValueTag.Integer)) type |= SsaValueType.Integer;
	if (mask & (1 << ValueTag.Float)) type |= SsaValueType.Float;
	if (mask & (1 << ValueTag.String)) type |= SsaValueType.String;
	if (mask & (1 << ValueTag.Table)) type |= SsaValueType.Table;
	if (mask & (1 << ValueTag.Closure)) type |= SsaValueType.Closure;
	if (mask & (1 << ValueTag.Thread)) type |= SsaValueType.Thread;
	if (mask & (1 << ValueTag.CodeFunction)) type |= SsaValueType.CodeFunction;
	if (mask & (1 << ValueTag.Record)) type |= SsaValueType.Record;
	if (mask & (1 << ValueTag.Array)) type |= SsaValueType.Array;
	return type;
}

function singletonTag(mask: number): ValueTag | undefined {
	return mask !== 0 && (mask & (mask - 1)) === 0 ? 31 - Math.clz32(mask) : undefined;
}

function potentialNumericEffect(row: Instruction): boolean {
	// value_order compares tags, numbers and String bytes without invoking
	// authored code. Arithmetic can still take its faulting language path.
	return row.languageArithmetic === true || row.op >= NumericOperation.Negate && row.op <= NumericOperation.ShiftRight
		&& row.op !== NumericOperation.Equal && row.op !== NumericOperation.Less && row.op !== NumericOperation.LessEqual;
}

/** Own the fact topology for one immutable semantic-IR revision. Refining
 * result types reuses this graph; no function-wide analysis cache survives
 * the caller's local type/fact fixed point. */
export function analyzeTableAccesses(instructions: readonly Instruction[], types: ReturnType<typeof inferSsaValueTypes>,
	context: OptimizationContext, storageExtents: ReadonlyMap<number, number>): { solve(changedValues?: readonly number[]): TableAccessFacts } {
	const empty = (): TableAccessFacts => ({ fixedSlots: new Map(), freshStores: new Map(), resultTypes: new Map(), deltaResultTypes: new Map() });
	const graph = types.ssa;
	if (graph === undefined || graph.predecessors[0]?.length || !instructions.some(createsTable)) return { solve: empty };
	const maxRegister = computeMaxRegister(instructions), captured = new Uint8Array(maxRegister + 1);
	for (const row of instructions) {
		if (row.unknownFunctionBinding || row.op === OpCode.JAL || row.op === OpCode.JREG
			|| row.op === OpCode.MOV && (row.c === ValueMoveKind.SetBase || row.c === ValueMoveKind.AddBase || row.c === ValueMoveKind.WriteIndexed)) return { solve: empty };
		visitInstructionOpenUpvalueRegisters(row, maxRegister, context.getClosureUpvalues, captured, (slots, slot) => { slots[slot] = 1; });
	}
	const values = tableValueFacts(instructions, graph, context, storageExtents);
	const cells: CellKind[] = [CellKind.Effect], initial = [1];
	const cell = (kind: CellKind, value: number): number => { initial.push(value); return cells.push(kind) - 1; };
	const constructors = new Map<number, Constructor>(), accesses: Access[] = [];
	const definitions: Definition[] = [], uses: EffectUse[] = [];
	const define = (pc: number, cell: number, kind: DefinitionKind, value?: number, inputs: number[] = [], access?: Access): void => {
		definitions.push({ pc, cell, kind, value, inputs, access });
	};
	const use = (pc: number, cells: number[]): number => { uses.push({ pc, cells }); return uses.length - 1; };
	const constant = (operand: number, current: Int32Array): ProgramConstant | undefined => operand < 0
		? constPoolValueForOptimization(context, -1 - operand)?.value : values.constant(current[operand]);
	visitSsaReachingValues(graph, (pc, current) => {
		const row = instructions[pc];
		if (!createsTable(row) || !graph.instrDefs[pc].some(def => def.reg === row.a)) return;
		const arrayCapacity = integer(values.constant(current[row.a + 1]));
		const size = integer(values.constant(current[row.a + 2]));
		if (arrayCapacity === undefined || size === undefined || arrayCapacity < 0 || size < 0) return;
		let hashCapacity = size === 0 ? 0 : 1;
		while (hashCapacity < size) hashCapacity *= 2;
		constructors.set(pc, { arrayCapacity, hashCapacity, owner: cell(CellKind.Flags, absent),
			layout: cell(CellKind.Flags, absent), length: cell(CellKind.Length, -1), worldUse: use(pc, [0]),
			slots: new Map(), writtenFields: new Set() });
	});
	if (constructors.size === 0) return { solve: empty };
	// Intern only keys actually mentioned by an access, never every reserved
	// array element. A large sparse capacity therefore costs no extra cells.
	visitSsaReachingValues(graph, (pc, current) => {
		const row = instructions[pc], { op, a, b, c } = row;
		if (op < TableOperation.Get || op > TableOperation.SetField) return;
		const read = op === TableOperation.Get || op === TableOperation.GetInteger || op === TableOperation.GetField;
		const selector = read ? c : b;
		const literal = op === TableOperation.GetField || op === TableOperation.SetField ? context.constPool[selector]
			: op === TableOperation.GetInteger || op === TableOperation.SetInteger ? undefined : constant(selector, current);
		const key = op === TableOperation.GetInteger || op === TableOperation.SetInteger ? selector
			: typeof literal === 'string' ? literal : integer(literal);
		const object = constructors.get(values.constructors[current[read ? b : a]]);
		let slot: Slot | undefined;
		if (object !== undefined && key !== undefined) {
			const array = typeof key === 'number' && key > 0 && key <= object.arrayCapacity;
			if (array || typeof key === 'string' && object.hashCapacity > 0) {
				slot = object.slots.get(key);
				if (slot === undefined) {
					slot = { kind: array ? 'array' : 'hash', index: array ? (key as number) - 1 : 0,
						presence: cell(CellKind.Flags, absent), tags: cell(CellKind.Tags, nilMask) };
					object.slots.set(key, slot);
				}
				if (!read && typeof key === 'string') object.writtenFields.add(key);
			}
		}
		accesses.push({ pc, read, object, slot, use: -1,
			constant: read ? undefined : constant(c, current) });
	});
	const accessAt = new Map(accesses.map(access => [access.pc, access]));
	visitSsaReachingValues(graph, (pc, current) => {
		const row = instructions[pc], { op, a, b, c } = row;
		const access = accessAt.get(pc), object = constructors.get(pc);
		if (object !== undefined) {
			define(pc, object.owner, DefinitionKind.Constant, captured[a] || context.closureWrittenRegisters.has(a) ? absent : present);
			define(pc, object.layout, DefinitionKind.Constant, present);
			define(pc, object.length, DefinitionKind.Constant, 1);
			for (const slot of object.slots.values()) {
				define(pc, slot.presence, DefinitionKind.Constant, absent);
				define(pc, slot.tags, DefinitionKind.Constant, nilMask);
			}
		}
		if (access !== undefined) {
			const owner = access.object;
			if (owner === undefined) define(pc, 0, DefinitionKind.Opaque);
			else {
				const { slot } = access;
				access.use = use(pc, [0, owner.owner, owner.layout, owner.length, ...(slot === undefined ? [] : [slot.presence, slot.tags])]);
				define(pc, 0, DefinitionKind.TableEffect, undefined, [0, owner.owner], access);
				if (!access.read) {
					if (slot === undefined || slot.kind === 'hash' && owner.writtenFields.size > owner.hashCapacity || (row.fieldGrowthSlots ?? 0) !== 0)
						define(pc, owner.layout, DefinitionKind.Constant, absent);
					if (slot !== undefined) {
						define(pc, slot.tags, DefinitionKind.Tags, undefined, [], access);
						define(pc, slot.presence, DefinitionKind.Presence, undefined, [], access);
						if (slot.kind === 'array') define(pc, owner.length, DefinitionKind.Length, slot.index + 1, [owner.length], access);
					}
				}
			}
		}
		// Only aliases and the receiver role retain ownership. Publishing a
		// value, exposing its raw pointer, or assigning a captured home ends
		// that object's private lifetime, independently of its slot contents.
		const escaped = new Set<Constructor>();
		let subject = access === undefined ? op === OpCode.MOV && (c === ValueMoveKind.Copy || c === ValueMoveKind.Tag) ? b : -1
			: access.read ? b : a;
		visitInstructionUses(row, maxRegister, context.getClosureUpvalues, undefined, (_state, register) => {
			if (op === NumericOperation.Equal || op === NumericOperation.Less || op === NumericOperation.LessEqual
				|| op === OpCode.IEQ || op === OpCode.ILT || op === OpCode.ILE || op === OpCode.LTU || op === OpCode.LEU) return;
			if (register === subject) { subject = -1; return; }
			const owner = constructors.get(values.constructors[current[register]]);
			if (owner !== undefined) escaped.add(owner);
		});
		if (op === OpCode.MOV && c === ValueMoveKind.Copy && captured[a]) {
			const owner = constructors.get(values.constructors[current[b]]);
			if (owner !== undefined) escaped.add(owner);
		}
		for (const owner of escaped) define(pc, owner.owner, DefinitionKind.Constant, absent);
		// A static address is disjoint only while the complete store remains
		// within that declared object. Integer addresses can reconstruct heap
		// aliases and therefore clobber every prior private proof at once.
		const bytes = op === OpCode.STORE_MEM || op === OpCode.STORE_MEM_D ? MEMORY_ACCESS_KIND_BYTE_SIZES[c]
			: op === OpCode.STORE_MEM_WORDS || op === OpCode.STORE_MEM_WORDS_D ? c * 4
				: op === MemoryOperation.CopyPair || op === OpCode.STORE_PAIR ? VALUE_MEMORY_SIZE : undefined;
		if (bytes !== undefined) {
			const destination = op === MemoryOperation.CopyPair ? a : b;
			const extent = destination < 0 ? storageExtents.get(-1 - destination) : values.extents[current[destination]];
			const offset = (row.disp ?? 0) * 4;
			if (extent === undefined || extent < 0 || offset < 0 || offset + bytes > extent) define(pc, 0, DefinitionKind.Opaque);
		}
		if (op === CallOperation.Call && !createsTable(row) || op === OpCode.SVC || op === OpCode.MTC0)
			define(pc, 0, DefinitionKind.Opaque);
		else if (potentialNumericEffect(row)) define(pc, 0, DefinitionKind.NumericEffect, undefined, [0]);
	});
	const effect = buildSparseEffectSsa(graph, cells.length, definitions, uses);
	for (let d = 0; d < definitions.length; ++d) {
		const definition = definitions[d];
		if (definition.kind === DefinitionKind.TableEffect)
			effect.nodes[effect.definitionNodes[d]].inputs.push(effect.useValues[definition.access!.object!.worldUse][0]);
	}
	const { nodes, useValues } = effect;
	const roots: number[] = [];
	for (const access of accesses) if (access.use >= 0) roots.push(...useValues[access.use]);
	const { live, users } = sparseEffectDependencies(nodes, roots);
	const tableEffects: number[] = [], numericEffects: number[] = [], opaqueEffects: number[] = [];
	for (let id = 0; id < nodes.length; ++id) {
		const definition = nodes[id].definition;
		if (!live[id] || definition < 0) continue;
		if (definitions[definition].kind === DefinitionKind.TableEffect) tableEffects.push(id);
		else if (definitions[definition].kind === DefinitionKind.NumericEffect) numericEffects.push(id);
		else if (definitions[definition].kind === DefinitionKind.Opaque) opaqueEffects.push(id);
	}
	const tags = (access: Access): number => access.constant !== undefined ? 1 << constantValueTag(access.constant)
		: tagsForType(types.operand(access.pc, 'c'));
	const solveEpochs = effectEpochSolver(nodes, live, users, 0, tableEffects.map(effect => ({ effect,
		before: nodes[effect].inputs[0], established: nodes[effect].inputs[2] })));
	const solved = new Int32Array(nodes.length), baseOpaque = new Uint8Array(nodes.length);
	const solveCells = sparseFactSolver(nodes, live, users, 0, solved, id => {
		const node = nodes[id];
		if (node.definition === -1) return initial[node.cell];
		if (node.definition === -2) {
			let next = 0;
			if (cells[node.cell] === CellKind.Length) {
				for (const input of node.inputs) if (input >= 0 && solved[input] !== 0) {
					if (next === 0) next = solved[input];
					else if (next !== solved[input]) return -1;
				}
			} else for (const input of node.inputs) if (input >= 0) next |= solved[input];
			return next;
		}
		const definition = definitions[node.definition];
		switch (definition.kind) {
			case DefinitionKind.Constant: return definition.value!;
			case DefinitionKind.Tags: return tags(definition.access!);
			case DefinitionKind.Presence: {
				const mask = tags(definition.access!); return (mask & nilMask ? absent : 0) | (mask & ~nilMask ? present : 0);
			}
			case DefinitionKind.Length: {
				const prior = solved[node.inputs[0]], index = definition.value!;
				const mask = tags(definition.access!);
				if (mask === 0) return 0;
				if (prior <= 0) return prior;
				const length = prior - 1;
				const removed = length === index ? index - 1 : length;
				const stored = length === index - 1 ? index : length;
				return mask & nilMask ? mask & ~nilMask && removed !== stored ? -1 : removed + 1 : stored + 1;
			}
		}
		return 0;
	});
	const numericOpaque = (id: number): number => {
		const pc = definitions[nodes[id].definition].pc, row = instructions[pc];
		const left = types.operand(pc, 'b'), right = types.operand(pc, 'c');
		const unary = row.op === NumericOperation.Negate || row.op === NumericOperation.BitwiseNot;
		// Unknown operands are Any. A settled empty mask is an impossible
		// path, which cannot introduce an opaque normal continuation.
		if (left === 0 || !unary && right === 0) return 0;
		return +!((left & ~SsaValueType.Number) === 0 && (unary || (right & ~SsaValueType.Number) === 0));
	};
	// Subscribe to the exact SSA operand used by the type owner, including
	// opaque captured-cell uses. A refined read wakes its store's scalar
	// cells, its numeric effects, and the access plan that consumes it.
	const typeHeads = new Int32Array(types.types.length).fill(-1), typeTargets: number[] = [], typeKinds: TypeUseKind[] = [], typeLinks: number[] = [];
	const watchType = (pc: number, field: 'b' | 'c', kind: TypeUseKind, target: number): void => {
		const input = types.instrUses[pc]?.find(use => use.field === field);
		if (input === undefined) return;
		const link = typeLinks.length;
		typeLinks.push(typeHeads[input.valueId]); typeTargets.push(target); typeKinds.push(kind); typeHeads[input.valueId] = link;
	};
	for (let id = 0; id < nodes.length; ++id) {
		if (!live[id] || nodes[id].definition < 0 || nodes[id].cell === 0) continue;
		const definition = definitions[nodes[id].definition];
		if (definition.access !== undefined && definition.access.constant === undefined) watchType(definition.pc, 'c', TypeUseKind.Fact, id);
	}
	for (const id of numericEffects) {
		const pc = definitions[nodes[id].definition].pc;
		watchType(pc, 'b', TypeUseKind.Effect, id); watchType(pc, 'c', TypeUseKind.Effect, id);
	}
	const observerHeads = new Int32Array(nodes.length).fill(-1), observerAccesses: number[] = [], observerLinks: number[] = [];
	const observe = (node: number, access: number): void => {
		const link = observerLinks.length;
		observerLinks.push(observerHeads[node]); observerAccesses.push(access); observerHeads[node] = link;
	};
	for (let index = 0; index < accesses.length; ++index) {
		const access = accesses[index];
		if (access.object === undefined || access.slot === undefined) continue;
		const [world, owner, layout, length, presence, tag] = useValues[access.use];
		observe(world, index); observe(owner, index); observe(layout, index); observe(presence, index); observe(tag, index);
		if (!access.read && access.slot.kind === 'array') observe(length, index);
		const established = useValues[access.object.worldUse][0];
		if (established !== world) observe(established, index);
		if (!access.read && access.constant === undefined) watchType(access.pc, 'c', TypeUseKind.Access, index);
	}
	const dirtyFacts: number[] = [], dirtyEffects: number[] = [], dirtyNumeric: number[] = [], dirtyAccesses: number[] = [];
	const numericQueued = new Uint8Array(nodes.length), accessQueued = new Uint8Array(accesses.length);
	const enqueueAccess = (index: number): void => {
		if (!accessQueued[index]) { accessQueued[index] = 1; dirtyAccesses.push(index); }
	};
	const notifyAccesses = (changed: readonly number[]): void => {
		for (const id of changed) for (let link = observerHeads[id]; link !== -1; link = observerLinks[link]) enqueueAccess(observerAccesses[link]);
	};
	const fixedSlots = new Map<number, FixedTableSlot>(), freshStores = new Map<number, FreshTableStore>();
	const resultTypes = new Map<number, SsaValueType>(), deltaResultTypes = new Map<number, SsaValueType>();
	const result: TableAccessFacts = { fixedSlots, freshStores, resultTypes, deltaResultTypes };
	const updateAccess = (access: Access): void => {
		const object = access.object;
		if (object === undefined) return;
		const [world, owner, layout, length, presence, tag] = useValues[access.use];
		const capturedWorld = useValues[object.worldUse][0];
		if (solved[owner] !== present || solved[layout] !== present || solved[world] === 0 || solved[world] !== solved[capturedWorld]) return;
		const slot = access.slot;
		if (slot === undefined) return;
		const prior = solved[tag], mask = access.read ? prior : tags(access);
		if (access.read) {
			resultTypes.set(access.pc, mask === 0 ? SsaValueType.Unreached
				: instructions[access.pc].softwarePairSelection === undefined ? typeForTags(mask) : SsaValueType.Integer);
			if (solved[presence] !== present || slot.kind === 'hash' && object.hashCapacity !== 1) return;
		} else {
			freshStores.set(access.pc, { arrayCapacity: object.arrayCapacity, hashCapacity: object.hashCapacity });
			if (mask === 0 || (mask & ~scalarMask) !== 0 || slot.kind === 'hash' && (object.hashCapacity !== 1 || solved[presence] !== present)) return;
		}
		const valueTag = singletonTag(mask);
		const proof: FixedTableSlot = { kind: slot.kind, index: slot.index,
			capacity: slot.kind === 'array' ? object.arrayCapacity : object.hashCapacity, tagMask: mask, valueTag };
		if (!access.read) {
			if (valueTag === undefined || prior !== mask) proof.storeTag = true;
			if (slot.kind === 'array') {
				if (solved[length] < 0) proof.checkLength = true;
				else if (solved[length] - 1 === slot.index) proof.lengthAfter = slot.index + 1;
			}
		}
		fixedSlots.set(access.pc, proof);
	};
	let initialized = false;
	return { solve(changedValues: readonly number[] = []): TableAccessFacts {
		deltaResultTypes.clear(); dirtyFacts.length = dirtyEffects.length = dirtyNumeric.length = 0;
		for (const value of changedValues) for (let link = typeHeads[value]; link !== -1; link = typeLinks[link]) {
			const target = typeTargets[link];
			switch (typeKinds[link]) {
				case TypeUseKind.Fact: dirtyFacts.push(target); break;
				case TypeUseKind.Access: enqueueAccess(target); break;
				case TypeUseKind.Effect:
					if (!numericQueued[target]) { numericQueued[target] = 1; dirtyNumeric.push(target); }
					break;
			}
		}
		notifyAccesses(solveCells(dirtyFacts));
		if (!initialized) {
			for (const id of opaqueEffects) baseOpaque[id] = 1;
			for (const id of numericEffects) baseOpaque[id] = numericOpaque(id);
			for (const id of tableEffects) if (solved[nodes[id].inputs[1]] !== present) baseOpaque[id] = 1;
			for (let index = 0; index < accesses.length; ++index) enqueueAccess(index);
			initialized = true;
		}
		for (const id of dirtyNumeric) {
			numericQueued[id] = 0;
			const next = numericOpaque(id);
			if (next !== baseOpaque[id]) { baseOpaque[id] = next; dirtyEffects.push(id); }
		}
		notifyAccesses(solveEpochs(solved, baseOpaque, dirtyEffects));
		for (const index of dirtyAccesses) {
			accessQueued[index] = 0;
			const access = accesses[index], previous = resultTypes.get(access.pc);
			fixedSlots.delete(access.pc); freshStores.delete(access.pc); resultTypes.delete(access.pc);
			updateAccess(access);
			const next = resultTypes.get(access.pc);
			// The IR, constructor identities and ownership are immutable.
			// Narrowing operand masks only removes tags and opaque calls;
			// impossible stores stay bottom instead of becoming Any. Existing
			// private result proofs therefore remain present and only tighten.
			if (next !== undefined && previous !== next) deltaResultTypes.set(access.pc, next);
		}
		dirtyAccesses.length = 0;
		return result;
	} };
}
