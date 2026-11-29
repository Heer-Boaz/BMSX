import {
	blua32FunctionDisplayNameById,
	blua32InlineCallSitesAtPc,
	blua32SourceRangeAtPc,
} from '../../toolchain/ts/rompack/blua32_symbols';
import { toLuaModulePath } from '../../toolchain/ts/lua/module_path';
import type { Blua32InstalledMedia, Blua32SourceImage, RuntimeInstalledSourceState } from './sources';
import type { ResourceIdentity } from '../common/resource';
import type { ExecutionDomainId } from '../../machine/ts/spec/blua32/execution_domain';
import type { CPU } from '../../machine/ts/machine/cpu/cpu';
import { blua32FunctionIndexAtPc } from '../../toolchain/ts/rompack/blua32_image';
import type { Blua32CompiledSource } from '../../toolchain/ts/rompack/blua32_sources';
import type { SourceRange } from '../../toolchain/ts/lua/source_range';

import { GuestCallRegister } from '../../toolchain/ts/lua/compiler/call_abi';
import { SYSTEM_ROM_SIZE } from '../../machine/ts/spec/bmsx/memory_map';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { ValueTag } from '../../machine/ts/machine/cpu/value';
import type { Memory } from '../../machine/ts/machine/memory/memory';

export type SourceStackTraceFrame = {
	readonly kind: 'source';
	readonly resource: ResourceIdentity;
	readonly functionName: string;
	readonly line: number;
	readonly column: number;
	readonly workspacePath: string;
};

export type InstructionStackTraceFrame = {
	readonly kind: 'instruction';
	readonly executionDomainId: ExecutionDomainId;
	readonly instructionAddress: number;
	readonly functionName: string;
};

export type StackTraceFrame = SourceStackTraceFrame | InstructionStackTraceFrame;

export type RuntimeStackLocation = {
	readonly executionDomainId: ExecutionDomainId;
	readonly toolingImage: Blua32SourceImage;
	readonly functionAddress: number;
	readonly functionIndex: number;
	readonly tracePc: number;
};

/** Physical register planes for this software activation, after undoing any outgoing basis shift. */
export type RuntimeStackFrame = RuntimeStackLocation & { readonly words: number; readonly tags: number };

/** Physical identity is meaningful only within the suspension that supplied these frames. */
export type RuntimeStackTraceFrame = StackTraceFrame & {
	readonly physicalFrameIndex: number;
	readonly inlineDepth: number;
};

export function readRuntimeStackFrames(cpu: CPU, sources: RuntimeInstalledSourceState): RuntimeStackFrame[] {
	return readSoftwareStack(cpu.memory, sources.currentBlua32Media, cpu.activeCartridgeSlot(), cpu.pc,
		cpu.backingAddress, cpu.registerBase + cpu.registers.capacity(), cpu.registerBase);
}

/** A fixed software call describes its saved link and basis delta in symbols;
 * indirect calls put both values in their incoming header. No CPU frames exist. */
export function readSoftwareStack(memory: Memory, media: Blua32InstalledMedia, bank: ExecutionDomainId,
	pc: number, backing: number, capacity: number, basis: number): RuntimeStackFrame[] {
	const frames: RuntimeStackFrame[] = [];
	walkSoftwareStack(memory, media, bank, pc, backing, capacity, basis, new Set<number>(), frames);
	return frames.reverse();
}

