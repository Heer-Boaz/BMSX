import { INSTRUCTION_BYTES } from '../../spec/blua32/instruction_format';
import { COP0_EXEC, COP0_STATUS, cop0FieldImplemented } from '../../spec/blua32/cop0';
import { OpCode, OPCODE_SCALAR_REGISTER_READS, OPCODE_WRITES_REGISTER_A,
	REGISTER_OPERAND_A, REGISTER_OPERAND_B, REGISTER_OPERAND_C } from '../../spec/blua32/opcode';
import { compiledBlockEndsBlock, type CompiledBlockSource } from './compiled_block';
import { DispatchOp } from './execution_image';

/** Logical live-in Values, not a simulation of the JavaScript engine's registers. */
export type JavaScriptRegisterPlan = {
	readonly entry: Map<number, boolean>;
	readonly outputs: ReadonlySet<number>;
};

// Semantic-only exits consume their own operands after generated code leaves.
function generatedRegisterReads(op: OpCode, b: number): number {
	switch (op) {
		case OpCode.CALL: case OpCode.CONCAT: case OpCode.ITERN: return 0;
		case OpCode.MTC0: return b === COP0_EXEC ? 0 : REGISTER_OPERAND_A;
		default: return OPCODE_SCALAR_REGISTER_READS[op];
	}
}

export function fixedRegisterWrites(op: OpCode, b: number): number {
	switch (op) {
		case OpCode.NEWT: case OpCode.TDUP: case OpCode.FORLOOP: return 1;
		case OpCode.LOADNIL: return b;
		case OpCode.VARARG: return b === 0 ? 0 : b - 1;
		case OpCode.SELF: return 2;
		case OpCode.MFC0: return cop0FieldImplemented(b) ? 1 : 0;
		default: return OPCODE_WRITES_REGISTER_A[op] === 0 || compiledBlockEndsBlock(op, b) ? 0 : 1;
	}
}

