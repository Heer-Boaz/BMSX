import { ValueTag } from '../../../../../machine/ts/spec/blua32/value_tag';
import type { WordFrame } from './word_frame';
import type { CallRootMap } from './word_roots';
import { ValueMoveKind } from '../../../../../machine/ts/spec/blua32/instruction_format';
import { OpCode } from '../../../../../machine/ts/spec/blua32/opcode';
import { ValueOperation, NumericOperation, CallOperation, ReturnSource, decodeValueCount } from '../ir_opcode';
import type { ProgramConstant } from '../program';
import type { Instruction, OptimizationContext } from './index';
import { buildRegisterSsa } from './ssa';
import { collectInstructionDefs } from './liveness';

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
	Any = Nil | Boolean | Number | String | Table | Closure | Thread | CodeFunction,
}

type TypeContext = Pick<OptimizationContext, 'constPool' | 'relocatedConstIndices' | 'closureWrittenRegisters' | 'getClosureUpvalues'> & { wordAddressConstants?: ReadonlySet<number>; incomingTypes?: Uint16Array; callResults?: ReadonlyMap<number, Uint16Array> };

export function constantType(value: ProgramConstant): SsaValueType {
	if (value === null) return SsaValueType.Nil;
	if (value === true || value === false) return SsaValueType.Boolean;
	if (typeof value === 'string') return SsaValueType.String;
	return value.kind === 'integer' ? SsaValueType.Integer : SsaValueType.Float;
}

export const enum WordValueWidth { NoWord = 0, Single = 1, Pair = 2 }

export function wordValueWidth(type: SsaValueType): WordValueWidth {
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

export function inferSsaValueTypes(instructions: readonly Instruction[], context: TypeContext) {
	const graph = instructions.length === 0 ? undefined : buildRegisterSsa(instructions, context, typeDefs);
	if (!graph) return { types: new Uint16Array(), instrUses: [], instrDefs: [], operand: unknownOperand, useType: unknownOperand, ssa: graph, blocks: [], entryValuesByBlock: [] };
	const { valueDef, valueReg, phiByBlock, instrUses, instrDefs, instrPrimaryDef, predecessors, blocks, entryValuesByBlock } = graph;
	const types = new Uint16Array(valueDef.length);
	// This SSA graph models logical BLua registers, not hardware code that
	// installs another basis or subroutines with arbitrary register effects.
	// Resumable services publish results only in their operand window,
	// whose definitions are already represented in the SSA graph.
	if (predecessors[0]?.length || instructions.some(row => row.unknownFunctionBinding || row.op === OpCode.JAL || row.op === OpCode.JREG
		|| row.op === OpCode.MOV && (row.c === ValueMoveKind.SetBase || row.c === ValueMoveKind.AddBase || row.c === ValueMoveKind.WriteIndexed))) {
		types.fill(SsaValueType.Any);
		return { types, instrUses, instrDefs, operand: unknownOperand, useType: unknownOperand, ssa: graph, blocks, entryValuesByBlock };
	}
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
		if (index < 0) return !context.closureWrittenRegisters.has(valueReg[id]) && entryValuesByBlock[0][valueReg[id]] === id
			? context.incomingTypes?.[valueReg[id]] || SsaValueType.Any : SsaValueType.Any;
		const row = instructions[index];
		if (row.softwarePairSelection !== undefined) return SsaValueType.Integer;
		switch (row.op) {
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
			case ValueOperation.FromPayload: return tagMask(row.c)!;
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

	// Each mask only gains bits. Revisit just the definitions whose inputs
	// changed, including loop-carried phi inputs.
	const heads = new Int32Array(valueDef.length).fill(-1);
	const targets: number[] = [], links: number[] = [];
	const add = (input: number, target: number) => {
		if (input < 0) return;
		const link = links.length;
		links.push(heads[input]);
		targets.push(target);
		heads[input] = link;
	};
	for (let id = 0; id < valueDef.length; ++id) {
		const { kind, index } = valueDef[id];
		if (kind === 'phi') {
			for (const input of phiByBlock[index].get(valueReg[id])!.args) add(input, id);
		} else if (index >= 0 && instrPrimaryDef[index] === id) {
			for (const operand of instrUses[index] ?? []) add(operand.valueId, id);
		}
	}

	const pending = new Uint8Array(valueDef.length);
	const queue: number[] = [];
	for (let id = valueDef.length; id-- > 0;) queue.push(id);
	pending.fill(1);
	while (queue.length) {
		const id = queue.pop()!;
		pending[id] = 0;
		const joined = types[id] | infer(id);
		if (types[id] === joined) continue;
		types[id] = joined;
		for (let link = heads[id]; link !== -1; link = links[link]) {
			const successor = targets[link];
			if (pending[successor]) continue;
			pending[successor] = 1;
			queue.push(successor);
		}
	}
	return { types, instrUses, instrDefs, operand, useType, ssa: graph, blocks, entryValuesByBlock };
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
	const results = new Uint16Array(count), ids = new Int32Array(count);
	for (let b = 0; b < analysis.blocks.length; ++b) {
		const incoming = analysis.entryValuesByBlock[b];
		if (!incoming) continue;
		const { start, end } = analysis.blocks[b], pc = end - 1, row = rows[pc];
		if (row.op !== CallOperation.Return) continue;
		const supplied = decodeValueCount(row.b, 0);
		for (let n = 0; n < supplied; ++n) ids[n] = incoming[row.a + n] ?? -1;
		for (let i = start; i < pc; ++i) for (const def of analysis.instrDefs[i]) {
			const n = def.reg - row.a;
			if (n >= 0 && n < supplied) ids[n] = def.valueId;
		}
		for (let n = supplied; n < count; ++n) results[n] |= SsaValueType.Nil;
		for (let n = 0; n < supplied; ++n)
			results[n] |= ids[n] < 0 ? SsaValueType.Any : analysis.useType(pc, ids[n]) || SsaValueType.Any;
	}
	return results;
}

export type SsaValueTypeObserver = (instructions: readonly Instruction[], types: ReturnType<typeof inferSsaValueTypes>, frame: WordFrame, callRoots: ReadonlyMap<number, CallRootMap>) => void;
