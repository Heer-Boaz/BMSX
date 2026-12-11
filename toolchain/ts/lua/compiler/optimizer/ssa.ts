// start repeated-sequence-acceptable -- SSA optimizer keeps instruction rewrites inline for compile-time throughput and readable opcode cases.
// start normalized-body-acceptable -- SSA value rewrites intentionally mirror non-SSA rewrites without sharing mutable pass internals.
import { OpCode, ValueMoveKind } from '../../../../../machine/ts/spec/blua32/opcode';
import type { SourceRange } from '../../source_range';
import { buildBasicBlocks, buildBlockGraph, getJumpTarget, isJump, isSkipInstruction, type Block } from '../control_flow';
import type { Instruction, InstructionSet, OptimizationContext } from './index';
import { computeMaxRegister } from './instructions';
import { collectInstructionDefs, collectInstructionUses, computeBlockLiveOut } from './liveness';
import { eliminateDeadStores } from './dead_stores';
import {
	ConstValueKind,
	constValueForOptimization,
	evaluateBinary,
	evaluateComparison,
	evaluateUnary,
	getImmediateConstValue,
	replaceWithConst,
	replaceWithJump,
	replaceWithMov,
	type ConstValue,
	constPoolValueForOptimization,
	loadKConstValueForOptimization,
} from './values';

type Phi = {
	reg: number;
	args: number[];
	dest: number;
};

type UseSlot = {
	field: 'a' | 'b' | 'c';
	reg: number;
	rkMaskBit: number | null;
	allowRk: boolean;
	valueId: number;
};

type ValueDef = {
	kind: 'instr' | 'phi';
	index: number;
};

type DefSlot = {
	reg: number;
	valueId: number;
};

const EMPTY_USE_SLOTS: UseSlot[] = [];

const RK_B = 1;
const RK_C = 2;

const SCCP_UNDEF = 0;
const SCCP_CONST = 1;
const SCCP_OVERDEFINED = 2;

const supportsRkB = (op: OpCode): boolean => {
	switch (op) {
		case OpCode.ADD:
		case OpCode.SUB:
		case OpCode.MUL:
		case OpCode.DIV:
		case OpCode.MOD:
		case OpCode.FLOORDIV:
		case OpCode.POW:
		case OpCode.BAND:
		case OpCode.BOR:
		case OpCode.BXOR:
		case OpCode.SHL:
		case OpCode.SHR:
		case OpCode.CONCAT:
		case OpCode.EQ:
		case OpCode.LT:
		case OpCode.LE:
		case OpCode.SETT:
		case OpCode.STORE_MEM_WORDS:
			return true;
		default:
			return false;
	}
};

const supportsRkC = (op: OpCode): boolean => {
	switch (op) {
		case OpCode.ADD:
		case OpCode.SUB:
		case OpCode.MUL:
		case OpCode.DIV:
		case OpCode.MOD:
		case OpCode.FLOORDIV:
		case OpCode.POW:
		case OpCode.BAND:
		case OpCode.BOR:
		case OpCode.BXOR:
		case OpCode.SHL:
		case OpCode.SHR:
		case OpCode.CONCAT:
		case OpCode.EQ:
		case OpCode.LT:
		case OpCode.LE:
		case OpCode.GETT:
		case OpCode.SETT:
		case OpCode.SETI:
		case OpCode.SETFIELD:
			return true;
		default:
			return false;
	}
};

// Value numbers and copies only resolve constants and branches; no rewrite
// turns a copy into a MOV, so arithmetic needs no value number (constant
// operands fold instead, isConstantFoldable). NOT never has an event.
const isValueNumberable = (op: OpCode): boolean => op === OpCode.NOT;

// What this pass proves about a value: an arithmetic or concatenation
// operation whose operands are proven Numbers (or Strings for `..`) has no
// event (lvm.c luaT_trybinTM), so it is pure and may move. Optimistic: Unproven
// is the starting point for every instruction or phi result and only falls.
const VALUE_UNPROVEN = 0;
const VALUE_NUMBER = 1;
const VALUE_STRING = 2;
const VALUE_ANY = 3;

const isConstantFoldable = (op: OpCode): boolean => {
	switch (op) {
		case OpCode.ADD:
		case OpCode.SUB:
		case OpCode.MUL:
		case OpCode.DIV:
		case OpCode.MOD:
		case OpCode.FLOORDIV:
		case OpCode.POW:
		case OpCode.BAND:
		case OpCode.BOR:
		case OpCode.BXOR:
		case OpCode.SHL:
		case OpCode.SHR:
		case OpCode.UNM:
		case OpCode.BNOT:
		case OpCode.NOT:
		case OpCode.LEN:
			return true;
		default:
			return false;
	}
};

const intersectImmediateDominator = (idom: number[], rpoIndex: number[], a: number, b: number): number => {
	let finger1 = a;
	let finger2 = b;
	while (finger1 !== finger2) {
		while (rpoIndex[finger1] > rpoIndex[finger2]) {
			finger1 = idom[finger1];
		}
		while (rpoIndex[finger2] > rpoIndex[finger1]) {
			finger2 = idom[finger2];
		}
	}
	return finger1;
};

const replaceWithNop = (instruction: Instruction): void => {
	replaceWithMov(instruction, 0, 0);
};

const simplifyBranches = (
	instructions: Instruction[],
	instrUses: UseSlot[][],
	valueConst: Array<ConstValue | null>,
	valueCopy: Array<number | null>,
	context: OptimizationContext,
): void => {
	const count = instructions.length;
	const getSlot = (uses: UseSlot[] | undefined, field: 'a' | 'b' | 'c'): UseSlot | null => {
		if (!uses) {
			return null;
		}
		for (let i = 0; i < uses.length; i += 1) {
			if (uses[i].field === field) {
				return uses[i];
			}
		}
		return null;
	};
	const getRegisterConst = (slot: UseSlot | null): ConstValue | null => {
		if (!slot) {
			throw new Error('[ProgramOptimizer] Missing SSA register operand.');
		}
		return resolveConst(slot.valueId, valueConst, valueCopy);
	};
	for (let i = 0; i < count; i += 1) {
		const instruction = instructions[i];
		const uses = instrUses[i];
		switch (instruction.op) {
			case OpCode.JMPIF:
			case OpCode.JMPIFNOT: {
				const slot = getSlot(uses, 'a');
				const value = getRegisterConst(slot);
				if (!value) {
					break;
				}
				const truthy = value.kind !== ConstValueKind.Nil
					&& !(value.kind === ConstValueKind.Boolean && !value.value);
				const shouldJump = instruction.op === OpCode.JMPIF ? truthy : !truthy;
				if (shouldJump) {
					replaceWithJump(instruction, getJumpTarget(instruction));
				} else {
					replaceWithNop(instruction);
				}
				instrUses[i] = [];
				break;
			}
			case OpCode.EQ:
			case OpCode.LT:
			case OpCode.LE: {
				const slotB = getSlot(uses, 'b');
				const slotC = getSlot(uses, 'c');
				const left = getOperandConst(instruction, 'b', slotB, context, valueConst, valueCopy);
				const right = getOperandConst(instruction, 'c', slotC, context, valueConst, valueCopy);
				if (!left || !right) {
					break;
				}
				const result = evaluateComparison(instruction.op, left, right);
				if (result === null) {
					break;
				}
				const expected = instruction.a !== 0;
				const shouldSkip = result !== expected;
				if (shouldSkip) {
					replaceWithJump(instruction, Math.min(i + 2, count));
				} else {
					replaceWithNop(instruction);
				}
				instrUses[i] = [];
				break;
			}
			default:
				break;
		}
	}
};

const getOperandConst = (
	instruction: Instruction,
	field: 'b' | 'c',
	slot: UseSlot | null,
	context: OptimizationContext,
	valueConst: Array<ConstValue | null>,
	valueCopy: Array<number | null>,
): ConstValue | null => {
	const rkMaskBit = field === 'b' ? RK_B : RK_C;
	const operand = field === 'b' ? instruction.b : instruction.c;
	if ((instruction.rkMask & rkMaskBit) !== 0 && operand < 0) {
		const constIndex = -1 - operand;
		return constPoolValueForOptimization(context, constIndex);
	}
	if (!slot) {
		if (operand >= 0) {
			throw new Error('[ProgramOptimizer] Missing SSA operand.');
		}
		return null;
	}
	return resolveConst(slot.valueId, valueConst, valueCopy);
};

