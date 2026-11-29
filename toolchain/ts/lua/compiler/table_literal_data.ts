import { LuaSyntaxKind, type LuaExpression, type LuaTableConstructorExpression } from '../syntax/ast';
import { staticLuaTableFieldName } from '../syntax/table_fields';
import type { ProgramConstant } from './program';
import type { ProgramRodataConstReloc } from './program_object';

// Only literal operands may be replayed from ROM. Preserve authored order,
// including duplicate keys and nil, instead of precomputing a hash layout.
function literalValue(expression: LuaExpression): ProgramConstant | undefined {
	switch (expression.kind) {
		case LuaSyntaxKind.StringLiteralExpression:
		case LuaSyntaxKind.NumericLiteralExpression:
		case LuaSyntaxKind.BooleanLiteralExpression: return expression.value;
		case LuaSyntaxKind.NilLiteralExpression: return null;
		default: return undefined;
	}
}

export function tableLiteralData(expression: LuaTableConstructorExpression, keyed: boolean, constant: (value: ProgramConstant) => number) {
	const fields = expression.fields;
	let prefix = 0, denseList = !keyed, scalarList = !keyed;
	for (const field of fields) {
		const value = literalValue(field.value);
		if ((keyed && staticLuaTableFieldName(field) === null) || value === undefined) return;
		if (value === null) denseList = false;
		else if (denseList) ++prefix;
		if (typeof value === 'string') scalarList = false;
	}
	const length = fields.length * (keyed ? 2 : 1);
	const bytes = new Uint8Array(length * 4);
	const words = new DataView(bytes.buffer);
	const rodataConstRelocs: ProgramRodataConstReloc[] = [];
	const append = (value: ProgramConstant) => {
		const byteOffset = rodataConstRelocs.length * 4, constIndex = constant(value);
		words.setUint32(byteOffset, constIndex, true);
		rodataConstRelocs.push({ byteOffset, constIndex });
	};
	for (const field of fields) {
		if (keyed) append(staticLuaTableFieldName(field)!);
		append(literalValue(field.value)!);
	}
	return { bytes, rodataConstRelocs, denseList, scalarList, prefix };
}
