import { ValueTag } from '../../../../../machine/ts/spec/blua32/value_tag';
import type { WordFrame } from './word_frame';
import type { CallRootMap } from './word_roots';
import { ValueMoveKind } from '../../../../../machine/ts/spec/blua32/instruction_format';
import { OpCode } from '../../../../../machine/ts/spec/blua32/opcode';
import { ValueOperation, NumericOperation, CallOperation, TableOperation, ReturnSource, decodeValueCount } from '../ir_opcode';
import type { ProgramConstant } from '../program';
import type { Instruction, OptimizationContext } from './index';
import { buildRegisterSsa, visitSsaReachingValues } from './ssa';
import { collectInstructionDefs } from './liveness';
import { stronglyConnectedComponents, type StronglyConnectedNode } from '../../../collections/strongly_connected_components';
import { IndexWorklist } from '../../../collections/index_worklist';

export const enum SsaValueType {
	Unreached = 0,
	Nil = 1,
	Boolean = 2,
	Integer = 4,
	Float = 8,
	Number = Integer | Float,
	String = 16,
	Table = 32,
	Closure = 64,
	Thread = 128,
	CodeFunction = 256,
	Record = 512,
	Array = 1024,
	/** Concrete unboxed scalar; deliberately outside the public dynamic Value set. */
	Unsigned = 2048,
	Any = Nil | Boolean | Number | String | Table | Closure | Thread | CodeFunction | Record | Array,
}

type TypeContext = Pick<OptimizationContext, 'constPool' | 'relocatedConstIndices' | 'closureWrittenRegisters' | 'getClosureUpvalues'> & { wordAddressConstants?: ReadonlySet<number>; incomingTypes?: Uint16Array; callResults?: ReadonlyMap<number, Uint16Array> };

export function constantType(value: ProgramConstant): SsaValueType {
	if (value === null) return SsaValueType.Nil;
	if (value === true || value === false) return SsaValueType.Boolean;
	if (typeof value === 'string') return SsaValueType.String;
	return value.kind === 'integer' ? SsaValueType.Integer : SsaValueType.Float;
}

export const enum WordValueWidth { NoWord = 0, Single = 1, Pair = 2 }

export function nullableWordReference(type: SsaValueType): boolean {
	const reference = type & ~SsaValueType.Nil;
	return (type & SsaValueType.Nil) !== 0 && reference !== 0 && (reference & (reference - 1)) === 0
		&& (reference & (SsaValueType.String | SsaValueType.Table | SsaValueType.Closure | SsaValueType.Thread | SsaValueType.Record | SsaValueType.Array)) !== 0;
}

export function wordValueWidth(type: SsaValueType): WordValueWidth {
	if (nullableWordReference(type)) return WordValueWidth.Single;
	if (type === SsaValueType.Nil) return WordValueWidth.NoWord;
	// No proof at a reachable operand is not a proof of nil.
	return type !== SsaValueType.Unreached && (type & (type - 1)) === 0 ? WordValueWidth.Single : WordValueWidth.Pair;
}

type TagFact = { value: number; allowed: SsaValueType; parent?: TagFact };

export function tagMask(word: number): SsaValueType | undefined {
	switch (word) {
		case ValueTag.Nil: return SsaValueType.Nil;
		case ValueTag.False: case ValueTag.True: return SsaValueType.Boolean;
		case ValueTag.Integer: return SsaValueType.Integer;
		case ValueTag.Float: return SsaValueType.Float;
		case ValueTag.String: return SsaValueType.String;
		case ValueTag.Table: return SsaValueType.Table;
		case ValueTag.Closure: return SsaValueType.Closure;
		case ValueTag.Thread: return SsaValueType.Thread;
		case ValueTag.CodeFunction: return SsaValueType.CodeFunction;
		case ValueTag.Record: return SsaValueType.Record;
		case ValueTag.Array: return SsaValueType.Array;
	}
}

/** A single-predecessor successor is dominated by the guard edge itself.
 * Facts follow SSA values, never mutable register numbers; sibling paths
 * and joins outside that dominance subtree cannot observe them. */