const resolveConst = (
	valueId: number,
	valueConst: Array<ConstValue | null>,
	valueCopy: Array<number | null>,
): ConstValue | null => {
	let current = valueId;
	const visited = new Set<number>();
	while (true) {
		if (visited.has(current)) {
			return null;
		}
		visited.add(current);
		const constant = valueConst[current];
		if (constant) {
			return constant;
		}
		const copy = valueCopy[current];
		if (copy === null) {
			return null;
		}
		current = copy;
	}
};

const resolveCopyRoot = (valueId: number, valueCopy: Array<number | null>): number => {
	let current = valueId;
	const visited = new Set<number>();
	while (true) {
		const next = valueCopy[current];
		if (next === null) {
			return current;
		}
		if (visited.has(next)) {
			return current;
		}
		visited.add(next);
		current = next;
	}
};

const updateSccpValue = (
	valueId: number,
	kind: number,
	constVal: ConstValue | null,
	valueKind: Uint8Array,
	valueConst: Array<ConstValue | null>,
): boolean => {
	const prevKind = valueKind[valueId];
	const prevConst = valueConst[valueId];
	if (prevKind === kind) {
		if (kind !== SCCP_CONST) {
			return false;
		}
		if (prevConst && constVal && prevConst.constIndex === constVal.constIndex) {
			return false;
		}
	}
	valueKind[valueId] = kind;
	valueConst[valueId] = kind === SCCP_CONST ? constVal : null;
	return true;
};

const requireSccpConstValue = (valueConst: Array<ConstValue | null>, slot: UseSlot): ConstValue => {
	const constVal = valueConst[slot.valueId];
	if (!constVal) {
		throw new Error('[ProgramOptimizer] Missing SCCP constant.');
	}
	return constVal;
};

const getSccpOperand = (
	instruction: Instruction,
	field: 'b' | 'c',
	slot: UseSlot | null,
	context: OptimizationContext,
	valueKind: Uint8Array,
	valueConst: Array<ConstValue | null>,
): { kind: number; constVal: ConstValue | null } => {
	const rkMaskBit = field === 'b' ? RK_B : RK_C;
	const operand = field === 'b' ? instruction.b : instruction.c;
	if ((instruction.rkMask & rkMaskBit) !== 0 && operand < 0) {
		const constIndex = -1 - operand;
		const value = constPoolValueForOptimization(context, constIndex);
		return value ? { kind: SCCP_CONST, constVal: value } : { kind: SCCP_OVERDEFINED, constVal: null };
	}
	if (!slot) {
		if (operand >= 0) {
			throw new Error('[ProgramOptimizer] Missing SSA operand.');
		}
		return { kind: SCCP_UNDEF, constVal: null };
	}
	const kind = valueKind[slot.valueId];
	if (kind === SCCP_CONST) {
		return { kind, constVal: requireSccpConstValue(valueConst, slot) };
	}
	return { kind, constVal: null };
};

const evaluateSccpDef = (
	instruction: Instruction,
	uses: UseSlot[] | undefined,
	context: OptimizationContext,
	valueKind: Uint8Array,
	valueConst: Array<ConstValue | null>,
): { kind: number; constVal: ConstValue | null } => {
	const immediate = getImmediateConstValue(instruction, context);
	if (immediate) {
		return { kind: SCCP_CONST, constVal: immediate };
	}
	switch (instruction.op) {
		case OpCode.LOADK: {
			const value = loadKConstValueForOptimization(instruction, context);
			return value ? { kind: SCCP_CONST, constVal: value } : { kind: SCCP_OVERDEFINED, constVal: null };
		}
		case OpCode.LOADNIL:
			return {
				kind: SCCP_CONST,
				constVal: constValueForOptimization(null, context.constIndex(null)),
			};
		case OpCode.MOV: {
			if (instruction.c !== ValueMoveKind.Copy) return { kind: SCCP_OVERDEFINED, constVal: null };
			if (!uses || uses.length === 0) {
				throw new Error('[ProgramOptimizer] Missing MOV operand.');
			}
			const source = uses[0].valueId;
			const kind = valueKind[source];
			if (kind === SCCP_CONST) {
				const constVal = valueConst[source];
				if (!constVal) {
					throw new Error('[ProgramOptimizer] Missing SCCP constant.');
				}
				return { kind, constVal };
			}
			return { kind, constVal: null };
		}
		case OpCode.UNM:
		case OpCode.BNOT:
		case OpCode.NOT:
		case OpCode.LEN: {
			if (!uses || uses.length === 0) {
				throw new Error('[ProgramOptimizer] Missing unary operand.');
			}
			const operand = getSccpOperand(instruction, 'b', uses[0], context, valueKind, valueConst);
			if (operand.kind === SCCP_CONST && operand.constVal) {
				const result = evaluateUnary(instruction.op, operand.constVal);
				if (result !== undefined) {
					return {
						kind: SCCP_CONST,
						constVal: constValueForOptimization(result, context.constIndex(result)),
					};
				}
				return { kind: SCCP_OVERDEFINED, constVal: null };
			}
			return { kind: operand.kind, constVal: null };
		}
		case OpCode.ADD:
		case OpCode.SUB:
		case OpCode.MUL:
		case OpCode.DIV:
		case OpCode.MOD:
		case OpCode.FLOORDIV:
		case OpCode.POW:
		case OpCode.BAND:
		case OpCode.BOR:
		case OpCode.BXOR:
		case OpCode.SHL:
		case OpCode.SHR: {
			const slots = uses ?? EMPTY_USE_SLOTS;
			let slotB: UseSlot | null = null;
			let slotC: UseSlot | null = null;
			for (let i = 0; i < slots.length; i += 1) {
				if (slots[i].field === 'b') {
					slotB = slots[i];
				} else if (slots[i].field === 'c') {
					slotC = slots[i];
				}
			}
			const left = getSccpOperand(instruction, 'b', slotB, context, valueKind, valueConst);
			const right = getSccpOperand(instruction, 'c', slotC, context, valueKind, valueConst);
			if (left.kind === SCCP_OVERDEFINED || right.kind === SCCP_OVERDEFINED) {
				return { kind: SCCP_OVERDEFINED, constVal: null };
			}
			if (left.kind === SCCP_UNDEF || right.kind === SCCP_UNDEF) {
				return { kind: SCCP_UNDEF, constVal: null };
			}
			if (!left.constVal || !right.constVal) {
				throw new Error('[ProgramOptimizer] Missing SCCP constants.');
			}
			const result = evaluateBinary(instruction.op, left.constVal, right.constVal);
			if (result !== undefined) {
				return {
					kind: SCCP_CONST,
					constVal: constValueForOptimization(result, context.constIndex(result)),
				};
			}
			return { kind: SCCP_OVERDEFINED, constVal: null };
		}
		default:
			return { kind: SCCP_OVERDEFINED, constVal: null };
	}
};

function blockForInstructionIndex(index: number, blockForIndex: readonly number[], instructionCount: number): number | null {
	return index < instructionCount ? blockForIndex[index] : null;
}

function blockForJumpTarget(target: number | null, blockForIndex: readonly number[], instructionCount: number): number | null {
	return target !== null && target < instructionCount ? blockForIndex[target] : null;
}

