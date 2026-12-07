import { domain as closureDomain, prototypeAddress, type FunctionPrototype } from '../../machine/ts/machine/cpu/closure';
import type { FrameExecutionTarget } from '../../machine/ts/machine/cpu/call_state';
import type { ExecutionImageRelocation } from '../../machine/ts/machine/cpu/execution_image';
import {
	blua32FunctionIndexAtAddress,
	type Blua32ImageLayout,
} from '../../toolchain/ts/rompack/blua32_image';
import type { CPU } from '../../machine/ts/machine/cpu/cpu';
import {
	relocatedContinuationPc,
	type Blua32ExecutionImageRevision,
} from '../../toolchain/ts/rompack/blua32_revision';

export type HotResumeRevision = {
	readonly previousImage: Blua32ImageLayout;
	readonly nextImage: Blua32ImageLayout;
	readonly revision: Blua32ExecutionImageRevision;
};

export type HotResumeRevisions = readonly [
	HotResumeRevision | null,
	HotResumeRevision | null,
	HotResumeRevision | null,
];

export type HotResumeRelocation = ExecutionImageRelocation & {
	readonly observations: Uint32Array;
};

const EPC_WRITE = 0;
const EPC_WORD = 1;
const NMI_RETURN_EPC_WRITE = 2;
const NMI_RETURN_EPC_WORD = 3;
const LATCH_WORDS = 4;

