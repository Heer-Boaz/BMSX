import { OpCode } from '../../../../machine/ts/spec/blua32/opcode';
import { CallOperation, encodeFixedValueCount, NumericOperation, type InstructionOperation } from './ir_opcode';
import type { Instruction } from './optimizer';
import { STOCK_ADD, STOCK_DIVIDE, STOCK_FLOOR_DIVIDE, STOCK_MODULUS, STOCK_MULTIPLY, STOCK_SUBTRACT, STOCK_REQUIRE_INTEGER, STOCK_EQUAL, STOCK_ORDER,
	type ProgramConstant, type ProgramFunctionSymbol } from './program';
import { ValueMoveKind } from '../../../../machine/ts/spec/blua32/instruction_format';
import { MemoryAccessKind } from '../../../../machine/ts/spec/blua32/memory_access_kind';
import { ValueTag } from '../../../../machine/ts/spec/blua32/value_tag';
import { SsaValueType, type inferSsaValueTypes } from './optimizer/value_types';

export const enum WordNumericConversion {
	None = 0,
	LeftToFloat = 1,
	RightToFloat = 2,
	BothToFloat = LeftToFloat | RightToFloat,
}

type WordNumericOperation = {
	opcode: OpCode;
	conversion: WordNumericConversion;
};

/** Select the hardware path only when the operands establish its semantics.
 * Otherwise the caller must use the shared software operation. */
export function selectWordNumericOperation(
	op: InstructionOperation, left: SsaValueType, right: SsaValueType,
): WordNumericOperation | undefined {
	const leftInteger = left === SsaValueType.Integer, rightInteger = right === SsaValueType.Integer;
	const leftFloat = left === SsaValueType.Float, rightFloat = right === SsaValueType.Float;
	switch (op) {
		case NumericOperation.Negate:
			return leftFloat ? { opcode: OpCode.FNEG, conversion: WordNumericConversion.None } : undefined;
		case NumericOperation.BitwiseAnd: case NumericOperation.BitwiseOr: case NumericOperation.BitwiseXor:
		case NumericOperation.ShiftLeft: case NumericOperation.ShiftRight:
			return leftInteger && rightInteger ? { opcode: bitwiseOpcodes[op], conversion: WordNumericConversion.None } : undefined;
		case NumericOperation.BitwiseNot:
			if (leftInteger) return { opcode: OpCode.BNOT, conversion: WordNumericConversion.None };
			return undefined;
		case NumericOperation.Divide:
		case OpCode.ADD: case OpCode.SUB: case OpCode.MUL:
			if (!(leftInteger || leftFloat) || !(rightInteger || rightFloat)) return undefined;
			if (op !== NumericOperation.Divide && leftInteger && rightInteger)
				return { opcode: op, conversion: WordNumericConversion.None };
			return {
				opcode: op === NumericOperation.Divide ? OpCode.FDIV : op === OpCode.ADD ? OpCode.FADD : op === OpCode.SUB ? OpCode.FSUB
					: OpCode.FMUL,
				conversion: (leftInteger ? WordNumericConversion.LeftToFloat : 0)
					| (rightInteger ? WordNumericConversion.RightToFloat : 0),
			};
		case NumericOperation.Modulus: case NumericOperation.FloorDivide:
			return leftInteger && rightInteger ? {
				opcode: op === NumericOperation.Modulus ? OpCode.MOD : OpCode.FLOORDIV, conversion: WordNumericConversion.None,
			} : undefined;
		case OpCode.MOD: case OpCode.FLOORDIV:
		case OpCode.BAND: case OpCode.BOR: case OpCode.BXOR: case OpCode.SHL: case OpCode.SHR:
			if (leftInteger && rightInteger) return { opcode: op, conversion: WordNumericConversion.None };
			return undefined;
		case NumericOperation.Equal: case NumericOperation.Less: case NumericOperation.LessEqual:
			if (leftInteger && rightInteger) return { opcode: op === NumericOperation.Equal ? OpCode.IEQ : op === NumericOperation.Less ? OpCode.ILT : OpCode.ILE,
					conversion: WordNumericConversion.None };
			if (leftFloat && rightFloat)
				return { opcode: op === NumericOperation.Equal ? OpCode.FEQ : op === NumericOperation.Less ? OpCode.FLT : OpCode.FLE,
					conversion: WordNumericConversion.None };
			// ITOF can round an integer to the very Float being compared.
			return undefined;
		default: return undefined;
	}
}

