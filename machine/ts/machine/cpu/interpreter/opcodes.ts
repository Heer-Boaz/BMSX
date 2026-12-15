import { SCALAR_BUILTINS } from '../builtins/scalar';
import { BuiltinFunctionId, BUILTIN_CYCLES } from '../../../spec/blua32/builtin';
import {
	BC_ARITH_FIRST_KV, BC_ARITH_FIRST_VV, BC_COMPARE_EXPECTED, BC_COMPARE_FIRST_KV, BC_COMPARE_FIRST_VK,
	BC_COMPARE_FIRST_VV, BC_COMPARE_OPERATIONS, BC_COMPARE_COUNT, BC_COUNT, BC_CYCLES, BC_MEMORY_KINDS, BC_LOAD_FIRST,
	BC_STORE_FIRST, BC_OPERATION, Bc,
} from '../../../spec/blua32/bytecode';
import {
	CPU_CAUSE_CODE_INSTRUCTION_BUS_ERROR, LUA_FAULT_REASON_INVALID_ARGUMENT, CPU_CAUSE_CODE_RESERVED_INSTRUCTION,
	LUA_FAULT_REASON_GLOBAL_DEFINED, CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE, cop0FieldImplemented, COP0_EXEC,
} from '../../../spec/blua32/cop0';
import { INSTRUCTION_BYTES, instructionC, instructionB, instructionD, instructionJ } from '../../../spec/blua32/instruction_format';
import { NumericOrder } from '../../../spec/blua32/numeric';
import { OpCode } from '../../../spec/blua32/opcode';
import { ValueTag, valuePayload, valueFromTag, valueTag, type Value, tableKeyIsGcIdentity } from '../../../spec/blua32/value';
import type { CPU, InstructionObserverBinding } from '../cpu';
import { LuaExecutionError } from '../errors';
import type { CallFrame } from '../frames/call_state';
import * as Closure from '../frames/closure';
import * as Upvalue from '../frames/upvalue';
import type { GlobalBank } from '../global_bank';
import {
	DispatchOp, arithmeticOperation, type PreparedCode, DISPATCH_CYCLES,
} from '../image/execution_image';
import { MM_INDEX, MM_EQUAL, TableLookupStatus } from '../values/table';
import {
	valueBuiltinFunction, valueString, isNil, valueInteger, valueIsNumber, compareNumbers, valuesEqual,
	valueToInteger,
} from '../values/value';
import { wordOperand, valueArithmetic, valueUnaryMath } from '../values/value_arithmetic';
import type { ValueSlots } from '../values/value_slots';
import { executeClosure, executeCall, executeReturn, executeVararg, enterLuaCall, leaveLuaCall } from './calls';
import { closeJump, registerClosingSlot } from './close';
import { executeDeferredComparison, executeArithmetic } from './comparison';
import { executeConcat, executeConcatRange } from './concat';
import { executeControlWrite } from './control';
import { refreshWord, stepTableIterator, publishScalarFrontier } from './dispatch';
import { executeMemoryLoad, executeMemoryStore, executeWordStores } from './memory';
import { prepareNumericFor, advanceNumericFor } from './numeric_for';
import {
	executeLength, executeSetList, finishTableRead, loadTableIndex, storeTableIndex, storeTableFieldIndex,
	allocateTemplateTable,
} from './table_ops';

/** Any other iterator is CALL A,3,C on the iterator, state and control (Lua 5.5 OP_TFORCALL). */
function placeIteratorCall(registers: ValueSlots, a: number): void {
	registers.copySlot(a + 2, a);
	registers.copySlot(a + 1, a - 2);
	registers.copySlot(a, a - 3);
}

function constantValue(code: PreparedCode, index: number): Value {
	return valueFromTag(code.constSlots[2 * index + 1], code.constSlots[2 * index]);
}

// Operand kinds are part of the opcode (lj_bc.h ADDVN/ADDNV/ADDVV): VK, KV, VV.
function arithmeticLeft(registers: ValueSlots, code: PreparedCode, op: number, word: number): Value {
	return op >= BC_ARITH_FIRST_KV && op < BC_ARITH_FIRST_VV ? constantValue(code, instructionB(word)) : registers.get(instructionB(word));
}

