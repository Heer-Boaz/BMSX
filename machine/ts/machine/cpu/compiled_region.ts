import { canonicalTableKey, valueIsNaN, valueFromTag, valueTag } from './value';
import { f32BitsToNumber, numberToF32Bits } from '../../common/float32';
import { luaFloatResultBits, luaFloatToInteger, luaFloatToWord, luaIntegerModulo, luaIntegerFloorDivide, luaFloatModuloBits, luaFloatFloorDivideBits, luaShiftLeft, luaShiftRight } from '../../spec/blua32/numeric';
import type { CPU } from './cpu';
import { OpCode } from '../../spec/blua32/opcode';
import { emitStringSliceEquality } from './compiled_string_range';
import { ValueSlots } from './value_slots';
import type { CallFrame } from './call_state';
import type { TableRecordTemplate } from './table';
import { Memory } from '../memory/memory';
import type { Blua32ExecutionImage, DecodedInstructionPage } from './execution_image';
import { planLoopImports } from './compiled_loop_fields';
import { planRegionRegisters } from './compiled_register_plan';
import { CompiledExitWriteBacks } from './compiled_block_registers';
import { luaPow } from '../../spec/blua32/pow';
import { CompiledBlockExit, emitJavaScriptBlock, finishJavaScriptBlock,
	type CompiledBlock, type CompiledBlockExitSite, type CompiledBlockSource } from './compiled_block';

export type CompiledRegionRunState = { remainingCycles: number; registerTop: number; memoryAddress: number };
type RegionBody = (registers: ValueSlots, constants: Uint32Array, page: DecodedInstructionPage,
	frame: CallFrame, entry: number, state: CompiledRegionRunState) => number;

// Generated regions call host methods through one- and two-letter aliases of
// the same function objects. The shorter source parses faster and lets more
// regions fit the source budget; each call is the same call as before.
function aliasGeneratedMethods(prototype: object, aliases: Readonly<Record<string, string>>): void {
	for (const alias in aliases) Object.defineProperty(prototype, alias, { value: Reflect.get(prototype, aliases[alias]), writable: true, configurable: true });
}
aliasGeneratedMethods(ValueSlots.prototype, { t: 'getTag', p: 'getPayload', s: 'setEncoded', q: 'setPrimitive' });
aliasGeneratedMethods(Memory.prototype, { rb: 'readRamRecordByte', rd: 'readRamRecordWord',
	wb: 'writeRamRecordByte', wd: 'writeRamRecordWord' });

// Generated names: B budget, T register top, X exit, N entry, F frame, S run
// state, R the region loop, yN/zN the tag/payload of resident register N and
// tN/wN block locals.

/** One function and one source charge, with multiple externally addressable segments. */
export class CompiledRegion {
	public readonly entries: CompiledBlock[] = [];
	public constructor(public readonly execute: RegionBody, public readonly exits: readonly CompiledBlockExitSite[],
		public readonly sourceUnits: number, public readonly requiredSlots: number, public readonly requiredCaptures: number) {}
}

