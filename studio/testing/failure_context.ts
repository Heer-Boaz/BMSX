import type { CPU } from 'bmsx-machine/machine/cpu/cpu';
import type { BuiltFixtureProgram } from './fixture_media';
import type { ScenarioRunFailure } from './scenario/result_service';
import { TestStack } from './stack';
import { formatRuntimeStackFrame } from '../runtime/error_format';
import type { Runtime } from 'bmsx-machine/machine/runtime/runtime';
import { readSupervisorFaultReport, readSupervisorLuaError } from '../runtime/fault_state';
import { SuspendedGuestSession } from '../runtime/suspended_guest';

/** The latched fault of a target. A Lua error belongs to the thread it interrupted, not to the monitor that reports it. */
export function readLatchedFault(runtime: Runtime, program: BuiltFixtureProgram): { readonly thread: number; readonly message: string } | undefined {
	const report = readSupervisorFaultReport(runtime);
	if (report === undefined) return undefined;
	const cpu = runtime.machine.cpu;
	const error = readSupervisorLuaError({ currentBlua32Media: program.sourceMedia }, runtime, new SuspendedGuestSession(runtime));
	return error === undefined ? { thread: cpu.activeThread.address, message: report } : { thread: cpu.interruptedThreadAddress, message: error };
}

/** A failure keeps its own phase thread and compiled stack, not the active/authoring CPU. */
export class TestFailureContext {
	public readonly stack: TestStack;
	public readonly failure: ScenarioRunFailure;

	public constructor(
		cpu: CPU,
		public readonly thread: number,
		public readonly origin: 'failed-thread' | 'quarantined-cpu',
		public readonly cycles: number,
		public readonly videoTick: number,
		program: BuiltFixtureProgram,
		phase: ScenarioRunFailure['phase'], message: string,
	) {
		this.stack = new TestStack(cpu, thread, program, origin);
		const source = this.stack.frames.find(frame => frame.kind === 'source' && frame.resource.contextId === program.sourceMedia.cartridge!.sourceContextId);
		this.failure = { phase, message,
			location: source?.kind === 'source' ? { resource: source.resource, line: source.line, column: source.column } : undefined,
			stackTrace: this.stack.frames.map(frame => frame.kind === 'source'
				? `${frame.workspacePath}:${frame.line}:${frame.column} (${frame.functionName})`
				: formatRuntimeStackFrame(frame)).join('\n'),
		};
	}
}
