import type { CPU } from '../../machine/ts/machine/cpu/cpu';
import { FRAME_COMPLETION, FRAME_EXCEPTION } from '../../machine/ts/machine/cpu/frames/call_state';
import { pcDomain } from '../../machine/ts/machine/cpu/frames/closure';
import { valueFromTag } from '../../machine/ts/spec/blua32/value';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import type { BuiltFixtureProgram } from './fixture_media';
import type { Blua32CompiledSource } from '../../toolchain/ts/rompack/blua32_sources';
import { blua32FunctionIndexAtAddress } from '../../toolchain/ts/rompack/blua32_image';
import { buildLuaStackFrames, type RuntimeStackFrame, type RuntimeStackTraceFrame, type SourceStackTraceFrame } from '../runtime/stack_trace';

/** Compiled locations of one borrowed physical thread, captured before that thread can execute again. */
export class TestStack {
	public readonly physical: readonly RuntimeStackFrame[];
	public readonly frames: readonly RuntimeStackTraceFrame[];
	public readonly sources: ReadonlyMap<SourceStackTraceFrame, Blua32CompiledSource>;

	public constructor(cpu: CPU, public readonly thread: number, program: BuiltFixtureProgram,
		public readonly origin: 'failed-thread' | 'quarantined-cpu' | 'stopped-thread') {
		const physical = new Array<RuntimeStackFrame>(cpu.readThreadFrameDepth(thread));
		// One walk from the running frame down; -1 stands for "no child".
		let childFlags = -1;
		cpu.forEachThreadFrame(thread, (index, frame, pc) => {
			const functionAddress = frame.code, domain = pcDomain(functionAddress);
			const image = (domain === -1 ? program.sourceMedia.system : program.sourceMedia.cartridge)!;
			// A caller is traced at its call site: the word before its resume position, or that
			// position itself under an exception frame (CPU.readThreadFrameCallSitePc).
			const tracePc = childFlags === -1 ? pc - (origin === 'failed-thread' ? INSTRUCTION_BYTES : 0)
				: (childFlags & (FRAME_COMPLETION | FRAME_EXCEPTION)) !== 0 ? pc : pc - INSTRUCTION_BYTES;
			physical[index] = { executionDomainId: domain, toolingImage: image, functionAddress,
				function: valueFromTag(frame.functionTag, frame.functionWord),
				functionIndex: blua32FunctionIndexAtAddress(image.layout, functionAddress), tracePc };
			childFlags = frame.flags;
		});
		this.physical = physical;
		const stack = buildLuaStackFrames(this.physical);
		this.frames = stack.frames;
		this.sources = stack.sources;
	}
}