const runSccp = (
	instructions: Instruction[],
	blocks: Block[],
	blockForIndex: number[],
	predecessors: number[][],
	rpo: number[],
	instrUses: UseSlot[][],
	instrPrimaryDef: Array<number | null>,
	phiByBlock: Array<Map<number, Phi>>,
	valueDef: ValueDef[],
	valueCount: number,
	context: OptimizationContext,
): { reachable: Uint8Array; valueKind: Uint8Array; valueConst: Array<ConstValue | null> } => {
	const valueKind = new Uint8Array(valueCount);
	const valueConst: Array<ConstValue | null> = new Array(valueCount).fill(null);
	const reachable = new Uint8Array(blocks.length);
	const instructionCount = instructions.length;
	reachable[0] = 1;

	for (let valueId = 0; valueId < valueDef.length; valueId += 1) {
		const def = valueDef[valueId];
		// The iterator's multi-slot results and cursor are opaque, including
		// the old values on its nonwriting edge. Never leave them at bottom.
		if (def.kind === 'instr' && (def.index < 0 || instructions[def.index].op === OpCode.ITERN
			|| instructions[def.index].op === OpCode.ISNEXT || instructions[def.index].op === OpCode.FORPREP || instructions[def.index].op === OpCode.FORLOOP)) {
			valueKind[valueId] = SCCP_OVERDEFINED;
		}
	}

	let changed = true;
	while (changed) {
		changed = false;
		for (let rpoIndex = 0; rpoIndex < rpo.length; rpoIndex += 1) {
			const blockIndex = rpo[rpoIndex];
			if (reachable[blockIndex] === 0) {
				continue;
			}
			const preds = predecessors[blockIndex];
			phiByBlock[blockIndex].forEach(phi => {
				let sawConst = false;
				let sawUndef = false;
				let sawOver = false;
				let constVal: ConstValue | null = null;
				for (let p = 0; p < preds.length; p += 1) {
					const pred = preds[p];
					if (reachable[pred] === 0) {
						continue;
					}
					const arg = phi.args[p];
					if (arg < 0) {
						sawUndef = true;
						continue;
					}
					const kind = valueKind[arg];
					if (kind === SCCP_OVERDEFINED) {
						sawOver = true;
						break;
					}
					if (kind === SCCP_UNDEF) {
						sawUndef = true;
						continue;
					}
					const argConst = valueConst[arg];
					if (!argConst) {
						throw new Error('[ProgramOptimizer] Missing SCCP constant.');
					}
					if (!sawConst) {
						sawConst = true;
						constVal = argConst;
					} else if (constVal && constVal.constIndex !== argConst.constIndex) {
						sawOver = true;
						break;
					}
				}
				let nextKind = SCCP_UNDEF;
				let nextConst: ConstValue | null = null;
				if (sawOver) {
					nextKind = SCCP_OVERDEFINED;
				} else if (sawConst && !sawUndef) {
					nextKind = SCCP_CONST;
					nextConst = constVal;
				} else if (sawConst && sawUndef) {
					nextKind = SCCP_UNDEF;
				} else {
					nextKind = SCCP_UNDEF;
				}
				if (phi.dest < 0) {
					throw new Error('[ProgramOptimizer] Missing SSA phi destination.');
				}
				if (updateSccpValue(phi.dest, nextKind, nextConst, valueKind, valueConst)) {
					changed = true;
				}
			});

			const block = blocks[blockIndex];
			for (let i = block.start; i < block.end; i += 1) {
				const defValue = instrPrimaryDef[i];
				if (defValue === null) {
					continue;
				}
				const { kind, constVal } = evaluateSccpDef(instructions[i], instrUses[i], context, valueKind, valueConst);
				if (updateSccpValue(defValue, kind, constVal, valueKind, valueConst)) {
					changed = true;
				}
			}

			const lastIndex = block.end - 1;
			if (lastIndex < 0 || lastIndex >= instructionCount) {
				continue;
			}
			const last = instructions[lastIndex];
			const nextIndex = lastIndex + 1;
			const nextNextIndex = lastIndex + 2;
			const nextBlock = blockForInstructionIndex(nextIndex, blockForIndex, instructionCount);
			const nextNextBlock = blockForInstructionIndex(nextNextIndex, blockForIndex, instructionCount);
			const jumpBlock = blockForJumpTarget(last.target, blockForIndex, instructionCount);

			const markReachable = (target: number | null): void => {
				if (target === null) {
					return;
				}
				if (reachable[target] === 0) {
					reachable[target] = 1;
					changed = true;
				}
			};
			const lastUses = instrUses[lastIndex] ?? EMPTY_USE_SLOTS;

			switch (last.op) {
				case OpCode.RET:
				case OpCode.RFE:
					break;
				case OpCode.JMP:
					markReachable(jumpBlock);
					break;
				case OpCode.ISNEXT:
				case OpCode.FORPREP:
				case OpCode.FORLOOP:
					markReachable(jumpBlock);
					markReachable(nextBlock);
					break;
				case OpCode.ITERN:
					markReachable(nextBlock);
					markReachable(nextNextBlock);
					break;
				case OpCode.JMPIF:
				case OpCode.JMPIFNOT: {
					const slot = lastUses.find(entry => entry.field === 'a');
					if (!slot) {
						throw new Error('[ProgramOptimizer] Missing JMPIF operand.');
					}
					const kind = valueKind[slot.valueId];
					if (kind === SCCP_CONST) {
						const constVal = requireSccpConstValue(valueConst, slot);
						const truthy = constVal.kind !== ConstValueKind.Nil
							&& !(constVal.kind === ConstValueKind.Boolean && !constVal.value);
						const takeJump = last.op === OpCode.JMPIF ? truthy : !truthy;
						if (takeJump) {
							markReachable(jumpBlock);
						} else {
							markReachable(nextBlock);
						}
					} else {
						markReachable(nextBlock);
						markReachable(jumpBlock);
					}
					break;
				}
				case OpCode.EQ:
				case OpCode.LT:
				case OpCode.LE: {
					let slotB: UseSlot | null = null;
					let slotC: UseSlot | null = null;
					for (let s = 0; s < lastUses.length; s += 1) {
						if (lastUses[s].field === 'b') {
							slotB = lastUses[s];
						} else if (lastUses[s].field === 'c') {
							slotC = lastUses[s];
						}
					}
					const left = getSccpOperand(last, 'b', slotB, context, valueKind, valueConst);
					const right = getSccpOperand(last, 'c', slotC, context, valueKind, valueConst);
					if (left.kind === SCCP_CONST && right.kind === SCCP_CONST && left.constVal && right.constVal) {
						const result = evaluateComparison(last.op, left.constVal, right.constVal);
						if (result !== null) {
							const expected = last.a !== 0;
							const shouldSkip = result !== expected;
							if (shouldSkip) {
								markReachable(nextNextBlock);
							} else {
								markReachable(nextBlock);
							}
							break;
						}
					}
					markReachable(nextBlock);
					markReachable(nextNextBlock);
					break;
				}
				default:
					markReachable(nextBlock);
					break;
			}
		}
	}

	return { reachable, valueKind, valueConst };
};

type SsaUseState = {
	current: Int32Array;
	closureWrittenRegisters: ReadonlySet<number>;
	valueReg: number[];
	valueDef: ValueDef[];
	uses: UseSlot[] | undefined;
};

// Resolve operands directly into the final graph. The instruction walk borrows
// one state; no per-row closure, temporary operand objects or spread copies.
function appendSsaUse(state: SsaUseState, field: 'a' | 'b' | 'c', reg: number,
	rkMaskBit: number | null, allowRk: boolean): void {
	if (reg < 0) return;
	let valueId: number;
	if (state.closureWrittenRegisters.has(reg)) {
		// An IRQ closure may rewrite this open upvalue between any two instructions.
		valueId = state.valueReg.length;
		state.valueReg.push(reg);
		state.valueDef.push({ kind: 'instr', index: -1 });
	} else {
		valueId = state.current[reg];
	}
	(state.uses ??= []).push({ field, reg, rkMaskBit, allowRk, valueId });
}