export function walkSoftwareStack(memory: Memory, media: Blua32InstalledMedia, bank: ExecutionDomainId,
	pc: number, backing: number, capacity: number, basis: number, visited: Set<number>, frames?: RuntimeStackFrame[]): number {
	visited.clear();
	let depth = 0;
	let top = true;
	const tags = backing + capacity * 4;
	while (basis >= 0 && basis < capacity) {
		const domain = pc < SYSTEM_ROM_SIZE ? -1 : bank;
		const image = domain === -1 ? media.system : media.cartridgeSlots[domain];
		if (!image) break;
		const index = blua32FunctionIndexAtPc(image.layout, pc);
		if (index < 0) break;
		const fn = image.layout.functions[index];
		const identity = basis * 0x100000000 + pc;
		if (visited.has(identity)) break;
		visited.add(identity);
		depth++;
		const info = image.symbols?.metadata.softwareFramesByFunction[index];
		const word = (pc - fn.codeAddress) / INSTRUCTION_BYTES;
		if (top) {
			const outgoing = info?.calls.find(site => word >= site.wordOffset && word < site.endWordOffset);
			if (outgoing) basis -= outgoing.baseDelta;
			top = false;
		}
		frames?.push({ executionDomainId: domain, toolingImage: image, functionAddress: fn.address, functionIndex: index, tracePc: pc,
			words: backing + basis * 4, tags: tags + basis });
		let link = GuestCallRegister.Link;
		if (info?.entry) for (const move of info.linkSlots) {
			if (move.wordOffset > word) break;
			link = move.slot;
		}
		const slot = basis + link;
		if (slot < 0 || slot >= capacity || memory.readRamRecordByte(tags + slot) !== ValueTag.Integer) break;
		const continuation = memory.readRamRecordWord(backing + slot * 4);
		if (continuation < INSTRUCTION_BYTES) break;
		pc = continuation - INSTRUCTION_BYTES;
		if (info?.entry) {
			const caller = pc < SYSTEM_ROM_SIZE || bank === -1 ? media.system : media.cartridgeSlots[bank];
			if (!caller) break;
			const owner = blua32FunctionIndexAtPc(caller.layout, pc);
			if (owner < 0) break;
			const next = (continuation - caller.layout.functions[owner].codeAddress) / INSTRUCTION_BYTES;
			const site = caller.symbols?.metadata.softwareFramesByFunction[owner]?.calls.find(call => call.continuationWordOffset === next);
			if (!site) break;
			basis -= site.baseDelta;
		} else {
			const parent = basis + GuestCallRegister.ParentBase;
			if (parent >= capacity || memory.readRamRecordByte(tags + parent) !== ValueTag.Integer) break;
			const parentBasis = memory.readRamRecordWord(backing + parent * 4);
			if (parentBasis >= basis) break;
			basis = parentBasis;
		}
	}
	return depth;
}

export type CapturedLuaStack = {
	readonly frames: RuntimeStackTraceFrame[];
	readonly sources: ReadonlyMap<SourceStackTraceFrame, Blua32CompiledSource>;
};

/** Plain frame descriptors and their exact installed source proof share one capture owner. */
export function buildLuaStackFrames(faultFrames: readonly RuntimeStackLocation[]): CapturedLuaStack {
	const frames: RuntimeStackTraceFrame[] = [];
	const sources = new Map<SourceStackTraceFrame, Blua32CompiledSource>();
	const appendSourceFrame = (image: Blua32SourceImage, range: SourceRange,
		functionName: string, physicalFrameIndex: number, inlineDepth: number): void => {
		const record = image.sources.get(toLuaModulePath(range.path));
		if (record === undefined) {
			// Symbols without retained source bytes identify instructions, not an authored file.
			const physical = faultFrames[physicalFrameIndex];
			frames.push({ kind: 'instruction', executionDomainId: physical.executionDomainId,
				instructionAddress: physical.tracePc, functionName, physicalFrameIndex, inlineDepth });
			return;
		}
		const frame = { kind: 'source' as const, resource: { contextId: image.sourceContextId, path: record.displayPath },
			line: range.start.line, column: range.start.column, functionName, workspacePath: record.displayPath,
			physicalFrameIndex, inlineDepth };
		frames.push(frame);
		sources.set(frame, record);
	};
	for (let index = faultFrames.length - 1; index >= 0; index -= 1) {
		const entry = faultFrames[index];
		const image = entry.toolingImage;
		if (entry.functionIndex < 0 || image.symbols === null) {
			frames.push({
				physicalFrameIndex: index, inlineDepth: 0,
				kind: 'instruction',
				executionDomainId: entry.executionDomainId,
				instructionAddress: entry.tracePc,
				functionName: `function@${entry.functionAddress.toString(16)}`,
			});
			continue;
		}
		const symbols = image.symbols;
		const physicalFunctionName = symbols.metadata.functionDisplayNames[entry.functionIndex];
		const range = blua32SourceRangeAtPc(symbols, image.layout.header.textAddress, entry.tracePc);
		if (range !== null) {
			const inlineCallSites = blua32InlineCallSitesAtPc(
				symbols,
				image.layout.header.textAddress,
				entry.tracePc,
			);
			for (let inlineIndex = inlineCallSites.length - 1; inlineIndex >= 0; inlineIndex -= 1) {
				const inlineRange = inlineIndex === inlineCallSites.length - 1
					? range
					: inlineCallSites[inlineIndex + 1].callRange;
				appendSourceFrame(image, inlineRange,
					blua32FunctionDisplayNameById(symbols, inlineCallSites[inlineIndex].calleeFunctionId), index, inlineIndex + 1);
			}
			const physicalRange = inlineCallSites.length === 0 ? range : inlineCallSites[0].callRange;
			appendSourceFrame(image, physicalRange, physicalFunctionName, index, 0);
		} else {
			frames.push({
				physicalFrameIndex: index, inlineDepth: 0,
				kind: 'instruction',
				executionDomainId: entry.executionDomainId,
				instructionAddress: entry.tracePc,
				functionName: physicalFunctionName,
			});
		}
	}
	return { frames, sources };
}
