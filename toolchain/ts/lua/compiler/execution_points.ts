import type { SourceRange } from '../source_range';
import type {
	LocalSlotDebug,
	LocatedLocalSlotDebug,
	ProgramStatementPoint,
} from './program';
import type { ProgramWordRange } from './word_range';
import { resolveInlineLocalContextRange, ROOT_INLINE_CALL_SITES } from './inline_debug';
import { sourcePositionInRange } from '../semantic/source_range';
import type { Instruction } from './optimizer';
import type { FrameSlotAllocation } from './optimizer/frame_slots';
import {
	computeInstructionLivenessAt,
	type BlockLiveness,
	type ClosureUpvalueResolver,
} from './optimizer/liveness';

export function buildProgramStatementPoints(
	instructions: Instruction[],
	instructionWordOffsets: number[],
): ProgramStatementPoint[] {
	const emittedRanges = new Set<SourceRange>();
	const points: ProgramStatementPoint[] = [];
	for (let index = 0; index < instructions.length; index += 1) {
		const range = instructions[index].statementRange;
		if (range === undefined || emittedRanges.has(range)) {
			continue;
		}
		emittedRanges.add(range);
		const inlineCallSites = instructions[index].inlineCallSites ?? ROOT_INLINE_CALL_SITES;
		points.push({
			wordOffset: instructionWordOffsets[index],
			range,
			inlineCallSites,
		});
	}
	return points;
}

export function locateProgramLocals(
	instructions: Instruction[],
	sourceRanges: ReadonlyArray<SourceRange | null>,
	instructionWordOffsets: number[],
	wordCount: number,
	localSlots: ReadonlyArray<LocalSlotDebug>,
	maxStack: number,
	resolveClosureUpvalues: ClosureUpvalueResolver,
	liveness: BlockLiveness | undefined,
	allocation?: FrameSlotAllocation,
): LocatedLocalSlotDebug[] {
	// Liveness before slot assignment supplies the intervals. When a slot has several
	// lexical owners, intersect it with each owner's source/inline scope.
	const rangesByRegister = new Map<number, ProgramWordRange[]>();
	const ownersByRegister = new Map<number, LocalSlotDebug[]>();
	const reusedRanges = new Map<LocalSlotDebug, ProgramWordRange[]>();
	for (const slot of localSlots) {
		const owners = ownersByRegister.get(slot.registerIndex);
		if (owners === undefined) {
			ownersByRegister.set(slot.registerIndex, [slot]);
			rangesByRegister.set(slot.registerIndex, []);
		} else {
			if (owners.length === 1) reusedRanges.set(owners[0], []);
			owners.push(slot);
			reusedRanges.set(slot, []);
		}
	}
	const registers: number[] = [];
	const locations: ProgramWordRange[][] = [];
	const sharedSlots: Array<ReadonlyArray<{ slot: LocalSlotDebug; ranges: ProgramWordRange[] }> | undefined> = [];
	for (const [register, ranges] of rangesByRegister) {
		// Folding after inlining can remove the high end of the remapped frame.
		// Those declarations keep empty intervals, outside the physical window.
		if (register < maxStack) {
			registers.push(register);
			locations.push(ranges);
			const owners = ownersByRegister.get(register);
			sharedSlots.push(owners !== undefined && owners.length > 1
				? owners.map(slot => ({ slot, ranges: reusedRanges.get(slot)! })) : undefined);
		}
	}
	const record = (ranges: ProgramWordRange[], start: number, end: number): void => {
		const previous = ranges[ranges.length - 1];
		if (previous !== undefined && previous.start === end) previous.start = start;
		else ranges.push({ start, end });
	};
	const maxRegister = maxStack - 1;
	computeInstructionLivenessAt(
		instructions,
		maxRegister,
		[],
		resolveClosureUpvalues,
		'in',
		liveness,
		registers.length === 0 ? undefined : (instructionIndex, live) => {
			const start = instructionWordOffsets[instructionIndex];
			const end = instructionIndex + 1 < instructions.length ? instructionWordOffsets[instructionIndex + 1] : wordCount;
			const range = sourceRanges[instructionIndex];
			const inline = instructions[instructionIndex].inlineCallSites ?? ROOT_INLINE_CALL_SITES;
			for (let index = 0; index < registers.length; index += 1) {
				const register = registers[index];
				if (live[register] === 0) continue;
				record(locations[index], start, end);
				const owners = sharedSlots[index];
				if (range === null || owners === undefined) continue;
				for (const { slot, ranges } of owners) {
					const context = resolveInlineLocalContextRange(slot, range, inline);
					if (context !== null && context.path === slot.scope.path
						&& sourcePositionInRange(context.start.line, context.start.column, slot.scope)) {
						record(ranges, start, end);
					}
				}
			}
		},
	);
	for (const ranges of locations) ranges.reverse();
	for (const ranges of reusedRanges.values()) ranges.reverse();
	return localSlots.map(slot => ({
		...slot,
		registerIndex: allocation !== undefined && slot.registerIndex < maxStack
			? allocation.slots[slot.registerIndex] : slot.registerIndex,
		liveWordRanges: reusedRanges.get(slot) ?? rangesByRegister.get(slot.registerIndex)!,
	}));
}