function collectTagFacts(rows: readonly Instruction[], graph: ReturnType<typeof buildRegisterSsa>, context: TypeContext) {
	const { blocks, blockForIndex, predecessors, domChildren, valueDef, valueReg, instrUses } = graph;
	const incoming: (Omit<TagFact, 'parent'> | undefined)[] = new Array(blocks.length);
	for (let block = 0; block < blocks.length; ++block) {
		const at = blocks[block].end - 1;
		const guard = rows[at];
		// Word lowering preserves the equality of a projected tag. Keep
		// the same dominated fact after that comparison becomes raw IEQ.
		if (guard.op !== NumericOperation.Equal && guard.op !== OpCode.IEQ) continue;
		const constantField = guard.b < 0 && (guard.rkMask & 1) ? 'b'
			: guard.c < 0 && (guard.rkMask & 2) ? 'c' : undefined;
		if (constantField === undefined) continue;
		const constantIndex = -1 - guard[constantField];
		if (context.relocatedConstIndices.has(constantIndex)) continue;
		const constant = context.constPool[constantIndex];
		if (!constant || typeof constant !== 'object' || constant.kind !== 'integer') continue;
		const mask = tagMask(constant.word);
		if (mask === undefined) continue;
		const tag = instrUses[at]?.find(use => use.field === (constantField === 'b' ? 'c' : 'b'));
		if (tag === undefined) continue;
		const def = valueDef[tag.valueId];
		if (def.kind !== 'instr' || def.index < 0) continue;
		const row = rows[def.index];
		if (row.op !== OpCode.MOV || row.c !== ValueMoveKind.Tag) continue;
		const captured = instrUses[def.index]?.find(use => use.field === 'b');
		if (captured === undefined || context.closureWrittenRegisters.has(valueReg[captured.valueId])) continue;
		const equal = blockForIndex[at + (guard.a !== 0 ? 1 : 2)];
		const different = blockForIndex[at + (guard.a !== 0 ? 2 : 1)];
		if (predecessors[equal]?.length === 1) incoming[equal] = { value: captured.valueId, allowed: mask };
		if (mask !== SsaValueType.Boolean && predecessors[different]?.length === 1)
			incoming[different] = { value: captured.valueId, allowed: SsaValueType.Any & ~mask };
	}
	const facts: (TagFact | undefined)[] = new Array(blocks.length);
	const visit = [0];
	while (visit.length !== 0) {
		const block = visit.pop()!;
		const edge = incoming[block];
		if (edge !== undefined) facts[block] = { ...edge, parent: facts[block] };
		for (const child of domChildren[block]) {
			facts[child] = facts[block];
			visit.push(child);
		}
	}
	return facts;
}

const unknownOperand = (): SsaValueType => SsaValueType.Any;
const noChangedValues: readonly number[] = [];
const unchangedTableResults = (_results: ReadonlyMap<number, SsaValueType>): readonly number[] => noChangedValues;

// A plain supervisor transfer can replace the stopped context. Its unknown
// post-state is an SSA definition, not a reason to forget definitions that
// reached a call before it. These are type kills, not allocator writes.
export function replacesSupervisorContext(row: Instruction): boolean {
	return row.op === OpCode.SVC && !row.resumableSupervisorCall && !row.inlineSupervisorWindow;
}

function typeDefs(row: Instruction, maxRegister: number): number[] {
	return replacesSupervisorContext(row) ? Array.from({ length: maxRegister + 1 }, (_, reg) => reg)
		: collectInstructionDefs(row, maxRegister);
}

type TypeGraph = ReturnType<typeof buildRegisterSsa>;
type TypeTransfer = (id: number) => SsaValueType;

/** Only transfers that inspect operand types need reverse edges. Raw word
 * producers, projections, loads and calls publish their result type without
 * consulting those inputs; revisiting them cannot change that result. */
function readsOperandTypes(row: Instruction): boolean {
	if (row.softwarePairSelection !== undefined) return false;
	switch (row.op) {
		case OpCode.MOV: return row.c === ValueMoveKind.Copy;
		case NumericOperation.Negate:
		case NumericOperation.FloorDivide: case NumericOperation.Modulus:
			return true;
		case OpCode.ADD: case OpCode.SUB: case OpCode.MUL:
			return row.languageArithmetic === true;
		default: return false;
	}
}

