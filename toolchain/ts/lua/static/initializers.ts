import { numberConstantValue, type NumberConstant } from '../number';
import { MemoryAccessKind } from '../../../../machine/ts/spec/blua32/memory_access_kind';
import type { FileSemanticData } from '../semantic/model';
import { LuaSyntaxKind, LuaTableFieldKind, type LuaExpression } from '../syntax/ast';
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

/** Validate initializer shape and stream leaves to the owning encoder or source analysis. */
export function visitStaticStorageShape(file: FileSemanticData, type: StructResolvedType, expression: LuaExpression,
	section: '.data' | '.rodata', visit: StaticStorageLeafVisitor, byteOffset = 0): void {
	if (type.dimensions.length !== 0) {
		if (expression.kind !== LuaSyntaxKind.TableConstructorExpression)
			throw compileError('static-initializer', `${section} array '${type.name}' requires a table initializer.`, file.chunk.locations.range(expression.span));
		const element = indexedStructType(type);
		let index = 0;
		for (const field of expression.fields) {
			if (field.kind !== LuaTableFieldKind.Array)
				throw compileError('static-initializer', `${section} arrays use positional initializers.`, file.chunk.locations.range(field.span));
			visitStaticStorageShape(file, element, field.value, section, visit, byteOffset + index * element.size);
			index++;
		}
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
			visitStaticStorageShape(file, layout.type, field.value, section, visit, byteOffset + layout.offset);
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
	visitStaticStorageShape(file, type, expression, section, (byteOffset, scalar, initializer) => {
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
