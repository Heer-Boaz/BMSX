import { SCALAR_BUILTINS } from '../builtins/scalar';
import { BuiltinFunctionId, BUILTIN_CYCLES } from 'bmsx-spec/blua32/builtin';
import {
	BC_ARITH_COUNT, BC_ARITH_OPERATIONS, BC_CYCLES, BC_LOAD_FIRST, BC_STORE_FIRST, Bc, TNEW_ARRAY_BITS, TNEW_ARRAY_MAX,
} from 'bmsx-spec/blua32/bytecode';
import {
	LUA_FAULT_REASON_GLOBAL_DEFINED, CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE, cop0FieldImplemented, COP0_EXEC,
} from 'bmsx-spec/blua32/cop0';
import { INSTRUCTION_JUMP_BIAS } from 'bmsx-spec/blua32/instruction_format';
import { MemoryAccessKind, MEMORY_ACCESS_KIND_ALIGNMENT_MASKS } from 'bmsx-spec/blua32/memory_access_kind';
import { NumericOrder } from 'bmsx-spec/blua32/numeric';
import { OpCode } from 'bmsx-spec/blua32/opcode';
import { ValueTag, valuePayload, valueFromTag, valueTag } from 'bmsx-spec/blua32/value';
import { CART_ROM_BASE, RAM_BASE } from 'bmsx-spec/bmsx/memory_map';
import type { CPU } from '../cpu';
import { LuaExecutionError } from '../errors';
import { FRAME_MARK, frameVarargWord, type CallFrame } from '../frames/call_state';
import * as Closure from '../frames/closure';
import * as Upvalue from '../frames/upvalue';
import { MM_EQUAL, TableLookupStatus } from '../values/table';
import { valueBuiltinFunction, valueString, valueInteger, valueIsNumber, compareNumbers, valuesEqual } from '../values/value';
import { integerOperand, wordOperand, valueArithmetic, valueNegate } from '../values/value_arithmetic';
import { executeCall, executeReturn, executeVararg, enterLuaCall, leaveLuaCall } from './calls';
import { closeScope, registerClosingSlot } from './close';
import { DEFERRED_COMPARISON, executeDeferredComparison, executeArithmetic } from './comparison';
import { executeConcat } from './concat';
import { executeControlWrite } from './control';
import { completeEntry } from './dispatch';
import { executeMemoryLoad, executeMemoryStore, executeWordStores } from './memory';
import { prepareNumericFor, advanceNumericFor } from './numeric_for';
import { executeLength, executeSetMulti, finishTableRead, prepareTableCall, storeTableIndex } from './table_ops';

// The operators of POW..SAR in opcode order; SHLI..SARI name the shifts from SHL on.
const VV_OPERATIONS: readonly OpCode[] = [OpCode.POW, OpCode.BAND, OpCode.BOR, OpCode.BXOR, OpCode.SHL, OpCode.SHR, OpCode.SAL, OpCode.SAR];

// Like LuaJIT saving BASE and PC before entering the runtime (vm_arm.dasc), publish the live
// window here, not on every Lua-to-Lua transfer. `ip` is the word index after the issuing
// instruction: the instruction in the runtime is the word before the published PC, so a
// handler that can fault publishes before it transfers (C++ CPU::publishScalarFrontier).
function publishScalarFrontier(cpu: CPU, frame: CallFrame, ip: number, budget: number): void {
	const thread = frame.thread;
	cpu.instructionBudgetRemaining = budget;
	if (frame.stackBase !== thread.base || frame.stackBase + frame.registers.capacity() !== thread.stackTop) thread.enterFrame(frame);
	frame.pc = ip * 4;
}

/**
 * The dispatch loop (C++ CPU::runLoop with interpreter/opcodes.inl; shaped after LuaJIT's
 * vm_arm.dasc). It executes the prototype's own words in guest memory: `ip` is LuaJIT's PC as a
 * word index, `k` its KBASE (kgc entries below, kn Values from it on) and `registers` its BASE.
 * Bytecode is trusted, as LuaJIT trusts lj_parse.c: no operand is checked.
 *
 * Before any helper that can fault, allocate, call out or move the stack the frontier is
 * published; a helper that keeps control in this frame is followed by a resume, any other by a
 * return to the grant loop. True: a hook stopped the run before its word.
 */