function collectUsesForSsa(instruction: Instruction, state: SsaUseState): void {
	state.uses = undefined;
	switch (instruction.op) {
		case OpCode.MOV:
			appendSsaUse(state, 'b', instruction.b, null, false);
			break;
		case OpCode.GETI:
		case OpCode.GETFIELD:
		case OpCode.SELF:
			appendSsaUse(state, 'b', instruction.b, null, false);
			break;
		case OpCode.GETT:
			appendSsaUse(state, 'b', instruction.b, null, false);
			appendSsaUse(state, 'c', instruction.c, RK_C, supportsRkC(instruction.op));
			break;
		case OpCode.SETI:
		case OpCode.SETFIELD:
			appendSsaUse(state, 'a', instruction.a, null, false);
			appendSsaUse(state, 'c', instruction.c, RK_C, supportsRkC(instruction.op));
			break;
		case OpCode.SETT:
			appendSsaUse(state, 'a', instruction.a, null, false);
			appendSsaUse(state, 'b', instruction.b, RK_B, supportsRkB(instruction.op));
			appendSsaUse(state, 'c', instruction.c, RK_C, supportsRkC(instruction.op));
			break;
		case OpCode.ADD:
		case OpCode.SUB:
		case OpCode.MUL:
		case OpCode.DIV:
		case OpCode.MOD:
		case OpCode.FLOORDIV:
		case OpCode.POW:
		case OpCode.BAND:
		case OpCode.BOR:
		case OpCode.BXOR:
		case OpCode.SHL:
		case OpCode.SHR:
		case OpCode.CONCAT:
		case OpCode.EQ:
		case OpCode.LT:
		case OpCode.LE:
			appendSsaUse(state, 'b', instruction.b, RK_B, supportsRkB(instruction.op));
			appendSsaUse(state, 'c', instruction.c, RK_C, supportsRkC(instruction.op));
			break;
		case OpCode.UNM:
		case OpCode.NOT:
		case OpCode.LEN:
		case OpCode.BNOT:
			appendSsaUse(state, 'b', instruction.b, null, false);
			break;
		case OpCode.JMPIF:
		case OpCode.JMPIFNOT:

		case OpCode.SETGL:
		case OpCode.ERRNNIL:
		case OpCode.SETUP:
		case OpCode.MTC0:
			appendSsaUse(state, 'a', instruction.a, null, false);
			break;
		case OpCode.LOAD_MEM_D:
			appendSsaUse(state, 'b', instruction.b, null, false);
			break;
		case OpCode.STORE_MEM_D:
			appendSsaUse(state, 'a', instruction.a, null, false);
			appendSsaUse(state, 'b', instruction.b, null, false);
			break;
		case OpCode.STORE_MEM_WORDS:
			for (let offset = 0; offset < instruction.c; offset += 1) {
				appendSsaUse(state, 'a', instruction.a + offset, null, false);
			}
			appendSsaUse(state, 'b', instruction.b, RK_B, true);
			break;
		default:
			break;
	}
}

const computeValueNumbers = (
	instructions: Instruction[],
	instrUses: UseSlot[][],
	phiByBlock: Array<Map<number, Phi>>,
	valueDef: ValueDef[],
	valueReg: number[],
	valueCopy: Array<number | null>,
	valueConst: Array<ConstValue | null>,
): number[] => {
	const valueNumber = new Array<number>(valueReg.length).fill(-1);
	const constVN = new Map<number, number>();
	const exprVN = new Map<string, number>();
	const phiVN = new Map<string, number>();
	const uniqueVN = new Array<number>(valueReg.length).fill(-1);
	let nextVN = 1;

	const getMapVN = <K>(map: Map<K, number>, key: K): number => {
		let vn = map.get(key);
		if (vn === undefined) {
			vn = nextVN;
			nextVN += 1;
			map.set(key, vn);
		}
		return vn;
	};

	const usesForInstruction = (index: number): UseSlot[] => instrUses[index] ?? EMPTY_USE_SLOTS;

	const getUniqueVN = (valueId: number): number => {
		let vn = uniqueVN[valueId];
		if (vn < 0) {
			vn = nextVN;
			nextVN += 1;
			uniqueVN[valueId] = vn;
		}
		return vn;
	};

	const getOperandVN = (instruction: Instruction, field: 'b' | 'c', slot: UseSlot | null): number => {
		const rkMaskBit = field === 'b' ? RK_B : RK_C;
		const operand = field === 'b' ? instruction.b : instruction.c;
		if ((instruction.rkMask & rkMaskBit) !== 0 && operand < 0) {
			return getMapVN(constVN, -1 - operand);
		}
		if (!slot) {
			return -1;
		}
		const root = resolveCopyRoot(slot.valueId, valueCopy);
		return valueNumber[root];
	};

	let updated = true;
	while (updated) {
		updated = false;
		for (let valueId = 0; valueId < valueReg.length; valueId += 1) {
			const def = valueDef[valueId];
			let next = -1;
			const constVal = valueConst[valueId];
			if (constVal) {
				next = getMapVN(constVN, constVal.constIndex);
			} else if (def.kind === 'phi') {
				const phi = phiByBlock[def.index].get(valueReg[valueId]);
				if (!phi) {
					throw new Error('[ProgramOptimizer] Missing SSA phi node.');
				}
				let allSame = true;
				let firstVN = -1;
				const argVN: number[] = [];
				for (let a = 0; a < phi.args.length; a += 1) {
					const arg = phi.args[a];
					if (arg < 0) {
						allSame = false;
						break;
					}
					const root = resolveCopyRoot(arg, valueCopy);
					const vn = valueNumber[root];
					if (vn < 0) {
						allSame = false;
						break;
					}
					argVN.push(vn);
					if (firstVN < 0) {
						firstVN = vn;
					} else if (firstVN !== vn) {
						allSame = false;
					}
				}
				if (allSame && firstVN >= 0) {
					next = firstVN;
				} else if (argVN.length === phi.args.length) {
					next = getMapVN(phiVN, `phi|${argVN.join(',')}`);
				}
			} else if (def.index >= 0) {
				const instruction = instructions[def.index];
				switch (instruction.op) {
					case OpCode.MOV: {
						if (instruction.c !== ValueMoveKind.Copy) break;
						const uses = usesForInstruction(def.index);
						if (uses.length === 0) {
							throw new Error('[ProgramOptimizer] Missing MOV operand.');
						}
						const root = resolveCopyRoot(uses[0].valueId, valueCopy);
						next = valueNumber[root];
						break;
					}
					case OpCode.NOT: {
						const uses = usesForInstruction(def.index);
						if (uses.length === 0) {
							throw new Error('[ProgramOptimizer] Missing unary operand.');
						}
						const operandVN = getOperandVN(instruction, 'b', uses[0]);
						if (operandVN >= 0) {
							next = getMapVN(exprVN, `${instruction.op}|${operandVN}`);
						}
						break;
					}
					default:
						next = getUniqueVN(valueId);
						break;
				}
			}
			if (next >= 0 && valueNumber[valueId] !== next) {
				valueNumber[valueId] = next;
				updated = true;
			}
		}
	}

	return valueNumber;
};

const meetValueClass = (a: number, b: number): number => a === VALUE_UNPROVEN ? b : b === VALUE_UNPROVEN || a === b ? a : VALUE_ANY;

const constValueClass = (constant: ConstValue | null): number => constant === null ? VALUE_ANY
	: constant.kind === ConstValueKind.Number ? VALUE_NUMBER
		: constant.kind === ConstValueKind.String ? VALUE_STRING : VALUE_ANY;

const isArithmeticOperation = (op: OpCode): boolean => {
	switch (op) {
		case OpCode.ADD:
		case OpCode.SUB:
		case OpCode.MUL:
		case OpCode.DIV:
		case OpCode.MOD:
		case OpCode.FLOORDIV:
		case OpCode.POW:
		case OpCode.BAND:
		case OpCode.BOR:
		case OpCode.BXOR:
		case OpCode.SHL:
		case OpCode.SHR:
			return true;
		default:
			return false;
	}
};

const operandValueClass = (
	instruction: Instruction,
	field: 'b' | 'c',
	uses: readonly UseSlot[],
	valueClass: Uint8Array,
	context: OptimizationContext,
	valueConst: Array<ConstValue | null>,
	valueCopy: Array<number | null>,
): number => {
	let slot: UseSlot | null = null;
	for (let u = 0; u < uses.length; u += 1) {
		if (uses[u].field === field) {
			slot = uses[u];
			break;
		}
	}
	const constant = getOperandConst(instruction, field, slot, context, valueConst, valueCopy);
	if (constant !== null) {
		return constValueClass(constant);
	}
	return slot === null ? VALUE_ANY : valueClass[slot.valueId];
};

/** The class of the value an operation produces, from its operand classes. */
const operationValueClass = (
	instruction: Instruction,
	uses: readonly UseSlot[],
	valueClass: Uint8Array,
	context: OptimizationContext,
	valueConst: Array<ConstValue | null>,
	valueCopy: Array<number | null>,
): number => {
	const op = instruction.op;
	if (op === OpCode.UNM || op === OpCode.BNOT) {
		const operand = operandValueClass(instruction, 'b', uses, valueClass, context, valueConst, valueCopy);
		return operand === VALUE_UNPROVEN || operand === VALUE_NUMBER ? operand : VALUE_ANY;
	}
	const concat = op === OpCode.CONCAT;
	if (!concat && !isArithmeticOperation(op)) {
		return VALUE_ANY;
	}
	const left = operandValueClass(instruction, 'b', uses, valueClass, context, valueConst, valueCopy);
	const right = operandValueClass(instruction, 'c', uses, valueClass, context, valueConst, valueCopy);
	if (left === VALUE_ANY || right === VALUE_ANY || (!concat && (left === VALUE_STRING || right === VALUE_STRING))) {
		return VALUE_ANY;
	}
	if (left === VALUE_UNPROVEN || right === VALUE_UNPROVEN) {
		return VALUE_UNPROVEN;
	}
	return concat ? VALUE_STRING : VALUE_NUMBER;
};