export function buildHotResumeRelocation(
	cpu: CPU,
	revisions: HotResumeRevisions,
	frameCount: number,
): HotResumeRelocation {
	const observations = new Uint32Array(LATCH_WORDS);
	const frames = new Array<FrameExecutionTarget | null>(frameCount).fill(null);
	const closures = new Map<number, number>();
	const unmappedWords: string[] = [];
	let binding: FunctionPrototype | undefined;
	cpu.visitReachableExecutionRecords(closure => {
		binding = cpu.captureClosureBinding(closure, binding);
		const target = revisions[binding.executionDomainId + 1];
		if (target === null) return;
		const index = blua32FunctionIndexAtAddress(target.previousImage, binding.functionAddress);
		if (index === -1) return;
		const address = target.revision.functionAddresses[index];
		if (address === 0) {
			unmappedWords.push(`closure 0x${binding.functionAddress.toString(16)}`);
			return;
		}
		const newIndex = blua32FunctionIndexAtAddress(target.nextImage, address);
		if (target.nextImage.functions[newIndex].upvalues.length !== binding.recordUpvalueCount) {
			unmappedWords.push(`closure 0x${binding.functionAddress.toString(16)} captures`);
		}
		if (address !== binding.functionAddress) closures.set(closure, address);
	}, thread => {
		if (thread === cpu.activeThread.address) return;
		cpu.forEachThreadFrame(thread, (index, frame) => {
			const closure = frame.closure, target = revisions[closureDomain(cpu.memory, closure) + 1];
			if (target !== null && blua32FunctionIndexAtAddress(target.previousImage, prototypeAddress(cpu.memory, closure)) !== -1)
				unmappedWords.push(`inactive thread 0x${thread.toString(16)} frame ${index}`);
		});
	});

	for (let frameIndex = 0; frameIndex < frameCount; frameIndex += 1) {
		const executionDomain = cpu.readFrameExecutionDomain(frameIndex);
		const target = revisions[executionDomain + 1];
		if (target === null) {
			continue;
		}
		const functionIndex = blua32FunctionIndexAtAddress(
			target.previousImage,
			cpu.readFrameFunctionAddress(frameIndex),
		);
		// An execution domain also runs RAM-compiled Lua. Only records owned by
		// the replaced linked image participate in its relocation.
		if (functionIndex === -1) continue;
		const functionAddress = target.revision.functionAddresses[functionIndex];
		const pc = relocatedContinuationPc(
			target.revision,
			target.previousImage,
			cpu.readFramePc(frameIndex),
		);
		if (functionAddress === 0 || pc < 0) {
			unmappedWords.push(`frame ${frameIndex} continuation 0x${cpu.readFramePc(frameIndex).toString(16)}`);
			continue;
		}
		frames[frameIndex] = { domain: executionDomain, functionAddress, pc };
	}

	// A frame's call site is the word before its caller's continuation (CallFrame.callSitePc):
	// relocating that continuation relocates the call site.

	let activeExceptionFrameIndex = -1;
	for (let frameIndex = frameCount - 1; frameIndex >= 0; frameIndex -= 1) {
		if (cpu.isExceptionFrame(frameIndex)) {
			activeExceptionFrameIndex = frameIndex;
			break;
		}
	}
	const epcOwnerFrameIndex = activeExceptionFrameIndex - 1;
	const epcOwner = epcOwnerFrameIndex < 0 ? null : frames[epcOwnerFrameIndex];
	if (epcOwner !== null) {
		const target = revisions[epcOwner.domain + 1]!;
		const pc = relocatedContinuationPc(target.revision, target.previousImage, cpu.readEpcWord());
		if (pc < 0) {
			unmappedWords.push(`exception EPC 0x${cpu.readEpcWord().toString(16)}`);
		} else {
			observations[EPC_WRITE] = 1;
			observations[EPC_WORD] = pc;
		}
	}

	if (activeExceptionFrameIndex >= 0
		&& cpu.isNonMaskableExceptionFrame(activeExceptionFrameIndex)) {
		let interruptedExceptionFrameIndex = -1;
		for (let frameIndex = activeExceptionFrameIndex - 1; frameIndex >= 0; frameIndex -= 1) {
			if (cpu.isExceptionFrame(frameIndex)) {
				interruptedExceptionFrameIndex = frameIndex;
				break;
			}
		}
		const nmiReturnEpcOwnerFrameIndex = interruptedExceptionFrameIndex - 1;
		const nmiOwner = nmiReturnEpcOwnerFrameIndex < 0 ? null : frames[nmiReturnEpcOwnerFrameIndex];
		if (nmiOwner !== null) {
			const target = revisions[nmiOwner.domain + 1]!;
			const pc = relocatedContinuationPc(target.revision, target.previousImage, cpu.readNmiReturnEpcWord());
			if (pc < 0) {
				unmappedWords.push(`NMI return EPC 0x${cpu.readNmiReturnEpcWord().toString(16)}`);
			} else {
				observations[NMI_RETURN_EPC_WRITE] = 1;
				observations[NMI_RETURN_EPC_WORD] = pc;
			}
		}
	}

	// lastPc/lastExecutionDomain describe a past fetch, not a continuation.
	// In particular, a completed debugger call has no retained frame to resume.
	// ROM replacement must not rewrite that history or require it to be resumable.

	if (unmappedWords.length > 0) {
		throw new Error(
			`Hot Resume could not map: ${unmappedWords.join('; ')}.`,
		);
	}
	return { closures, frames, observations };
}

export function applyHotResumeObservations(cpu: CPU, relocation: HotResumeRelocation): void {
	const { observations } = relocation;
	if (observations[EPC_WRITE] !== 0) {
		cpu.writeEpcWord(observations[EPC_WORD]);
	}
	if (observations[NMI_RETURN_EPC_WRITE] !== 0) {
		cpu.writeNmiReturnEpcWord(observations[NMI_RETURN_EPC_WORD]);
	}
}

export function applyHotResumeRelocation(cpu: CPU, relocation: HotResumeRelocation): void {
	for (let i = 0; i < relocation.frames.length; ++i) {
		const frame = relocation.frames[i];
		if (frame !== null) cpu.writeFrameExecution(i, frame.domain, frame.functionAddress, frame.pc);
	}
	applyHotResumeObservations(cpu, relocation);
}