function arithmeticRight(registers: ValueSlots, code: PreparedCode, op: number, word: number): Value {
	return op < BC_ARITH_FIRST_KV ? constantValue(code, instructionC(word)) : registers.get(instructionC(word));
}

/** Instructions that can transfer control, stall on the bus or replace
 * the active frame execute with the CPU state published. */
function executeBoundary(cpu: CPU, frame: CallFrame, word: number, op: number, a: number): void {
	const registers = frame.registers;
	switch (op) {
		case DispatchOp.ReservedInstruction:
			cpu.enterSynchronousException(frame, CPU_CAUSE_CODE_RESERVED_INSTRUCTION);
			return;
		case Bc.TBC:
			registerClosingSlot(cpu, frame, a);
			return;
		case Bc.HALT: cpu.haltUntilIrq(); return;
		case Bc.CONCAT:
			executeConcat(cpu, frame, a, instructionB(word), instructionC(word)); return;
		case Bc.CONCATN:
			executeConcatRange(cpu, frame, a, instructionB(word), instructionC(word)); return;
		case Bc.MFC0: {
			if (cpu.isUserMode()) {
				cpu.enterSynchronousException(frame, CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE);
				return;
			}
			const field = instructionD(word);
			if (!cop0FieldImplemented(field)) { cpu.hardHalt(); return; }
			registers.setInteger(a, field === COP0_EXEC ? 0 : cpu.cop0Words[field]);
			return;
		}
		case Bc.MTC0: executeControlWrite(cpu, frame, a, instructionD(word)); return;
		case Bc.RFE:
			cpu.returnFromException(frame);
			return;
		case Bc.LDW: case Bc.LDU8: case Bc.LDU16: case Bc.LDU32: case Bc.LDF32: case Bc.LDF64:
		case Bc.STW: case Bc.STU8: case Bc.STU16: case Bc.STU32: case Bc.STF32: case Bc.STF64: {
			const kind = BC_MEMORY_KINDS[(op - BC_LOAD_FIRST) % BC_MEMORY_KINDS.length];
			const address = (wordOperand(registers.get(instructionB(word))) + (instructionC(word) << 2)) >>> 0;
			if (op < BC_STORE_FIRST) executeMemoryLoad(cpu, frame, a, kind, address);
			else executeMemoryStore(cpu, frame, a, kind, address);
			return;
		}
		case Bc.STWORDS:
			executeWordStores(cpu, frame, wordOperand(registers.get(instructionB(word))), a, instructionC(word));
			return;
	}
}

// Only non-faulting register words can run together past a deadline.
const REGISTER_BLOCK_WORDS = 16;
function registerOp(op: number): boolean {
	switch (op) {
	case Bc.MOV: case Bc.LOADK: case Bc.KSMI: case Bc.KBOOL:
	case Bc.LOADNIL: case Bc.GETGL: case Bc.GETSGL: case Bc.NOT:
		return true;
	default: return false;
	}
}

