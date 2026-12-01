import type { CPU, InstructionObserverBinding } from '../../../../machine/ts/machine/cpu/cpu';
import type { RegisterWords } from '../../../../machine/ts/machine/cpu/register_words';
import type { ExecutionDomainId } from '../../../../machine/ts/spec/blua32/execution_domain';
import { INSTRUCTION_BYTES } from '../../../../machine/ts/spec/blua32/instruction_format';
import { blua32InlineCallSitesAtPc, blua32SourceRangeAtPc, blua32DebugValueAtPc } from '../../../../toolchain/ts/rompack/blua32_symbols';
import type { Blua32DebugValueLocation } from '../../../../machine/ts/spec/blua32/debug_value';
import { observedWord } from '../../../../toolchain/ts/firmware/observed_value';
import { readDebugRegisterValue } from '../../../runtime/debug_values';
import { inlineCallSiteChainsEqual } from '../../../../toolchain/ts/lua/compiler/inline_debug';
import { toLuaModulePath } from '../../../../toolchain/ts/lua/module_path';
import type { SourceRange } from '../../../../toolchain/ts/lua/source_range';
import type { Blua32ToolingImage } from '../../../../toolchain/ts/rompack/blua32_media';
import type { RuntimeInstalledSourceState } from '../../../runtime/sources';
import { readSoftwareStack } from '../../../runtime/stack_trace';

export type ScenePlanRegistration = {
	readonly planHashId: number;
	/** Innermost first, including optimized inline callsites and real callers. */
	readonly calls: readonly SourceRange[];
};

/** Observe the compiled plan at its assignment in the installed register function.
 * A failed compile never reaches that statement, including reentrant registration. */
export class SceneRegistrationProvenance implements InstructionObserverBinding {
	private readonly planSlots = new Map<number, Blua32DebugValueLocation>();
	public readonly points = [new Set<number>(), new Set<number>(), new Set<number>()] as const;
	public readonly plans = new Map<number, ScenePlanRegistration>();
	public constructor(private readonly cpu: CPU, image: Blua32ToolingImage, private readonly domain: ExecutionDomainId,
		private readonly sources: RuntimeInstalledSourceState) {
		const metadata = image.symbols!.metadata;
		const target = metadata.functionDefinitions.findIndex((def, i) => def !== null && toLuaModulePath(def.path) === 'cartlib/world/scene_library'
			&& metadata.functionDisplayNames[i] === 'scene_library.register');
		if (target === -1) return;
		const id = metadata.functionIds[target];
		for (let fn = 0; fn < image.layout.functions.length; fn++) {
			const address = image.layout.functions[fn].codeAddress;
			for (const point of metadata.statementPointsByFunction[fn]) {
				const chain = point.inlineCallSites;
				if ((chain.length ? chain[chain.length - 1].calleeFunctionId : metadata.functionIds[fn]) !== id) continue;
				const pc = address + point.wordOffset * INSTRUCTION_BYTES;
				const slot = metadata.localSlotsByFunction[fn].find(slot => slot.name === 'plan'
					&& point.range.start.line > slot.definition.end.line && inlineCallSiteChainsEqual(slot.inlineCallSites, chain)
					&& blua32DebugValueAtPc(slot.valueLocations, address, pc) !== undefined);
				if (!slot) continue;
				this.points[domain + 1].add(pc); this.planSlots.set(pc, blua32DebugValueAtPc(slot.valueLocations, address, pc)!);
			}
		}
	}
	public observe(_domain: ExecutionDomainId, pc: number, registers: RegisterWords): void {
		const plan = observedWord(readDebugRegisterValue(registers, this.planSlots.get(pc)!));
		const calls: SourceRange[] = [];
		const cpu = this.cpu;
		const frames = readSoftwareStack(cpu.memory, this.sources.currentBlua32Media, cpu.activeCartridgeSlot(), pc,
			cpu.backingAddress, cpu.registerBase + cpu.registers.capacity(), cpu.registerBase);
		for (let i = frames.length - 1; i >= 0; --i) {
			const frame = frames[i];
			if (frame.executionDomainId !== this.domain) break;
			const symbols = frame.toolingImage.symbols!, text = frame.toolingImage.layout.header.textAddress;
			if (i !== frames.length - 1) {
				const range = blua32SourceRangeAtPc(symbols, text, frame.tracePc);
				if (range !== null) calls.push(range);
			}
			const chain = blua32InlineCallSitesAtPc(symbols, text, frame.tracePc);
			for (let index = chain.length - 1; index >= 0; index--) calls.push(chain[index].callRange);
		}
		this.plans.set(plan, { planHashId: plan, calls });
	}
}
