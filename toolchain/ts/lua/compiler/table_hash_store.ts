import { type Value, ValueTag, valueBool, valueFloatBits, valueInteger, valueIsNaN, valueTag, valuePayload } from '../../../../machine/ts/machine/cpu/value';
import { BLUA32_STRING_RECORD_ALIGNMENT_SHIFT } from '../../../../machine/ts/spec/blua32/image_format';
import { MAX_EXT_REGISTER_A, MAX_WIDE_RK_CONST, ValueMoveKind } from '../../../../machine/ts/spec/blua32/instruction_format';
import { MemoryAccessKind } from '../../../../machine/ts/spec/blua32/memory_access_kind';
import { OpCode } from '../../../../machine/ts/spec/blua32/opcode';
import { GC_BLACK_HEADER_MASK, STOCK_HASH_BYTE_LINK_CAPACITY, STOCK_HASH_CENSUS_LIMIT, STOCK_HASH_SLOT_BYTES, StockTableField } from '../../firmware/stock_object_layout';
import { canonicalTableKey, hashCanonicalTableKey, STOCK_BUILTIN_HASH_MULTIPLIER, STOCK_KEY_HASH_FOLD, STOCK_KEY_HASH_LEFT, STOCK_KEY_HASH_MULTIPLIER, STOCK_KEY_HASH_RIGHT } from '../../firmware/stock_table_key';
import type { ProgramConstant } from './program';
import type { Instruction } from './optimizer';
import type { TableStoreConstant } from './table_array_store';
import { emitOverwriteBarrier } from './table_store_barrier';
import { controlInstruction, emitPhysicalOperand } from './window_instructions';

export function hashOverwriteWords(origin: Instruction): number {
	return origin.op === OpCode.SETT && origin.b >= 0 && origin.literalKeyLane === undefined ? 11 : 9;
}

