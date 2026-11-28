import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { hashBytes } from '../../machine/ts/common/hash';
import { CpuRunKind, RunResult } from '../../machine/ts/machine/cpu/cpu';
import { valueInteger } from '../../machine/ts/machine/cpu/value';
import { RamHistory } from '../../machine/ts/machine/runtime/history/ram_history';
import type { Runtime } from '../../machine/ts/machine/runtime/runtime';
import { applyRuntimeCheckpointState, applyRuntimeSaveState, captureRuntimeCheckpointState, captureRuntimeSaveState, RuntimeRestoreOrigin } from '../../machine/ts/machine/runtime/save_state';
import { decodeRuntimeSaveState, encodeRuntimeSaveState } from '../../machine/ts/machine/runtime/save_state/codec';
import { RAM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { IO_IRQ_MASK, IRQ_VBLANK } from '../../machine/ts/spec/bmsx/io';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { GcPhase } from './native_heap/gc_heap';
import { nativeHeapReference } from './native_heap/reference';

interface StoreCheckpoint {
	name: string;
	row: number;
	resume: number;
	file: string;
	state: ReturnType<typeof captureRuntimeCheckpointState>;
	pages: ReturnType<RamHistory['capture']>;
}

/** Observe raw stores during one ordinary firmware call, against both cores. */
export class FullGcConformance {
	private readonly trace: string[] = [];
	private readonly expected: string[] = [];
	private readonly points: StoreCheckpoint[] = [];
	private readonly history = new RamHistory();
	private pages: ReturnType<RamHistory['capture']>;
	private readonly seed: string;
	private owner = 0;

	constructor(private readonly runtime: Runtime, private readonly native: string,
		private readonly directory: string, private readonly rom: string, private readonly cartridge?: string) {
		const memory = runtime.machine.memory;
		this.history.start(memory);
		this.pages = this.history.capture(memory, null);
		this.seed = join(directory, 'seed.state');
		writeFileSync(this.seed, encodeRuntimeSaveState(captureRuntimeSaveState(runtime)));
	}

	observe(command: string, result: number | string): void {
		this.trace.push(command);
		this.expected.push(String(result));
	}

	grant(cycles: number): RunResult {
		const { cpu, scheduler } = this.runtime.machine, { gc } = nativeHeapReference(cpu);
		const result = scheduler.runCpuSlice(0, cycles, undefined, CpuRunKind.Scheduled);
		const used = cycles - cpu.instructionBudgetRemaining;
		assert.ok(used > 0);
		if (this.owner !== 0 && this.collecting()) {
			assert.equal(result, RunResult.Yielded);
			this.held();
		}
		this.trace.push(`L ${cycles}`);
		this.expected.push(`${result} ${used} ${gc.fullEpochs()} ${gc.phase()} ${nativeHeapReference(cpu).luaHeap.usedBytes()}`);
		return result;
	}

	launch(): void {
		const { cpu } = this.runtime.machine;
		this.owner = cpu.activeThread.address;
		for (let n = 0; n < 4096 && !this.collecting(); ++n) this.grant(1);
		assert.ok(this.collecting(), 'firmware publishes the collection epochs');
		this.held();
	}

	private held(): void {
		const { cpu, memory } = this.runtime.machine;
		assert.equal(cpu.activeThread.address, this.owner);
		assert.equal(cpu.fixedInterruptActive(), false);
		assert.equal(memory.readIoU32(IO_IRQ_MASK), 0);
	}

	private collecting(): boolean {
		const { cpu } = this.runtime.machine;
		return nativeHeapReference(cpu).gc.fullEpochs() !== 0;
	}

	reach(predicate: () => boolean, store: string, cycles = 1, limit = 32768): void {
		for (let n = 0; n < limit && this.collecting() && !predicate(); ++n) this.grant(cycles);
		assert.ok(predicate(), `expected firmware store not reached: ${store}`);
		assert.equal(this.collecting(), true, 'the store must precede the end of the collection');
		this.held();
	}

	checkpoint(name: string, ranges: readonly (readonly [number, number])[]): void {
		const { cpu, memory, irqController } = this.runtime.machine;
		const file = join(this.directory, `${name}.state`);
		const row = this.trace.length;
		writeFileSync(file, encodeRuntimeSaveState(captureRuntimeSaveState(this.runtime)));
		for (const [start, end] of ranges) {
			this.trace.push(`H ${start} ${end}`);
			this.expected.push(String(hashBytes(memory.ramData(), start, end - start)));
		}
		this.trace.push('P');
		const activeDepth = cpu.getFrameDepth();
		this.expected.push(`${activeDepth} ${cpu.readFramePc(activeDepth - 1)}`);
		this.points.push({ name, row, resume: this.trace.length, file, state: captureRuntimeCheckpointState(this.runtime),
			pages: this.pages = this.history.capture(memory, this.pages) });
		const pending = irqController.captureState().pendingFlags;
		irqController.raise(IRQ_VBLANK);
		assert.equal(cpu.enterPendingInterrupt(), false);
		if ((pending & IRQ_VBLANK) === 0) irqController.acknowledge(IRQ_VBLANK);
	}

	finish(completion: number, validate: () => void): void {
		const { cpu, memory } = this.runtime.machine;
		const drain = () => {
			let result = RunResult.Yielded;
			for (let i = 0; i < 32768 && this.collecting(); ++i) result = this.grant(911);
			assert.equal(nativeHeapReference(cpu).gc.fullEpochs(), 0);
			assert.equal(nativeHeapReference(cpu).gc.phase(), GcPhase.Pause);
			validate();
			const low = memory.ramBusEnd() - RAM_BASE, end = memory.ramData().length;
			this.trace.push(`H ${low} ${end}`);
			this.expected.push(String(hashBytes(memory.ramData(), low, end - low)));
			this.owner = 0;
			for (let n = 0; n < 256 && result !== RunResult.Halted; ++n) result = this.grant(1_173);
			assert.equal(result, RunResult.Halted);
			assert.equal(this.runtime.readCompletionValues()[0], valueInteger(completion));
			this.trace.push('C');
			this.expected.push(String(completion));
		};
		const owner = this.owner, tail = this.trace.length;
		drain();
		const rows = this.expected.slice(), commands = this.trace.slice();
		this.compare('cold', this.seed, ['X', ...commands], rows);
		for (const { name, row, file } of this.points) {
			this.compare(`${name}-irq`, file, ['X', `i ${IRQ_VBLANK}`, 'I'], ['0']);
			this.compare(`${name}-rewind`, file, ['X', 'l', 's', ...commands.slice(row), 'u', ...commands.slice(row)], [...rows.slice(row), ...rows.slice(row)]);
		}
		const checkpoint = this.points.at(-1)!;
		assert.ok(checkpoint);
		const continued = join(this.directory, 'cpp.state');
		this.compare('export', checkpoint.file, ['X', `x ${continued}`], []);
		const replay = () => {
			this.trace.length = this.expected.length = tail;
			this.owner = owner;
			drain();
			assert.deepEqual(this.trace.slice(tail), commands.slice(tail));
			assert.deepEqual(this.expected.slice(tail), rows.slice(tail));
		};
		assert.equal(checkpoint.resume, tail, 'finish starts from the last checkpointed store');
		this.history.restore(memory, this.history.capture(memory, checkpoint.pages), checkpoint.pages);
		applyRuntimeCheckpointState(this.runtime, checkpoint.state, RuntimeRestoreOrigin.HistorySeek);
		replay();
		applyRuntimeSaveState(this.runtime, decodeRuntimeSaveState(readFileSync(continued), PSX_MACHINE_SPEC.ramBytes, PSX_MACHINE_SPEC.gxGpuVramBytes));
		replay();
	}

	private compare(name: string, state: string, commands: string[], expected: string[]): void {
		const path = join(this.directory, `${name}.trace`);
		writeFileSync(path, commands.join('\n'));
		const args = [this.rom, path, state];
		if (this.cartridge !== undefined) args.push(this.cartridge);
		const text = execFileSync(this.native, args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }).trimEnd();
		const rows = text === '' ? [] : text.split('\n');
		const diff = rows.findIndex((row, i) => row !== expected[i]);
		assert.equal(diff, -1, `${name}: observation ${diff}, C++=${rows[diff]}, TS=${expected[diff]}`);
		assert.equal(rows.length, expected.length);
	}
}