/** Select a binary32 producer whose result can be consumed as a raw word. */
export function selectRawFloatProducer(
	rows: readonly Instruction[], at: number, facts: ReturnType<typeof inferSsaValueTypes>,
	constants: readonly ProgramConstant[], relocated: ReadonlySet<number>,
): Instruction | undefined {
	const row = rows[at];
	if ((row.op === OpCode.ADD || row.op === OpCode.SUB || row.op === OpCode.MUL) && !row.languageArithmetic)
		return undefined;
	const left = facts.operand(at, 'b'), right = facts.operand(at, 'c');
	const leftInteger = left === SsaValueType.Integer && right === SsaValueType.Float;
	if (row.op === OpCode.ADD && (leftInteger || right === SsaValueType.Integer && left === SsaValueType.Float)) {
		// An i32 converts to finite binary32 and cannot produce -0. Adding
		// positive zero after that conversion has no observable effect.
		const integer = leftInteger ? row.b : row.c;
		const zero = leftInteger ? row.c : row.b;
		if (integer >= 0) {
			let zeroIndex: number | undefined;
			if (zero < 0 && (row.rkMask & (leftInteger ? 2 : 1))) {
				zeroIndex = -1 - zero;
			} else {
				const use = facts.instrUses[at]?.find(operand => operand.field === (leftInteger ? 'c' : 'b'));
				if (use !== undefined) {
					const def = facts.ssa!.valueDef[use.valueId];
					const load = def.kind === 'instr' ? rows[def.index] : undefined;
					if (load?.op === OpCode.LOADK && load.symbolicReloc === undefined) zeroIndex = load.b;
				}
			}
			if (zeroIndex !== undefined && !relocated.has(zeroIndex)) {
				const literal = constants[zeroIndex];
				if (typeof literal === 'object' && literal !== null && literal.kind === 'float' && literal.word === 0)
					return { ...row, op: OpCode.ITOF, b: integer, c: 0, rkMask: 0 };
			}
		}
	}
	const selected = selectWordNumericOperation(row.op, left, right);
	if (selected?.conversion !== WordNumericConversion.None) return undefined;
	switch (selected.opcode) {
		case OpCode.FADD: case OpCode.FSUB: case OpCode.FMUL: case OpCode.FDIV: case OpCode.FNEG:
			return { ...row, op: selected.opcode };
		default: return undefined;
	}
}


type BinaryArithmetic = OpCode.ADD | OpCode.SUB | OpCode.MUL
	| NumericOperation.Divide | NumericOperation.FloorDivide | NumericOperation.Modulus;

export function isWordArithmetic(row: Instruction): row is Instruction & { op: BinaryArithmetic } {
	return row.op === NumericOperation.Divide || row.op === NumericOperation.FloorDivide || row.op === NumericOperation.Modulus
		|| (row.languageArithmetic === true && (row.op === OpCode.ADD || row.op === OpCode.SUB || row.op === OpCode.MUL));
}

const RK_B = 1, RK_C = 2;