export function compileJavaScriptRegion(publicPlans: readonly CompiledBlockSource[],
	image: Blua32ExecutionImage, cpu: CPU, globalSlots: ValueSlots, systemGlobalSlots: ValueSlots,
	cop0Words: Uint32Array, version: number): CompiledRegion {
	const {memory, stringPool: strings, gc: heap} = cpu;
	const exits: CompiledBlockExitSite[] = [];
	const {requiredSlots, requiredCaptures, blocks: registers, entries, successors, defs, lastWords} = planRegionRegisters(publicPlans);
	let slotExtent = requiredSlots;
	const loops = planLoopImports(publicPlans, successors, defs, lastWords);
	const publicCount = publicPlans.length;
	const plans = loops.copies.length ? [...publicPlans, ...loops.copies.map(i => publicPlans[i])] : publicPlans;
	const residents = registers.map(plan => plan.entry);
	const blocks: ReturnType<typeof emitJavaScriptBlock>[] = [];
	const writeBacks = new CompiledExitWriteBacks();
	const templates: TableRecordTemplate[] = [];
	for (let index = 0; index < plans.length; ++index) {
		// Warm fallthroughs inherit the resident bank; cold entries load it.
		if (index !== 0 && plans[index - 1].fallthrough) residents[index] = blocks[index - 1].registers.residents;
		const plan = plans[index];
		const owner = index < publicCount ? index : loops.copies[index - publicCount];
		blocks.push(emitJavaScriptBlock(plan, memory, exits, residents[owner], registers[owner].outputs, writeBacks, image, templates,
			loops.imports.get(owner)?.homes, index >= publicCount));
	}
	for (let index = blocks.length - 1; index >= 0; --index) {
		if (plans[index].fallthrough) {
			blocks[index].sourceWords += blocks[index + 1].sourceWords;
		}
	}
	const bindings = new Set(blocks.flatMap(block => [...block.registers.residents.keys()]));
	// Block locals live at function scope so the shared exit epilogue can
	// store them. Each block assigns a local before any read of it.
	const locals = Math.max(0, ...blocks.map(block => block.registers.localCount));
	const source = ['"use strict";return function(r,k,p,F,N,S){',
		'let B=S.remainingCycles,T=S.registerTop,X;',
		...(loops.maxHomes ? ['let LH=false;', ...Array.from({ length: loops.maxHomes }, (_, i) => `let it${i},iw${i};`)] : []),
		...[...bindings].map(register => `let y${register},z${register};`),
		...Array.from({ length: locals }, (_, index) => `let t${index},w${index};`),
		'switch(N){'];
	// Entries with the same live-in registers share one load sequence.
	const prologues = new Map<string, number[]>();
	for (let index = 0; index < publicCount; ++index) {
		let load = '';
		for (const register of [...residents[index].keys()].sort((left, right) => left - right))
			load += `y${register}=r.t(${register});z${register}=r.p(${register});`;
		const group = prologues.get(load);
		if (group === undefined) prologues.set(load, [index]);
		else group.push(index);
	}
	for (const [load, group] of prologues) if (load !== '') source.push(`${group.map(index => `case ${index}:`).join('')}${load}break;`);
	source.push('}R:for(;;){switch(N){');
	const transfer = (from: number, index: number): string => {
		const block = blocks[from];
		const exit = exits[index];
		if (exit.exit === CompiledBlockExit.Continue) {
			const target = entries.get(exit.nextPc);
			if (target !== undefined) {
				const top = exit.resetsRegisterTop ? `T=Math.max(F.top,${exit.registerTop});`
					: exit.registerTop === 0 ? '' : `if(T<${exit.registerTop})T=${exit.registerTop};`;
				const owner = from < publicCount ? from : loops.copies[from - publicCount], loop = loops.imports.get(owner);
				const next = loop && target === loop.first && owner === loop.last
					? (from < publicCount ? `LH?${loop.body}:${target}` : loop.body) : target;
				return `if(B>${exit.cycles}){B-=${exit.cycles};${top}${block.registers.transferResidents(residents[target])}N=${next};continue R;}${block.registers.leaveResidents(index)}`;
			}
		}
		return block.registers.leaveResidents(index);
	};
	for (let index = 0; index < blocks.length; ++index) {
		const block = blocks[index];
		const start = loops.imports.get(index)?.first === index ? 'LH=true;' : '';
		if (plans[index].fallthrough) {
			const exit = block.terminal;
			const top = exit.resetsRegisterTop ? `T=Math.max(F.top,${exit.registerTop});`
				: exit.registerTop === 0 ? '' : `if(T<${exit.registerTop})T=${exit.registerTop};`;
			// A private successor keeps its residents. Only an exhausted group
			// publishes; source length and variable charges cannot hide a yield.
			const frontier = `if(B<=${exit.cycles}){${block.registers.leaveResidents(block.terminalIndex)}}`;
			source.push(`case ${index}:{${start}${block.body}\n${frontier}B-=${exit.cycles};${top}}`);
		} else {
			const finish = (exit: number) => transfer(index, exit);
			let slice = '';
			const call = block.terminal;
			if (version >= 0 && call.page.ops[block.finalWord] === OpCode.CALL && call.exitB === 4 && call.exitC === 2) {
				slice = emitStringSliceEquality(image, version, strings, block, plans, blocks, entries, finish);
				if (slice) slotExtent = Math.max(slotExtent, call.exitA + 4);
			}
			source.push(`case ${index}:{${start}${block.body}\n${slice}${finishJavaScriptBlock(plans[index].page, block, finish)}}`);
		}
	}
	source.push('}}', writeBacks.epilogue(), 'const e=x[X];S.remainingCycles=B-e.cycles;',
		'S.registerTop=Math.max(e.resetsRegisterTop?F.top:T,e.registerTop);return X;}');
	// The only string literal in generated code is the directive, so template
	// indentation carries no meaning.
	const functionSource = source.join('\n').replace(/\n\s+/g, '\n');
	const cartridges = memory.cartridgeController;
	const execute = new Function('m', 'g', 's', 'c', 'c0', 'c1', 'q', 'kt', 'gl', 'sy',
		'bf', 'fb', 'fr', 'fi', 'fw', 'imod', 'idiv', 'fmod', 'fdiv', 'shl', 'shr', 'pow', 'cp', 'h', 'x', 'tb', 'tv', 'vt', 'ck', 'nan', 'cpu', 'rec', functionSource)(
		memory.ramView, memory.ramWriteWatches().groupData(), memory.systemRomStorage(), cartridges,
		cartridges.romStorage(0), cartridges.romStorage(1), strings, image.constTags, globalSlots, systemGlobalSlots,
		f32BitsToNumber, numberToF32Bits, luaFloatResultBits, luaFloatToInteger, luaFloatToWord,
		luaIntegerModulo, luaIntegerFloorDivide, luaFloatModuloBits, luaFloatFloorDivideBits,
		luaShiftLeft, luaShiftRight, luaPow, cop0Words, heap, exits, heap.tables, valueFromTag, valueTag, canonicalTableKey, valueIsNaN, cpu, templates) as RegionBody;
	const templateBytes = templates.reduce((n, t) => n + t.keys.byteLength + t.fields.byteLength + t.next.byteLength + 4, 0);
	const region = new CompiledRegion(execute, exits, functionSource.length + templateBytes, slotExtent, requiredCaptures);
	for (let entry = 0; entry < publicCount; ++entry) {
		const block = blocks[entry];
		region.entries.push({ region, entry, page: plans[entry].page, firstWord: block.firstWord,
			terminal: block.terminal, sourceWords: block.sourceWords, incoming: null });
	}
	return region;
}
