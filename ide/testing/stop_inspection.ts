import { StockThreadField, ThreadStatus } from '../../toolchain/ts/firmware/stock_thread';
import type { Runtime } from '../../machine/ts/machine/runtime/runtime';
import type { BuiltFixtureProgram } from './fixture_media';
import type { TestDebugger } from './debugger';
import { TestInspection } from './inspection';
import { TestStack } from './stack';

/** A borrow of a real debugger stop; the debugger retires it before any CPU grant or cleanup. */
export class TestStopInspection extends TestInspection {
	public readonly state;
	public constructor(runtime: Runtime, program: BuiltFixtureProgram,
		stop: ReturnType<TestDebugger['snapshot']>, thread: number, detached: () => void) {
		super(runtime, program, detached);
		this.state = { ...stop, inspection: this.id, mode: 'stopped' as const, heap: 'stopped' as const,
			source: 'compiled-test-images' as const, canEvaluate: false, globals: this.globals,
			stack: runtime.machine.cpu.memory.readRamRecordWord(thread + StockThreadField.Status) === ThreadStatus.Dead ? { status: 'thread-closed' as const, thread }
				: { status: 'available' as const, thread,
					reference: this.addStack(new TestStack(runtime.machine.cpu, thread, program,
						runtime.machine.cpu.memory.readRamRecordWord(thread + StockThreadField.Status) === ThreadStatus.Failed ? 'failed-thread' : 'stopped-thread')) } };
	}
}