export function planRegionRegisters(plans: readonly CompiledBlockSource[]) {
	const candidates = new Set<number>();
	let requiredSlots = 0;
	let requiredCaptures = 0;
	for (const { decoded, firstWord, endWord } of plans) for (let word = firstWord; word < endWord; ++word) {
		const op = decoded.ops[word], a = decoded.a[word], b = decoded.b[word], c = decoded.c[word];
		const flags = generatedRegisterReads(op, b);
		if (op === OpCode.FORPREP || op === OpCode.FORLOOP) { candidates.add(a); candidates.add(a + 1); candidates.add(a + 2); }
		if (op === OpCode.ISNEXT) { candidates.add(a - 3); candidates.add(a - 2); candidates.add(a - 1); }
		if (flags & REGISTER_OPERAND_A) candidates.add(a);
		if ((flags & REGISTER_OPERAND_B) && b >= 0) candidates.add(b);
		if ((flags & REGISTER_OPERAND_C) && c >= 0) candidates.add(c);
		requiredSlots = Math.max(requiredSlots, decoded.requiredSlots[word]);
		// Native word stores complete the full range; the bus replay can
		// instead commit its valid prefix before a source-window fault.
		if (op === OpCode.STORE_MEM_WORDS && c !== 0)
			requiredSlots = Math.max(requiredSlots, a + c);
		// Fixed VARARG can grow on the scalar route; generated copies require
		// the destination window to already exist.
		if (op === OpCode.VARARG && b > 1) requiredSlots = Math.max(requiredSlots, a + b - 1);
		if (op === OpCode.GETUP || op === OpCode.SETUP) requiredCaptures = Math.max(requiredCaptures, b + 1);
	}
	for (const slot of candidates) requiredSlots = Math.max(requiredSlots, slot + 1);
	for (const plan of plans) if (plan.record) for (const r of plan.record.operands) if (r >= 0) {
		candidates.add(r); requiredSlots = Math.max(requiredSlots, r + 1);
	}
	const entries = new Map(plans.map((plan, index) => [plan.pc, index]));
	const uses = plans.map(() => new Set<number>()), defs = plans.map(() => new Set<number>());
	const lastWords: number[] = [];
	const successors = plans.map(() => new Set<number>());
	for (let index = 0; index < plans.length; ++index) {
		const plan = plans[index], use = uses[index], def = defs[index];
		const decoded = plan.decoded;
		const read = (register: number) => { if (register >= 0 && !def.has(register)) use.add(register); };
		const define = (register: number) => { if (candidates.has(register)) def.add(register); };
		let finalWord = plan.firstWord;
		for (let word = plan.firstWord; word < plan.endWord; ++word) {
			finalWord = word;
			const op = decoded.ops[word], a = decoded.a[word], b = decoded.b[word], c = decoded.c[word];
			const flags = generatedRegisterReads(op, b);
			if (op === OpCode.FORPREP || op === OpCode.FORLOOP) { read(a); read(a + 1); read(a + 2); }
			if (op === OpCode.ISNEXT) { read(a - 3); read(a - 2); read(a - 1); }
			if (flags & REGISTER_OPERAND_A) read(a);
			if (flags & REGISTER_OPERAND_B) read(b);
			if (flags & REGISTER_OPERAND_C) read(c);
			if (op === OpCode.STORE_MEM_WORDS && c !== 0)
				for (const register of candidates) if (register >= a && register < a + c) read(register);
			if (op === OpCode.ISNEXT) { define(a - 1); define(a); }
			if (op === OpCode.TDUP && plan.record) for (const r of plan.record.operands) read(r);
			const writes = fixedRegisterWrites(op, b);
			if (writes === 1) define(a);
			else if (writes !== 0) for (const register of candidates)
				if (register >= a && register < a + writes) define(register);
			// Open VARARG can copy zero values: its suffix remains live-in.
		}
		lastWords.push(finalWord);
		const addSuccessor = (pc: number) => {
			const target = entries.get(pc);
			if (target !== undefined) successors[index].add(target);
		};
		const nextPc = (plan.pc + ((plan.record?.end ?? plan.endWord) - plan.firstWord) * INSTRUCTION_BYTES) >>> 0;
		if (plan.fallthrough) successors[index].add(index + 1);
		else switch (decoded.ops[finalWord]) {
			case OpCode.HALT: case OpCode.CALL: case OpCode.RET:
			case OpCode.CLOSURE: case OpCode.CONCAT: case OpCode.CONCATN: case OpCode.RFE: case OpCode.ITERN: break;
			case OpCode.MTC0:
				if (decoded.b[finalWord] !== COP0_EXEC && decoded.b[finalWord] !== COP0_STATUS) addSuccessor(nextPc);
				break;
			case OpCode.JMP: case OpCode.ISNEXT: addSuccessor(decoded.bx[finalWord]); break;
			case OpCode.FORPREP: case OpCode.FORLOOP: case OpCode.ITERL: case OpCode.JMPIF: case OpCode.JMPIFNOT:
				addSuccessor(decoded.bx[finalWord]); addSuccessor(nextPc); break;
			case OpCode.EQ: case OpCode.LT: case OpCode.LE:
				if (plan.skippedInstructionWidth !== 0) {
					addSuccessor((nextPc + plan.skippedInstructionWidth * INSTRUCTION_BYTES) >>> 0);
					if (plan.endWord < decoded.ops.length && decoded.ops[plan.endWord] === OpCode.JMP && decoded.a[plan.endWord] === 0
						&& (decoded.code.words[plan.endWord] & 0xff) !== DispatchOp.Observe) {
						addSuccessor(decoded.bx[plan.endWord]); break;
					}
				}
				addSuccessor(nextPc); break;
			default: addSuccessor(nextPc); break;
		}
	}
	const live = uses.map(use => new Set(use));
	let changed: boolean;
	do {
		changed = false;
		for (let index = plans.length - 1; index >= 0; --index) for (const target of successors[index]) {
			for (const register of live[target]) if (!defs[index].has(register) && !live[index].has(register)) {
				live[index].add(register); changed = true;
			}
		}
	} while (changed);
	const written = plans.map(() => new Set<number>());
	const writes = written.map((entry, index) => [entry, defs[index]]);
	do {
		changed = false;
		for (let index = 0; index < plans.length; ++index) for (const target of successors[index]) {
			for (const set of writes[index]) for (const register of set) if (!written[target].has(register)) {
				written[target].add(register); changed = true;
			}
		}
	} while (changed);
	const blocks = live.map((registers, index) => {
		const outputs = new Set<number>();
		for (const target of successors[index]) for (const register of live[target])
			if (defs[index].has(register)) outputs.add(register);
		// Dirty is a conservative entry contract, not permission to discard dead
		// raw state. Output locals become valid only at their actual definitions.
		return { entry: new Map([...registers].map(register => [register, written[index].has(register)])), outputs };
	});
	return { requiredSlots, requiredCaptures, blocks, entries, successors, defs, lastWords };
}