// The home hit falls straight through. Follow collision links in guest code
// out of line. Deletion retains the scalar or String key and links but retires a live entry.
export function emitHashOverwrite(instructions: Instruction[], origin: Instruction, base: number,
	constant: TableStoreConstant, rhs: ProgramConstant | undefined, miss: Instruction[], fixedKey: ProgramConstant | undefined): { hit: Instruction; absentKeys?: Instruction[]; sparseIntegerEntry?: number; integerKey?: number } | undefined {
	if (origin.freshReceiver || base + hashOverwriteWords(origin) - 1 > MAX_EXT_REGISTER_A) return;
	let fixedWord: Value | undefined;
	if (typeof fixedKey === 'boolean') fixedWord = valueBool(fixedKey);
	else if (fixedKey !== undefined && typeof fixedKey !== 'string') {
		if (fixedKey === null || fixedKey.kind === 'builtin') return;
		fixedWord = fixedKey.kind === 'integer' ? valueInteger(fixedKey.word) : canonicalTableKey(valueFloatBits(fixedKey.word));
		if (valueIsNaN(fixedWord)) return;
	}
	const constants = [ValueTag.Table, ValueTag.Nil, ValueTag.Float, fixedWord === undefined ? ValueTag.String : valueTag(fixedWord), 1, 2,
		BLUA32_STRING_RECORD_ALIGNMENT_SHIFT, ValueTag.DeadKey, GC_BLACK_HEADER_MASK, ValueTag.Thread, ValueTag.BuiltinFunction, STOCK_HASH_SLOT_BYTES, STOCK_HASH_BYTE_LINK_CAPACITY].map(constant);
	const mayErase = rhs === null || rhs === undefined;
	if (mayErase) constants.push(...[STOCK_HASH_CENSUS_LIMIT, STOCK_HASH_SLOT_BYTES + 1, STOCK_HASH_SLOT_BYTES + 4, StockTableField.NewIndexAbsent].map(constant));
	const homeHash = fixedWord === undefined ? undefined : constant(hashCanonicalTableKey(fixedWord) | 0);
	const payload = fixedWord === undefined ? undefined : constant(valuePayload(fixedWord) | 0);
	if ((homeHash !== undefined && homeHash > MAX_WIDE_RK_CONST) || (payload !== undefined && payload > MAX_WIDE_RK_CONST)) return;
	const positiveKey = fixedWord !== undefined && valueTag(fixedWord) === ValueTag.Integer && (valuePayload(fixedWord) | 0) > 0;
	const predecessor = positiveKey ? constant(valuePayload(fixedWord!) - 1) : undefined;
	if (predecessor !== undefined && predecessor > MAX_WIDE_RK_CONST) return;
	const polymorphic = hashOverwriteWords(origin) === 11;
	const hashConstants = polymorphic ? [hashCanonicalTableKey(valueBool(false)) | 0, hashCanonicalTableKey(valueBool(true)) | 0,
		ValueTag.Integer, STOCK_KEY_HASH_LEFT, STOCK_KEY_HASH_RIGHT, STOCK_KEY_HASH_FOLD, STOCK_KEY_HASH_MULTIPLIER | 0, ValueTag.Thread, ValueTag.CodeFunction, ValueTag.BuiltinFunction, STOCK_BUILTIN_HASH_MULTIPLIER, -2147483648].map(constant) : [];
	if (hashConstants.some(index => index > MAX_WIDE_RK_CONST)) return;
	const [falseHash, trueHash, integer, leftShift, rightShift, foldShift, multiplier, thread, code, builtin, builtinMultiplier, intMin] = hashConstants.map(index => -1 - index);
	if (constants.some(index => index > MAX_WIDE_RK_CONST)) return;
	const [table, zero, float, keyTag, one, shift2, shift3, dead, blackMask, edgeThread, edgeBuiltin, nodeBytes, byteLimit, censusLimit, byteNodeBytes, wideNodeBytes, absentOffset] = constants.map(index => -1 - index);
	let otherKind: Instruction | undefined;
	const emit = (op: OpCode, a: number, b: number, c = 0) => {
		instructions.push(controlInstruction(origin, op, a, b, c));
	};
	const absent: Instruction[] = mayErase ? [] : miss;
	// Exhausting a canonical fixed-key chain proves absence. Finding a
	// retained key with a dead value does not: insertion reuses that node.
	const absentKeys: Instruction[] | undefined = fixedKey !== undefined && rhs !== null ? [] : undefined;
	const exhausted = absentKeys && rhs === undefined ? [] : absentKeys ?? absent;
	const reject = (op: OpCode, test: 0 | 1, left: number, right: number, exits = miss) => {
		emit(op, test, left, right);
		const branch = controlInstruction(origin, OpCode.JMP, 0, 0);
		instructions.push(branch);
		exits.push(branch);
	};
	const field = (out: number, receiver: number, offset: StockTableField) => {
		instructions.push({ ...controlInstruction(origin, OpCode.LOAD_MEM_D, out, receiver, MemoryAccessKind.Word), disp: offset >>> 2 });
	};

	const word = base, kind = base + 1, words = base + 2, capacity = base + 3;
	const key = base + 4, home = base + 5, work = base + 6, tagAddress = base + 7, remaining = base + 8;
	const dynamic = fixedKey === undefined;
	const keyOperand = origin.op === OpCode.SETT ? origin.b : -1 - origin.b;
	const keyValue = keyOperand < 0 ? key : keyOperand;
	if (dynamic) {
		if (keyOperand < 0) emitPhysicalOperand(instructions, origin, key, keyOperand);
		emit(OpCode.MOV, word, keyValue, ValueMoveKind.Tag);
		emit(OpCode.EQ, 0, word, keyTag);
		otherKind = controlInstruction(origin, OpCode.JMP, 0, 0);
		instructions.push(otherKind);
	}
	if (homeHash === undefined) {
		if (!dynamic) emitPhysicalOperand(instructions, origin, key, keyOperand);
		emit(OpCode.MOV, key, keyValue, ValueMoveKind.Payload);
		emit(OpCode.SHR, home, key, shift3);
	}
	const expectedTag = polymorphic ? base + 9 : keyTag;
	if (polymorphic) emit(OpCode.MOV, expectedTag, word);
	const receiverCheck = instructions.length;
	const value = origin.c >= 0 ? origin.c : word;
	// A fixed positive key arrives from the capacity branch with the
	// receiver, value and barrier already prepared in the same slots.
	if (!positiveKey) {
		emit(OpCode.MOV, word, origin.a, ValueMoveKind.Tag);
		reject(OpCode.EQ, 0, word, table);
		if (rhs !== null) {
			if (origin.c < 0) emitPhysicalOperand(instructions, origin, value, origin.c);
			emit(OpCode.MOV, kind, value, ValueMoveKind.Tag);
		}
		emit(OpCode.MOV, words, origin.a, ValueMoveKind.Payload);
		if (rhs === undefined || typeof rhs === 'string') {
			emitOverwriteBarrier(instructions, origin, miss, words, kind, work, rhs === undefined, float, blackMask, edgeThread, edgeBuiltin);
		}
	}
	field(capacity, words, StockTableField.HashCapacity);
	reject(OpCode.EQ, 1, capacity, zero, exhausted);
	field(words, words, StockTableField.HashStorage);

	// The home mask is also the maximum number of successors. Keep it
	// live instead of initializing another counter on the home-hit path.
	emit(OpCode.SUB, remaining, capacity, one);
	emit(OpCode.BAND, home, homeHash === undefined ? home : -1 - homeHash, remaining);
	const probe = instructions.length;
	emit(OpCode.SHL, work, home, shift2);
	emit(OpCode.ADD, work, words, work);
	emit(OpCode.LOAD_MEM, work, work, MemoryAccessKind.Word);
	emit(OpCode.EQ, 0, work, payload === undefined ? key : -1 - payload);
	const payloadMismatch = controlInstruction(origin, OpCode.JMP, 0, 0);
	instructions.push(payloadMismatch);

	emit(OpCode.SHL, tagAddress, capacity, shift3); // Two payload word planes precede the tag planes.
	emit(OpCode.ADD, tagAddress, words, tagAddress);
	emit(OpCode.ADD, tagAddress, tagAddress, home);
	emit(OpCode.LOAD_MEM, work, tagAddress, MemoryAccessKind.U8);
	emit(OpCode.EQ, 0, work, expectedTag);
	const tagMismatch = controlInstruction(origin, OpCode.JMP, 0, 0);
	instructions.push(tagMismatch);
	emit(OpCode.ADD, tagAddress, tagAddress, capacity);
	emit(OpCode.LOAD_MEM, work, tagAddress, MemoryAccessKind.U8);
	reject(OpCode.EQ, 1, work, zero, absent);
	reject(OpCode.EQ, 1, work, dead, absent); // Neither retained-key form is a live mapping.

	// Only reached for a positive literal after the array capacity miss.
	const frontier = (erase: boolean) => {
		if (predecessor === undefined) return;
		emit(OpCode.MOV, words, origin.a, ValueMoveKind.Payload);
		field(work, words, StockTableField.LengthHint);
		emitPhysicalOperand(instructions, origin, word, -1 - (erase ? predecessor : payload!));
		emit(OpCode.EQ, 1, work, -1 - (erase ? payload! : predecessor));
		instructions.push({ ...controlInstruction(origin, OpCode.STORE_MEM_D, word, words, MemoryAccessKind.Word),
			disp: StockTableField.LengthHint >>> 2 });
	};
	const erase = rhs === undefined ? controlInstruction(origin, OpCode.JMP, 0, 0) : undefined;
	if (erase) {
		emit(OpCode.EQ, 1, kind, zero);
		instructions.push(erase);
	}
	if (rhs !== null) {
		// A literal Integer is already the raw word consumed by STORE_MEM.
		if (!(rhs && typeof rhs === 'object' && rhs.kind === 'integer')) emit(OpCode.MOV, word, value, ValueMoveKind.Payload);
		emit(OpCode.ADD, home, home, capacity);
		emit(OpCode.SHL, home, home, shift2);
		emit(OpCode.ADD, words, words, home);
		emit(OpCode.STORE_MEM, word, words, MemoryAccessKind.Word);
		emit(OpCode.EQ, 0, work, kind);
		emit(OpCode.STORE_MEM, kind, tagAddress, MemoryAccessKind.U8);
		frontier(false);
	}
	const clearTop = controlInstruction(origin, OpCode.MOV, base, 0, ValueMoveKind.SetTopImmediate);
	const hit = controlInstruction(origin, OpCode.JMP, 0, 0);
	const integerKey = base + 10;
	const finish = () => {
		if (polymorphic) {
			const skip: Instruction[] = [];
			reject(OpCode.EQ, 0, expectedTag, integer, skip);
			reject(OpCode.LE, 1, integerKey, zero, skip);
			emit(OpCode.SUB, word, integerKey, one);
			emit(OpCode.MOV, words, origin.a, ValueMoveKind.Payload);
			field(work, words, StockTableField.LengthHint);
			// Select the old and new frontier from the original RHS.
			if (rhs === undefined) {
				emit(OpCode.MOV, home, integerKey);
				emit(OpCode.EQ, 1, kind, zero);
				emit(OpCode.MOV, home, word);
				emit(OpCode.EQ, 1, kind, zero);
				emit(OpCode.MOV, word, integerKey);
			}
			emit(OpCode.EQ, 1, work, rhs === null ? integerKey : word);
			instructions.push({ ...controlInstruction(origin, OpCode.STORE_MEM_D,
				rhs === null ? word : rhs === undefined ? home : integerKey, words, MemoryAccessKind.Word),
				disp: StockTableField.LengthHint >>> 2 });
			for (const branch of skip) branch.target = instructions.length;
		}
		instructions.push(clearTop, hit);
	};
	let finished = instructions.length;
	let retireObject: Instruction | undefined;
	let eraseValue: number;
	let eraseFrontier: number | undefined;
	if (rhs !== null) finish();
	if (erase) erase.target = instructions.length;
	if (mayErase) {
		// Erasure retains the key and links. Larger hash planes
		// publish their live census before the cleared value lanes.
		emit(OpCode.LE, 1, capacity, censusLimit);
		const noCensus = controlInstruction(origin, OpCode.JMP, 0, 0);
		instructions.push(noCensus);
		emit(OpCode.MUL, work, capacity, byteNodeBytes);
		emit(OpCode.LE, 0, capacity, byteLimit);
		emit(OpCode.MUL, work, capacity, wideNodeBytes);
		emit(OpCode.ADD, work, words, work);
		emit(OpCode.LOAD_MEM, word, work, MemoryAccessKind.Word);
		emit(OpCode.SUB, word, word, one);
		emit(OpCode.STORE_MEM, word, work, MemoryAccessKind.Word);
		noCensus.target = instructions.length;
		if (polymorphic) {
			emit(OpCode.LE, 1, table, expectedTag);
			retireObject = controlInstruction(origin, OpCode.JMP, 0, 0);
			instructions.push(retireObject);
		}
		eraseValue = instructions.length;
		emit(OpCode.K0, word, 0);
		emit(OpCode.ADD, home, home, capacity);
		emit(OpCode.SHL, home, home, shift2);
		emit(OpCode.ADD, words, words, home);
		emit(OpCode.STORE_MEM, word, words, MemoryAccessKind.Word);
		emit(OpCode.STORE_MEM, word, tagAddress, MemoryAccessKind.U8);
		if (positiveKey) eraseFrontier = instructions.length;
		frontier(true);
	}
	if (mayErase && (dynamic || fixedKey === '__newindex')) {
		let ordinaryKey: Instruction | undefined, notString: Instruction | undefined;
		if (dynamic) {
			// The canonical name is bound by the same image loader as every
			// other String literal. Compare its identity, not its bytes.
			if (polymorphic) {
				emit(OpCode.EQ, 0, expectedTag, keyTag);
				notString = controlInstruction(origin, OpCode.JMP, 0, 0);
				instructions.push(notString);
			}
			emitPhysicalOperand(instructions, origin, work, -1 - constant('__newindex'));
			emit(OpCode.MOV, work, work, ValueMoveKind.Payload);
			emit(OpCode.EQ, 0, key, work);
			ordinaryKey = controlInstruction(origin, OpCode.JMP, 0, 0);
			instructions.push(ordinaryKey);
		}
		emit(OpCode.MOV, words, origin.a, ValueMoveKind.Payload);
		emit(OpCode.K1, word, 0);
		emit(OpCode.ADD, words, words, absentOffset);
		emit(OpCode.STORE_MEM, word, words, MemoryAccessKind.U8);
		if (notString) notString.target = instructions.length;
		if (ordinaryKey) ordinaryKey.target = instructions.length;
	}
	if (rhs === null) {
		finished = instructions.length;
		finish();
	} else if (erase) instructions.push({ ...controlInstruction(origin, OpCode.JMP, 0, 0), target: finished });
	// A numeric key can have the requested String's payload. Both mismatches
	// start from the same node; compare both lanes at every successor.
	payloadMismatch.target = tagMismatch.target = instructions.length;
	reject(OpCode.EQ, 1, remaining, zero, exhausted);
	emit(OpCode.SUB, remaining, remaining, one);
	emit(OpCode.MUL, work, capacity, nodeBytes);
	emit(OpCode.ADD, work, words, work);
	emit(OpCode.LE, 0, capacity, byteLimit);
	const wide = controlInstruction(origin, OpCode.JMP, 0, 0);
	instructions.push(wide);
	emit(OpCode.ADD, work, work, home);
	emit(OpCode.LOAD_MEM, home, work, MemoryAccessKind.U8);
	reject(OpCode.LE, 1, byteLimit, home, exhausted); // Signed byte sentinel.
	instructions.push({ ...controlInstruction(origin, OpCode.JMP, 0, 0), target: probe });
	wide.target = instructions.length;
	emit(OpCode.SHL, home, home, shift2);
	emit(OpCode.ADD, work, work, home);
	emit(OpCode.LOAD_MEM, home, work, MemoryAccessKind.Word);
	reject(OpCode.LT, 1, home, zero, exhausted);
	instructions.push({ ...controlInstruction(origin, OpCode.JMP, 0, 0), target: probe });
	if (mayErase) {
		if (absentKeys && rhs === undefined) {
			for (const branch of exhausted) branch.target = instructions.length;
			reject(OpCode.EQ, 0, kind, zero, absentKeys);
		}
		for (const branch of absent) branch.target = instructions.length;
		if (rhs === undefined) reject(OpCode.EQ, 0, kind, zero);
		// A raw Float hit is already canonical. A miss is not proof of
		// absence: integral Floats alias Integers, and NaN can raise.
		if (polymorphic) reject(OpCode.EQ, 1, expectedTag, float);
		// A missing key and nil RHS is a no-op only without __newindex.
		emit(OpCode.MOV, words, origin.a, ValueMoveKind.Payload);
		field(work, words, StockTableField.Metatable);
		reject(OpCode.EQ, 0, work, zero);
		// Even an absent positive key retracts a matching length hint.
		instructions.push({ ...controlInstruction(origin, OpCode.JMP, 0, 0), target: eraseFrontier ?? finished });
	}
	if (retireObject) {
		// next(t, deletedKey) needs the former identity, but neither lane
		// may keep the deleted object alive. Keep the chain link untouched.
		retireObject.target = instructions.length;
		// Builtins and ROM functions retain their identity in the key lanes.
		emit(OpCode.LT, 1, thread, expectedTag);
		instructions.push({ ...controlInstruction(origin, OpCode.JMP, 0, 0), target: eraseValue! });
		emit(OpCode.EQ, 1, expectedTag, builtin);
		instructions.push({ ...controlInstruction(origin, OpCode.JMP, 0, 0), target: eraseValue! });
		emit(OpCode.SHL, work, home, shift2);
		emit(OpCode.ADD, work, words, work);
		emit(OpCode.STORE_MEM, expectedTag, work, MemoryAccessKind.Word);
		emit(OpCode.SUB, work, tagAddress, capacity);
		emit(OpCode.K0, word, 0);
		emit(OpCode.STORE_MEM, word, work, MemoryAccessKind.U8);
		emit(OpCode.ADD, home, home, capacity);
		emit(OpCode.SHL, home, home, shift2);
		emit(OpCode.ADD, words, words, home);
		emit(OpCode.STORE_MEM, key, words, MemoryAccessKind.Word);
		emitPhysicalOperand(instructions, origin, word, dead);
		emit(OpCode.STORE_MEM, word, tagAddress, MemoryAccessKind.U8);
		instructions.push({ ...controlInstruction(origin, OpCode.JMP, 0, 0), target: finished });
	}
	let sparseIntegerEntry: number | undefined;
	if (otherKind && polymorphic) {
		otherKind.target = instructions.length;
		emit(OpCode.MOV, expectedTag, word);
		// Nonpositive integers are hash-only and do not participate in the length frontier.
		emit(OpCode.EQ, 0, word, integer);
		const notInteger = controlInstruction(origin, OpCode.JMP, 0, 0);
		instructions.push(notInteger);
		emit(OpCode.MOV, integerKey, keyValue);
		const integerReady = instructions.length;
		const array = controlInstruction(origin, OpCode.JMP, 0, 0);
		emit(OpCode.LT, 1, zero, integerKey);
		instructions.push(array);
		const hashIntegerKey = instructions.length;
		emit(OpCode.MOV, key, integerKey);
		const mix = instructions.length;
		emit(OpCode.SHL, work, key, leftShift);
		emit(OpCode.SHR, home, key, rightShift);
		emit(OpCode.BOR, home, home, work);
		emit(OpCode.BXOR, home, home, key);
		emit(OpCode.MUL, home, home, multiplier);
		emit(OpCode.SHR, work, home, foldShift);
		emit(OpCode.BXOR, home, home, work);
		instructions.push({ ...controlInstruction(origin, OpCode.JMP, 0, 0), target: receiverCheck });
		const mixPayload = instructions.length;
		emit(OpCode.MOV, key, keyValue, ValueMoveKind.Payload);
		instructions.push({ ...controlInstruction(origin, OpCode.JMP, 0, 0), target: mix });
		notInteger.target = instructions.length;
		emit(OpCode.EQ, 0, word, float);
		const nonFloat = controlInstruction(origin, OpCode.JMP, 0, 0);
		instructions.push(nonFloat);
		// BOR accepts only exact int32 operands. Keep all other Float keys
		// on the raw hash path, including NaNs and either infinity.
		emit(OpCode.LT, 1, keyValue, intMin);
		instructions.push({ ...controlInstruction(origin, OpCode.JMP, 0, 0), target: mixPayload });
		emit(OpCode.UNM, work, keyValue);
		emit(OpCode.LE, 1, work, intMin);
		instructions.push({ ...controlInstruction(origin, OpCode.JMP, 0, 0), target: mixPayload });
		emit(OpCode.MOD, work, keyValue, one);
		emit(OpCode.EQ, 0, work, zero);
		instructions.push({ ...controlInstruction(origin, OpCode.JMP, 0, 0), target: mixPayload });
		emit(OpCode.BOR, integerKey, keyValue, zero);
		emitPhysicalOperand(instructions, origin, word, integer);
		emit(OpCode.MOV, expectedTag, word);
		instructions.push({ ...controlInstruction(origin, OpCode.JMP, 0, 0), target: integerReady });
		nonFloat.target = instructions.length;
		emit(OpCode.LT, 0, word, table);
		const object = controlInstruction(origin, OpCode.JMP, 0, 0);
		instructions.push(object);
		reject(OpCode.LT, 1, word, one);
		reject(OpCode.LT, 1, shift2, word);
		emit(OpCode.K0, key, 0);
		emitPhysicalOperand(instructions, origin, home, falseHash);
		emit(OpCode.EQ, 1, word, shift2);
		// Predicate a single RK operation even when home needs a wide register.
		emit(OpCode.BOR, home, trueHash, zero);
		instructions.push({ ...controlInstruction(origin, OpCode.JMP, 0, 0), target: receiverCheck });
		object.target = instructions.length;
		emit(OpCode.EQ, 1, word, code);
		instructions.push({ ...controlInstruction(origin, OpCode.JMP, 0, 0), target: mixPayload });
		reject(OpCode.LT, 1, thread, word);
		emit(OpCode.EQ, 0, word, builtin);
		instructions.push({ ...controlInstruction(origin, OpCode.JMP, 0, 0), target: mixPayload });
		emit(OpCode.MOV, key, keyValue, ValueMoveKind.Payload);
		emit(OpCode.ADD, home, key, one);
		emit(OpCode.MUL, home, home, builtinMultiplier);
		instructions.push({ ...controlInstruction(origin, OpCode.JMP, 0, 0), target: receiverCheck });
		// Enter only from a proved integer array-capacity miss. The array
		// path leaves the receiver payload in base+2 and clobbers word.
		sparseIntegerEntry = instructions.length;
		emitPhysicalOperand(instructions, origin, expectedTag, integer);
		instructions.push({ ...controlInstruction(origin, OpCode.JMP, 0, 0), target: hashIntegerKey });
		array.target = instructions.length;
	} else if (otherKind) otherKind.target = instructions.length;
	return { hit, absentKeys, sparseIntegerEntry, integerKey: polymorphic ? integerKey : undefined };
}
