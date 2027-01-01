import { numberConstantValue, type NumberConstant } from '../number';
import { MemoryAccessKind } from 'bmsx-spec/blua32/memory_access_kind';
import type { FileSemanticData } from '../semantic/model';
import { LuaSyntaxKind, LuaTableFieldKind, type LuaExpression, type LuaTableArrayField, type LuaTableField } from '../syntax/ast';
import { compileError } from '../errors';
import type { StaticConstantValue, StaticScalar } from './scalar';
import { indexedStructType, type StructResolvedType } from './struct_types';

export type StaticInitializerScalar = Extract<StaticScalar, { readonly kind: 'number' | 'string' }>;
export type StaticInitializerConstants = {
	evaluate(file: FileSemanticData, expression: LuaExpression): StaticConstantValue | undefined;
	evaluateNumeric(file: FileSemanticData, expression: LuaExpression): NumberConstant | undefined;
};
export type StaticInitializerVisitor = (byteOffset: number, type: StructResolvedType,
	expression: LuaExpression, value: StaticInitializerScalar) => void;
export type StaticStorageLeafVisitor = (byteOffset: number, type: StructResolvedType, expression: LuaExpression) => void;

/** The values `repeat n { a, b }` repeats in order, in an array whose elements are not arrays themselves: there braces
 * with positional fields are no element, and a struct names its fields. Undefined for one repeated element. */
function repeatedGroup(field: LuaTableArrayField, elementIsArray: boolean): readonly LuaTableField[] | undefined {
	const value = field.value;
	if (elementIsArray || field.count === undefined || value.kind !== LuaSyntaxKind.TableConstructorExpression || value.fields.length === 0) return undefined;
	return value.fields.every(entry => entry.kind === LuaTableFieldKind.Array) ? value.fields : undefined;
}

/** The elements one field of a static array initializer stands for. */
export function staticArrayFieldCount(file: FileSemanticData, field: LuaTableField, elementIsArray: boolean, constants: StaticInitializerConstants): number {
	if (field.kind !== LuaTableFieldKind.Array || field.count === undefined) return 1;
	const value = constants.evaluateNumeric(file, field.count);
	const count = value === undefined ? 0 : numberConstantValue(value);
	if (!Number.isInteger(count) || count <= 0)
		throw compileError('static-initializer', '"repeat" takes a positive compile-time integer.', file.chunk.locations.range(field.count.span));
	const group = repeatedGroup(field, elementIsArray);
	if (group === undefined) return count;
	let elements = 0;
	for (const entry of group) elements += staticArrayFieldCount(file, entry, elementIsArray, constants);
	return count * elements;
}

/** Validate initializer shape and stream leaves to the owning encoder or source analysis. */
export function visitStaticStorageShape(file: FileSemanticData, type: StructResolvedType, expression: LuaExpression,
	section: '.data' | '.rodata', constants: StaticInitializerConstants, visit: StaticStorageLeafVisitor, byteOffset = 0): void {
	if (type.dimensions.length !== 0) {
		if (expression.kind !== LuaSyntaxKind.TableConstructorExpression)
			throw compileError('static-initializer', `${section} array '${type.name}' requires a table initializer.`, file.chunk.locations.range(expression.span));
		const element = indexedStructType(type), elementIsArray = element.dimensions.length !== 0;
		let index = 0;
		const place = (fields: readonly LuaTableField[]): void => {
			for (const field of fields) {
				if (field.kind !== LuaTableFieldKind.Array)
					throw compileError('static-initializer', `${section} arrays use positional initializers.`, file.chunk.locations.range(field.span));
				const group = repeatedGroup(field, elementIsArray);
				if (group === undefined) {
					for (const end = index + staticArrayFieldCount(file, field, elementIsArray, constants); index < end; index++)
						visitStaticStorageShape(file, element, field.value, section, constants, visit, byteOffset + index * element.size);
				} else {
					const elements = staticArrayFieldCount(file, field, elementIsArray, constants);
					for (const end = index + elements; index < end;) place(group);
				}
			}
		};
		place(expression.fields);
		if (index !== type.dimensions[0])
			throw compileError('static-initializer', `${section} array '${type.name}' expects ${type.dimensions[0]} elements.`, file.chunk.locations.range(expression.span));
		return;
	}
	if (type.struct !== null) {
		if (expression.kind !== LuaSyntaxKind.TableConstructorExpression)
			throw compileError('static-initializer', `${section} struct '${type.name}' requires a named-field initializer.`, file.chunk.locations.range(expression.span));
		const initialized = new Set<string>();
		for (const field of expression.fields) {
			if (field.kind !== LuaTableFieldKind.IdentifierKey)
				throw compileError('static-initializer', `${section} struct '${type.name}' uses named-field initializers.`, file.chunk.locations.range(field.span));
			const layout = type.struct.fields.get(field.name);
			if (layout === undefined)
				throw compileError('static-initializer', `${section} initializer has no field '${field.name}' in struct '${type.name}'.`, file.chunk.locations.range(field.span));
			if (initialized.has(field.name))
				throw compileError('static-initializer', `${section} initializer repeats field '${field.name}' in struct '${type.name}'.`, file.chunk.locations.range(field.span));
			initialized.add(field.name);
			visitStaticStorageShape(file, layout.type, field.value, section, constants, visit, byteOffset + layout.offset);
		}
		for (const field of type.struct.fields.values()) if (!initialized.has(field.name))
			throw compileError('static-initializer', `${section} initializer is missing field '${field.name}' in struct '${type.name}'.`, file.chunk.locations.range(expression.span));
		return;
	}
	visit(byteOffset, type, expression);
}

/** Prove source scalar values without materializing an encoded image. */
export function visitStaticStorageInitializer(file: FileSemanticData, type: StructResolvedType, expression: LuaExpression,
	section: '.data' | '.rodata', constants: StaticInitializerConstants, visit: StaticInitializerVisitor): void {
	visitStaticStorageShape(file, type, expression, section, constants, (byteOffset, scalar, initializer) => {
		const access = scalar.access!;
		if (access.kind === 'const_pool' && section !== '.rodata')
			throw compileError('static-initializer', 'Static string fields are only valid in .rodata storage.', file.chunk.locations.range(initializer.span));
		if (access.kind === 'const_pool') {
			const value = constants.evaluate(file, initializer);
			if (value?.kind !== 'string')
				throw compileError('static-initializer', '.rodata string initializer must be a compile-time string.', file.chunk.locations.range(initializer.span));
			visit(byteOffset, scalar, initializer, value);
			return;
		}
		const value = constants.evaluateNumeric(file, initializer);
		if (value === undefined)
			throw compileError('static-initializer', `${section} primitive initializer must be a compile-time number.`, file.chunk.locations.range(initializer.span));
		const number = numberConstantValue(value);
		if (access.memoryKind !== MemoryAccessKind.F32LE && access.memoryKind !== MemoryAccessKind.F64LE && !Number.isInteger(number))
			throw compileError('static-initializer', `${section} primitive initializer must be a compile-time integer.`, file.chunk.locations.range(initializer.span));
		visit(byteOffset, scalar, initializer, { kind: 'number', value });
	});
}
