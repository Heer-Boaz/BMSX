import { numberToF32Bits } from '../../../common/float32';
import {
	CPU_CAUSE_CODE_ADDRESS_ERROR_LOAD, LUA_FAULT_REASON_INVALID_ARGUMENT, CPU_CAUSE_CODE_ADDRESS_ERROR_STORE,
	CPU_CAUSE_CODE_DATA_BUS_ERROR,
} from '../../../spec/blua32/cop0';
import { MemoryAccessKind, MEMORY_ACCESS_KIND_ALIGNMENT_MASKS } from '../../../spec/blua32/memory_access_kind';
import { luaFloatResultBits } from '../../../spec/blua32/numeric';
import { ValueTag, valuePayload } from '../../../spec/blua32/value';
import { NO_BLOCKED_MAPPED_WRITE } from '../../memory/memory';
import type { CPU } from '../cpu';
import { LuaExecutionError } from '../errors';
import type { CallFrame } from '../frames/call_state';
import { valueIsNumber, valueIsInteger, valueIsFloat, asInteger, asFloat } from '../values/value';
import { wordOperand } from '../values/value_arithmetic';
import { PendingMemoryKind } from './memory_operation';

export function executeMemoryLoad(cpu: CPU, frame: CallFrame, destination: number, kind: MemoryAccessKind, address: number): void {
	if ((address & MEMORY_ACCESS_KIND_ALIGNMENT_MASKS[kind]) !== 0) {
		cpu.enterSynchronousAddressException(frame, CPU_CAUSE_CODE_ADDRESS_ERROR_LOAD, address);
		return;
	}
	const faultSequence = cpu.memory.readBusFaultSequence();
	let payload: number;
	let tag: ValueTag = ValueTag.Integer;
	switch (kind) {
		case MemoryAccessKind.Word: payload = cpu.memory.readMappedWord(address); break;
		case MemoryAccessKind.U8: payload = cpu.memory.readMappedU8(address); break;
		case MemoryAccessKind.U16LE: payload = cpu.memory.readMappedU16LE(address); break;
		case MemoryAccessKind.U32LE: payload = cpu.memory.readMappedU32LE(address); break;
		case MemoryAccessKind.F32LE: tag = ValueTag.Float; payload = cpu.memory.readMappedU32LE(address); break;
		case MemoryAccessKind.F64LE: tag = ValueTag.Float; payload = luaFloatResultBits(cpu.memory.readMappedF64LE(address)); break;
	}
	if (cpu.memory.readBusFaultSequence() !== faultSequence) {
		cpu.enterSynchronousException(frame, CPU_CAUSE_CODE_DATA_BUS_ERROR);
		return;
	}
	frame.registers.setEncoded(destination, tag, payload);
}

export function executeMemoryStore(cpu: CPU, frame: CallFrame, source: number, kind: MemoryAccessKind, address: number): void {
	if ((address & MEMORY_ACCESS_KIND_ALIGNMENT_MASKS[kind]) !== 0) {
		cpu.enterSynchronousAddressException(frame, CPU_CAUSE_CODE_ADDRESS_ERROR_STORE, address);
		return;
	}
	continueMemoryStore(cpu, frame, source, kind, address);
}

function continueMemoryStore(cpu: CPU, frame: CallFrame, source: number, kind: MemoryAccessKind, address: number): void {
	if (!cpu.memory.mappedWriteReady(address)) {
		cpu.blockMappedWrite(frame, address, PendingMemoryKind.Store, address, kind, source, 0);
		return;
	}
	if (source >= frame.registers.capacity()) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	const value = frame.registers.get(source);
	const faultSequence = cpu.memory.readBusFaultSequence();
	switch (kind) {
		case MemoryAccessKind.Word: cpu.memory.writeMappedWord(address, wordOperand(value)); break;
		case MemoryAccessKind.U8: cpu.memory.writeMappedU8(address, wordOperand(value)); break;
		case MemoryAccessKind.U16LE: cpu.memory.writeMappedU16LE(address, wordOperand(value)); break;
		case MemoryAccessKind.U32LE: cpu.memory.writeMappedU32LE(address, wordOperand(value)); break;
		case MemoryAccessKind.F32LE:
			if (!valueIsNumber(value)) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			cpu.memory.writeMappedU32LE(address, valueIsFloat(value) ? valuePayload(value) : numberToF32Bits(asInteger(value))); break;
		case MemoryAccessKind.F64LE:
			if (!valueIsNumber(value)) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			cpu.memory.writeMappedF64LE(address, valueIsInteger(value) ? asInteger(value) : asFloat(value)); break;
	}
	if (cpu.memory.readBusFaultSequence() !== faultSequence) {
		cpu.enterSynchronousException(frame, CPU_CAUSE_CODE_DATA_BUS_ERROR);
	}
}

export function executeWordStores(cpu: CPU, frame: CallFrame, addr: number, valueBase: number, valueCount: number): void {
	if ((addr & MEMORY_ACCESS_KIND_ALIGNMENT_MASKS[MemoryAccessKind.Word]) !== 0) {
		cpu.enterSynchronousAddressException(frame, CPU_CAUSE_CODE_ADDRESS_ERROR_STORE, addr);
		return;
	}
	continueWordStores(cpu, frame, addr, valueBase, valueCount);
}

function continueWordStores(cpu: CPU, frame: CallFrame, addr: number, valueBase: number, valueCount: number): void {
	const blockedAddress = cpu.memory.firstBlockedMappedWordWrite(addr, valueCount);
	if (blockedAddress !== NO_BLOCKED_MAPPED_WRITE) {
		cpu.blockMappedWrite(frame, blockedAddress, PendingMemoryKind.WordStores, addr, MemoryAccessKind.Word, valueBase, valueCount);
		return;
	}
	cpu.instructionBudgetRemaining -= valueCount;
	const faultSequence = cpu.memory.readBusFaultSequence();
	const available = Math.max(0, Math.min(valueCount, frame.registers.capacity() - valueBase));
	let writeAddr = addr;
	for (let offset = 0; offset < available; offset += 1) {
		cpu.memory.writeMappedWord(writeAddr, wordOperand(frame.registers.get(valueBase + offset)));
		if (cpu.memory.readBusFaultSequence() !== faultSequence) {
			cpu.enterSynchronousException(frame, CPU_CAUSE_CODE_DATA_BUS_ERROR);
			return;
		}
		writeAddr = (writeAddr + 4) >>> 0;
	}
	if (available !== valueCount) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
}

export function resumePendingMemoryOperation(cpu: CPU): void {
	const operation = cpu.pendingMemory;
	const kind = operation.kind, accessKind = operation.accessKind;
	const address = operation.address, registerIndex = operation.registerIndex, wordCount = operation.wordCount;
	const frame = cpu.activeThread.currentFrame!;
	cpu.currentInstructionPc = operation.instructionPc;
	frame.pc = operation.nextPc;
	operation.kind = PendingMemoryKind.None;
	if (kind === PendingMemoryKind.Store) continueMemoryStore(cpu, frame, registerIndex, accessKind, address);
	else continueWordStores(cpu, frame, address, registerIndex, wordCount);
}