// Integer `//` and `%` fault on a zero divisor and the bitwise operations on a
// Float without an Integer value: moving one ahead of a call would raise a
// fault the program never reaches.
const cannotFault = (op: OpCode): boolean => op === OpCode.ADD || op === OpCode.SUB || op === OpCode.MUL
	|| op === OpCode.DIV || op === OpCode.POW || op === OpCode.UNM || op === OpCode.CONCAT;

/** Prove Numbers and Strings over the SSA graph and mark each non-faulting
 * arithmetic or concatenation instruction whose operands carry no event. A
 * numeric `for` faults on a non-Number control value (lvm.c forprep), so its
 * control registers are Numbers wherever the loop reads them; its skip edge
 * leaves them to a scope that never reads them again. */
const computePureOperations = (
	instructions: Instruction[],
	instrUses: UseSlot[][],
	phiByBlock: Array<Map<number, Phi>>,
	valueDef: ValueDef[],
	valueReg: number[],
	context: OptimizationContext,
	valueConst: Array<ConstValue | null>,
	valueCopy: Array<number | null>,
): Uint8Array => {
	const valueClass = new Uint8Array(valueReg.length);
	let updated = true;
	while (updated) {
		updated = false;
		for (let valueId = 0; valueId < valueReg.length; valueId += 1) {
			const def = valueDef[valueId];
			let next: number;
			if (def.kind === 'phi') {
				const phi = phiByBlock[def.index].get(valueReg[valueId])!;
				next = VALUE_UNPROVEN;
				for (let a = 0; a < phi.args.length && next !== VALUE_ANY; a += 1) {
					const arg = phi.args[a];
					next = meetValueClass(next, arg < 0 ? VALUE_ANY : valueClass[arg]);
				}
			} else if (def.index < 0) {
				next = VALUE_ANY;
			} else if (valueConst[valueId] !== null) {
				next = constValueClass(valueConst[valueId]);
			} else {
				const instruction = instructions[def.index];
				const uses = instrUses[def.index] ?? EMPTY_USE_SLOTS;
				switch (instruction.op) {
					case OpCode.FORPREP:
					case OpCode.FORLOOP:
						next = VALUE_NUMBER;
						break;
					case OpCode.MOV:
						next = instruction.c === ValueMoveKind.Copy ? valueClass[uses[0].valueId] : VALUE_ANY;
						break;
					default:
						next = operationValueClass(instruction, uses, valueClass, context, valueConst, valueCopy);
						break;
				}
			}
			if (valueClass[valueId] !== next) {
				valueClass[valueId] = next;
				updated = true;
			}
		}
	}
	const pure = new Uint8Array(instructions.length);
	for (let i = 0; i < instructions.length; i += 1) {
		if (!cannotFault(instructions[i].op)) continue;
		const result = operationValueClass(instructions[i], instrUses[i] ?? EMPTY_USE_SLOTS, valueClass, context, valueConst, valueCopy);
		pure[i] = result === VALUE_NUMBER || result === VALUE_STRING ? 1 : 0;
	}
	return pure;
};

/** Walk without borrowing the host call stack from a deeply nested CFG. */
function visitDominatorTree(domChildren: readonly number[][], enter: (block: number) => void, leave: (block: number) => void): void {
	if (domChildren.length === 0) return;
	const blocks = [0], nextChild = [0];
	enter(0);
	while (blocks.length !== 0) {
		const depth = blocks.length - 1, block = blocks[depth], child = nextChild[depth];
		if (child < domChildren[block].length) {
			const next = domChildren[block][child];
			nextChild[depth] += 1;
			blocks.push(next);
			nextChild.push(0);
			enter(next);
		} else {
			leave(block);
			blocks.pop();
			nextChild.pop();
		}
	}
}

/** Borrow the reaching homes immediately before each reachable instruction.
 * A single register vector follows the dominator tree: phis and definitions
 * replace homes on entry, and an undo log restores them before sibling paths.
 * The change visitor also sees initial homes (old id -1) and undo, allowing
 * availability analysis to maintain its incremental index. */
function visitSsaReachingValues(
	graph: ReturnType<typeof buildRegisterSsa>,
	beforeInstruction: (index: number, current: Int32Array) => void,
	onValueChange: (register: number, previous: number, value: number) => void,
): void {
	const current = graph.initialValues.slice();
	for (let reg = 0; reg < current.length; ++reg) onValueChange(reg, -1, current[reg]);
	const undoRegisters: number[] = [], undoValues: number[] = [], checkpoints: number[] = [];
	const write = (register: number, value: number): void => {
		const previous = current[register];
		undoRegisters.push(register);
		undoValues.push(previous);
		current[register] = value;
		onValueChange(register, previous, value);
	};
	visitDominatorTree(graph.domChildren, block => {
		checkpoints.push(undoRegisters.length);
		for (const phi of graph.phiByBlock[block].values()) write(phi.reg, phi.dest);
		const { start, end } = graph.blocks[block];
		for (let index = start; index < end; ++index) {
			beforeInstruction(index, current);
			for (const def of graph.instrDefs[index]) write(def.reg, def.valueId);
		}
	}, () => {
		const checkpoint = checkpoints.pop()!;
		while (undoRegisters.length > checkpoint) {
			const register = undoRegisters.pop()!, value = undoValues.pop()!, previous = current[register];
			current[register] = value;
			onValueChange(register, previous, value);
		}
	});
}

const applyAvailableValueNumbering = (
	graph: ReturnType<typeof buildRegisterSsa>,
	valueNumber: number[],
	valueCopy: Array<number | null>,
): void => {
	const vnValues = new Map<number, Set<number>>();
	const addValue = (vn: number, valueId: number): void => {
		if (vn < 0) {
			return;
		}
		let set = vnValues.get(vn);
		if (!set) {
			set = new Set<number>();
			vnValues.set(vn, set);
		}
		set.add(valueId);
	};
	const removeValue = (vn: number, valueId: number): void => {
		if (vn < 0) {
			return;
		}
		const set = vnValues.get(vn);
		if (!set) {
			return;
		}
		set.delete(valueId);
		if (set.size === 0) {
			vnValues.delete(vn);
		}
	};
	const getRepresentative = (vn: number): number | null => {
		const set = vnValues.get(vn);
		if (!set) {
			return null;
		}
		const iter = set.values().next();
		if (iter.done) {
			return null;
		}
		return iter.value;
	};

	visitSsaReachingValues(graph, index => {
		const defValue = graph.instrPrimaryDef[index];
		if (defValue !== null) {
			const vn = valueNumber[defValue];
			if (vn >= 0) {
				const rep = getRepresentative(vn);
				if (rep !== null && rep !== defValue) {
					valueCopy[defValue] = rep;
				}
			}
		}
	}, (_register, previous, value) => {
		if (previous >= 0) removeValue(valueNumber[previous], previous);
		addValue(valueNumber[value], value);
	});
};

const isControlFlowInstruction = (instruction: Instruction): boolean => {
	return instruction.op === OpCode.RET || instruction.op === OpCode.RFE
		|| isJump(instruction) || isSkipInstruction(instruction);
};

// An arithmetic or concatenation operation moves only when its
// operands are proven to carry no event (computePureOperations): a metamethod
// would otherwise run once instead of on every iteration.
const isHoistableInstruction = (instruction: Instruction, pure: boolean): boolean => {
	if (instruction.op === OpCode.MOV && instruction.c !== ValueMoveKind.Copy) return false;
	switch (instruction.op) {
		case OpCode.MOV:

		case OpCode.KBOOL:
		case OpCode.KSMI:
		case OpCode.LOADK: {
			const reloc = instruction.symbolicReloc;
			return reloc === undefined || reloc.kind === 'rom_function' || reloc.kind === 'builtin' || reloc.kind === 'system_function';
		}
		case OpCode.LOADKR:
		case OpCode.LOADNIL:
		case OpCode.NOT:
			return true;
		default:
			return pure;
	}
};