export function executeCode(cpu: CPU, frame: CallFrame, systemRomEnd: number, cartRomEnd: number): true | undefined {
	const memory = cpu.memory, words = memory.guestWords, bytes = memory.guestBytes;
	const registers = frame.registers, thread = frame.thread, slots = thread.stackRegisters;
	const globals = cpu.globalBank, systemGlobals = cpu.systemGlobalBank, tables = cpu.gc.tables, strings = cpu.stringPool;
	let ip = frame.pc >>> 2, k = Closure.protoK(words, frame.functionPc);
	// pending: the loop holds unpublished state. keep: no exit was requested (a pending final
	// mark leaves before the next word issues, as lj_dispatch_update swaps the dispatch table).
	let pending = true, keep = true;
	// The grant of this loop (C++ rule 8): cpu.instructionBudgetRemaining is its published copy,
	// stored with the frontier and loaded again where a helper hands control back.
	let budget = cpu.instructionBudgetRemaining;
	// lj_dispatch_update: a switch has no dispatch row to swap (C++ switch builds).
	const hooked = cpu.hooked;
	try {
		for (;;) {
			// lj_vm_inshook: lj_dispatch_ins sees the frontier in front of the word, which
			// then issues (C++ DISPATCH_HOOK).
			if (hooked) {
				publishScalarFrontier(cpu, frame, ip, budget);
				if (cpu.dispatchIns(frame)) return true;
				budget = cpu.instructionBudgetRemaining;
			}
			const word = words[ip++], op = word & 0xff, a = (word >>> 8) & 0xff;
			budget -= BC_CYCLES[op];
			switch (op) {
			// BC_ISLT .. BC_ISNEN: the comparison decides the JMP that follows it. One issue: the
			// JMP word is neither dispatched nor charged. The negated form is the opcode + 1.
			case Bc.ISLT: case Bc.ISGE: case Bc.ISLE: case Bc.ISGT:
			case Bc.ISEQV: case Bc.ISNEV: case Bc.ISEQS: case Bc.ISNES: case Bc.ISEQN: case Bc.ISNEN: {
				const d = word >>> 16, left = registers.get(a), expected = (op & 1) === 0;
				const right = op <= Bc.ISNEV ? registers.get(d)
					: op <= Bc.ISNES ? valueString(words[k - 1 - d]) : valueFromTag(words[k + 2 * d + 1], words[k + 2 * d]);
				let taken = DEFERRED_COMPARISON;
				if (op >= Bc.ISEQV) {
					const equal = valuesEqual(left, right);
					if (equal || valueTag(left) !== ValueTag.Table || valueTag(right) !== ValueTag.Table
						|| !(tables.fastMetatable(valuePayload(left), MM_EQUAL) || tables.fastMetatable(valuePayload(right), MM_EQUAL))) taken = +(equal === expected);
				} else if (valueIsNumber(left) && valueIsNumber(right)) {
					const order = compareNumbers(left, right);
					taken = +((op <= Bc.ISGE ? order === NumericOrder.Less : order <= NumericOrder.Equal) === expected);
				}
				if (taken === DEFERRED_COMPARISON) {
					publishScalarFrontier(cpu, frame, ip, budget); pending = false;
					taken = executeDeferredComparison(cpu, left, right, op);
					if (taken === DEFERRED_COMPARISON) return;
					pending = true; budget = cpu.instructionBudgetRemaining;
					if (cpu.gc.finalMarkPending()) keep = false;
				}
				ip += taken ? 1 + (words[ip] >>> 16) - INSTRUCTION_JUMP_BIAS : 1;
				break;
			}
			// BC_ISEQP / BC_ISNEP: D is the primitive's tag. No metamethod applies.
			case Bc.ISEQP: case Bc.ISNEP: {
				const taken = (registers.getTag(a) === (word >>> 16)) === (op === Bc.ISEQP);
				ip += taken ? 1 + (words[ip] >>> 16) - INSTRUCTION_JUMP_BIAS : 1;
				break;
			}
			// BC_ISTC / BC_ISFC copy D to A when the jump is taken; BC_IST / BC_ISF only test.
			case Bc.ISTC: case Bc.ISFC: case Bc.IST: case Bc.ISF: {
				const d = word >>> 16;
				const taken = registers.isTruthy(d) === (op === Bc.ISTC || op === Bc.IST);
				if (taken && op <= Bc.ISFC) registers.copySlot(a, d);
				ip += taken ? 1 + (words[ip] >>> 16) - INSTRUCTION_JUMP_BIAS : 1;
				break;
			}
			case Bc.MOV: registers.copySlot(a, word >>> 16); break;
			case Bc.NOT: registers.setBoolean(a, !registers.isTruthy(word >>> 16)); break;
			case Bc.UNM: case Bc.BNOT: {
				const operand = registers.get(word >>> 16);
				if (valueIsNumber(operand)) {
					registers.set(a, op === Bc.UNM ? valueNegate(operand) : valueInteger(~integerOperand(operand)));
					break;
				}
				publishScalarFrontier(cpu, frame, ip, budget); pending = false;
				if (executeArithmetic(cpu, frame, op === Bc.UNM ? OpCode.UNM : OpCode.BNOT, a, operand, operand)) return;
				pending = true; budget = cpu.instructionBudgetRemaining;
				if (cpu.gc.finalMarkPending()) keep = false;
				break;
			}
			case Bc.LEN: {
				const source = word >>> 16;
				if (registers.getTag(source) === ValueTag.String) {
					registers.setInteger(a, strings.byteLength(registers.getStringId(source)));
					break;
				}
				publishScalarFrontier(cpu, frame, ip, budget); pending = false;
				if (executeLength(cpu, frame, a, source)) return;
				pending = true; budget = cpu.instructionBudgetRemaining;
				if (cpu.gc.finalMarkPending()) keep = false;
				break;
			}
			// Arithmetic in its three operand kinds (lj_bc.h ADDVN/ADDNV/ADDVV): A = B op kn(C),
			// A = kn(C) op B, A = B op C.
			case Bc.ADDVN: case Bc.SUBVN: case Bc.MULVN: case Bc.DIVVN: case Bc.MODVN: case Bc.IDIVVN:
			case Bc.ADDNV: case Bc.SUBNV: case Bc.MULNV: case Bc.DIVNV: case Bc.MODNV: case Bc.IDIVNV:
			case Bc.ADDVV: case Bc.SUBVV: case Bc.MULVV: case Bc.DIVVV: case Bc.MODVV: case Bc.IDIVVV:
			case Bc.POW: case Bc.BAND: case Bc.BOR: case Bc.BXOR: case Bc.SHL: case Bc.SHR: case Bc.SAL: case Bc.SAR: {
				const b = word >>> 24, c = (word >>> 16) & 0xff, constant = op < Bc.ADDVV;
				// Two Integers add, subtract, multiply and combine their bits as words.
				integers: if (registers.getTag(b) === ValueTag.Integer && (constant ? words[k + 2 * c + 1] : registers.getTag(c)) === ValueTag.Integer) {
					const x = registers.getInteger(b), y = constant ? words[k + 2 * c] : registers.getInteger(c);
					switch (op) {
						case Bc.ADDVN: case Bc.ADDNV: case Bc.ADDVV: registers.setInteger(a, x + y); break;
						case Bc.SUBVN: case Bc.SUBVV: registers.setInteger(a, x - y); break;
						case Bc.SUBNV: registers.setInteger(a, y - x); break;
						case Bc.MULVN: case Bc.MULNV: case Bc.MULVV: registers.setInteger(a, Math.imul(x, y)); break;
						case Bc.BAND: registers.setInteger(a, x & y); break;
						case Bc.BOR: registers.setInteger(a, x | y); break;
						case Bc.BXOR: registers.setInteger(a, x ^ y); break;
						default: break integers;
					}
					break;
				}
				const variable = registers.get(b);
				const other = constant ? valueFromTag(words[k + 2 * c + 1], words[k + 2 * c]) : registers.get(c);
				const swapped = op >= Bc.ADDNV && op < Bc.ADDVV, left = swapped ? other : variable, right = swapped ? variable : other;
				const operation = op < Bc.POW ? BC_ARITH_OPERATIONS[(op - Bc.ADDVN) % BC_ARITH_COUNT] : VV_OPERATIONS[op - Bc.POW];
				if (valueIsNumber(left) && valueIsNumber(right)) { registers.set(a, valueArithmetic(operation, left, right)); break; }
				// A non-Number operand takes the CPU's arithmetic operation: string coercion, the
				// event metamethod or the fault (lvm.c luaT_trybinTM).
				publishScalarFrontier(cpu, frame, ip, budget); pending = false;
				if (executeArithmetic(cpu, frame, operation, a, left, right)) return;
				pending = true; budget = cpu.instructionBudgetRemaining;
				if (cpu.gc.finalMarkPending()) keep = false;
				break;
			}
			// BC_SHLI .. BC_SARI: a shift by the literal count C, 0..31. An integer
			// shifts; any other operand takes the operation with the count C.
			case Bc.SHLI: case Bc.SHRI: case Bc.SALI: case Bc.SARI: {
				const b = word >>> 24, c = (word >>> 16) & 0xff;
				if (registers.getTag(b) === ValueTag.Integer) {
					const value = registers.getInteger(b);
					registers.setInteger(a, op === Bc.SHRI ? (value >>> c) | 0 : op === Bc.SARI ? value >> c : value << c);
					break;
				}
				const left = registers.get(b), right = valueInteger(c), operation = VV_OPERATIONS[op - Bc.SHLI + Bc.SHL - Bc.POW];
				if (valueIsNumber(left)) { registers.set(a, valueArithmetic(operation, left, right)); break; }
				publishScalarFrontier(cpu, frame, ip, budget); pending = false;
				if (executeArithmetic(cpu, frame, operation, a, left, right)) return;
				pending = true; budget = cpu.instructionBudgetRemaining;
				if (cpu.gc.finalMarkPending()) keep = false;
				break;
			}
			// BC_IDIVP2: A = B // 2^C. An integer shifts; any other operand divides.
			case Bc.IDIVP2: {
				const b = word >>> 24, c = (word >>> 16) & 0xff;
				if (registers.getTag(b) === ValueTag.Integer) { registers.setInteger(a, registers.getInteger(b) >> c); break; }
				const left = registers.get(b), right = valueInteger(1 << c);
				if (valueIsNumber(left)) { registers.set(a, valueArithmetic(OpCode.FLOORDIV, left, right)); break; }
				publishScalarFrontier(cpu, frame, ip, budget); pending = false;
				if (executeArithmetic(cpu, frame, OpCode.FLOORDIV, a, left, right)) return;
				pending = true; budget = cpu.instructionBudgetRemaining;
				if (cpu.gc.finalMarkPending()) keep = false;
				break;
			}
			// BC_CAT: A = B .. ~ .. C.
			case Bc.CAT:
				publishScalarFrontier(cpu, frame, ip, budget); pending = false;
				if (executeConcat(cpu, frame, a, word >>> 24, (word >>> 16) & 0xff)) return;
				pending = true; budget = cpu.instructionBudgetRemaining;
				if (cpu.gc.finalMarkPending()) keep = false;
				break;
			case Bc.KSTR: registers.setString(a, words[k - 1 - (word >>> 16)]); break;
			case Bc.KSHORT: registers.setInteger(a, word >> 16); break;
			case Bc.KNUM: {
				const at = k + 2 * (word >>> 16);
				registers.setEncoded(a, words[at + 1], words[at]);
				break;
			}
			case Bc.KPRI: registers.setPrimitive(a, word >>> 16); break;
			// BC_KNIL: A through D.
			case Bc.KNIL: registers.clear((word >>> 16) - a + 1, a); break;
			case Bc.UGET: Upvalue.loadInto(memory, Closure.captureAddress(memory, registers.getPayload(-1), word >>> 16), registers, a); break;
			// BC_USETV/S/N/P: upvalue A takes a register, a string, a number or a primitive.
			case Bc.USETV: case Bc.USETS: case Bc.USETN: case Bc.USETP: {
				const d = word >>> 16, cell = Closure.captureAddress(memory, registers.getPayload(-1), a);
				if (op === Bc.USETV) Upvalue.store(cpu.gc, cell, registers.getTag(d), registers.getPayload(d));
				else if (op === Bc.USETS) Upvalue.store(cpu.gc, cell, ValueTag.String, words[k - 1 - d]);
				else if (op === Bc.USETN) Upvalue.store(cpu.gc, cell, words[k + 2 * d + 1], words[k + 2 * d]);
				else Upvalue.store(cpu.gc, cell, d, 0);
				break;
			}
			case Bc.UCLO:
				if (thread.hasScopeExitWork(frame.stackBase + a)) {
					thread.closeUpvalues(frame.stackBase + a);
					if (thread.closingIndex(frame.stackBase, a) >= 0) {
						// The __close returns to this word: it closes the next value, or jumps.
						publishScalarFrontier(cpu, frame, ip, budget); pending = false;
						closeScope(cpu, frame);
						return;
					}
				}
				ip += (word >>> 16) - INSTRUCTION_JUMP_BIAS;
				break;
			// BC_FNEW: the child prototype is a kgc entry.
			case Bc.FNEW:
				publishScalarFrontier(cpu, frame, ip, budget); pending = false;
				cpu.newLuaFunction(words[k - 1 - (word >>> 16)], frame, a);
				pending = true; budget = cpu.instructionBudgetRemaining;
				if (cpu.gc.finalMarkPending()) keep = false;
				break;
			// BC_TNEW: D holds the array size and the hash size's log2.
			// BC_TDUP: copy the static table record that the kgc entry names.
			case Bc.TNEW: case Bc.TDUP: {
				const d = word >>> 16, hashBits = d >>> TNEW_ARRAY_BITS;
				publishScalarFrontier(cpu, frame, ip, budget); pending = false;
				registers.setTable(a, op === Bc.TNEW ? tables.create(d & TNEW_ARRAY_MAX, hashBits ? 1 << hashBits : 0)
					: tables.duplicate(tables.rom.template(words[k - 1 - d])));
				pending = true; budget = cpu.instructionBudgetRemaining;
				if (cpu.gc.finalMarkPending()) keep = false;
				break;
			}
			// BC_TGETV, BC_TGETS and BC_TGETB differ only in the source of the key: A = B[C].
			case Bc.TGETV: case Bc.TGETS: case Bc.TGETB: {
				const c = (word >>> 16) & 0xff;
				const key = op === Bc.TGETV ? registers.get(c) : op === Bc.TGETS ? valueString(words[k - 1 - c]) : valueInteger(c);
				const result = tables.lookup;
				tables.resolveIndex(registers.get(word >>> 24), key, result);
				if (result.status === TableLookupStatus.Resolved) { registers.set(a, result.value); break; }
				publishScalarFrontier(cpu, frame, ip, budget); pending = false;
				finishTableRead(cpu, key, result);
				return;
			}
			// BC_TSETV, BC_TSETS and BC_TSETB: B[key] = A.
			case Bc.TSETV: case Bc.TSETS: case Bc.TSETB: {
				const c = (word >>> 16) & 0xff, base = registers.get(word >>> 24), value = registers.get(a);
				const key = op === Bc.TSETV ? registers.get(c) : op === Bc.TSETS ? valueString(words[k - 1 - c]) : valueInteger(c);
				if (valueTag(base) === ValueTag.Table && tables.tryAssign(valuePayload(base), key, value, tables.lookup)) break;
				publishScalarFrontier(cpu, frame, ip, budget); pending = false;
				if (storeTableIndex(cpu, base, key, value, tables.lookup.slot)) return;
				pending = true; budget = cpu.instructionBudgetRemaining;
				if (cpu.gc.finalMarkPending()) keep = false;
				break;
			}
			// BC_TSETM: the MULTRES values from A go into table A-1 from array index kn(D).
			case Bc.TSETM:
				publishScalarFrontier(cpu, frame, ip, budget); pending = false;
				executeSetMulti(cpu, frame, a, words[k + 2 * (word >>> 16)]);
				pending = true; budget = cpu.instructionBudgetRemaining;
				if (cpu.gc.finalMarkPending()) keep = false;
				break;
			// vm_arm.dasc ins_call: the arguments lie above the callee in A. A Lua callee
			// continues at its bc[0]; anything else takes the runtime. BC_CALLM A,B,C / BC_CALLMT A,D: C or D
			// fixed arguments, then MULTRES more. BC_ITERN: a traversal position below A reads the table in
			// place; any other iterator is called through CALL's path (the word has CALL's B and C).
			case Bc.CALLM: case Bc.CALL: case Bc.CALLMT: case Bc.CALLT: case Bc.ITERN: {
				const b = word >>> 24, c = (word >>> 16) & 0xff;
				if (op === Bc.ITERN) {
					const tag = registers.getTag(a - 2);
					if (registers.getTag(a - 1) === ValueTag.KeyIndex && (tag === ValueTag.Table || tag === ValueTag.RomTable)) {
						const table = registers.getPayload(a - 2), position = registers.getPayload(a - 1), count = b - 1;
						const cursor = tag === ValueTag.Table
							? tables.nextStoredEntry(table, position, registers, a, count > 1)
							: tables.rom.nextStoredEntry(table, position, registers, a, count > 1);
						const placed = count > 1 && cursor !== 0 ? 2 : 1;
						if (count > placed) registers.clear(count - placed, a + placed);
						registers.setEncoded(a - 1, ValueTag.KeyIndex, cursor);
						// vm_IITERN: consume ITERL A directly if it can issue.
						if (keep && budget > 0 && ((word ^ words[ip]) & 0xffff) === (Bc.ITERN ^ Bc.ITERL)) {
							const next = words[ip++];
							budget -= BC_CYCLES[Bc.ITERL];
							if (cursor) { ip += (next >>> 16) - INSTRUCTION_JUMP_BIAS; }
						}
						break;
					}
					registers.copySlot(a + 2, a);
					registers.copySlot(a + 1, a - 2);
					registers.copySlot(a, a - 3);
				} else if (op === Bc.CALL && registers.getTag(a) === ValueTag.BuiltinFunction) {
					// fff_restv / fff_res: the result replaces the function. Growth needs the
					// published stack; ordinary padding stays in this window.
					const id = registers.getBuiltinFunctionId(a), scalar = SCALAR_BUILTINS[id];
					if (scalar) {
						const first = a + 1, argc = c - 1, pad = Math.max(b - 2, 0);
						if (first + Math.max(argc, pad) <= registers.capacity()) {
							budget -= BUILTIN_CYCLES[id];
							const result = scalar(cpu, registers, first, argc);
							if (b !== 1) registers.set(a, result);
							if (!b) frame.multres = 1;
							if (pad) registers.clear(pad, first);
							break;
						}
					}
				}
				const tail = op === Bc.CALLMT || op === Bc.CALLT;
				let nargs = op === Bc.CALLM ? c + frame.multres : op === Bc.CALLMT ? (word >>> 16) + frame.multres : op === Bc.CALLT ? (word >>> 16) - 1 : c - 1;
				if (registers.getTag(a) === ValueTag.Table) {
					publishScalarFrontier(cpu, frame, ip, budget);
					nargs = prepareTableCall(cpu, frame, a, nargs + 1) - 1;
					if (cpu.gc.finalMarkPending()) keep = false;
				}
				const entered = enterLuaCall(cpu, frame, a, nargs, tail ? 0 : (FRAME_MARK | (ip * 4)) >>> 0);
				if (entered) {
					ip = entered >>> 2;
					break;
				}
				publishScalarFrontier(cpu, frame, ip, budget); pending = false;
				executeCall(cpu, frame, word, nargs);
				return;
			}
			case Bc.VARG:
				publishScalarFrontier(cpu, frame, ip, budget); pending = false;
				executeVararg(cpu, frame, a, word >>> 24, (word >>> 16) & 0xff);
				pending = true; budget = cpu.instructionBudgetRemaining;
				if (cpu.gc.finalMarkPending()) keep = false;
				break;
			// Lua 5.5 OP_TFORPREP: the closing value goes below the control variable A.
			case Bc.ISNEXT: {
				const closing = registers.get(a);
				registers.copySlot(a, a - 1);
				registers.set(a - 1, closing);
				if (valueTag(closing) > ValueTag.False) {
					publishScalarFrontier(cpu, frame, ip, budget); pending = false;
					registerClosingSlot(cpu, frame, a - 1);
					pending = true; budget = cpu.instructionBudgetRemaining;
					if (cpu.gc.finalMarkPending()) keep = false;
				}
				ip += (word >>> 16) - INSTRUCTION_JUMP_BIAS;
				// Without a closing value, its slot can hold a traversal position.
				if (valueTag(closing) === ValueTag.Nil && registers.getTag(a) === ValueTag.Nil
					&& registers.get(a - 3) === valueBuiltinFunction(BuiltinFunctionId.Next)
					&& (registers.getTag(a - 2) === ValueTag.Table || registers.getTag(a - 2) === ValueTag.RomTable)) {
					registers.setEncoded(a - 1, ValueTag.KeyIndex, 0);
				}
				break;
			}
			// vm_arm.dasc BC_RET: `count` results from A.
			case Bc.RETM: case Bc.RET: case Bc.RET0: case Bc.RET1: {
				const count = op === Bc.RETM ? (word >>> 16) + frame.multres : op === Bc.RET ? (word >>> 16) - 1 : op - Bc.RET0;
				const resume = leaveLuaCall(cpu, frame, a, count);
				if (resume) {
					ip = resume >>> 2;
					k = Closure.protoK(words, frame.functionPc);
					break;
				}
				publishScalarFrontier(cpu, frame, ip, budget); pending = false;
				executeReturn(cpu, frame, a, count);
				return;
			}
			case Bc.FORI:
				if (!prepareNumericFor(registers, a, strings)) { ip += (word >>> 16) - INSTRUCTION_JUMP_BIAS; }
				break;
			case Bc.FORL:
				if (advanceNumericFor(registers, a)) { ip += (word >>> 16) - INSTRUCTION_JUMP_BIAS; }
				break;
			case Bc.ITERL:
				if (registers.getTag(a) !== ValueTag.Nil) { ip += (word >>> 16) - INSTRUCTION_JUMP_BIAS; }
				break;
			case Bc.JMP:
				ip += (word >>> 16) - INSTRUCTION_JUMP_BIAS;
				break;
			// BC_FUNCF: the window is the supplied arguments (its size is NARGS). Check the stack
			// for the frame, nil the missing parameters, load KBASE.
			// BC_FUNCV: the window moves above the arguments; the slot below it names the
			// distance down to the frame's real slot.
			case Bc.FUNCF: case Bc.FUNCV: {
				const nargs = registers.capacity(), pc = (ip - 1) * 4, argumentBase = frame.stackBase;
				const base = op === Bc.FUNCV ? argumentBase + nargs + 1 : argumentBase;
				if (base + a <= slots.capacity()) {
					const parameters = Closure.protoNumParams(bytes, pc);
					if (op === Bc.FUNCF) {
						if (nargs < parameters) registers.clear(parameters - nargs, nargs);
						registers.setSize(a);
					} else {
						const copied = Math.min(nargs, parameters);
						slots.setEncoded(base - 1, frameVarargWord(nargs + 1), registers.getPayload(-1));
						slots.copyRangeTo(slots, base, argumentBase, copied, parameters - copied);
						slots.clear(copied, argumentBase);
						frame.stackBase = base;
						registers.rebase(slots, base, a);
					}
				} else {
					publishScalarFrontier(cpu, frame, ip, budget); pending = false;
					completeEntry(cpu, frame);
					pending = true; budget = cpu.instructionBudgetRemaining;
					if (cpu.gc.finalMarkPending()) keep = false;
				}
				k = Closure.protoK(words, pc);
				break;
			}
			case Bc.TBC:
				if (registers.getTag(a) > ValueTag.False) {
					publishScalarFrontier(cpu, frame, ip, budget); pending = false;
					registerClosingSlot(cpu, frame, a);
					return;
				}
				break;
			// Lua 5.5 OP_ERRNNIL: a global declaration's initialization meets a defined global.
			case Bc.ERRNNIL: if (registers.getTag(a) !== ValueTag.Nil) throw new LuaExecutionError(LUA_FAULT_REASON_GLOBAL_DEFINED); break;
			case Bc.GETGL: registers.set(a, globals.readSlot(word >>> 16)); break;
			case Bc.SETGL: globals.writeSlot(word >>> 16, registers.get(a)); break;
			case Bc.GETSGL: registers.set(a, systemGlobals.readSlot(word >>> 16)); break;
			case Bc.SETSGL: systemGlobals.writeSlot(word >>> 16, registers.get(a)); break;
			// The word in D is a String id, as a rodata string field holds it.
			case Bc.MOVIS: registers.setString(a, wordOperand(registers.get(word >>> 16))); break;
			// Displaced memory access: address = reg[B] + C words.
			case Bc.LDW: case Bc.LDU8: case Bc.LDU16: case Bc.LDU32: case Bc.LDF32: case Bc.LDF64: case Bc.LDI8: case Bc.LDI16:
			case Bc.STW: case Bc.STU8: case Bc.STU16: case Bc.STU32: case Bc.STF32: case Bc.STF64: {
				const address = (wordOperand(registers.get(word >>> 24)) + (((word >>> 16) & 0xff) << 2)) >>> 0;
				// A complete access to RAM or ROM is resolved here. Device registers, faults, F64 and
				// values that need conversion go to the bus (C++ arm32/memory.dasc).
				const load = op < BC_STORE_FIRST, kind = load ? op - BC_LOAD_FIRST : op - BC_STORE_FIRST;
				const mask = MEMORY_ACCESS_KIND_ALIGNMENT_MASKS[kind];
				if (kind !== MemoryAccessKind.F64LE && (address & mask) === 0) {
					const end = address + mask + 1;
					if (load) {
						if (address < RAM_BASE ? end <= systemRomEnd : address < CART_ROM_BASE ? end <= memory.ramBusEnd() : end <= cartRomEnd) {
							if (mask === 3) registers.setEncoded(a, kind === MemoryAccessKind.F32LE ? ValueTag.Float : ValueTag.Integer, words[address >>> 2]);
							else if (kind === MemoryAccessKind.U8) registers.setEncoded(a, ValueTag.Integer, bytes[address]);
							else if (kind === MemoryAccessKind.I8) registers.setEncoded(a, ValueTag.Integer, (bytes[address] << 24) >> 24);
							else {
								const half = bytes[address] | (bytes[address + 1] << 8);
								registers.setEncoded(a, ValueTag.Integer, kind === MemoryAccessKind.I16LE ? (half << 16) >> 16 : half);
							}
							break;
						}
					} else if (address >= RAM_BASE && end <= memory.ramBusEnd()
						&& registers.getTag(a) === (kind === MemoryAccessKind.F32LE ? ValueTag.Float : ValueTag.Integer)) {
						const payload = registers.getPayload(a);
						if (mask === 3) words[address >>> 2] = payload;
						else {
							bytes[address] = payload;
							if (mask === 1) bytes[address + 1] = payload >>> 8;
						}
						break;
					}
				}
				publishScalarFrontier(cpu, frame, ip, budget); pending = false;
				if (load) executeMemoryLoad(cpu, frame, a, kind, address);
				else executeMemoryStore(cpu, frame, a, kind, address);
				return;
			}
			case Bc.STWORDS:
				publishScalarFrontier(cpu, frame, ip, budget); pending = false;
				executeWordStores(cpu, frame, wordOperand(registers.get(word >>> 24)), a, (word >>> 16) & 0xff);
				return;
			case Bc.MFC0: {
				const field = word >>> 16;
				publishScalarFrontier(cpu, frame, ip, budget); pending = false;
				if (cpu.isUserMode()) cpu.enterSynchronousException(frame, CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE);
				else if (!cop0FieldImplemented(field)) cpu.hardHalt();
				else registers.setInteger(a, field === COP0_EXEC ? 0 : cpu.cop0Words[field]);
				return;
			}
			case Bc.MTC0:
				publishScalarFrontier(cpu, frame, ip, budget); pending = false;
				executeControlWrite(cpu, frame, a, word >>> 16);
				return;
			case Bc.RFE:
				publishScalarFrontier(cpu, frame, ip, budget); pending = false;
				cpu.returnFromException(frame);
				return;
			case Bc.HALT:
				publishScalarFrontier(cpu, frame, ip, budget); pending = false;
				cpu.haltUntilIrq();
				return;
			}
			if (!keep || budget <= 0) break;
		}
	} catch (error) {
		if (pending) publishScalarFrontier(cpu, frame, ip, budget);
		throw error;
	}
	publishScalarFrontier(cpu, frame, ip, budget);
}
