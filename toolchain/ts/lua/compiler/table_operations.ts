import { TableOperation } from './ir_opcode';
import type { Instruction, OptimizationLevel } from './optimizer';
import { SsaValueType, type inferSsaValueTypes } from './optimizer/value_types';
import type { ProgramConstant } from './program';
import type { ProgramCodeFunctionTarget } from './program_object';
import type { FixedTableSlot, FreshTableStore } from './table_access_facts';

export type TableOperand =
	| { kind: 'register'; register: number }
	| { kind: 'constant'; index: number }
	| { kind: 'integer'; word: number };

export type TableAccessFacts = {
	fixedSlots: ReadonlyMap<number, FixedTableSlot>;
	freshStores: ReadonlyMap<number, FreshTableStore>;
	resultTypes: ReadonlyMap<number, SsaValueType>;
	/** Newly tightened proofs on this immutable IR; Unreached stays bottom. */
	deltaResultTypes: ReadonlyMap<number, SsaValueType>;
};

export type TableFallbackCall = {
	target: ProgramCodeFunctionTarget | undefined;
	operands: readonly TableOperand[];
	resultCount: 0 | 1;
	resultTypes?: Uint16Array;
};

/** One semantic owner for the intrinsic's values, effects and conditional
 * runtime call. The call graph may retain an earlier conservative edge;
 * emission always consumes the final plan for this IR revision. */
export type TableAccessPlan = {
	read: boolean;
	receiver: number;
	key: TableOperand;
	value: TableOperand | undefined;
	receiverType: SsaValueType;
	keyType: SsaValueType;
	valueType: SsaValueType;
	resultType: SsaValueType;
	fixedSlot: FixedTableSlot | undefined;
	freshStore: FreshTableStore | undefined;
	freshReceiver: boolean;
	arrayCapacity: number | undefined;
	literalSequence: boolean;
	stringKey: string | undefined;
	inline: boolean;
	mayCall: boolean;
	fallback: TableFallbackCall;
};

type TablePlanningContext = {
	constants: readonly ProgramConstant[];
	optLevel: OptimizationLevel;
	indexTable: ProgramCodeFunctionTarget | undefined;
	assignment: ProgramCodeFunctionTarget | undefined;
	types?: ReturnType<typeof inferSsaValueTypes>;
	facts?: TableAccessFacts;
	callResults?: ReadonlyMap<number, Uint16Array>;
};

const operand = (value: number): TableOperand => value < 0
	? { kind: 'constant', index: -1 - value } : { kind: 'register', register: value };

export function planTableAccesses(rows: readonly Instruction[], context: TablePlanningContext): ReadonlyMap<number, TableAccessPlan> {
	const plans = new Map<number, TableAccessPlan>();
	for (let pc = 0; pc < rows.length; ++pc) {
		const row = rows[pc];
		if (row.op < TableOperation.Get || row.op > TableOperation.SetField) continue;
		const read = row.op === TableOperation.Get || row.op === TableOperation.GetInteger || row.op === TableOperation.GetField;
		const integerKey = row.op === TableOperation.GetInteger || row.op === TableOperation.SetInteger;
		const fieldKey = row.op === TableOperation.GetField || row.op === TableOperation.SetField;
		const receiver = read ? row.b : row.a;
		const selector = read ? row.c : row.b;
		const key: TableOperand = integerKey ? { kind: 'integer', word: selector }
			: fieldKey ? { kind: 'constant', index: selector } : operand(selector);
		const value = read ? undefined : operand(row.c);
		const type = (field: 'a' | 'b' | 'c'): SsaValueType => {
			const types = context.types;
			if (types === undefined) return SsaValueType.Any;
			if (field !== 'a') return types.operand(pc, field);
			const use = types.instrUses[pc]?.find(use => use.field === 'a');
			return use === undefined ? SsaValueType.Any : types.useType(pc, use.valueId);
		};
		const receiverType = type(read ? 'b' : 'a');
		const keyType = integerKey ? SsaValueType.Integer : fieldKey ? SsaValueType.String : type(read ? 'c' : 'b');
		const valueType = read ? SsaValueType.Any : type('c');
		const fixedSlot = context.facts?.fixedSlots.get(pc);
		const freshStore = context.facts?.freshStores.get(pc);
		const freshReceiver = row.freshReceiver !== undefined || freshStore !== undefined;
		const freshArray = !read && freshReceiver && keyType === SsaValueType.Integer;
		const arrayCapacity = freshArray ? row.literalArrayCapacity ?? freshStore?.arrayCapacity : undefined;
		const literalSequence = arrayCapacity !== undefined
			&& (row.literalKeyLane === 'sequence' || row.literalKeyLane === 'denseSequence');
		const constantKey = key.kind === 'constant' ? context.constants[key.index] : undefined;
		const stringKey = typeof constantKey === 'string' ? constantKey : undefined;
		const inline = context.optLevel === 3 && (receiverType & SsaValueType.Table) !== 0
			&& (keyType & (SsaValueType.Integer | SsaValueType.String)) !== 0
			&& (read || valueType !== SsaValueType.Nil || freshArray);
		const mayCall = fixedSlot === undefined;
		const growth = row.fieldGrowthSlots ?? 0;
		const operands: TableOperand[] = [{ kind: 'register', register: receiver }, key];
		if (value !== undefined) operands.push(value, { kind: 'integer', word: freshReceiver ? ~growth : growth });
		plans.set(pc, {
			read, receiver, key, value, receiverType, keyType, valueType,
			resultType: row.softwarePairSelection !== undefined ? SsaValueType.Integer
				: context.facts?.resultTypes.get(pc) ?? SsaValueType.Any,
			fixedSlot, freshStore, freshReceiver, arrayCapacity, literalSequence, stringKey, inline, mayCall,
			fallback: { target: read ? context.indexTable : context.assignment, operands, resultCount: read ? 1 : 0,
				resultTypes: context.callResults?.get(pc) },
		});
	}
	return plans;
}