const computeDominators = (
	blocks: Block[],
	predecessors: number[][],
	successors: number[][],
): { rpo: number[]; idom: number[] } => {
	const rpo: number[] = [];
	const visited = new Array<boolean>(blocks.length).fill(false);
	const stack: Array<{ block: number; index: number }> = [{ block: 0, index: 0 }];
	while (stack.length > 0) {
		const frame = stack[stack.length - 1];
		if (!visited[frame.block]) {
			visited[frame.block] = true;
		}
		const succs = successors[frame.block];
		if (frame.index < succs.length) {
			const next = succs[frame.index];
			frame.index += 1;
			if (!visited[next]) {
				stack.push({ block: next, index: 0 });
			}
		} else {
			rpo.push(frame.block);
			stack.pop();
		}
	}
	// Forward dominators cover only the entry-reachable CFG, with entry first in RPO.
	rpo.reverse();
	const rpoIndex = new Array<number>(blocks.length);
	for (let i = 0; i < rpo.length; i += 1) {
		rpoIndex[rpo[i]] = i;
	}

	const idom = new Array<number>(blocks.length).fill(-1);
	idom[0] = 0;

	let changed = true;
	while (changed) {
		changed = false;
		for (let i = 1; i < rpo.length; i += 1) {
			const blockIndex = rpo[i];
			const preds = predecessors[blockIndex];
			let newIdom = -1;
			for (let p = 0; p < preds.length; p += 1) {
				const pred = preds[p];
				if (idom[pred] !== -1) {
					newIdom = pred;
					break;
				}
			}
			if (newIdom === -1) {
				continue;
			}
			for (let p = 0; p < preds.length; p += 1) {
				const pred = preds[p];
				if (pred === newIdom || idom[pred] === -1) {
					continue;
				}
				newIdom = intersectImmediateDominator(idom, rpoIndex, pred, newIdom);
			}
			if (idom[blockIndex] !== newIdom) {
				idom[blockIndex] = newIdom;
				changed = true;
			}
		}
	}

	return { rpo, idom };
};

const applyLoopInvariantCodeMotion = (set: InstructionSet, pure: Uint8Array, context: OptimizationContext): InstructionSet => {
	const { instructions, ranges } = set;
	if (instructions.length === 0) {
		return set;
	}
	const maxRegister = computeMaxRegister(instructions);
	const blocks = buildBasicBlocks(instructions);
	if (blocks.length === 0) {
		return set;
	}
	const graph = buildBlockGraph(instructions, blocks);
	const { predecessors, successors } = graph;
	const { idom } = computeDominators(blocks, predecessors, successors);
	const resolveClosureUpvalues = context.getClosureUpvalues;
	const liveOut = computeBlockLiveOut(
		instructions,
		blocks,
		graph,
		maxRegister,
		resolveClosureUpvalues,
	);
	// A skip instruction steps over exactly the next one, so neither may move.
	// A jump into the header instead lands after the hoisted operations, which
	// already ran in the preheader.
	const pinnedTargets = new Set<number>();
	for (let i = 0; i < instructions.length; i += 1) {
		const instruction = instructions[i];
		const nextIndex = i + 1;
		const hasNext = nextIndex < instructions.length;
		switch (instruction.op) {
			case OpCode.EQ:
			case OpCode.LT:
			case OpCode.LE:
			case OpCode.ITERN:
				if (hasNext) {
					pinnedTargets.add(nextIndex);
				}
				if (i + 2 < instructions.length) {
					pinnedTargets.add(i + 2);
				}
				break;
			default:
				break;
		}
	}

	const dominates = (a: number, b: number): boolean => {
		if (a === b) {
			return true;
		}
		let current = b;
		while (current !== -1 && current !== idom[current]) {
			current = idom[current];
			if (current === a) {
				return true;
			}
		}
		return false;
	};

	const loopsByHeader = new Map<number, Set<number>>();
	for (let b = 0; b < blocks.length; b += 1) {
		if (idom[b] === -1) {
			continue;
		}
		const succs = successors[b];
		for (let s = 0; s < succs.length; s += 1) {
			const succ = succs[s];
			if (!dominates(succ, b)) {
				continue;
			}
			// A self loop is complete; walking from its header would pull the
			// blocks before it into the loop.
			const loop = new Set<number>([succ, b]);
			const stack: number[] = b === succ ? [] : [b];
			while (stack.length > 0) {
				const node = stack.pop()!;
				const preds = predecessors[node];
				for (let p = 0; p < preds.length; p += 1) {
					const pred = preds[p];
					if (idom[pred] !== -1 && !loop.has(pred)) {
						loop.add(pred);
						stack.push(pred);
					}
				}
			}
			const existing = loopsByHeader.get(succ);
			if (existing) {
				for (const node of loop) {
					existing.add(node);
				}
			} else {
				loopsByHeader.set(succ, loop);
			}
		}
	}

	const insertAt = new Map<number, Array<{ index: number; instruction: Instruction; range: SourceRange | null }>>();
	const remove = new Array<boolean>(instructions.length).fill(false);
	let movedAny = false;

	for (const [header, loopBlocks] of loopsByHeader.entries()) {
		const preds = predecessors[header].filter(pred => idom[pred] !== -1 && !loopBlocks.has(pred));
		if (preds.length !== 1) {
			continue;
		}
		const preheader = preds[0];
		// A numeric `for` enters its body from FORPREP, whose other edge skips
		// the loop: a hoisted operation then also runs for a skipped loop, so
		// only pure, non-faulting operations into loop temporaries move there.
		const preheaderLast = instructions[blocks[preheader].end - 1];
		const enteredByForPrep = preheaderLast.op === OpCode.FORPREP && blocks[header].start === blocks[preheader].end;
		if (!enteredByForPrep && (successors[preheader].length !== 1 || successors[preheader][0] !== header)) {
			continue;
		}

		const registerCount = maxRegister + 1;
		const defCount = new Array<number>(registerCount).fill(0);
		const useBlocksByReg: Array<Set<number>> = new Array(registerCount);
		for (let r = 0; r < registerCount; r += 1) {
			useBlocksByReg[r] = new Set<number>();
		}

		for (const blockIndex of loopBlocks) {
			const block = blocks[blockIndex];
			for (let i = block.start; i < block.end; i += 1) {
				const instruction = instructions[i];
				const defs = collectInstructionDefs(instruction, maxRegister);
				for (let d = 0; d < defs.length; d += 1) {
					defCount[defs[d]] += 1;
				}
				const uses = collectInstructionUses(
					instruction,
					maxRegister,
					resolveClosureUpvalues,
				);
				for (let u = 0; u < uses.length; u += 1) {
					useBlocksByReg[uses[u]].add(blockIndex);
				}
			}
		}

		const loopLiveOut = new Set<number>();
		for (const blockIndex of loopBlocks) {
			const succs = successors[blockIndex];
			let hasExit = false;
			for (let s = 0; s < succs.length; s += 1) {
				if (!loopBlocks.has(succs[s])) {
					hasExit = true;
					break;
				}
			}
			if (!hasExit) {
				continue;
			}
			const out = liveOut[blockIndex];
			for (let r = 0; r < registerCount; r += 1) {
				if (out[r] !== 0) {
					loopLiveOut.add(r);
				}
			}
		}

		const preheaderBlock = blocks[preheader];
		const preheaderLastIndex = preheaderBlock.end - 1;
		let insertIndex = preheaderLastIndex >= 0 && isControlFlowInstruction(instructions[preheaderLastIndex])
			? preheaderLastIndex
			: preheaderBlock.end;
		if (insertIndex > 0 && isSkipInstruction(instructions[insertIndex - 1])) {
			insertIndex -= 1;
		}

		const moved: number[] = [];
		for (const blockIndex of loopBlocks) {
			let dominatesAll = true;
			for (const other of loopBlocks) {
				if (!dominates(blockIndex, other)) {
					dominatesAll = false;
					break;
				}
			}
			if (!dominatesAll) {
				continue;
			}
			const block = blocks[blockIndex];
			for (let i = block.start; i < block.end; i += 1) {
				const instruction = instructions[i];
				if (!isHoistableInstruction(instruction, pure[i] !== 0)) {
					continue;
				}
				if (pinnedTargets.has(i)) {
					continue;
				}
				const defs = collectInstructionDefs(instruction, maxRegister);
				if (defs.length !== 1) {
					continue;
				}
				const dest = defs[0];
				if (context.closureWrittenRegisters.has(dest)) {
					continue;
				}
				if (defCount[dest] !== 1) {
					continue;
				}
				if (loopLiveOut.has(dest)) {
					continue;
				}
				if (enteredByForPrep && dest >= preheaderLast.a && dest < preheaderLast.a + 3) {
					continue;
				}
				const uses = collectInstructionUses(
					instruction,
					maxRegister,
					resolveClosureUpvalues,
				);
				let invariant = true;
				for (let u = 0; u < uses.length; u += 1) {
					if (context.closureWrittenRegisters.has(uses[u]) || defCount[uses[u]] > 0) {
						invariant = false;
						break;
					}
				}
				if (!invariant) {
					continue;
				}
				const useBlocks = useBlocksByReg[dest];
				for (const useBlock of useBlocks.values()) {
					if (!dominates(blockIndex, useBlock)) {
						invariant = false;
						break;
					}
				}
				if (!invariant) {
					continue;
				}
				moved.push(i);
			}
		}

		if (moved.length === 0) {
			continue;
		}
		moved.sort((a, b) => a - b);
		let list = insertAt.get(insertIndex);
		if (!list) {
			list = [];
			insertAt.set(insertIndex, list);
		}
		for (let m = 0; m < moved.length; m += 1) {
			const index = moved[m];
			remove[index] = true;
			list.push({ index, instruction: instructions[index], range: ranges[index] });
		}
		movedAny = true;
	}

	if (!movedAny) {
		return set;
	}

	const count = instructions.length;
	const indexMap = new Array<number>(count).fill(-1);
	const nextInstructions: Instruction[] = [];
	const nextRanges: Array<SourceRange | null> = [];
	for (const inserts of insertAt.values()) {
		inserts.sort((a, b) => a.index - b.index);
	}

	for (let i = 0; i <= count; i += 1) {
		const inserts = insertAt.get(i);
		if (inserts) {
			for (let j = 0; j < inserts.length; j += 1) {
				nextInstructions.push(inserts[j].instruction);
				nextRanges.push(inserts[j].range);
			}
		}
		if (i === count) {
			continue;
		}
		if (remove[i]) {
			continue;
		}
		indexMap[i] = nextInstructions.length;
		nextInstructions.push(instructions[i]);
		nextRanges.push(ranges[i]);
	}

	for (let i = 0; i < nextInstructions.length; i += 1) {
		const instruction = nextInstructions[i];
		if (!isJump(instruction)) {
			continue;
		}
		const target = getJumpTarget(instruction);
		if (target === count) {
			instruction.target = nextInstructions.length;
			continue;
		}
		let kept = target;
		while (kept < count && remove[kept]) {
			kept += 1;
		}
		instruction.target = kept === count ? nextInstructions.length : indexMap[kept];
	}

	return { instructions: nextInstructions, ranges: nextRanges };
};