function typeDependencies(instructions: readonly Instruction[], graph: TypeGraph) {
	const { valueDef, valueReg, phiByBlock, instrUses, instrPrimaryDef } = graph;
	const offsets = new Uint32Array(valueDef.length + 1);
	for (let id = 0; id < valueDef.length; ++id) {
		const { kind, index } = valueDef[id];
		if (kind === 'phi') {
			const inputs = phiByBlock[index].get(valueReg[id])!.args;
			for (let i = 0; i < inputs.length; ++i) {
				const input = inputs[i];
				if (input >= 0) ++offsets[input + 1];
			}
		} else if (index >= 0 && instrPrimaryDef[index] === id && readsOperandTypes(instructions[index])) {
			const inputs = instrUses[index];
			if (inputs === undefined) continue;
			for (let i = 0; i < inputs.length; ++i) {
				const input = inputs[i].valueId;
				if (input >= 0) ++offsets[input + 1];
			}
		}
	}
	for (let i = 1; i < offsets.length; ++i) offsets[i] += offsets[i - 1];
	const targets = new Int32Array(offsets[valueDef.length]);
	// Fill backward within each input's range, preserving the reverse-user
	// order without linked indices or dynamically growing edge arrays.
	for (let id = 0; id < valueDef.length; ++id) {
		const { kind, index } = valueDef[id];
		if (kind === 'phi') {
			const inputs = phiByBlock[index].get(valueReg[id])!.args;
			for (let i = 0; i < inputs.length; ++i) {
				const input = inputs[i];
				if (input >= 0) targets[--offsets[input + 1]] = id;
			}
		} else if (index >= 0 && instrPrimaryDef[index] === id && readsOperandTypes(instructions[index])) {
			const inputs = instrUses[index];
			if (inputs === undefined) continue;
			for (let i = 0; i < inputs.length; ++i) {
				const input = inputs[i].valueId;
				if (input >= 0) targets[--offsets[input + 1]] = id;
			}
		}
	}
	for (let id = 0; id < valueDef.length; ++id) offsets[id] = offsets[id + 1];
	offsets[valueDef.length] = targets.length;
	return { offsets, targets };
}

/** Ordinary type queries keep the solved graph, not its work buffers. This
 * scope must not be captured by the returned operand/refinement queries. */
function solveInitialValueTypes(instructions: readonly Instruction[], graph: TypeGraph, types: Uint16Array, infer: TypeTransfer): void {
	const { offsets, targets } = typeDependencies(instructions, graph);
	const pending = new Uint8Array(types.length);
	const queue: number[] = [];
	for (let id = types.length; id-- > 0;) queue.push(id);
	pending.fill(1);
	while (queue.length) {
		const id = queue.pop()!;
		pending[id] = 0;
		const joined = types[id] | infer(id);
		if (types[id] === joined) continue;
		types[id] = joined;
		for (let edge = offsets[id]; edge < offsets[id + 1]; ++edge) {
			const successor = targets[edge];
			if (pending[successor]) continue;
			pending[successor] = 1;
			queue.push(successor);
		}
	}
}

/** Only a changing table proof needs a persistent type-solving workspace.
 * Reverse edges are rebuilt once here; the register SSA remains shared. */
function createTypeRefinement(instructions: readonly Instruction[], graph: TypeGraph, types: Uint16Array, infer: TypeTransfer) {
	const { offsets, targets } = typeDependencies(instructions, graph);
	type TypeNode = StronglyConnectedNode<TypeNode> & { id: number; dependencies: TypeNode[] };
	const nodes: TypeNode[] = Array.from({ length: types.length }, (_, id) =>
		({ id, dependencies: [], index: -1, lowlink: 0, component: -1, active: false }));
	for (let input = 0; input < types.length; ++input)
		for (let edge = offsets[input]; edge < offsets[input + 1]; ++edge) nodes[targets[edge]].dependencies.push(nodes[input]);
	const components = stronglyConnectedComponents(nodes);
	const members = components.map(component => component.map(node => node.id));
	const component = Int32Array.from(nodes, node => node.component);
	const cyclic = Uint8Array.from(components, members => +(members.length > 1 || members[0].dependencies.includes(members[0])));
	const dirty = new IndexWorklist(members.length);
	const pending = new Uint8Array(types.length), queue: number[] = [];
	const changed: number[] = [], previousTypes: number[] = [];
	const publish = (id: number, owner: number): void => {
		changed.push(id);
		for (let edge = offsets[id]; edge < offsets[id + 1]; ++edge) {
			const target = component[targets[edge]];
			if (target !== owner) dirty.add(target);
		}
	};
	return {
		add(id: number): void { dirty.add(component[id]); },
		solve(): readonly number[] {
			changed.length = 0;
			// Component ordinals are dependency-first. Unchanged transfers
			// stop propagation; only dirty cycles restart from bottom.
			while (dirty.length !== 0) {
				const owner = dirty.take(), values = members[owner];
				if (!cyclic[owner]) {
					const id = values[0], next = infer(id);
					if (next === types[id]) continue;
					types[id] = next;
					publish(id, owner);
					continue;
				}
				previousTypes.length = 0;
				for (const id of values) {
					previousTypes.push(types[id]); types[id] = SsaValueType.Unreached;
					pending[id] = 1; queue.push(id);
				}
				while (queue.length !== 0) {
					const id = queue.pop()!; pending[id] = 0;
					const next = types[id] | infer(id);
					if (next === types[id]) continue;
					types[id] = next;
					for (let edge = offsets[id]; edge < offsets[id + 1]; ++edge) {
						const target = targets[edge];
						if (component[target] !== owner || pending[target]) continue;
						pending[target] = 1; queue.push(target);
					}
				}
				for (let i = 0; i < values.length; ++i)
					if (types[values[i]] !== previousTypes[i]) publish(values[i], owner);
			}
			return changed;
		},
	};
}

