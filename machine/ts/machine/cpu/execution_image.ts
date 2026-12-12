import { ValueTag } from '../../spec/blua32/value';
import type { FunctionPrototype } from './closure';
import { readLE32 } from '../../common/endian';
import { CART_ROM_BASE, CART_ROM_SIZE, SYSTEM_ROM_BASE, SYSTEM_ROM_SIZE } from '../../spec/bmsx/memory_map';
import { SYSTEM_EXECUTION_DOMAIN_ID, type ExecutionDomainId } from '../../spec/blua32/execution_domain';
import { BLUA32_FUNCTION_ALIGNMENT, BLUA32_FUNCTION_CODE_ADDRESS_OFFSET, BLUA32_FUNCTION_CODE_BYTE_COUNT_OFFSET,
	BLUA32_FUNCTION_CONSTANT_BASE_OFFSET, BLUA32_FUNCTION_CONSTANT_COUNT_OFFSET,
	BLUA32_FUNCTION_FLAGS_OFFSET, BLUA32_FUNCTION_MAX_STACK_OFFSET, BLUA32_FUNCTION_NUM_PARAMS_OFFSET,
	BLUA32_FUNCTION_RECORD_SIZE, BLUA32_FUNCTION_UPVALUE_COUNT_OFFSET, BLUA32_FUNCTION_UPVALUE_TABLE_ADDRESS_OFFSET,
	BLUA32_FUNCTION_SLOT_LIMIT_COUNT_OFFSET, BLUA32_UPVALUE_RECORD_SIZE, blua32SlotLimitRecordBytes,
	BLUA32_IMAGE_FUNCTION_COUNT_OFFSET, BLUA32_IMAGE_FUNCTION_TABLE_ADDRESS_OFFSET,
	BLUA32_IMAGE_TEXT_ADDRESS_OFFSET, BLUA32_IMAGE_TEXT_BYTE_COUNT_OFFSET } from '../../spec/blua32/image_format';
import {
	OPCODE_SCALAR_REGISTER_READS, OPCODE_WRITES_REGISTER_A,
	REGISTER_OPERAND_A, REGISTER_OPERAND_B, REGISTER_OPERAND_C, OpCode,
} from '../../spec/blua32/opcode';
import {
	BC_ARITH_COUNT, BC_ARITH_FIRST_KV, BC_ARITH_FIRST_VK, BC_ARITH_FIRST_VV, BC_ARITH_OPERATIONS, BC_COMPARE_COUNT, BC_COMPARE_FIRST_KV,
	BC_COMPARE_FIRST_VK, BC_COMPARE_FIRST_VV, BC_COUNT, BC_CYCLES, Bc, bcEndsFlow, bcHasJump, bcSkipsNext,
	decodeOperation, type DecodedOperation,
} from '../../spec/blua32/bytecode';
import { cop0FieldImplemented } from '../../spec/blua32/cop0';
import {
	INSTRUCTION_BYTES, MAX_FUNCTION_INSTRUCTIONS, instructionA, instructionB, instructionC, instructionD, instructionJumpTarget, instructionOp,
} from '../../spec/blua32/instruction_format';
import type { Memory, MemoryByteView } from '../memory/memory';
import type { CompiledBlockCode } from './compiled_code_cache';
import type { TableTemplate } from './table';

export const enum RomFunctionLane {
	FirstPc, EndPc, NumParams, MaxStack, Flags, UpvalueTable, UpvalueCount, ConstantBase, ConstantCount,
	SlotLimits, LimitCount, Count,
}

// Internal dispatch opcodes share the op byte of a prepared word with the
// executable opcodes (bytecode.ts), as LuaJIT patches JLOOP/ILOOP over its
// own bytecode (lj_trace.c setbc_op). Guest words never carry them.
export const enum DispatchOp {
	// The guest word changed after preparation; prepare it again.
	Refresh = BC_COUNT,
	ReservedInstruction = Refresh + 1,
	InvalidImageOperand = Refresh + 2,
	FusedShlBxor = Refresh + 3,
	FusedAddShl = Refresh + 4,
	FusedShrBxor = Refresh + 5,
	Observe = Refresh + 6,
	Compiled = Refresh + 7,
	HotCall = Refresh + 8,
	HotLoop = Refresh + 9,
	Count = Refresh + 10,
}

export const enum FusionFirst { None, Shl, Add, Shr }