const buildRegisterSsa = (instructions: Instruction[], context: OptimizationContext) => {
	const maxRegister = computeMaxRegister(instructions);
	const blocks = buildBasicBlocks(instructions);
	const { blockForIndex, predecessors, successors } = buildBlockGraph(instructions, blocks);

	const { rpo, idom } = computeDominators(blocks, predecessors, successors);

	const domChildren: number[][] = new Array(blocks.length);
	for (let i = 0; i < blocks.length; i += 1) {
		domChildren[i] = [];
	}
	for (let i = 1; i < blocks.length; i += 1) {
		const parent = idom[i];
		if (parent >= 0 && parent !== i) {
			domChildren[parent].push(i);
		}
	}

	const dominanceFrontier: Array<Set<number>> = new Array(blocks.length);
	for (let i = 0; i < blocks.length; i += 1) {
		dominanceFrontier[i] = new Set<number>();
	}
	for (let b = 0; b < blocks.length; b += 1) {
		const preds = predecessors[b];
		if (preds.length < 2) {
			continue;
		}
		for (let p = 0; p < preds.length; p += 1) {
			let runner = preds[p];
			while (runner !== idom[b] && runner !== -1) {
				dominanceFrontier[runner].add(b);
				runner = idom[runner];
			}
		}
	}

	const defBlocksByReg: Array<Set<number>> = new Array(maxRegister + 1);
	for (let reg = 0; reg <= maxRegister; reg += 1) {
		defBlocksByReg[reg] = new Set<number>();
	}
	for (let blockIndex = 0; blockIndex < blocks.length; blockIndex += 1) {
		const block = blocks[blockIndex];
		for (let i = block.start; i < block.end; i += 1) {
			const defs = collectInstructionDefs(instructions[i], maxRegister);
			for (let d = 0; d < defs.length; d += 1) {
				defBlocksByReg[defs[d]].add(blockIndex);
			}
		}
	}

	const phiByBlock: Array<Map<number, Phi>> = new Array(blocks.length);
	for (let i = 0; i < blocks.length; i += 1) {
		phiByBlock[i] = new Map<number, Phi>();
	}

	for (let reg = 0; reg <= maxRegister; reg += 1) {
		if (context.closureWrittenRegisters.has(reg)) {
			continue;
		}
		const defBlocks = Array.from(defBlocksByReg[reg]);
		if (defBlocks.length < 2) {
			continue;
		}
		const worklist = defBlocks.slice();
		const hasPhi = new Set<number>();
		while (worklist.length > 0) {
			const blockIndex = worklist.pop()!;
			const frontier = dominanceFrontier[blockIndex];
			for (const target of frontier) {
				if (hasPhi.has(target)) {
					continue;
				}
				hasPhi.add(target);
				const preds = predecessors[target];
				phiByBlock[target].set(reg, {
					reg,
					args: new Array(preds.length).fill(-1),
					dest: -1,
				});
				if (!defBlocksByReg[reg].has(target)) {
					worklist.push(target);
				}
			}
		}
	}

	const predIndexMap: Array<Map<number, number>> = new Array(blocks.length);
	for (let b = 0; b < blocks.length; b += 1) {
		const map = new Map<number, number>();
		const preds = predecessors[b];
		for (let p = 0; p < preds.length; p += 1) {
			map.set(preds[p], p);
		}
		predIndexMap[b] = map;
	}

	const valueReg: number[] = [];
	const valueDef: ValueDef[] = [];
	const instrUses: UseSlot[][] = new Array(instructions.length);
	const instrPrimaryDef: Array<number | null> = new Array(instructions.length).fill(null);
	const instrDefs: DefSlot[][] = new Array(instructions.length);
	const initialValues = new Int32Array(maxRegister + 1);
	for (let reg = 0; reg <= maxRegister; reg += 1) {
		const valueId = valueReg.length;
		valueReg.push(reg);
		valueDef.push({ kind: 'instr', index: -1 });
		initialValues[reg] = valueId;
	}
	const current = initialValues.slice();
	const undoRegisters: number[] = [], undoValues: number[] = [], checkpoints: number[] = [];
	const pushValue = (reg: number, def: ValueDef): number => {
		const valueId = valueReg.length;
		valueReg.push(reg);
		valueDef.push(def);
		undoRegisters.push(reg);
		undoValues.push(current[reg]);
		current[reg] = valueId;
		return valueId;
	};

	const useState: SsaUseState = { current, closureWrittenRegisters: context.closureWrittenRegisters,
		valueReg, valueDef, uses: undefined };

	visitDominatorTree(domChildren, blockIndex => {
		checkpoints.push(undoRegisters.length);
		const phiMap = phiByBlock[blockIndex];
		for (const phi of phiMap.values()) {
			phi.dest = pushValue(phi.reg, { kind: 'phi', index: blockIndex });
		}

		const block = blocks[blockIndex];
		for (let i = block.start; i < block.end; i += 1) {
			const instruction = instructions[i];
			collectUsesForSsa(instruction, useState);
			if (useState.uses !== undefined) instrUses[i] = useState.uses;
			const defs = collectInstructionDefs(instruction, maxRegister);
			if (defs.length > 0) {
				const slots: DefSlot[] = [];
				for (let d = 0; d < defs.length; d += 1) {
					const reg = defs[d];
					if (context.closureWrittenRegisters.has(reg)) {
						continue;
					}
					const valueId = pushValue(reg, { kind: 'instr', index: i });
					if (defs.length === 1) {
						instrPrimaryDef[i] = valueId;
					}
					slots.push({ reg, valueId });
				}
				instrDefs[i] = slots;
			} else {
				instrDefs[i] = [];
			}
		}

		const succs = successors[blockIndex];
		for (let s = 0; s < succs.length; s += 1) {
			const succ = succs[s];
			const predIndex = predIndexMap[succ].get(blockIndex);
			if (predIndex === undefined) {
				throw new Error('[ProgramOptimizer] Missing predecessor index.');
			}
			for (const phi of phiByBlock[succ].values()) phi.args[predIndex] = current[phi.reg];
		}
	}, () => {
		const checkpoint = checkpoints.pop()!;
		while (undoRegisters.length > checkpoint) {
			current[undoRegisters.pop()!] = undoValues.pop()!;
		}
	});

	return { blocks, blockForIndex, predecessors, successors, rpo, domChildren, phiByBlock,
		valueReg, valueDef, instrUses, instrDefs, instrPrimaryDef, initialValues };
};