export function inferSsaValueTypes(instructions: readonly Instruction[], context: TypeContext) {
	const graph = instructions.length === 0 ? undefined : buildRegisterSsa(instructions, context, typeDefs);
	if (!graph) return { types: new Uint16Array(), instrUses: [], instrDefs: [], operand: unknownOperand, useType: unknownOperand,
		constant: unknownOperand, refineTableResults: unchangedTableResults, ssa: graph, blocks: [] };
	const { valueDef, valueReg, phiByBlock, instrUses, instrDefs, instrPrimaryDef, predecessors, blocks, initialValues } = graph;
	const types = new Uint16Array(valueDef.length);
	// This SSA graph models logical BLua registers, not hardware code that
	// installs another basis or subroutines with arbitrary register effects.
	// Resumable services publish results only in their operand window,
	// whose definitions are already represented in the SSA graph.
	if (predecessors[0]?.length || instructions.some(row => row.unknownFunctionBinding || row.op === OpCode.JAL || row.op === OpCode.JREG
		|| row.op === OpCode.MOV && (row.c === ValueMoveKind.SetBase || row.c === ValueMoveKind.AddBase || row.c === ValueMoveKind.WriteIndexed))) {
		types.fill(SsaValueType.Any);
		return { types, instrUses, instrDefs, operand: unknownOperand, useType: unknownOperand,
			constant: unknownOperand, refineTableResults: unchangedTableResults, ssa: graph, blocks };
	}
	let tableResults: Map<number, SsaValueType> | undefined;
	const facts = collectTagFacts(instructions, graph, context);
	const pool = (index: number) => context.relocatedConstIndices.has(index)
		? context.wordAddressConstants?.has(index) ? SsaValueType.Integer : SsaValueType.Any
		: constantType(context.constPool[index]);
	const typeInBlock = (block: number, valueId: number): SsaValueType => {
		const original = types[valueId];
		let known = original;
		for (let fact = facts[block]; fact !== undefined; fact = fact.parent)
			if (fact.value === valueId) known &= fact.allowed;
		// These masks also prove the wire representation of copies, phis,
		// arguments and results. A tag guard on a pair does not prove the
		// zero payload required by a compact Boolean or an elided nil.
		if ((known === SsaValueType.Boolean || known === SsaValueType.Nil)
			&& wordValueWidth(original) === WordValueWidth.Pair) return original;
		return known;
	};
	const useType = (index: number, valueId: number) => typeInBlock(graph.blockForIndex[index], valueId);
	const operand = (index: number, field: 'b' | 'c'): SsaValueType => {
		const row = instructions[index];
		const selector = row[field];
		if (selector < 0 && (row.rkMask & (field === 'b' ? 1 : 2))) return pool(-1 - selector);
		const use = instrUses[index]?.find(use => use.field === field);
		return use === undefined ? SsaValueType.Any : useType(index, use.valueId);
	};
	const infer = (id: number): SsaValueType => {
		const { kind, index } = valueDef[id];
		if (kind === 'phi') {
			let joined = SsaValueType.Unreached;
			const inputs = phiByBlock[index].get(valueReg[id])!.args;
			const incoming = predecessors[index];
			for (let i = 0; i < inputs.length; ++i) {
				const input = inputs[i];
				if (input >= 0) joined |= typeInBlock(incoming[i], input);
			}
			return joined;
		}
		// A writable cell has no stable SSA type, including at a bulk
		// RETURN that reads the entry definition without an operand node.
		if (index < 0) return !context.closureWrittenRegisters.has(valueReg[id]) && initialValues[valueReg[id]] === id
			? context.incomingTypes?.[valueReg[id]] || SsaValueType.Any : SsaValueType.Any;
		const row = instructions[index];
		if (row.softwarePairSelection !== undefined) return SsaValueType.Integer;
		if (row.valueResultType !== undefined) return row.valueResultType;
		switch (row.op) {
			case TableOperation.Get: case TableOperation.GetInteger: case TableOperation.GetField:
				return tableResults?.get(index) ?? SsaValueType.Any;
			case ValueOperation.FromWords:
				return row.valueResultType ?? SsaValueType.Any;
			case OpCode.KNIL: case OpCode.LOADNIL: return SsaValueType.Nil;
			case OpCode.KTRUE: case OpCode.KFALSE: return SsaValueType.Boolean;
			case OpCode.FADD: case OpCode.FSUB: case OpCode.FMUL: case OpCode.FDIV:
			case OpCode.FNEG: case OpCode.ITOF: case OpCode.FTOI:
			case OpCode.MOD: case OpCode.FLOORDIV:
				// Logical raw producers expose their result bits as an Integer.
				// Language Float results use a separate FloatFromBits move;
				// physical pair homes synthesize the same Integer tag here.
				return SsaValueType.Integer;
			case OpCode.K0: case OpCode.K1: case OpCode.KSMI: case OpCode.MFC0:
			case CallOperation.ArgumentCount: case CallOperation.ReadLink:
			case NumericOperation.BitwiseAnd: case NumericOperation.BitwiseOr: case NumericOperation.BitwiseXor: case NumericOperation.ShiftLeft: case NumericOperation.ShiftRight:
			case NumericOperation.BitwiseNot: case OpCode.BAND: case OpCode.BOR: case OpCode.BXOR: case OpCode.BNOT: case OpCode.SHL: case OpCode.SHR:
				return SsaValueType.Integer;
			case OpCode.LOADK: return row.symbolicReloc === undefined ? pool(row.b) : SsaValueType.Any;
			case ValueOperation.FromPayload: return row.valueResultType ?? tagMask(row.c)!;
			case OpCode.MOV:
				switch (row.c) {
					case ValueMoveKind.Copy: return operand(index, 'b');
					case ValueMoveKind.Tag: case ValueMoveKind.Payload: case ValueMoveKind.ReadBase: return SsaValueType.Integer;
					case ValueMoveKind.FloatFromBits: return SsaValueType.Float;
					default: return SsaValueType.Any;
				}
			case OpCode.LOAD_MEM: case OpCode.LOAD_MEM_D:
				return SsaValueType.Integer;
			case NumericOperation.Divide: return SsaValueType.Float;
			case NumericOperation.Negate:
				return operand(index, 'b') & SsaValueType.Number;
			case OpCode.ADD: case OpCode.SUB: case OpCode.MUL:
			case NumericOperation.FloorDivide: case NumericOperation.Modulus: {
				if (row.op !== NumericOperation.FloorDivide && row.op !== NumericOperation.Modulus && !row.languageArithmetic)
					return SsaValueType.Integer;
				const left = operand(index, 'b') & SsaValueType.Number;
				const right = operand(index, 'c') & SsaValueType.Number;
				// Only successful operand combinations contribute a result.
				// Both masks must participate, including at a loop-carried phi.
				if (left === SsaValueType.Unreached || right === SsaValueType.Unreached) return SsaValueType.Unreached;
				return (left & right & SsaValueType.Integer) | ((left | right) & SsaValueType.Float);
			}
			case OpCode.SVC:
				// The supervisor returns raw register words. Context replacement,
				// unlike a returning operand window, has no such postcondition.
				return replacesSupervisorContext(row) ? SsaValueType.Any : SsaValueType.Integer;
			case CallOperation.Call:
				// Firmware publishes raw words. A two-word arithmetic result is
				// payload bits and a tag word, not two independently boxed values.
				const ordinal = valueReg[id] - row.a;
				if (ordinal >= 0 && ordinal < decodeValueCount(row.c, 0)) {
					const signature = row.directResultTypes ?? row.callResultTypes ?? context.callResults?.get(index);
					if (signature !== undefined) return ordinal < signature.length ? signature[ordinal] : SsaValueType.Nil;
				}
				if (row.softwareResultTag !== undefined && valueReg[id] === row.a) return tagMask(row.softwareResultTag)!;
				if (row.softwareCall && row.boundFunctionProto === undefined && !row.unknownFunctionBinding
					&& valueReg[id] - row.a < decodeValueCount(row.c, 0)) return SsaValueType.Integer;
				if (valueReg[id] !== row.a) return SsaValueType.Any;
				if (row.boundFunctionProto !== undefined) {
					// Captured functions necessarily allocate a closure. A
					// capture-free function can instead use a ROM descriptor;
					// its final flags are not decided at this SSA stage.
					return context.getClosureUpvalues(row.boundFunctionProto).length !== 0
						? SsaValueType.Closure : SsaValueType.Closure | SsaValueType.CodeFunction;
				}
				return SsaValueType.Any;
			default: return SsaValueType.Any;
		}
	};

	// Each initial mask only gains bits. Revisit just the definitions whose
	// inputs changed, then release that one-shot solver's reverse edges.
	solveInitialValueTypes(instructions, graph, types, infer);
	// Table shape and value inference refine each other on this immutable IR.
	// Other type consumers retain no refinement workspace or work queues.
	let refinement: ReturnType<typeof createTypeRefinement> | undefined;
	/** Return final changed SSA value IDs, borrowed until the next refinement.
	 * Starting with unknown table results prevents store/read self-proofs. */
	const refineTableResults = (results: ReadonlyMap<number, SsaValueType>): readonly number[] => {
		for (const [pc, result] of results) {
			const previous = tableResults?.get(pc) ?? SsaValueType.Any;
			const refined = previous & result;
			if (refined === previous) continue;
			(tableResults ??= new Map()).set(pc, refined);
			const id = instrPrimaryDef[pc];
			if (id === null || id === undefined || types[id] === infer(id)) continue;
			refinement ??= createTypeRefinement(instructions, graph, types, infer);
			refinement.add(id);
		}
		return refinement?.solve() ?? noChangedValues;
	};
	return { types, instrUses, instrDefs, operand, useType, constant: pool, refineTableResults, ssa: graph, blocks };
}