/** Semantic operation of an arithmetic opcode (any operand kind), else -1. */
export function arithmeticOperation(bc: number): number {
	return bc >= BC_ARITH_FIRST_VK && bc < BC_ARITH_FIRST_VV + BC_ARITH_COUNT ? BC_ARITH_OPERATIONS[(bc - BC_ARITH_FIRST_VK) % BC_ARITH_COUNT] : -1;
}

/** First instruction of a fused pair: SHL;BXOR, ADD;SHL and SHR;BXOR. */
export function fusionFirst(bc: number): FusionFirst {
	switch (arithmeticOperation(bc)) {
		case OpCode.SHL: return FusionFirst.Shl;
		case OpCode.ADD: return FusionFirst.Add;
		case OpCode.SHR: return FusionFirst.Shr;
		default: return FusionFirst.None;
	}
}

// Internal handlers bill the guest opcode they execute themselves.
export const DISPATCH_CYCLES = new Uint8Array(DispatchOp.Count);
DISPATCH_CYCLES.set(BC_CYCLES);

/** One published function's code, prepared once for direct dispatch (lj_bcread.c bcread_bytecode). */
export type PreparedCode = {
	readonly functionAddress: number;
	readonly firstPc: number;
	readonly endPc: number;
	readonly numParams: number;
	readonly maxStack: number;
	readonly flags: number;
	// Registers present on entry: the bound for every fixed register operand.
	readonly capacity: number;
	readonly constantBase: number;
	readonly constantCount: number;
	// Directory lane of a published ROM function, -1 for latched RAM code.
	readonly lane: number;
	// Guest source of the words: ROM storage or the RAM array.
	readonly sourceBytes: Uint8Array;
	readonly sourceByteOffset: number;
	// Verified executable words. The op byte names a fault when verification failed.
	readonly base: Uint32Array;
	// Dispatch copy: the op byte selects Refresh, fusion, observation or a native tier.
	readonly words: Uint32Array;
	compiledBlocks: CompiledBlockCode | null;
	// Materialized exits share the receiving physical PC; call/loop anchor heat is independent.
	continuationVisits: Uint8Array | null;
	// Inspector-only decoded operands (compiled-code source discovery); null until first used.
	decoded: DecodedCode | null;
};

/** Semantic operands of a prepared function, decoded on demand for native compilation. */
export type DecodedCode = {
	readonly code: PreparedCode;
	readonly ops: Uint8Array;
	readonly a: Uint16Array;
	readonly b: Int32Array;
	readonly c: Int32Array;
	readonly bx: Uint32Array;
	readonly sbx: Int32Array;
	readonly requiredSlots: Uint16Array;
};

export type Blua32RomFunctionDirectory = {
	readonly tableAddress: number;
	readonly versions: Uint32Array;
	readonly romBytes: Uint8Array;
	readonly textBytes: Uint8Array;
	readonly textByteOffset: number;
	readonly textAddress: number;
	readonly textByteCount: number;
	readonly codeOrder: Uint32Array;
	readonly prepared: (PreparedCode | null)[];
};

// Return the first lane of the owning function version.
export function findRomFunctionExtentAtPc(directory: Blua32RomFunctionDirectory, pc: number): number {
	const { codeOrder, versions } = directory;
	let first = 0, end = codeOrder.length;
	while (first < end) {
		const middle = (first + end) >>> 1;
		const version = codeOrder[middle];
		if (pc < versions[version + RomFunctionLane.FirstPc]) end = middle;
		else if (pc >= versions[version + RomFunctionLane.EndPc]) first = middle + 1;
		else return version;
	}
	return -1;
}

/**
 * Control flow of a function's words, as lj_parse.c guarantees it for a
 * prototype: every jump lands inside the function, no instruction falls
 * through its end, and a skipping instruction has a successor to skip.
 * Returns null when the function is valid.
 */
export function blua32ControlFlowError(bytes: Uint8Array, byteOffset: number, firstPc: number, endPc: number): string | null {
	if (endPc - firstPc > MAX_FUNCTION_INSTRUCTIONS * INSTRUCTION_BYTES) return 'BLua32 function is longer than a frame link can address.';
	for (let pc = firstPc, offset = byteOffset; pc < endPc; pc += INSTRUCTION_BYTES, offset += INSTRUCTION_BYTES) {
		const word = readLE32(bytes, offset), op = instructionOp(word);
		if (op >= BC_COUNT) continue;
		if (bcHasJump(op)) {
			const target = instructionJumpTarget(pc, word);
			if (target < firstPc || target >= endPc) return 'BLua32 branch target is not an instruction in its function.';
		}
		if (!bcEndsFlow(op) && pc + INSTRUCTION_BYTES >= endPc) return 'BLua32 function falls through the end of its TEXT extent.';
		if (bcSkipsNext(op) && pc + 2 * INSTRUCTION_BYTES >= endPc) return 'BLua32 comparison skips past the end of its function.';
	}
	return null;
}