export function lowerWordArithmetic(
	row: Instruction & { op: BinaryArithmetic }, left: SsaValueType, right: SsaValueType, base: number,
	lookup: (symbol: ProgramFunctionSymbol) => Instruction['softwareCall'],
	tagOperand: (tag: ValueTag) => number,
): { words: Instruction[]; stackEnd: number } | undefined {
	const operation = row.op;
	const selected = selectWordNumericOperation(operation, left, right);
	if (selected?.opcode === operation) return undefined;
	let stackEnd = base;
	const words: Instruction[] = [];
	const abc = (op: Instruction['op'], a: number, b: number, c: number, rkMask = 0): Instruction =>
		({ ...row, op, a, b, c, rkMask, languageArithmetic: undefined });
	const load = (operand: number, destination: number): number => {
		if (operand >= 0) return operand;
		words.push({ ...abc(OpCode.LOADK, destination, -1 - operand, 0), format: 'ABx' });
		return destination;
	};
	if (selected !== undefined) {
		let b = row.b, c = row.c;
		if (selected.conversion & WordNumericConversion.LeftToFloat) {
			words.push(abc(OpCode.ITOF, base, load(b, base), 0));
			b = base;
		}
		if (selected.conversion & WordNumericConversion.RightToFloat) {
			words.push(abc(OpCode.ITOF, base + 1, load(c, base + 1), 0));
			c = base + 1;
		}
		words.push(abc(selected.opcode, row.a, b, c, row.rkMask),
			abc(OpCode.MOV, row.a, row.a, selected.opcode === OpCode.MOD || selected.opcode === OpCode.FLOORDIV
				? ValueMoveKind.Payload : ValueMoveKind.FloatFromBits));
		if (selected.conversion !== WordNumericConversion.None) stackEnd = base + 2;
	} else {
		const symbol = operation === NumericOperation.Divide ? STOCK_DIVIDE
			: operation === NumericOperation.FloorDivide ? STOCK_FLOOR_DIVIDE
				: operation === NumericOperation.Modulus ? STOCK_MODULUS : operation === OpCode.ADD ? STOCK_ADD : operation === OpCode.SUB ? STOCK_SUBTRACT : STOCK_MULTIPLY;
		const entry = lookup(symbol);
		if (entry === undefined) throw new Error('Dynamic arithmetic requires the linked BIOS number routine.');
		const placePairs = (): void => {
			for (const [register, operand] of [[base + 1, row.b], [base + 3, row.c]]) {
				const source = load(operand, register);
				words.push(abc(OpCode.MOV, register + 1, source, ValueMoveKind.Tag),
					abc(OpCode.MOV, register, source, ValueMoveKind.Payload));
			}
		};
		const integer = tagOperand(ValueTag.Integer);
		const float = tagOperand(ValueTag.Float);
		const jump = (): Instruction => {
			const branch = { ...abc(OpCode.JMP, 0, 0, 0), format: 'AsBx' as const };
			words.push(branch);
			return branch;
		};
		if (operation === NumericOperation.Divide) {
			placePairs();
			// Keep both original pairs intact until all unknown tags have passed.
			const misses: Instruction[] = [];
			for (const [tag, type] of [[base + 2, left], [base + 4, right]]) {
				if (type === SsaValueType.Integer || type === SsaValueType.Float) continue;
				words.push(abc(OpCode.IEQ, 1, tag, float, RK_B | RK_C));
				const isFloat = jump();
				words.push(abc(OpCode.IEQ, 0, tag, integer, RK_B | RK_C));
				misses.push(jump());
				isFloat.target = words.length;
			}
			for (const [payload, type] of [[base + 1, left], [base + 3, right]]) {
				if (type === SsaValueType.Float) continue;
				if (type !== SsaValueType.Integer)
					words.push(abc(OpCode.IEQ, 1, payload + 1, integer, RK_B | RK_C));
				words.push(abc(OpCode.ITOF, payload, payload, 0));
			}
			words.push(abc(OpCode.FDIV, base, base + 1, base + 3, RK_B | RK_C));
			const done = jump();
			for (const miss of misses) miss.target = words.length;
			words.push({ ...abc(CallOperation.Call, base, encodeFixedValueCount(4), encodeFixedValueCount(1)), softwareCall: entry });
			done.target = words.length;
			words.push(abc(OpCode.MOV, row.a, base, ValueMoveKind.FloatFromBits));
		} else {
			let done: Instruction | undefined;
			if ((left & SsaValueType.Integer) !== 0 && (right & SsaValueType.Integer) !== 0) {
				const misses: Instruction[] = [];
				for (const [operand, type] of [[row.b, left], [row.c, right]]) {
					if (type === SsaValueType.Integer) continue;
					const source = load(operand, base);
					words.push(abc(OpCode.MOV, base, source, ValueMoveKind.Tag),
						abc(OpCode.IEQ, 0, base, integer, RK_B | RK_C));
					misses.push(jump());
				}
				const opcode = operation === NumericOperation.Modulus ? OpCode.MOD
					: operation === NumericOperation.FloorDivide ? OpCode.FLOORDIV : operation;
				words.push(abc(opcode, row.a, row.b, row.c, row.rkMask));
				if (opcode === OpCode.MOD || opcode === OpCode.FLOORDIV)
					words.push(abc(OpCode.MOV, row.a, row.a, ValueMoveKind.Payload));
				done = jump();
				for (const miss of misses) miss.target = words.length;
			}
			placePairs();
			words.push({ ...abc(CallOperation.Call, base, encodeFixedValueCount(4), encodeFixedValueCount(2)), softwareCall: entry },
				abc(OpCode.MOV, row.a, base, ValueMoveKind.Copy),
				abc(OpCode.IEQ, 1, base + 1, float, RK_B | RK_C),
				abc(OpCode.MOV, row.a, base, ValueMoveKind.FloatFromBits));
			if (done !== undefined) done.target = words.length;
		}
		stackEnd = base + 5;
	}
	return { words, stackEnd };
}