export const applyGlobalOptimizations = (
	set: InstructionSet,
	context: OptimizationContext,
): InstructionSet => {
	const { instructions, ranges } = set;
	const count = instructions.length;
	if (count === 0) {
		return set;
	}
	const graph = buildRegisterSsa(instructions, context);
	const { blocks, blockForIndex, predecessors, rpo, domChildren, phiByBlock, valueReg, valueDef,
		instrUses, instrPrimaryDef } = graph;

	const enableSccp = true;
	const sccp = enableSccp
		? runSccp(
			instructions,
			blocks,
			blockForIndex,
			predecessors,
			rpo,
			instrUses,
			instrPrimaryDef,
			phiByBlock,
			valueDef,
			valueReg.length,
			context,
		)
		: {
			reachable: new Uint8Array(blocks.length).fill(1),
			valueConst: new Array<ConstValue | null>(valueReg.length).fill(null),
		};

	const valueConst: Array<ConstValue | null> = sccp.valueConst;
	const valueCopy: Array<number | null> = new Array(valueReg.length).fill(null);

	const propagateCopies = (): void => {
		let updated = true;
		while (updated) {
			updated = false;
			for (let valueId = 0; valueId < valueReg.length; valueId += 1) {
				const def = valueDef[valueId];
				let nextCopy: number | null = null;
				if (def.kind === 'phi') {
					if (sccp.reachable[def.index] === 0) {
						continue;
					}
					const phi = phiByBlock[def.index].get(valueReg[valueId]);
					if (!phi) {
						throw new Error('[ProgramOptimizer] Missing SSA phi node.');
					}
					let allSameCopy: number | null = null;
					let mismatch = false;
					for (let a = 0; a < phi.args.length; a += 1) {
						const pred = predecessors[def.index][a];
						if (sccp.reachable[pred] === 0) {
							continue;
						}
						const arg = phi.args[a];
						if (arg < 0) {
							mismatch = true;
							break;
						}
						const copyRoot = resolveCopyRoot(arg, valueCopy);
						if (allSameCopy === null) {
							allSameCopy = copyRoot;
						} else if (allSameCopy !== copyRoot) {
							allSameCopy = -1;
						}
					}
					if (!mismatch && allSameCopy !== null && allSameCopy >= 0) {
						nextCopy = allSameCopy;
					}
				} else if (def.index >= 0) {
					const instruction = instructions[def.index];
					switch (instruction.op) {
						case OpCode.MOV: {
							if (instruction.c !== ValueMoveKind.Copy) break;
							const slots = instrUses[def.index] ?? EMPTY_USE_SLOTS;
							if (slots.length === 0) {
								throw new Error('[ProgramOptimizer] Missing MOV operand.');
							}
							const source = slots[0].valueId;
							nextCopy = source;
							break;
						}
						default:
							break;
					}
				}

				if (valueCopy[valueId] !== nextCopy) {
					valueCopy[valueId] = nextCopy;
					updated = true;
				}
			}
		}
	};

	propagateCopies();

	const exprSlotByKey = new Map<string, number>();
	const addedByBlock: string[][] = [];
	visitDominatorTree(domChildren, blockIndex => {
		const localAdded: string[] = [];
		addedByBlock.push(localAdded);
		const block = blocks[blockIndex];
		for (let i = block.start; i < block.end; i += 1) {
			const instruction = instructions[i];
			const defValue = instrPrimaryDef[i];
			if (defValue === null) {
				continue;
			}
			if (!isValueNumberable(instruction.op)) {
				continue;
			}
			const uses = instrUses[i] ?? EMPTY_USE_SLOTS;
			let key = `${instruction.op}`;
			const operandKey = (field: 'b' | 'c', slot: UseSlot | null): string => {
				const constant = getOperandConst(instruction, field, slot, context, valueConst, valueCopy);
				if (constant) {
					return `c${constant.constIndex}`;
				}
				if (!slot) {
					const operand = field === 'b' ? instruction.b : instruction.c;
					return `v${operand}`;
				}
				return `v${resolveCopyRoot(slot.valueId, valueCopy)}`;
			};
			if (uses.length === 0) {
				throw new Error('[ProgramOptimizer] Missing unary operand.');
			}
			key = `${key}|${operandKey('b', uses[0])}`;
			const existingSlot = exprSlotByKey.get(key);
			if (existingSlot) {
				valueCopy[defValue] = existingSlot - 1;
			} else {
				exprSlotByKey.set(key, defValue + 1);
				localAdded.push(key);
			}
		}

	}, () => {
		const localAdded = addedByBlock.pop()!;
		for (let i = 0; i < localAdded.length; i += 1) {
			exprSlotByKey.delete(localAdded[i]);
		}
	});
	const enableAvailableValueNumbering = true;
	if (enableAvailableValueNumbering) {
		const valueNumbers = computeValueNumbers(
			instructions,
			instrUses,
			phiByBlock,
			valueDef,
			valueReg,
			valueCopy,
			valueConst,
		);
		applyAvailableValueNumbering(
			graph,
			valueNumbers,
			valueCopy,
		);
		propagateCopies();
	}
	simplifyBranches(instructions, instrUses, valueConst, valueCopy, context);
	const pure = computePureOperations(instructions, instrUses, phiByBlock, valueDef, valueReg, context, valueConst, valueCopy);

	for (let i = 0; i < instructions.length; i += 1) {
		const instruction = instructions[i];
		const defValue = instrPrimaryDef[i];
		let replacedWithConst = false;
		if (defValue !== null && isConstantFoldable(instruction.op)) {
			const constVal = resolveConst(defValue, valueConst, valueCopy);
			// CONCAT is currently the only value-numberable string-producing op in this pass.
			// If we add new string-producing opcodes, extend this exclusion so we don't
			// materialize stale or semantically wrong constants through LOADK.
			if (constVal && !(instruction.op === OpCode.CONCAT && constVal.kind === ConstValueKind.String)) {
				replaceWithConst(instruction, instruction.a, constVal.value, context);
				instrUses[i] = [];
				replacedWithConst = true;
			}
		}
		if (replacedWithConst) {
			continue;
		}
		const uses = instrUses[i];
		if (!uses) {
			continue;
		}
		for (let u = 0; u < uses.length; u += 1) {
			const slot = uses[u];
			const constVal = resolveConst(slot.valueId, valueConst, valueCopy);
			// Keep RK replacement for non-string constants only.
			// If we add new string-producing opcodes, extend this exclusion too.
			// (Currently CONCAT is the only such op in this pass.)
			// When burst memory-store sources become string constants,
			// that would encode the constant literal directly instead of the register
			// and produces the wrong text.
			if (
				constVal
				&& slot.allowRk
				&& constVal.kind !== ConstValueKind.String
				&& slot.rkMaskBit !== null
			) {
				if (slot.field === 'b') {
					instruction.b = -1 - constVal.constIndex;
				} else if (slot.field === 'c') {
					instruction.c = -1 - constVal.constIndex;
				} else {
					continue;
				}
				instruction.rkMask |= slot.rkMaskBit;
				continue;
			}
		}
	}

	let current: InstructionSet = { instructions, ranges };
	const enableLoopOptimizations = true;
	if (enableLoopOptimizations) {
		current = applyLoopInvariantCodeMotion(current, pure, context);
	}
	current = eliminateDeadStores(current, context);
	return current;
};
// end normalized-body-acceptable
// end repeated-sequence-acceptable