/** The first failed check of an image: the ROM address of the failing record and a host message. */
export type ExecutionImageFault = { address: number; reason: string };

function imageFault(fault: ExecutionImageFault, address: number, reason: string): null {
	fault.address = address;
	fault.reason = reason;
	return null;
}

/** Reads and checks the function directory named by the image header in `view`; null after a fault. */
export function readRomFunctionDirectory(memory: Memory, domain: ExecutionDomainId, view: MemoryByteView, constantCount: number,
	imageAddress: number, fault: ExecutionImageFault): Blua32RomFunctionDirectory | null {
	const { bytes, byteOffset } = view;
	const count = readLE32(bytes, byteOffset + BLUA32_IMAGE_FUNCTION_COUNT_OFFSET);
	if (count === 0) return imageFault(fault, imageAddress, 'A BLua32 function image has no function directory.');
	const tableAddress = readLE32(bytes, byteOffset + BLUA32_IMAGE_FUNCTION_TABLE_ADDRESS_OFFSET);
	const textAddress = readLE32(bytes, byteOffset + BLUA32_IMAGE_TEXT_ADDRESS_OFFSET);
	const textByteCount = readLE32(bytes, byteOffset + BLUA32_IMAGE_TEXT_BYTE_COUNT_OFFSET);
	const system = domain === SYSTEM_EXECUTION_DOMAIN_ID;
	const base = system ? SYSTEM_ROM_BASE : CART_ROM_BASE;
	const extent = system ? SYSTEM_ROM_SIZE : CART_ROM_SIZE;
	if (((textAddress | textByteCount) & (INSTRUCTION_BYTES - 1)) !== 0 || textByteCount === 0
		|| textAddress < base || textByteCount > extent - (textAddress - base) || !memory.bindRomByteView(textAddress, textByteCount, view))
		return imageFault(fault, imageAddress, "BLua32 published TEXT is not backed by the image's ROM.");
	const textBytes = view.bytes, textByteOffset = view.byteOffset;
	const recordBytes = count * BLUA32_FUNCTION_RECORD_SIZE;
	if ((tableAddress & (BLUA32_FUNCTION_ALIGNMENT - 1)) !== 0
		|| tableAddress < base || recordBytes > extent - (tableAddress - base)
		|| !memory.bindRomByteView(tableAddress, recordBytes, view))
		return imageFault(fault, imageAddress, "BLua32 function directory is not backed by the image's ROM.");
	const versions = new Uint32Array(count * RomFunctionLane.Count);
	const records = view.bytes;
	for (let index = 0, record = view.byteOffset; index < count; ++index, record += BLUA32_FUNCTION_RECORD_SIZE) {
		const recordAddress = tableAddress + index * BLUA32_FUNCTION_RECORD_SIZE;
		const firstPc = readLE32(records, record + BLUA32_FUNCTION_CODE_ADDRESS_OFFSET);
		const size = readLE32(records, record + BLUA32_FUNCTION_CODE_BYTE_COUNT_OFFSET);
		if (firstPc < textAddress || size === 0 || size > textByteCount - (firstPc - textAddress)
			|| ((firstPc | size) & (INSTRUCTION_BYTES - 1)) !== 0)
			return imageFault(fault, recordAddress, 'BLua32 published function has an invalid TEXT extent.');
		const constants = readLE32(records, record + BLUA32_FUNCTION_CONSTANT_BASE_OFFSET);
		const constantTotal = readLE32(records, record + BLUA32_FUNCTION_CONSTANT_COUNT_OFFSET);
		if (constants > constantCount || constantTotal > constantCount - constants)
			return imageFault(fault, recordAddress, 'BLua32 function constant range is invalid.');
		const lane = index * RomFunctionLane.Count;
		versions[lane + RomFunctionLane.FirstPc] = firstPc;
		versions[lane + RomFunctionLane.EndPc] = firstPc + size;
		versions[lane + RomFunctionLane.NumParams] = readLE32(records, record + BLUA32_FUNCTION_NUM_PARAMS_OFFSET);
		versions[lane + RomFunctionLane.MaxStack] = readLE32(records, record + BLUA32_FUNCTION_MAX_STACK_OFFSET);
		versions[lane + RomFunctionLane.Flags] = readLE32(records, record + BLUA32_FUNCTION_FLAGS_OFFSET);
		versions[lane + RomFunctionLane.UpvalueTable] = readLE32(records, record + BLUA32_FUNCTION_UPVALUE_TABLE_ADDRESS_OFFSET);
		versions[lane + RomFunctionLane.UpvalueCount] = readLE32(records, record + BLUA32_FUNCTION_UPVALUE_COUNT_OFFSET);
		versions[lane + RomFunctionLane.ConstantBase] = constants;
		versions[lane + RomFunctionLane.ConstantCount] = constantTotal;
		const limits = readLE32(records, record + BLUA32_FUNCTION_SLOT_LIMIT_COUNT_OFFSET);
		if (limits) {
			const address = versions[lane + RomFunctionLane.UpvalueTable] + versions[lane + RomFunctionLane.UpvalueCount] * BLUA32_UPVALUE_RECORD_SIZE;
			const length = limits * blua32SlotLimitRecordBytes(size, versions[lane + RomFunctionLane.MaxStack]);
			if (address < base || address + length > base + extent || !memory.bindRomByteView(address, length, view))
				return imageFault(fault, recordAddress, 'BLua32 slot limits are not backed by the function image.');
			versions[lane + RomFunctionLane.SlotLimits] = view.byteOffset;
			versions[lane + RomFunctionLane.LimitCount] = limits;
		}
	}

	// Keep the original record order. The sorted index names one record pair
	// per distinct extent and refers back to the same version storage.
	const order = new Uint32Array(count);
	for (let i = 0; i < count; ++i) order[i] = i * RomFunctionLane.Count;
	order.sort((a, b) => versions[a] - versions[b] || versions[a + RomFunctionLane.EndPc] - versions[b + RomFunctionLane.EndPc]);
	let length = 0, previousEnd = textAddress, previousStart = -1;
	for (let i = 0; i < count; ++i) {
		const index = order[i], first = versions[index + RomFunctionLane.FirstPc], end = versions[index + RomFunctionLane.EndPc];
		if (first === previousStart && end === previousEnd) continue;
		const recordAddress = tableAddress + index / RomFunctionLane.Count * BLUA32_FUNCTION_RECORD_SIZE;
		if (first < previousEnd) return imageFault(fault, recordAddress, 'BLua32 function TEXT extents overlap.');
		const error = blua32ControlFlowError(textBytes, textByteOffset + first - textAddress, first, end);
		if (error !== null) return imageFault(fault, recordAddress, error);
		order[length++] = index;
		previousStart = first;
		previousEnd = end;
	}
	return { romBytes: records, tableAddress, versions, textBytes, textByteOffset, textAddress, textByteCount,
		codeOrder: order.subarray(0, length), prepared: new Array<PreparedCode | null>(count).fill(null) };
}

