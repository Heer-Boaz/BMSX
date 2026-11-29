import type { CPU } from '../../machine/ts/machine/cpu/cpu';
import { StockThreadField } from '../../toolchain/ts/firmware/stock_thread';
import type { ExecutionDomainId } from '../../machine/ts/spec/blua32/execution_domain';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import type { BuiltFixtureProgram } from './fixture_media';
import type { Blua32CompiledSource } from '../../toolchain/ts/rompack/blua32_sources';
import { buildLuaStackFrames, readSoftwareStack, type RuntimeStackFrame, type RuntimeStackTraceFrame, type SourceStackTraceFrame } from '../runtime/stack_trace';

/** Compiled locations of one borrowed physical thread, captured before that thread can execute again. */
export class TestStack {
	public readonly physical: readonly RuntimeStackFrame[];
	public readonly frames: readonly RuntimeStackTraceFrame[];
	public readonly sources: ReadonlyMap<SourceStackTraceFrame, Blua32CompiledSource>;

	public constructor(cpu: CPU, public readonly thread: number, program: BuiltFixtureProgram,
		public readonly origin: 'failed-thread' | 'quarantined-cpu' | 'stopped-thread') {
		const memory = cpu.memory;
		const live = origin === 'quarantined-cpu' || (origin === 'stopped-thread' && memory.readRamRecordWord(thread + StockThreadField.Backing) === cpu.backingAddress);
		this.physical = live
			? readSoftwareStack(memory, program.sourceMedia, cpu.activeCartridgeSlot(), cpu.pc, cpu.backingAddress,
				cpu.registerBase + cpu.registers.capacity(), cpu.registerBase)
			: readSoftwareStack(memory, program.sourceMedia, (memory.readRamRecordWord(thread + StockThreadField.Domain) | 0) as ExecutionDomainId,
				memory.readRamRecordWord(thread + StockThreadField.Pc) - (origin === 'failed-thread' ? INSTRUCTION_BYTES : 0),
				memory.readRamRecordWord(thread + StockThreadField.Backing), memory.readRamRecordWord(thread + StockThreadField.Capacity),
				memory.readRamRecordWord(thread + StockThreadField.Basis));
		const stack = buildLuaStackFrames(this.physical);
		this.frames = stack.frames;
		this.sources = stack.sources;
	}
}