export function lowerWordComparison(
	row: Instruction, left: SsaValueType, right: SsaValueType, base: number,
	lookup: (symbol: ProgramFunctionSymbol) => Instruction['softwareCall'],
	tagOperand: (tag: ValueTag) => number,
): { words: Instruction[]; stackEnd: number } {
	const equality = row.op === NumericOperation.Equal;
	const words: Instruction[] = [];
	const abc = (op: Instruction['op'], a: number, b: number, c: number, rkMask = 0): Instruction =>
		({ ...row, op, a, b, c, rkMask });
	const materialize = (operand: number, destination: number): number => {
		if (operand >= 0) return operand;
		words.push({ ...abc(OpCode.LOADK, destination, -1 - operand, 0), format: 'ABx' });
		return destination;
	};
	const zero = tagOperand(ValueTag.Nil);
	if (equality && (left === SsaValueType.Nil || right === SsaValueType.Nil)) {
		const operand = materialize(left === SsaValueType.Nil ? row.c : row.b, base);
		words.push(abc(OpCode.MOV, base, operand, ValueMoveKind.Tag),
			abc(OpCode.IEQ, row.a, base, zero, RK_C));
		return { words, stackEnd: base + 1 };
	} else {
		const entry = lookup(equality ? STOCK_EQUAL : STOCK_ORDER);
		if (entry === undefined) throw new Error('Dynamic comparison requires the linked BIOS comparison routine.');
		const inclusive = row.op === NumericOperation.LessEqual;
		let matched: Instruction | undefined, skipped: Instruction | undefined;
		if ((left & SsaValueType.Integer) !== 0 && (right & SsaValueType.Integer) !== 0) {
			const misses: Instruction[] = [];
			const integer = tagOperand(ValueTag.Integer);
			for (const [operand, type] of [[row.b, left], [row.c, right]]) {
				if (type === SsaValueType.Integer) continue;
				const source = materialize(operand, base);
				const miss = { ...abc(OpCode.JMP, 0, 0, 0), format: 'AsBx' as const };
				words.push(abc(OpCode.MOV, base, source, ValueMoveKind.Tag),
					abc(OpCode.IEQ, 0, base, integer, RK_B | RK_C), miss);
				misses.push(miss);
			}
			matched = { ...abc(OpCode.JMP, 0, 0, 0), format: 'AsBx' as const };
			skipped = { ...matched };
			words.push(abc(equality ? OpCode.IEQ : inclusive ? OpCode.ILE : OpCode.ILT, row.a, row.b, row.c, row.rkMask),
				matched, skipped);
			for (const miss of misses) miss.target = words.length;
		}
		for (const [register, operand] of [[base + 1, row.b], [base + 3, row.c]]) {
			const source = materialize(operand, register);
			words.push(abc(OpCode.MOV, register + 1, source, ValueMoveKind.Tag),
				abc(OpCode.MOV, register, source, ValueMoveKind.Payload));
		}
		// The shared ordering entry owns String, float and mixed comparison.
		words.push({ ...abc(OpCode.KSMI, base + 5, +inclusive | (row.numericOrderOnly ? 2 : 0), 0), format: 'ABx' },
			{ ...abc(CallOperation.Call, base, encodeFixedValueCount(5), encodeFixedValueCount(1)), softwareCall: entry });
		words.push(abc(OpCode.IEQ, +(row.a === 0), base, zero, RK_B | RK_C));
		if (matched !== undefined) {
			const slowMatch = { ...matched };
			words.push(slowMatch);
			skipped!.target = words.length;
			// The comparison's only observable result is whether its next
			// instruction runs. Keep that skip at the expansion's boundary,
			// where the ordinary expansion pass guards a wider successor.
			words.push(abc(OpCode.IEQ, 0, zero, zero, RK_B | RK_C));
			matched.target = slowMatch.target = words.length;
		}
		return { words, stackEnd: base + 6 };
	}
}


export function lowerDynamicNegate(row: Instruction, base: number, target: Instruction['softwareCall'], float: number): Instruction[] {
	if (target === undefined) throw new Error('Numeric negation requires the linked BIOS word routine.');
	return [
		{ ...row, op: OpCode.MOV, a: base + 1, c: ValueMoveKind.Payload },
		{ ...row, op: OpCode.MOV, a: base + 2, c: ValueMoveKind.Tag },
		{ ...row, op: CallOperation.Call, a: base, b: encodeFixedValueCount(2), c: encodeFixedValueCount(2), softwareCall: target },
		{ ...row, op: OpCode.MOV, b: base, c: ValueMoveKind.Copy },
		{ ...row, op: OpCode.IEQ, a: 1, b: base + 1, c: float, rkMask: RK_B | RK_C },
		{ ...row, op: OpCode.MOV, b: base, c: ValueMoveKind.FloatFromBits },
	];
}