/** Reads the compiler's live prefix on both control successors. No row means no proof. */
export function liveSlotsAfter(directory: Blua32RomFunctionDirectory, lane: number, pc: number): number {
	const v = directory.versions, start = v[lane + RomFunctionLane.FirstPc], word = (pc - start) / INSTRUCTION_BYTES;
	const stride = blua32SlotLimitRecordBytes(v[lane + RomFunctionLane.EndPc] - start, v[lane + RomFunctionLane.MaxStack]);
	let first = 0, end = v[lane + RomFunctionLane.LimitCount];
	while (first < end) {
		const mid = (first + end) >>> 1, row = v[lane + RomFunctionLane.SlotLimits] + mid * stride;
		const key = readLE32(directory.romBytes, row), offset = stride === 4 ? key >>> 16 : key;
		if (offset === word) return stride === 4 ? key & 0xffff : readLE32(directory.romBytes, row + 4);
		if (offset < word) first = mid + 1;
		else end = mid;
	}
	return -1;
}

/**
 * The lane of a ROM-backed closure's prototype. CLOSURE took that record from
 * this directory, so it is in range and aligned: no checks, the same single
 * step as LuaJIT's LFUNC->pc.
 */
export function closureVersionLane(directory: Blua32RomFunctionDirectory, record: number): number {
	return ((record - directory.tableAddress) / BLUA32_FUNCTION_RECORD_SIZE) * RomFunctionLane.Count;
}

