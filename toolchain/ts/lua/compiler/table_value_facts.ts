import { ValueMoveKind } from '../../../../machine/ts/spec/blua32/instruction_format';
import { OpCode } from '../../../../machine/ts/spec/blua32/opcode';
import type { ProgramConstant } from './program';
import type { Instruction, OptimizationContext } from './optimizer';
import { createsTable } from './optimizer/instructions';
import type { buildRegisterSsa } from './optimizer/ssa';
import { dominatorIntervals } from './optimizer/sparse_effect_ssa';
import { loadKConstValueForOptimization, readImmediateValue } from './optimizer/values';

const unreached = -2, unknown = -1;

/** Value identity and static-address provenance do not depend on the current
 * interprocedural type masks. Solve them once on the register-SSA graph. */
export function tableValueFacts(rows: readonly Instruction[], graph: ReturnType<typeof buildRegisterSsa>,
	context: OptimizationContext, storageExtents: ReadonlyMap<number, number>) {
	const count = graph.valueDef.length;
	const constants = new Int32Array(count).fill(unreached), constructors = new Int32Array(count).fill(unreached);
	const extents = new Int32Array(count).fill(unreached);
	const pool: ProgramConstant[] = [], constantIds = new Map<string, number>();
	const intern = (value: ProgramConstant): number => {
		const key = value === null ? 'n' : typeof value === 'object' ? `${value.kind}:${value.word}`
			: typeof value === 'string' ? `s:${value}` : value ? 't' : 'f';
		let id = constantIds.get(key);
		if (id === undefined) { id = pool.length; pool.push(value); constantIds.set(key, id); }
		return id;
	};
	const inputs: number[][] = new Array(count), users: number[][] = Array.from({ length: count }, () => []);
	const { enter, leave } = dominatorIntervals(graph);
	for (let id = 0; id < count; ++id) {
		const def = graph.valueDef[id];
		let dependencies: number[] = [];
		if (def.kind === 'phi') dependencies = graph.phiByBlock[def.index].get(graph.valueReg[id])!.args.filter(value => value >= 0);
		else if (def.index >= 0) {
			const row = rows[def.index];
			if (row.op === OpCode.MOV && row.c === ValueMoveKind.Copy) {
				const source = graph.instrUses[def.index].find(use => use.field === 'b');
				if (source !== undefined) dependencies = [source.valueId];
			}
		}
		inputs[id] = dependencies;
		for (const input of dependencies) users[input].push(id);
	}
	const joined = (values: Int32Array, dependencies: readonly number[]): number => {
		let result = unreached;
		for (const input of dependencies) {
			const value = values[input];
			if (value === unreached) continue;
			if (result === unreached) result = value;
			else if (result !== value) return unknown;
		}
		return result;
	};
	const pending = Array.from({ length: count }, (_, i) => i), queued = new Uint8Array(count).fill(1);
	for (let cursor = 0; cursor < pending.length; ++cursor) {
		const id = pending[cursor];
		queued[id] = 0;
		const def = graph.valueDef[id], dependencies = inputs[id];
		let constant = unknown, constructor = unknown, extent = unknown;
		if (dependencies.length !== 0) {
			constant = joined(constants, dependencies); constructor = joined(constructors, dependencies); extent = joined(extents, dependencies);
			if (def.kind === 'phi' && constructor >= 0) {
				const allocation = graph.blockForIndex[constructor];
				// A header phi denotes a prior iteration when its constructor
				// occurs in the body, even if it is the only allocation site.
				if (allocation === def.index || enter[allocation] > enter[def.index] || leave[allocation] < enter[def.index]) constructor = unknown;
			}
		} else if (def.index >= 0 && def.kind === 'instr') {
			const row = rows[def.index];
			if (row.a === graph.valueReg[id]) {
				if (createsTable(row)) constructor = def.index;
				const value = row.op === OpCode.LOADK ? loadKConstValueForOptimization(row, context)?.value : readImmediateValue(row);
				if (value !== undefined) constant = intern(value);
				if (row.op === OpCode.LOADK && row.symbolicReloc === undefined) extent = storageExtents.get(row.b) ?? unknown;
			}
		}
		if (constant === constants[id] && constructor === constructors[id] && extent === extents[id]) continue;
		constants[id] = constant; constructors[id] = constructor; extents[id] = extent;
		for (const user of users[id]) if (!queued[user]) { queued[user] = 1; pending.push(user); }
	}
	return {
		constructors, extents,
		constant: (id: number): ProgramConstant | undefined => id >= 0 && constants[id] >= 0 ? pool[constants[id]] : undefined,
	};
}