export function lowerBinary32Store(row: Instruction, type: SsaValueType, base: number,
	entry: Instruction['softwareCall']): { words: Instruction[]; stackEnd: number } {
	const abc = (op: Instruction['op'], a: number, b: number, c: number): Instruction => ({
		...row, op, a, b, c, format: 'ABC', rkMask: 0, disp: undefined,
	});
	const store: Instruction = { ...row, a: base, c: MemoryAccessKind.U32LE };
	if (type === SsaValueType.Integer)
		return { words: [abc(OpCode.ITOF, base, row.a, 0), store], stackEnd: base + 1 };
	if (entry === undefined) throw new Error('Binary32 conversion requires the linked BIOS number encoder.');
	return {
		words: [
			abc(OpCode.MOV, base + 1, row.a, ValueMoveKind.Payload),
			abc(OpCode.MOV, base + 2, row.a, ValueMoveKind.Tag),
			{ ...abc(CallOperation.Call, base, encodeFixedValueCount(2), encodeFixedValueCount(1)), softwareCall: entry },
			store,
		],
		stackEnd: base + 3,
	};
}


const bitwiseOpcodes = {
	[NumericOperation.BitwiseNot]: OpCode.BNOT,
	[NumericOperation.BitwiseAnd]: OpCode.BAND,
	[NumericOperation.BitwiseOr]: OpCode.BOR,
	[NumericOperation.BitwiseXor]: OpCode.BXOR,
	[NumericOperation.ShiftLeft]: OpCode.SHL,
	[NumericOperation.ShiftRight]: OpCode.SHR,
};

export function isWordBitwise(op: InstructionOperation): op is keyof typeof bitwiseOpcodes {
	return op >= NumericOperation.BitwiseNot && op <= NumericOperation.ShiftRight;
}

export function lowerWordBitwise(row: Instruction & { op: keyof typeof bitwiseOpcodes },
	left: SsaValueType, right: SsaValueType, base: number,
	lookup: (symbol: ProgramFunctionSymbol) => Instruction['softwareCall'], tagOperand: (tag: ValueTag) => number,
): { words: Instruction[]; stackEnd: number } {
	const opcode = bitwiseOpcodes[row.op];
	const words: Instruction[] = [];
	let stackEnd = base;
	const abc = (op: InstructionOperation, a: number, b: number, c: number, rkMask = 0): Instruction =>
		({ ...row, op, a, b, c, rkMask });
	const coerce = (operand: number, type: SsaValueType, slot: number): number => {
		if (type === SsaValueType.Integer) return operand;
		const entry = lookup(STOCK_REQUIRE_INTEGER);
		if (entry === undefined) throw new Error('Bitwise coercion requires the linked BIOS integer entry.');
		const call = base + 2;
		const source = operand >= 0 ? operand : call + 1;
		if (operand < 0) words.push({ ...abc(OpCode.LOADK, source, -1 - operand, 0), format: 'ABx' });
		words.push(abc(OpCode.MOV, call + 2, source, ValueMoveKind.Tag));
		let done: Instruction | undefined;
		if (type & SsaValueType.Integer) {
			const miss = { ...abc(OpCode.JMP, 0, 0, 0), format: 'AsBx' as const };
			done = { ...miss };
			words.push(abc(OpCode.IEQ, 0, call + 2, tagOperand(ValueTag.Integer), RK_B | RK_C),
				miss, abc(OpCode.MOV, slot, source, ValueMoveKind.Copy), done);
			miss.target = words.length;
		}
		words.push(abc(OpCode.MOV, call + 1, source, ValueMoveKind.Payload),
			{ ...abc(CallOperation.Call, call, encodeFixedValueCount(2), encodeFixedValueCount(1)), softwareCall: entry },
			abc(OpCode.MOV, slot, call, ValueMoveKind.Copy));
		if (done !== undefined) done.target = words.length;
		stackEnd = call + 3;
		return slot;
	};
	const b = coerce(row.b, left, base);
	const c = opcode === OpCode.BNOT ? 0 : coerce(row.c, right, base + 1);
	words.push(abc(opcode, row.a, b, c, row.rkMask));
	return { words, stackEnd };
}