export function romFunctionVersionLane(directory: Blua32RomFunctionDirectory, record: number): number {
	const offset = record - directory.tableAddress;
	if (offset < 0 || offset % BLUA32_FUNCTION_RECORD_SIZE !== 0) return -1;
	const lane = (offset / BLUA32_FUNCTION_RECORD_SIZE) * RomFunctionLane.Count;
	return lane < directory.versions.length ? lane : -1;
}

export function readPublishedPrototype(versions: Uint32Array, lane: number, target: FunctionPrototype): void {
	target.codeAddress = versions[lane + RomFunctionLane.FirstPc];
	target.codeByteCount = versions[lane + RomFunctionLane.EndPc] - versions[lane + RomFunctionLane.FirstPc];
	target.numParams = versions[lane + RomFunctionLane.NumParams];
	target.maxStack = versions[lane + RomFunctionLane.MaxStack];
	target.flags = versions[lane + RomFunctionLane.Flags];
	target.upvalueTableAddress = versions[lane + RomFunctionLane.UpvalueTable];
	target.recordUpvalueCount = versions[lane + RomFunctionLane.UpvalueCount];
}

export function readFunctionRecord(bytes: Uint8Array, offset: number, target: FunctionPrototype): void {
	target.codeAddress = readLE32(bytes, offset + BLUA32_FUNCTION_CODE_ADDRESS_OFFSET);
	target.codeByteCount = readLE32(bytes, offset + BLUA32_FUNCTION_CODE_BYTE_COUNT_OFFSET);
	target.numParams = readLE32(bytes, offset + BLUA32_FUNCTION_NUM_PARAMS_OFFSET);
	target.maxStack = readLE32(bytes, offset + BLUA32_FUNCTION_MAX_STACK_OFFSET);
	target.flags = readLE32(bytes, offset + BLUA32_FUNCTION_FLAGS_OFFSET);
	target.upvalueTableAddress = readLE32(bytes, offset + BLUA32_FUNCTION_UPVALUE_TABLE_ADDRESS_OFFSET);
	target.recordUpvalueCount = readLE32(bytes, offset + BLUA32_FUNCTION_UPVALUE_COUNT_OFFSET);
}

export function functionRegisterCapacity(numParams: number, maxStack: number): number {
	return Math.max(1, numParams, maxStack);
}

export function createPreparedCode(functionAddress: number, firstPc: number, endPc: number, numParams: number, maxStack: number,
	flags: number, constantBase: number, constantCount: number, lane: number, sourceBytes: Uint8Array, sourceByteOffset: number): PreparedCode {
	const length = (endPc - firstPc) / INSTRUCTION_BYTES;
	const words = new Uint32Array(length);
	words.fill(DispatchOp.Refresh);
	return {
		functionAddress, firstPc, endPc, numParams, maxStack, flags,
		capacity: functionRegisterCapacity(numParams, maxStack),
		constantBase, constantCount, lane, sourceBytes, sourceByteOffset,
		base: new Uint32Array(length), words,
		compiledBlocks: null, continuationVisits: null, decoded: null,
	};
}

/** End of the fixed register footprint of one semantic operation. */
export function fixedRegisterExtent(op: number, a: number, b: number, c: number): number {
	switch (op) {
		// The operation owns its dynamic window.
		case OpCode.CALL:
			return 0;
		case OpCode.CLOSURE:
			return c !== 0 ? Math.max(a, b) + 1 : a + 1;
		case OpCode.FORPREP: case OpCode.FORLOOP: return a + 3;
		// A generic for's iterator, state and closing value lie below its control A.
		case OpCode.ISNEXT: case OpCode.ITERL: return a + 1;
		// The iterator call's window A..A+2 holds the C-1 results.
		case OpCode.ITERN: return Math.max(a + 3, a + c - 1);
		case OpCode.STORE_MEM_D:
			return Math.max(a, b) + 1;
		case OpCode.STORE_MEM_WORDS:
			return Math.max(b + 1, a + c);
		case OpCode.MFC0:
			return cop0FieldImplemented(b) ? a + 1 : 0;
		case OpCode.LOADNIL:
			return b === 0 ? 0 : a + b;
		case OpCode.CONCATN:
			return c === 0 ? a + 1 : Math.max(a + 1, b + c);
	}
	const reads = OPCODE_SCALAR_REGISTER_READS[op];
	let end = (reads & REGISTER_OPERAND_A) !== 0 || OPCODE_WRITES_REGISTER_A[op] !== 0 ? a + 1 : 0;
	if ((reads & REGISTER_OPERAND_B) !== 0 && b >= 0) end = Math.max(end, b + 1);
	if ((reads & REGISTER_OPERAND_C) !== 0 && c >= 0) end = Math.max(end, c + 1);
	if (op === OpCode.SELF) end = Math.max(end, a + 2);
	return end;
}