// Run prepared words until a grant ends or an operation needs the published
// CPU state. A debugger step uses the same handlers and issues one guest word.
export function executeCode(cpu: CPU, frame: CallFrame, code: PreparedCode, firstPc: number, singleStep: boolean,
	globals: GlobalBank, systemGlobals: GlobalBank, observer: InstructionObserverBinding | null): void {
	const registers = frame.registers;
	let image = frame.executionImage;
	let words = code.words, base = code.firstPc, k = code.constSlots;
	let nextPc = firstPc, pc = cpu.lastPc, previousPc = pc;
	// No register extent is tracked per store (C++ CPU::runLoop rule 7):
	// ThreadField.Multres is MULTRES, and the GC scans this frame to its capacity.
	let pending = false, keep = !singleStep;
	try {
		for (;;) {
			previousPc = pc;
			pc = nextPc; nextPc = (pc + INSTRUCTION_BYTES) >>> 0;
			const index = (pc - base) >>> 2;
			let word = words[index], op = word & 0xff;
			let a = (word >>> 8) & 0xff;
			cpu.instructionBudgetRemaining -= DISPATCH_CYCLES[op];
			for (;;) {
				pending = true;
				switch (op) {
				case Bc.MOV: registers.copySlot(a, word >>> 16); break;
				case Bc.MOVFI: case Bc.MOVIF: {
					const b = word >>> 16, source = op === Bc.MOVFI ? ValueTag.Float : ValueTag.Integer;
					if (registers.getTag(b) !== source) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
					registers.setEncoded(a, source === ValueTag.Float ? ValueTag.Integer : ValueTag.Float, registers.getPayload(b));
					break;
				}
				case Bc.LOADK: {
					const index = word >>> 16;
					registers.setEncoded(a, k[2 * index + 1], k[2 * index]);
					break;
				}
				case Bc.LOADKR: {
					const index = wordOperand(registers.get(word >>> 16));
					if (index >= (image.constSlots.length >>> 1)) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
					registers.setEncoded(a, image.constSlots[2 * index + 1], image.constSlots[2 * index]);
					break;
				}
				case Bc.SETLIST: case Bc.VARARG:
				case Bc.NEWT: case Bc.TDUP: case Bc.CLOSURE: case Bc.CLOSUREREG: {
					publishScalarFrontier(cpu, frame, pc, nextPc); pending = false;
					if (op === Bc.NEWT) {
						registers.setTable(a, cpu.createTable(instructionB(word), instructionC(word)));
					} else if (op === Bc.TDUP) {
						const ordinal = k[2 * instructionD(word)];
						registers.setTable(a, allocateTemplateTable(cpu, image.tableTemplates[ordinal]));
					} else if (op === Bc.SETLIST) {
						executeSetList(cpu, frame, a, instructionD(word));
					} else if (op === Bc.VARARG) {
						executeVararg(cpu, frame, a, instructionD(word));
					} else {
						const address = op === Bc.CLOSURE ? k[2 * instructionD(word)] : wordOperand(registers.get(instructionD(word)));
						if (!executeClosure(cpu, frame, a, address)) return;
					}
					if (cpu.gc.finalMarkPending()) return;
					break;
				}
				case Bc.LEN: {
					const source = instructionD(word);
					if (registers.getTag(source) === ValueTag.String) {
						registers.setInteger(a, cpu.stringPool.byteLength(registers.getStringId(source)));
						break;
					}
					publishScalarFrontier(cpu, frame, pc, nextPc); pending = false;
					if (executeLength(cpu, frame, a, source)) return;
					break;
				}
				case Bc.KSMI: registers.setInteger(a, word >> 16); break;
				case Bc.KBOOL: registers.setBoolean(a, (word >>> 16) !== 0); break;
				case Bc.LOADNIL: {
					const count = word >>> 16;
					registers.clear(count, a);
					break;
				}
				case Bc.GETGL: registers.set(a, globals.readSlot(word >>> 16)); break;
				case Bc.GETSGL: registers.set(a, systemGlobals.readSlot(word >>> 16)); break;
				case Bc.SETGL: globals.writeSlot(word >>> 16, registers.get(a)); break;
				case Bc.SETSGL: systemGlobals.writeSlot(word >>> 16, registers.get(a)); break;
				case Bc.ERRNNIL: if (registers.getTag(a) !== ValueTag.Nil) throw new LuaExecutionError(LUA_FAULT_REASON_GLOBAL_DEFINED); break;
				// Lua 5.5 OP_TFORPREP: the closing value goes below the control variable A.
				case Bc.ISNEXT: {
					const closing = registers.get(a);
					registers.copySlot(a, a - 1);
					registers.set(a - 1, closing);
					nextPc = (nextPc + instructionJ(word) * INSTRUCTION_BYTES) >>> 0;
					if (valueTag(closing) > ValueTag.False) {
						publishScalarFrontier(cpu, frame, pc, nextPc); pending = false;
						registerClosingSlot(cpu, frame, a - 1);
						return;
					}
					// Without a closing value, its slot can hold a traversal position.
					if (valueTag(closing) === ValueTag.Nil && registers.getTag(a) === ValueTag.Nil
						&& registers.get(a - 3) === valueBuiltinFunction(BuiltinFunctionId.Next)
						&& (registers.getTag(a - 2) === ValueTag.Table || registers.getTag(a - 2) === ValueTag.RomTable)) {
						registers.setEncoded(a - 1, ValueTag.KeyIndex, 0);
					}
					break;
				}
				case Bc.ITERL:
					if (registers.getTag(a) !== ValueTag.Nil) nextPc = (nextPc + instructionJ(word) * INSTRUCTION_BYTES) >>> 0;
					break;
				case Bc.JMP:
					nextPc = (nextPc + instructionJ(word) * INSTRUCTION_BYTES) >>> 0;
					if (a !== 0 && frame.thread.hasScopeExitWork(frame.stackBase + a - 1)) {
						publishScalarFrontier(cpu, frame, pc, nextPc); pending = false;
						frame.thread.closeUpvalues(frame.stackBase + a - 1);
						const closing = frame.thread.closingIndex(frame.stackBase, a - 1);
						if (closing >= 0) closeJump(cpu, frame, closing, a - 1);
						return;
					}
					break;
				case Bc.JMPIF: case Bc.JMPIFNOT:
					if (registers.isTruthy(a) === (op === Bc.JMPIF)) nextPc = (nextPc + instructionJ(word) * INSTRUCTION_BYTES) >>> 0;
					break;
				case Bc.FORPREP:
					if (!prepareNumericFor(registers, a, cpu.stringPool)) nextPc = (nextPc + instructionJ(word) * INSTRUCTION_BYTES) >>> 0;
					break;
				case Bc.FORLOOP:
					if (advanceNumericFor(registers, a)) nextPc = (nextPc + instructionJ(word) * INSTRUCTION_BYTES) >>> 0;
					break;
				case Bc.GETUP: case Bc.SETUP: {
					const index = word >>> 16, closure = frame.functionWord;
					if (index >= frame.captureCount) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
					const cell = Closure.captureAddress(cpu.memory, closure, index);
					if (op === Bc.GETUP) {
						Upvalue.loadInto(cpu.memory, cell, registers, a);
					} else Upvalue.store(cpu.gc, cell, registers.getTag(a), registers.getPayload(a));
					break;
				}
				case Bc.ADDVK: case Bc.SUBVK: case Bc.MULVK: case Bc.DIVVK: case Bc.MODVK: case Bc.IDIVVK: case Bc.POWVK:
				case Bc.BANDVK: case Bc.BORVK: case Bc.BXORVK: case Bc.SHLVK: case Bc.SHRVK:
				case Bc.ADDKV: case Bc.SUBKV: case Bc.MULKV: case Bc.DIVKV: case Bc.MODKV: case Bc.IDIVKV: case Bc.POWKV:
				case Bc.BANDKV: case Bc.BORKV: case Bc.BXORKV: case Bc.SHLKV: case Bc.SHRKV:
				case Bc.ADDVV: case Bc.SUBVV: case Bc.MULVV: case Bc.DIVVV: case Bc.MODVV: case Bc.IDIVVV: case Bc.POWVV:
				case Bc.BANDVV: case Bc.BORVV: case Bc.BXORVV: case Bc.SHLVV: case Bc.SHRVV:
				{
					const left = arithmeticLeft(registers, code, op, word), right = arithmeticRight(registers, code, op, word);
					if (valueIsNumber(left) && valueIsNumber(right)) { registers.set(a, valueArithmetic(arithmeticOperation(op), left, right)); break; }
					publishScalarFrontier(cpu, frame, pc, nextPc); pending = false;
					executeArithmetic(cpu, frame, arithmeticOperation(op), a, left, right); return;
				}
				case Bc.ABS: case Bc.FLOOR: case Bc.CEIL: case Bc.ROUND:
					registers.set(a, valueUnaryMath(BC_OPERATION[op], registers.get(word >>> 16), cpu.stringPool));
					break;
				case Bc.UNM: case Bc.BNOT: {
					const operand = registers.get(word >>> 16), operation = op === Bc.UNM ? OpCode.UNM : OpCode.BNOT;
					if (valueIsNumber(operand)) { registers.set(a, valueArithmetic(operation, operand, operand)); break; }
					publishScalarFrontier(cpu, frame, pc, nextPc); pending = false;
					executeArithmetic(cpu, frame, operation, a, operand, operand); return;
				}
				case Bc.NOT: registers.setBoolean(a, !registers.isTruthy(word >>> 16)); break;
				case Bc.GETI: case Bc.GETT: {
					const base = registers.get(word >>> 24), c = (word >>> 16) & 0xff;
					const key = op === Bc.GETI ? valueInteger(c) : registers.get(c);
					const integer = op === Bc.GETI ? c : valueToInteger(key);
					if (integer !== null && valueTag(base) === ValueTag.Table && cpu.gc.tables.loadIntegerArrayKey(valuePayload(base), integer, registers, a)) {
						break;
					}
					if (op === Bc.GETT && (valueTag(key) === ValueTag.String || tableKeyIsGcIdentity(valueTag(key)))) {
						const tables = cpu.gc.tables;
						if (valueTag(base) === ValueTag.Table) {
							const record = valuePayload(base);
							const own = valueTag(key) === ValueTag.String ? tables.getStringKey(record, valuePayload(key)) : tables.getHash(record, key);
							if (!isNil(own) || !tables.fastMetatable(record, MM_INDEX)) {
								registers.set(a, own); break;
							}
						}
						const result = tables.lookup;
						tables.finishIndex(base, key, result);
						if (result.status === TableLookupStatus.Resolved) {
							registers.set(a, result.value); break;
						}
						publishScalarFrontier(cpu, frame, pc, nextPc); pending = false;
						finishTableRead(cpu, frame, a, key, result);
					} else {
						publishScalarFrontier(cpu, frame, pc, nextPc); pending = false;
						loadTableIndex(cpu, frame, a, base, key);
					}
					return;
				}
				case Bc.SETI: case Bc.SETIK: case Bc.SETT: case Bc.SETTK: {
					const b = word >>> 24, c = (word >>> 16) & 0xff, base = registers.get(a);
					const value = op === Bc.SETIK || op === Bc.SETTK ? constantValue(code, c) : registers.get(c);
					const indexed = op === Bc.SETI || op === Bc.SETIK;
					const key = indexed ? valueInteger(b) : registers.get(b);
					const integer = indexed ? b : valueToInteger(key);
					if (integer !== null && valueTag(base) === ValueTag.Table
						&& cpu.gc.tables.storeIntegerArrayKey(valuePayload(base), integer, valueTag(value), valuePayload(value))) break;
					if (!indexed && tableKeyIsGcIdentity(valueTag(key)) && valueTag(base) === ValueTag.Table
						&& cpu.gc.tables.tryAssignIdentity(valuePayload(base), key, value)) break;
					const tables = cpu.gc.tables;
					if (valueTag(key) === ValueTag.String && valueTag(base) === ValueTag.Table && tables.tryOverwriteString(valuePayload(base), valuePayload(key), value, tables.lookup)) break;
					publishScalarFrontier(cpu, frame, pc, nextPc); pending = false;
					if (valueTag(key) === ValueTag.String) storeTableFieldIndex(cpu, frame, base, valuePayload(key), value, tables.lookup.slot);
					else storeTableIndex(cpu, frame, base, key, value);
					return;
				}
				case Bc.ITERN: case Bc.CALL: case Bc.RET: {
					if (op === Bc.ITERN) {
						if (stepTableIterator(cpu, registers, a, instructionC(word) - 1)) break;
						placeIteratorCall(registers, a);
					} else if (op === Bc.CALL && a >= registers.capacity()) {
						// A belongs to the current (possibly extended) window, not the backing stack.
						throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
					}
					if (op === Bc.CALL && registers.getTag(a) === ValueTag.BuiltinFunction) {
						const id = registers.getBuiltinFunctionId(a), b = instructionB(word), c = instructionC(word);
						const scalar = SCALAR_BUILTINS[id];
						if (scalar) {
							const first = a + 1, argc = b ? b - 1 : Math.max(frame.top - first, 0);
							const pad = Math.max(c - 2, 0);
							if (first + Math.max(argc, pad) <= registers.capacity()) {
								cpu.instructionBudgetRemaining -= BUILTIN_CYCLES[id];
								const result = scalar(cpu, registers, first, argc);
								if (c !== 1) registers.set(a, result);
								if (!c) frame.top = first;
								if (pad) registers.clear(pad, first);
								break;
							}
						}
					}
					let enteredIndex = 0;
					if (op === Bc.RET) {
						if (keep) enteredIndex = leaveLuaCall(cpu, frame, a, instructionD(word));
						if (enteredIndex === 0) {
							publishScalarFrontier(cpu, frame, pc, nextPc); pending = false;
							executeReturn(cpu, frame, a, instructionD(word)); return;
						}
					} else if (!keep || !enterLuaCall(cpu, frame, a, word, index + 1)) {
						publishScalarFrontier(cpu, frame, pc, nextPc); pending = false;
						executeCall(cpu, frame, a, instructionB(word), instructionC(word)); return;
					}
					// Keep the issuing CALL/RET in pc until the next word. The
					// register view already addresses the new window.
					image = frame.executionImage;
					code = frame.code!;
					words = code.words; base = code.firstPc; k = code.constSlots;
					nextPc = (base + enteredIndex * INSTRUCTION_BYTES) >>> 0;
					break;
				}
				case Bc.EQVK: case Bc.NEVK: case Bc.LTVK: case Bc.NLTVK: case Bc.LEVK: case Bc.NLEVK:
				case Bc.EQKV: case Bc.NEKV: case Bc.LTKV: case Bc.NLTKV: case Bc.LEKV: case Bc.NLEKV:
				case Bc.EQVV: case Bc.NEVV: case Bc.LTVV: case Bc.NLTVV: case Bc.LEVV: case Bc.NLEVV: {
					const variant = (op - BC_COMPARE_FIRST_VK) % BC_COMPARE_COUNT, operation = BC_COMPARE_OPERATIONS[variant];
					const expected = BC_COMPARE_EXPECTED[variant] !== 0, b = word >>> 24, c = (word >>> 16) & 0xff;
					const left = op >= BC_COMPARE_FIRST_KV && op < BC_COMPARE_FIRST_VV ? constantValue(code, b) : registers.get(b);
					const right = op < BC_COMPARE_FIRST_KV ? constantValue(code, c) : registers.get(c);
					let ok: boolean;
					if (operation === OpCode.EQ) {
						ok = valuesEqual(left, right);
						if (!ok && valueTag(left) === ValueTag.Table && valueTag(right) === ValueTag.Table
							&& (cpu.gc.tables.fastMetatable(valuePayload(left), MM_EQUAL) || cpu.gc.tables.fastMetatable(valuePayload(right), MM_EQUAL))) {
							publishScalarFrontier(cpu, frame, pc, nextPc); pending = false;
							executeDeferredComparison(cpu, frame, operation, expected, left, right); return;
						}
					} else if (valueIsNumber(left) && valueIsNumber(right)) {
						const order = compareNumbers(left, right);
						ok = operation === OpCode.LE ? order <= NumericOrder.Equal : order === NumericOrder.Less;
					} else if (valueTag(left) === ValueTag.String && valueTag(right) === ValueTag.String) {
						const order = cpu.stringPool.compare(valuePayload(left), valuePayload(right));
						ok = operation === OpCode.LE ? order <= 0 : order < 0;
					} else {
						publishScalarFrontier(cpu, frame, pc, nextPc); pending = false;
						executeDeferredComparison(cpu, frame, operation, expected, left, right); return;
					}
					// Skip the successor unless the result is the expected one.
					if (ok !== expected) nextPc = (nextPc + INSTRUCTION_BYTES) >>> 0;
					break;
				}
				case Bc.GETFIELD:
				case Bc.SELF: {
					const b = word >>> 24, base = registers.get(b), key = k[2 * ((word >>> 16) & 0xff)];
					if (op === Bc.SELF) {
						registers.copySlot(a + 1, b);
					}
					const tables = cpu.gc.tables, result = tables.lookup;
					if (valueTag(base) === ValueTag.Table) {
						const record = valuePayload(base), own = tables.getStringKey(record, key);
						if (!isNil(own) || !tables.fastMetatable(record, MM_INDEX)) {
							registers.set(a, own); break;
						}
					}
					tables.finishIndex(base, valueString(key), result);
					if (result.status === TableLookupStatus.Resolved) {
						registers.set(a, result.value); break;
					}
					publishScalarFrontier(cpu, frame, pc, nextPc); pending = false;
					finishTableRead(cpu, frame, a, valueString(key), result);
					return;
				}
				case Bc.SETFIELD: case Bc.SETFIELDK: {
					const c = (word >>> 16) & 0xff, base = registers.get(a), key = k[2 * (word >>> 24)];
					const value = op === Bc.SETFIELDK ? constantValue(code, c) : registers.get(c);
					const tables = cpu.gc.tables;
					if (valueTag(base) === ValueTag.Table && tables.tryOverwriteString(valuePayload(base), key, value, tables.lookup)) break;
					publishScalarFrontier(cpu, frame, pc, nextPc); pending = false;
					storeTableFieldIndex(cpu, frame, base, key, value, tables.lookup.slot);
					return;
				}

				case DispatchOp.Refresh:
					// The word was never prepared or its guest word changed.
					if (!refreshWord(cpu, image, code, index)) {
						publishScalarFrontier(cpu, frame, previousPc, pc);
						pending = false;
						cpu.enterInstructionFetchException(frame, CPU_CAUSE_CODE_INSTRUCTION_BUS_ERROR, pc);
						return;
					}
					// A Refresh word carries no operands: reload them with the prepared word.
					word = words[index]; op = word & 0xff; a = (word >>> 8) & 0xff;
					cpu.instructionBudgetRemaining -= DISPATCH_CYCLES[op];
					continue;
				case DispatchOp.Observe:
				case DispatchOp.ObserveFault: {
					const guest = code.sourceBytes[code.sourceByteOffset + index * INSTRUCTION_BYTES];
					op = op === DispatchOp.Observe ? guest
						: guest < BC_COUNT ? DispatchOp.InvalidImageOperand : DispatchOp.ReservedInstruction;
					publishScalarFrontier(cpu, frame, pc, nextPc); pending = false;
					observer!.observe(image.executionDomainId, pc, registers);
					cpu.instructionBudgetRemaining -= DISPATCH_CYCLES[op];
					keep = false; continue;
				}
				case DispatchOp.InvalidImageOperand:
					cpu.instructionBudgetRemaining -= BC_CYCLES[code.sourceBytes[code.sourceByteOffset + index * INSTRUCTION_BYTES]];
					throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
				default:
					publishScalarFrontier(cpu, frame, pc, nextPc); pending = false;
					return executeBoundary(cpu, frame, word, op, a);
				}
				break;
			}
			if (!keep) break;
			if (cpu.instructionBudgetRemaining <= 0) {
				const next = index + 1;
				if (!registerOp(op) || next % REGISTER_BLOCK_WORDS === 0) break;
				if ((words[next] & 0xff) === DispatchOp.Refresh && !refreshWord(cpu, image, code, next)) break;
				if (!registerOp(words[next] & 0xff)) break;
			}
		}
	} catch (error) {
		if (pending) publishScalarFrontier(cpu, frame, pc, nextPc);
		throw error;
	}
	if (pending) publishScalarFrontier(cpu, frame, pc, nextPc);
}