/** A frame-observing supervisor transfer can deliver its own tuple
 * directly to the caller, without traversing any authored RET. */
export function boundedReturnCount(rows: readonly Instruction[], bound: 'fixed' | 'maximum'): number | undefined {
	let count: number | undefined;
	for (const row of rows) {
		if (row.op === OpCode.SVC && !row.inlineSupervisorWindow) return undefined;
		if (row.op !== CallOperation.Return) continue;
		if (row.c !== ReturnSource.Registers || row.b === 0) return undefined;
		const n = decodeValueCount(row.b, 0);
		if (bound === 'fixed' && count !== undefined && count !== n) return undefined;
		if (count === undefined || n > count) count = n;
	}
	return count;
}

/** Join reaching values by result ordinal. A short RET supplies nil to
 * the remaining requested lanes; it does not read their backing words. */
export function returnTypes(rows: readonly Instruction[], analysis: ReturnType<typeof inferSsaValueTypes>, count: number): Uint16Array {
	const results = new Uint16Array(count);
	visitSsaReachingValues(analysis.ssa, (pc, current) => {
		const row = rows[pc];
		if (row.op !== CallOperation.Return) return;
		const supplied = decodeValueCount(row.b, 0);
		for (let n = supplied; n < count; ++n) results[n] |= SsaValueType.Nil;
		for (let n = 0; n < supplied; ++n) {
			const id = current[row.a + n];
			results[n] |= id === undefined || id < 0 ? SsaValueType.Any : analysis.useType(pc, id) || SsaValueType.Any;
		}
	});
	return results;
}

export type SsaValueTypeObserver = {
	values(instructions: readonly Instruction[], types: ReturnType<typeof inferSsaValueTypes>, frame: WordFrame): void;
	roots(callRoots: ReadonlyMap<number, CallRootMap>): void;
};