/** Image-wide state the verifier consumes. */
export type PreparationImage = {
	// Constant k: payload at constSlots[2k], tag at constSlots[2k + 1].
	readonly constSlots: Uint32Array;
	// Global operands name a bank slot below these counts.
	readonly globalSlotCount: number;
	readonly systemGlobalSlotCount: number;
	readonly tableTemplates: readonly TableTemplate[];
};

function constantIsString(image: PreparationImage, code: PreparedCode, k: number): boolean {
	return k < code.constantCount && image.constSlots[2 * (code.constantBase + k) + 1] === ValueTag.String;
}

const verifyOperation: DecodedOperation = { op: OpCode.MOV, a: 0, b: 0, c: 0, bx: 0 };

/**
 * Verify one word against its function, as lj_parse.c guarantees operands of
 * a parsed prototype: constants index the function's table, field keys are
 * strings, global slots exist and fixed registers stay inside the frame.
 * Returns the executable word, with a fault opcode when an operand is invalid.
 */
export function verifyInstructionWord(image: PreparationImage, code: PreparedCode, word: number, pc: number): number {
	const op = instructionOp(word);
	if (op >= BC_COUNT) return (word & ~0xff | DispatchOp.ReservedInstruction) >>> 0;
	const invalid = (word & ~0xff | DispatchOp.InvalidImageOperand) >>> 0;
	// Control stays inside the function (load-time checked for ROM, per word for RAM code),
	// and inside the part of it a frame link can name.
	if (pc - code.firstPc >= MAX_FUNCTION_INSTRUCTIONS * INSTRUCTION_BYTES) return invalid;
	const next = pc + INSTRUCTION_BYTES;
	if (bcHasJump(op)) {
		const target = instructionJumpTarget(pc, word);
		if (target < code.firstPc || target >= code.endPc) return invalid;
	}
	if ((!bcEndsFlow(op) && next >= code.endPc) || (bcSkipsNext(op) && next + INSTRUCTION_BYTES >= code.endPc)) return invalid;
	const count = code.constantCount, b = instructionB(word), c = instructionC(word), d = instructionD(word);
	if (op >= BC_ARITH_FIRST_VK && op < BC_ARITH_FIRST_VV + BC_ARITH_COUNT) {
		if ((op < BC_ARITH_FIRST_KV && c >= count) || (op >= BC_ARITH_FIRST_KV && op < BC_ARITH_FIRST_VV && b >= count)) return invalid;
	} else if (op >= BC_COMPARE_FIRST_VK && op < BC_COMPARE_FIRST_VV + BC_COMPARE_COUNT) {
		if ((op < BC_COMPARE_FIRST_KV && c >= count) || (op >= BC_COMPARE_FIRST_KV && op < BC_COMPARE_FIRST_VV && b >= count)) return invalid;
	} else switch (op) {
		case Bc.LOADK: if (d >= count) return invalid; break;
		case Bc.GETFIELD: case Bc.SELF: if (!constantIsString(image, code, c)) return invalid; break;
		case Bc.SETFIELD: if (!constantIsString(image, code, b)) return invalid; break;
		case Bc.SETFIELDK: if (!constantIsString(image, code, b) || c >= count) return invalid; break;
		case Bc.SETTK: case Bc.SETIK: if (c >= count) return invalid; break;
		case Bc.CLOSURE:
			if (d >= count || image.constSlots[2 * (code.constantBase + d) + 1] !== ValueTag.Integer) return invalid;
			break;
		// lj_parse.c gives TDUP a template constant: here the template's ordinal.
		case Bc.TDUP:
			if (d >= count || image.constSlots[2 * (code.constantBase + d) + 1] !== ValueTag.Integer
				|| image.constSlots[2 * (code.constantBase + d)] >= image.tableTemplates.length) return invalid;
			break;
		case Bc.GETGL: case Bc.SETGL: if (d >= image.globalSlotCount) return invalid; break;
		case Bc.GETSGL: case Bc.SETSGL: if (d >= image.systemGlobalSlotCount) return invalid; break;
		case Bc.ISNEXT: if (instructionA(word) < 3) return invalid; break;
		// CALL's operand layout: two arguments, at least one result.
		case Bc.ITERN: if (instructionA(word) < 3 || b !== 3 || c < 2) return invalid; break;
	}
	const operation = decodeOperation(word, pc, code.constantBase, verifyOperation);
	const extent = op === Bc.CLOSUREREG ? Math.max(instructionA(word), d) + 1
		: fixedRegisterExtent(operation.op, operation.a, operation.b, operation.c);
	return extent > code.capacity ? invalid : word;
}

/**
 * Issue tariff of a prepared word. A word that failed verification keeps
 * the tariff of its guest opcode; an unassigned opcode costs nothing.
 */
export function preparedWordCycles(code: PreparedCode, index: number): number {
	const op = instructionOp(code.base[index]);
	if (op < BC_COUNT) return BC_CYCLES[op];
	if (op === DispatchOp.ReservedInstruction) return 0;
	return BC_CYCLES[code.sourceBytes[code.sourceByteOffset + index * INSTRUCTION_BYTES]];
}

/** Decode a prepared function's semantic operands once, for native compilation. */
export function decodePreparedCode(code: PreparedCode): DecodedCode {
	const length = code.base.length;
	const bx = new Uint32Array(length);
	const decoded: DecodedCode = {
		code, ops: new Uint8Array(length), a: new Uint16Array(length), b: new Int32Array(length), c: new Int32Array(length),
		bx, sbx: new Int32Array(bx.buffer), requiredSlots: new Uint16Array(length),
	};
	const operation: DecodedOperation = { op: OpCode.MOV, a: 0, b: 0, c: 0, bx: 0 };
	for (let index = 0; index < length; ++index) decodePreparedWord(decoded, index, operation);
	return decoded;
}

/** Refresh one decoded word after its prepared word changed. */
export function decodePreparedWord(decoded: DecodedCode, index: number, operation: DecodedOperation): void {
	const word = decoded.code.base[index], op = instructionOp(word);
	if (op >= BC_COUNT) {
		decoded.ops[index] = op;
		decoded.a[index] = decoded.b[index] = decoded.c[index] = decoded.bx[index] = decoded.requiredSlots[index] = 0;
		return;
	}
	decodeOperation(word, (decoded.code.firstPc + index * INSTRUCTION_BYTES) >>> 0, decoded.code.constantBase, operation);
	decoded.ops[index] = operation.op;
	decoded.a[index] = operation.a;
	decoded.b[index] = operation.b;
	decoded.c[index] = operation.c;
	if (op === Bc.KSMI) decoded.sbx[index] = operation.bx;
	else decoded.bx[index] = operation.bx;
	decoded.requiredSlots[index] = op === Bc.CLOSUREREG ? Math.max(operation.a, operation.bx) + 1
		: fixedRegisterExtent(operation.op, operation.a, operation.b, operation.c);
}

/**
 * A published image: views of its validated ROM tables. Constants and
 * templates hold their final String ids, so publishing copies nothing.
 */
export type Blua32ExecutionImage = {
	readonly executionDomainId: ExecutionDomainId;
	readonly irqFunctionAddress: number;
	readonly staticEnd: number;
	readonly constSlots: Uint32Array;
	// Constructor templates by ordinal, the Integer constant of TDUP.
	readonly tableTemplates: readonly TableTemplate[];
	readonly globalSlotCount: number;
	readonly systemGlobalSlotCount: number;
	// The image's own global name records (BLUA32_GLOBAL_NAME_RECORD_SIZE bytes
	// each), naming the slots from globalNameBase on.
	readonly globalNames: Uint32Array;
	readonly globalNameBase: number;
	readonly romFunctions: Blua32RomFunctionDirectory;
	// Latched RAM code versions by function record address. Their words stay writable.
	readonly ramCode: Map<number, PreparedCode[]>;
};

export type Blua32FunctionRecordLatch = FunctionPrototype & {
	image: Blua32ExecutionImage;
	romBacked: boolean;
};
