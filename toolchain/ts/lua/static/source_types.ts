import { LuaCompletion } from '../analysis/completion';
import { LuaAssignmentOperator as A, LuaBinaryOperator as B, LuaUnaryOperator as U, LuaSyntaxKind as S, LuaTableFieldKind,
	type LuaExpression, type LuaIdentifierExpression, type LuaFunctionExpression, type LuaCallExpression, type LuaTypeReference,
	type LuaRecordDeclarationStatement, type LuaStructDeclarationStatement, type LuaTypeImportStatement } from '../syntax/ast';
import { walkLuaAst, type LuaAstNode } from '../syntax/ast/traversal';
import type { LuaSyntaxSpan } from '../syntax/source_locations';
import type { Decl, FileSemanticData, LuaSemanticWorkspaceSnapshot, SymbolID } from '../semantic/model';
import { readLuaExpressionSource, type DeclarationValueEntry, type FunctionValueFlowEntry } from '../semantic/value_graph';
import { getMemoryAccessKindForName } from '../memory_access_syntax';
import { toLuaModulePath } from '../module_path';
import { StaticSourceError } from './errors';
import { integerConstant, numberConstantValue, type NumberConstant } from '../number';
import { scalarIntrinsicName, type ScalarIntrinsic } from '../scalar_intrinsics';
import { resolveStaticLuaExpressionPath } from '../semantic/expression_path';
import { getLuaModuleAliasTarget } from '../semantic/module_bindings';
import { writtenSourceExpression } from '../semantic/written_sources';
import { IMPLICIT_SELF_SYMBOL_HANDLE } from '../compiler/bound_reference';
import type { ProgramFunctionSymbol } from '../compiler/program';
import { Blua32Effect as E, BLUA32_EFFECT_MASK } from '../../../../machine/ts/spec/blua32/type_format';
import { expandEffects, sourceEffects, effectNames } from './effects';
import type { ProgramSignature, ProgramFunctionEnvironment, ProgramCapture } from '../compiler/signature';
import { RecordTypeKind as K, RECORD_NULLABLE, RECORD_HEADER_BYTES, RECORD_VALUE, RECORD_NIL,
	recordBaseKind, recordReferenceTag, recordTypeName, sameRecordType,
	type ProgramTypeReference, type ProgramRecordType } from '../compiler/record_types';

const primitive = new Map<string, ProgramTypeReference>([
	['nil', RECORD_NIL], ['word', { kind: K.Word, name: '' }], ['addr', { kind: K.Addr, name: '' }],
	['i32', { kind: K.I32, name: '' }], ['u32', { kind: K.U32, name: '' }], ['f32', { kind: K.F32, name: '' }], ['bool', { kind: K.Bool, name: '' }],
	['string', { kind: K.String, name: '' }], ['table', { kind: K.Table, name: '' }], ['thread', { kind: K.Thread, name: '' }], ['value', RECORD_VALUE],
]);
const i32 = primitive.get('i32')!, u32 = primitive.get('u32')!, f32 = primitive.get('f32')!, bool = primitive.get('bool')!;
const referenceKinds = new Set([K.String, K.Table, K.Thread, K.Record, K.Array, K.Fn]);
const compoundOperators: Readonly<Partial<Record<A, B>>> = {
	[A.AddAssign]: B.Add, [A.SubtractAssign]: B.Subtract, [A.MultiplyAssign]: B.Multiply,
	[A.DivideAssign]: B.Divide, [A.ModulusAssign]: B.Modulus, [A.ExponentAssign]: B.Exponent,
};
type Definition = { file: FileSemanticData; node: LuaRecordDeclarationStatement | LuaStructDeclarationStatement };
type FunctionSource = { file: FileSemanticData; flow: FunctionValueFlowEntry };
export type SourceBoundaryConversion = { readonly source: ProgramTypeReference; readonly target: ProgramTypeReference; readonly kind: 'box' | 'unbox' };
const align = (size: number, alignment: number): number => Math.ceil(size / alignment) * alignment;

/** Mandatory semantic types and authored function contracts, shared by builds and editing. */
export class SourceTypes {
	private readonly definitions = new Map<string, Definition>();
	private readonly names = new Map<string, Map<string, ProgramTypeReference>>();
	private readonly imports = new Map<string, Map<string, { statement: LuaTypeImportStatement; importedName: string }>>();
	private readonly layouts = new Map<string, ProgramRecordType>();
	private readonly arrayElements = new Map<string, ProgramTypeReference>();
	private readonly bufferArrays = new Map<string, ProgramTypeReference>();
	private readonly layoutBusy = new Set<string>();
	private readonly external = new Map<string, ProgramRecordType>();
	private readonly usedExternal = new Set<string>();
	private readonly declaredTypes = new Map<SymbolID, ProgramTypeReference>();
	private readonly declarationBusy = new Set<SymbolID>();
	private readonly expressionTypes = new WeakMap<LuaExpression, ProgramTypeReference>();
	private readonly literalTypes = new WeakMap<LuaExpression, ProgramTypeReference>();
	private readonly literalValues = new WeakMap<LuaExpression, NumberConstant>();
	private readonly functions = new Map<LuaFunctionExpression, FunctionSource>();
	private readonly unsignedCallables = new WeakMap<LuaExpression, boolean>();
	private readonly signatureTable = new Map<string, ProgramSignature>();
	private readonly externalSignatures = new Map<string, ProgramSignature>();
	private readonly usedSignatures = new Set<string>();
	private readonly functionSignatures = new WeakMap<LuaFunctionExpression, ProgramSignature>();
	private readonly signatureBusy = new Set<LuaFunctionExpression>();
	private readonly functionContexts = new WeakMap<LuaFunctionExpression, ProgramTypeReference>();
	private readonly functionContextSources = new WeakMap<LuaFunctionExpression, () => ProgramTypeReference | undefined>();
	private readonly environments = new WeakMap<LuaFunctionExpression, ProgramFunctionEnvironment>();
	private readonly mutableCaptures = new Set<SymbolID>();
	private readonly declarationOwners = new Map<SymbolID, LuaFunctionExpression>();
	private readonly importedFunctions = new Map<string, ProgramSignature>();
	private readonly namespaceTables = new WeakSet<LuaExpression>();
	private readonly namespaceValues = new WeakMap<LuaExpression, { path: string; expression: LuaExpression } | null>();
	private readonly boundaryConversions = new WeakMap<LuaExpression, readonly (SourceBoundaryConversion | undefined)[]>();
	private readonly selectorContexts = new WeakMap<LuaExpression, ProgramTypeReference>();
	private readonly managedInitializers = new WeakSet<LuaExpression>();
	private readonly receiverPaths = new WeakMap<LuaFunctionExpression, readonly LuaIdentifierExpression[]>();
	private readonly receiverTypes = new WeakMap<LuaFunctionExpression, ProgramTypeReference>();
	private readonly mutableReceivers = new WeakSet<LuaFunctionExpression>();
	private validated = false;

	public constructor(private readonly snapshot: LuaSemanticWorkspaceSnapshot, imports: readonly ProgramRecordType[] = [],
		signatures: readonly ProgramSignature[] = [], functions: readonly ProgramFunctionSymbol[] = []) {
		for (const signature of signatures) this.externalSignatures.set(signature.name, signature);
		for (const fn of functions) if (fn.signature !== undefined) {
			this.externalSignatures.set(fn.signature.name, fn.signature);
			this.importedFunctions.set(`${fn.path}\0${fn.exportPathKey}`, fn.signature);
		}
		for (const type of imports) {
			this.external.set(type.name, type);
		}
		for (const file of snapshot.files) {
			const names = new Map<string, ProgramTypeReference>();
			const bindings = new Map<string, { statement: LuaTypeImportStatement; importedName: string }>();
			this.names.set(file.file, names); this.imports.set(file.file, bindings);
			for (const cursor = file.chunk.body.cursor(); cursor.statement !== undefined; cursor.advance()) {
				const node = cursor.statement;
				if (node.kind === S.RecordDeclarationStatement || node.kind === S.StructDeclarationStatement) {
					if (names.has(node.name.name)) this.fail(file.file, node.name.span, `Duplicate nominal type '${node.name.name}'.`);
					const name = `${toLuaModulePath(file.file)}.${node.name.name}`;
					const kind = node.kind === S.RecordDeclarationStatement ? K.Record : K.Struct;
					names.set(node.name.name, { kind, name }); this.definitions.set(name, { file, node });
				} else if (node.kind === S.TypeImportStatement) {
					for (const binding of node.bindings) {
						if (bindings.has(binding.name.name)) this.fail(file.file, binding.name.span, `Duplicate type import '${binding.name.name}'.`);
						bindings.set(binding.name.name, { statement: node, importedName: binding.importedName });
					}
				}
			}
			for (const flow of file.functionValueFlows) {
				this.functions.set(flow.expression, { file, flow });
				for (const id of flow.declarationIds) this.declarationOwners.set(id, flow.expression);
			}
			if (file.chunk.constModule) walkLuaAst(file.chunk, node => {
				if (node.kind === S.FunctionExpression) return false;
				if (node.kind === S.TableConstructorExpression) this.namespaceTables.add(node);
			});
		}
		for (const file of snapshot.files) {
			for (const flow of file.functionValueFlows) for (const returned of flow.returns)
				returned.statement.expressions.forEach((expression, index) => {
					if (expression.kind === S.FunctionExpression) this.functionContextSources.set(expression, () => this.signature(flow.expression).results[index]);
				});
			walkLuaAst(file.chunk, node => {
				if (node.kind === S.FunctionDeclarationStatement && node.name.method !== null) this.receiverPaths.set(node.functionExpression, node.name.path);
				if (node.kind === S.CallExpression) node.arguments.forEach((argument, index) => {
					if (argument.kind === S.FunctionExpression) this.functionContextSources.set(argument,
						() => this.callSignature(file.file, node)?.parameters[index + (node.method === null ? 0 : 1)]);
					if (argument.kind === S.TableConstructorExpression && node.argumentList === null) {
						const constructor = this.arrayConstructorType(file.file, node) ?? this.bufferConstructorType(file.file, node) ?? this.constructorType(file.file, node);
						if (constructor === undefined) return;
						for (const field of argument.fields) if (field.value.kind === S.FunctionExpression) this.functionContextSources.set(field.value, () => {
							const data = this.bufferArrayType(constructor), layout = this.layout(data ?? constructor);
							return layout.elementType ?? (field.kind === LuaTableFieldKind.IdentifierKey ? layout.fields.find(candidate => candidate.name === field.name)?.type : undefined);
						});
					}
				});
			});
		}
	}

	public active(_path: string): boolean { return true; }
	public hasUnsigned(): boolean { return true; }

	public resolve(path: string, reference: LuaTypeReference): ProgramTypeReference {
		if (reference.callable !== undefined) {
			const source = reference.callable, name = this.signatureName(path, reference.span);
			if (!this.signatureTable.has(name)) this.signatureTable.set(name, {
				name, parameters: source.parameters.map(type => this.resolve(path, type)), results: source.results.map(type => this.resolve(path, type)),
				effects: this.effects(path, source.effects), variadic: source.variadic, openResults: source.openResults, exported: false,
			});
			return { kind: reference.nullable ? (K.Fn | RECORD_NULLABLE) >>> 0 : K.Fn, name };
		}
		if (reference.arrayLengths.length !== 0) this.fail(path, reference.span, 'Packed storage fields are not active in managed types; use array<T>.');
		const type = reference.name === 'array' && reference.elementType !== undefined
			? this.arrayType(this.resolve(path, reference.elementType))
			: reference.name === 'buffer' && reference.elementType !== undefined
				? this.bufferType(this.resolve(path, reference.elementType))
			: primitive.get(reference.name) ?? this.named(path, reference.name, reference.span);
		if (!reference.nullable) return type;
		if (!referenceKinds.has(recordBaseKind(type))) this.fail(path, reference.span, 'Only managed references may be nullable.');
		return { kind: (type.kind | RECORD_NULLABLE) >>> 0, name: type.name };
	}

	private arrayType(elementType: ProgramTypeReference): ProgramTypeReference {
		const name = `array<${recordTypeName(elementType)}>`;
		const type = { kind: K.Array, name };
		if (this.external.has(name)) { this.usedExternal.add(name); return type; }
		// A managed array reference has fixed width even when its element is an
		// inline struct that contains this same array type. Resolve its payload
		// separately, after the surrounding finite inline layout is available.
		this.arrayElements.set(name, elementType);
		return type;
	}

	public arrayConstructorType(path: string, expression: LuaCallExpression): ProgramTypeReference | undefined {
		if (expression.callee.kind !== S.IdentifierExpression || expression.callee.name !== 'array'
			|| expression.method !== null || expression.typeArgument === undefined) return undefined;
		return this.arrayType(this.resolve(path, expression.typeArgument));
	}

	private bufferType(element: ProgramTypeReference): ProgramTypeReference {
		const name = `buffer<${recordTypeName(element)}>`;
		const data = this.arrayType(element), type = { kind: K.Record, name };
		this.bufferArrays.set(name, data);
		const external = this.external.get(name);
		if (external !== undefined) {
			if (!this.validBufferLayout(external, data)) throw new Error(`Imported builtin buffer descriptor disagrees with '${name}'.`);
			this.usedExternal.add(name);
		}
		else if (!this.layouts.has(name)) this.layouts.set(name, { name, descriptorKind: 1, bodyBytes: 24,
			alignment: 4, stride: 0, exported: false,
			fields: [{ name: 'data', type: data, offset: 0 }, { name: 'length', type: { kind: K.U32, name: '' }, offset: 4 }],
			edges: [{ offset: 0, kind: 14 }] });
		return type;
	}

	private validBufferLayout(layout: ProgramRecordType, data: ProgramTypeReference): boolean {
		return layout.descriptorKind === 1 && layout.bodyBytes === 24 && layout.alignment === 4 && layout.stride === 0
			&& layout.fields.length === 2 && layout.fields[0].name === 'data' && layout.fields[0].offset === 0
			&& sameRecordType(layout.fields[0].type, data) && layout.fields[1].name === 'length' && layout.fields[1].offset === 4
			&& layout.fields[1].type.kind === K.U32 && layout.fields[1].type.name === ''
			&& layout.edges.length === 1 && layout.edges[0].offset === 0 && layout.edges[0].kind === 14;
	}

	public bufferArrayType(type: ProgramTypeReference): ProgramTypeReference | undefined {
		if (recordBaseKind(type) !== K.Record) return undefined;
		const known = this.bufferArrays.get(type.name);
		if (known !== undefined) return known;
		// An imported field can introduce a builtin buffer without a local type
		// annotation. Its canonical nominal name and exact ordinary record schema
		// identify the same builtin; no new runtime object kind is involved.
		const layout = this.external.get(type.name);
		const data = layout?.fields[0]?.type;
		if (data === undefined || data.kind !== K.Array) return undefined;
		const element = this.layout(data).elementType!;
		if (type.name !== `buffer<${recordTypeName(element)}>` || !this.validBufferLayout(layout!, data))
			return undefined;
		this.bufferArrays.set(type.name, data);
		return data;
	}

	public bufferConstructorType(path: string, expression: LuaCallExpression): ProgramTypeReference | undefined {
		if (expression.callee.kind !== S.IdentifierExpression || expression.callee.name !== 'buffer'
			|| expression.method !== null || expression.typeArgument === undefined) return undefined;
		return this.bufferType(this.resolve(path, expression.typeArgument));
	}

	public isBufferResize(path: string, expression: LuaCallExpression): boolean {
		const callee = expression.callee;
		return expression.method === null && callee.kind === S.MemberExpression
			&& callee.base.kind === S.IdentifierExpression && callee.base.name === 'buffer' && callee.member.name === 'resize'
			&& this.snapshot.getFileData(path)!.referencesBySyntax.get(callee.base)?.referenceKind === 'intrinsic';
	}

	public defaultable(type: ProgramTypeReference): boolean {
		const kind = recordBaseKind(type);
		return kind === K.I32 || kind === K.U32 || kind === K.F32 || kind === K.Bool || !!(type.kind & RECORD_NULLABLE)
			|| kind === K.Struct && this.layout(type).fields.every(field => this.defaultable(field.type));
	}

	private named(path: string, name: string, span: LuaSyntaxSpan): ProgramTypeReference {
		const local = this.names.get(path)!.get(name);
		const binding = this.imports.get(path)!.get(name);
		if (local !== undefined) {
			if (binding !== undefined) this.fail(path, span, `Type import '${name}' conflicts with a local nominal type.`);
			return local;
		}
		if (binding === undefined) this.fail(path, span, `Unknown or inactive managed type '${name}'.`);
		const sourcePath = this.snapshot.resolveModule(path, binding.statement.modulePath);
		const qualified = `${toLuaModulePath(sourcePath ?? binding.statement.modulePath)}.${binding.importedName}`;
		const own = this.definitions.get(qualified), external = this.external.get(qualified);
		if (own !== undefined) {
			if (!own.node.exported) this.fail(path, span, `Type '${qualified}' is private to its defining module.`);
			return { kind: own.node.kind === S.RecordDeclarationStatement ? K.Record : K.Struct, name: qualified };
		}
		if (external === undefined || !external.exported) this.fail(path, span, `No public type export '${qualified}'.`);
		this.usedExternal.add(qualified);
		return { kind: external.descriptorKind === 1 ? K.Record : K.Struct, name: qualified };
	}

	public constructorType(path: string, expression: LuaCallExpression): ProgramTypeReference | undefined {
		if (expression.argumentList !== null || expression.method !== null || expression.callee.kind !== S.IdentifierExpression
			|| expression.arguments.length !== 1 || expression.arguments[0].kind !== S.TableConstructorExpression) return undefined;
		const name = expression.callee.name;
		if (!this.names.get(path)!.has(name) && !this.imports.get(path)!.has(name)) return undefined;
		return this.named(path, name, expression.callee.span);
	}

	public layout(type: ProgramTypeReference): ProgramRecordType {
		const external = this.external.get(type.name);
		if (external !== undefined) {
			this.usedExternal.add(type.name);
			return external;
		}
		const retained = this.layouts.get(type.name);
		if (retained !== undefined) return retained;
		if (recordBaseKind(type) === K.Array) {
			const elementType = this.arrayElements.get(type.name)!;
			const kind = recordBaseKind(elementType), inline = kind === K.Struct ? this.layout(elementType) : undefined;
			const width = inline?.bodyBytes ?? (kind === K.Value ? 8 : 4);
			const alignment = inline?.alignment ?? (kind === K.Value ? 8 : 4);
			const edges = inline !== undefined ? inline.edges : kind === K.Value ? [{ offset: 0, kind: 255 }]
				: kind === K.Fn ? [{ offset: 0, kind: 16 }] : referenceKinds.has(kind) ? [{ offset: 0, kind: recordReferenceTag(elementType) }] : [];
			const result: ProgramRecordType = { name: type.name, descriptorKind: 2, elementType, bodyBytes: RECORD_HEADER_BYTES,
				alignment, stride: align(width, alignment), fields: [], edges, exported: false };
			this.layouts.set(type.name, result);
			return result;
		}
		const definition = this.definitions.get(type.name)!;
		const { file, node } = definition;
		if (this.layoutBusy.has(type.name)) this.fail(file.file, node.span, `Recursive inline layout '${type.name}'.`);
		this.layoutBusy.add(type.name);
		try {
			const fields: ProgramRecordType['fields'][number][] = [], edges: ProgramRecordType['edges'][number][] = [];
			const names = new Set<string>();
			let size = 0, alignment = 1;
			for (const field of node.fields) {
				if (names.has(field.name)) this.fail(file.file, field.span, `Duplicate field '${field.name}'.`);
				names.add(field.name);
				const type = this.resolve(file.file, field.typeRef), kind = recordBaseKind(type);
				const inline = kind === K.Struct ? this.layout(type) : undefined;
				const fieldAlignment = inline?.alignment ?? (kind === K.Value ? 8 : 4);
				size = align(size, fieldAlignment); alignment = Math.max(alignment, fieldAlignment);
				fields.push({ name: field.name, type, offset: size });
				if (inline !== undefined) for (const edge of inline.edges) edges.push({ offset: size + edge.offset, kind: edge.kind });
				else if (kind === K.Value) edges.push({ offset: size, kind: 255 });
				else if (kind === K.Fn) edges.push({ offset: size, kind: 16 });
				else if (referenceKinds.has(kind)) edges.push({ offset: size, kind: recordReferenceTag(type) });
				size += inline?.bodyBytes ?? (kind === K.Value ? 8 : 4);
			}
			const record = node.kind === S.RecordDeclarationStatement;
			const result: ProgramRecordType = { name: type.name, descriptorKind: record ? 1 : 5,
				bodyBytes: record ? align(RECORD_HEADER_BYTES + size, 8) : align(size, alignment), alignment,
				stride: 0, fields, edges, exported: !!node.exported };
			this.layouts.set(type.name, result);
			return result;
		} finally { this.layoutBusy.delete(type.name); }
	}

	private signatureName(path: string, span: LuaSyntaxSpan): string {
		const position = this.snapshot.getFileData(path)!.chunk.locations.range(span).start;
		return `${toLuaModulePath(path)}.@signature:${position.line}:${position.column}`;
	}

	private effects(path: string, declaration: NonNullable<LuaFunctionExpression['effects']>): number {
		let mask = 0;
		for (const name of declaration.names) {
			const bit = sourceEffects.get(name);
			if (bit === undefined) this.fail(path, declaration.span, `Unknown effect '${name}'.`);
			mask |= bit;
		}
		return expandEffects(mask);
	}

	public namedSignature(name: string): ProgramSignature {
		const own = this.signatureTable.get(name);
		if (own !== undefined) return own;
		const imported = this.externalSignatures.get(name);
		if (imported === undefined) throw new Error(`Missing concrete signature '${name}'.`);
		this.usedSignatures.add(name);
		return imported;
	}

	private sameInvariantType(left: ProgramTypeReference, right: ProgramTypeReference): boolean {
		if (sameRecordType(left, right)) return true;
		if (left.kind !== right.kind || recordBaseKind(left) !== K.Fn) return false;
		const a = this.namedSignature(left.name), b = this.namedSignature(right.name);
		return a.effects === b.effects && a.variadic === b.variadic && a.openResults === b.openResults
			&& a.parameters.length === b.parameters.length && a.results.length === b.results.length
			&& a.parameters.every((type, index) => this.sameInvariantType(type, b.parameters[index]))
			&& a.results.every((type, index) => this.sameInvariantType(type, b.results[index]));
	}

	public signature(expression: LuaFunctionExpression): ProgramSignature {
		const retained = this.functionSignatures.get(expression);
		if (retained !== undefined) return retained;
		const { file, flow } = this.functions.get(expression)!;
		if (this.signatureBusy.has(expression)) this.fail(file.file, expression.span, 'A recursive function needs its complete authored signature.');
		this.signatureBusy.add(expression);
		try {
			let contextType = this.functionContexts.get(expression);
			if (contextType === undefined && flow.declaration !== undefined) {
				const declaration = this.snapshot.symbolResolver.getDeclaration(flow.declaration);
				if (declaration.typeRef !== undefined) contextType = this.resolve(file.file, declaration.typeRef);
			}
			contextType ??= this.functionContextSources.get(expression)?.();
			const context = contextType !== undefined && recordBaseKind(contextType) === K.Fn ? this.namedSignature(contextType.name) : undefined;
			const receiverCount = +flow.implicitReceiver;
			if (context !== undefined && (context.parameters.length !== expression.parameters.length + receiverCount || context.variadic !== expression.hasVararg))
				this.fail(file.file, expression.span, 'Lambda parameter count does not match its complete callable context.');
			const parameters = expression.parameters.map((parameter, index) => {
				const type = parameter.typeRef === undefined ? context?.parameters[index + receiverCount] : this.resolve(file.file, parameter.typeRef);
				if (type === undefined) this.fail(file.file, parameter.span, `Parameter '${parameter.name}' needs a concrete type or callable context.`);
				const id = file.declarationIdsBySyntax.get(parameter)!;
				this.declaredTypes.set(id, type);
				return type;
			});
			if (flow.implicitReceiver) parameters.unshift(this.receiverType(expression));
			if (expression.hasVararg && expression.varargType?.name !== 'value' && !(expression.varargType === undefined && context?.variadic))
				this.fail(file.file, expression.span, 'A variadic function must explicitly declare ...: value.');
			const results = expression.resultTypes === undefined ? context?.results : expression.resultTypes.map(type => this.resolve(file.file, type));
			if (results === undefined) this.fail(file.file, expression.span, 'A function needs an exact result tuple or complete callable context.');
			const effects = expression.effects === undefined ? context?.effects : this.effects(file.file, expression.effects);
			if (effects === undefined) this.fail(file.file, expression.span, 'A function must declare effects(...) or receive a complete callable context.');
			const result: ProgramSignature = { name: this.signatureName(file.file, expression.span), parameters, results, effects,
				variadic: expression.hasVararg, openResults: expression.resultTypes === undefined ? !!context?.openResults : !!expression.openResults, exported: false };
			this.signatureTable.set(result.name, result);
			this.functionSignatures.set(expression, result);
			if (contextType !== undefined && !this.accepts(contextType, { kind: K.Fn, name: result.name }))
				this.fail(file.file, expression.span, 'Function signature or effects exceed the declared callable context.');
			return result;
		} finally { this.signatureBusy.delete(expression); }
	}

	public receiverType(expression: LuaFunctionExpression): ProgramTypeReference {
		const retained = this.receiverTypes.get(expression);
		if (retained !== undefined) return retained;
		const { file } = this.functions.get(expression)!, path = this.receiverPaths.get(expression)!;
		let type = this.expression(file.file, path[0]);
		for (const member of path.slice(1)) {
			const kind = recordBaseKind(type);
			if (kind === K.Table || kind === K.Value) type = RECORD_VALUE;
			else if (kind === K.Record || kind === K.Struct) {
				const field = this.layout(type).fields.find(field => field.name === member.name);
				if (field === undefined) this.fail(file.file, member.span, `Unknown receiver field '${member.name}'.`);
				type = field.type;
			} else this.fail(file.file, member.span, 'Method owner must provide a concrete field or explicit dynamic storage.');
		}
		this.receiverTypes.set(expression, type); return type;
	}

	public receiverCapturedMutable(expression: LuaFunctionExpression): boolean { return this.mutableReceivers.has(expression); }

	public syntheticSignature(name: string, parameters: readonly ProgramTypeReference[], results: readonly ProgramTypeReference[],
		effects: number, variadic = false, openResults = false): ProgramSignature {
		const signature: ProgramSignature = { name, parameters, results, effects: expandEffects(effects), variadic, openResults, exported: false };
		this.signatureTable.set(name, signature);
		return signature;
	}

	public exportSignature(name: string): void {
		const signature = this.namedSignature(name);
		this.signatureTable.set(name, { ...signature, exported: true });
	}

	private within(file: FileSemanticData, declaration: Decl, scope: FunctionValueFlowEntry['id']): boolean {
		let current: typeof scope | undefined = declaration.scope;
		while (current !== undefined) {
			if (current === scope) return true;
			current = file.scopeParents.get(current);
		}
		return false;
	}

	private compileTimeDeclaration(declaration: Decl, active = new Set<SymbolID>()): boolean {
		if (declaration.kind !== 'constant' || active.has(declaration.id)) return false;
		active.add(declaration.id);
		const file = this.snapshot.getFileData(declaration.file)!, writes = file.declarationValuesByDeclaration.get(declaration.id);
		if (writes?.length !== 1 || writes[0].syntax.kind !== S.LocalAssignmentStatement) return false;
		const value = writes[0].syntax.values[writes[0].index];
		const constant = (node: LuaExpression): boolean => {
			switch (node.kind) {
				case S.NumericLiteralExpression: case S.StringLiteralExpression: case S.NilLiteralExpression: case S.BooleanLiteralExpression:
				case S.SizeOfExpression: case S.OffsetOfExpression: return true;
				case S.UnaryExpression: return constant(node.operand);
				case S.BinaryExpression: return constant(node.left) && constant(node.right);
				case S.IdentifierExpression: {
					const reference = file.referencesBySyntax.get(node), id = reference === undefined ? undefined : this.snapshot.symbolResolver.resolveReference(reference);
					return id !== undefined && this.compileTimeDeclaration(this.snapshot.symbolResolver.getDeclaration(id), active);
				}
				case S.CallExpression: return node.callee.kind === S.IdentifierExpression && node.callee.name === 'require';
				case S.MemberExpression: return constant(node.base);
				default: return false;
			}
		};
		return value !== undefined && constant(value);
	}

	public cellType(type: ProgramTypeReference): ProgramTypeReference {
		const name = `cell<${recordTypeName(type)}>`, reference = { kind: K.Record, name };
		if (!this.layouts.has(name)) {
			const kind = recordBaseKind(type), inline = kind === K.Struct ? this.layout(type) : undefined;
			const alignment = inline?.alignment ?? (kind === K.Value ? 8 : 4), size = inline?.bodyBytes ?? (kind === K.Value ? 8 : 4);
			const edges = inline?.edges ?? (kind === K.Value ? [{ offset: 0, kind: 255 }]
				: kind === K.Fn ? [{ offset: 0, kind: 16 }] : referenceKinds.has(kind) ? [{ offset: 0, kind: recordReferenceTag(type) }] : []);
			this.layouts.set(name, { name, descriptorKind: 4, bodyBytes: align(16 + size, 8), alignment, stride: 0,
				fields: [{ name: 'value', type, offset: 0 }], edges, exported: false });
		}
		return reference;
	}

	public environment(expression: LuaFunctionExpression): ProgramFunctionEnvironment {
		const retained = this.environments.get(expression);
		if (retained !== undefined) return retained;
		const { file, flow } = this.functions.get(expression)!, captures: ProgramCapture[] = [], seen = new Set<SymbolID>();
		let size = 8, alignment = 4;
		walkLuaAst(expression.body, node => {
			if (node.kind !== S.IdentifierExpression) return;
			const reference = file.referencesBySyntax.get(node);
			if (reference === undefined) return;
			let id: string, name: string, mutable: boolean, type: ProgramTypeReference;
			if (reference.referenceKind === 'self' && reference.binding?.root.kind === 'owned') {
				const owner = reference.binding.root.syntax as LuaFunctionExpression;
				let scope: typeof flow.id | undefined = this.functions.get(owner)!.flow.id;
				while (scope !== undefined && scope !== flow.id) scope = file.scopeParents.get(scope);
				if (scope === flow.id || seen.has(IMPLICIT_SELF_SYMBOL_HANDLE as SymbolID)) return;
				id = IMPLICIT_SELF_SYMBOL_HANDLE; name = 'self'; type = this.receiverType(owner);
				mutable = [...file.referencesBySyntax.values()].some(candidate => candidate.isWrite && candidate.referenceKind === 'self'
					&& candidate.binding?.root.kind === 'owned' && candidate.binding.root.syntax === owner);
				if (mutable) this.mutableReceivers.add(owner);
			} else {
				if (reference.referenceKind !== 'identifier') return;
				const declarationId = this.snapshot.symbolResolver.resolveReference(reference);
				if (declarationId === undefined || seen.has(declarationId)) return;
				const declaration = this.snapshot.symbolResolver.getDeclaration(declarationId);
				if (declaration.isGlobal || declaration.kind === 'type' || declaration.kind === 'bss' || declaration.kind === 'data'
					|| declaration.kind === 'rodata' || this.within(file, declaration, flow.id) || this.compileTimeDeclaration(declaration)) return;
				id = declarationId; name = declaration.name; type = this.declared(declaration);
				const writes = file.declarationValuesByDeclaration.get(declarationId) ?? [];
				mutable = declaration.id === flow.declaration || declaration.kind !== 'constant' && (declaration.kind === 'parameter' ? writes.length !== 0
					: writes.length > 1 || writes.some(write => write.syntax.kind === S.ForNumericStatement || write.syntax.kind === S.ForGenericStatement));
				if (mutable) this.mutableCaptures.add(declarationId);
			}
			seen.add(id as SymbolID);
			if (mutable) type = this.cellType(type);
			const inline = recordBaseKind(type) === K.Struct ? this.layout(type) : undefined;
			const fieldAlignment = inline?.alignment ?? (type.kind === K.Value ? 8 : 4);
			size = align(size, fieldAlignment); alignment = Math.max(alignment, fieldAlignment);
			captures.push({ declaration: id, name, type, offset: size, mutable });
			size += inline?.bodyBytes ?? (type.kind === K.Value ? 8 : 4);
		});
		const name = `${this.signature(expression).name}.environment`, edges: { offset: number; kind: number }[] = [];
		for (const capture of captures) {
			const kind = recordBaseKind(capture.type);
			if (kind === K.Struct) for (const edge of this.layout(capture.type).edges) edges.push({ offset: capture.offset + edge.offset, kind: edge.kind });
			else if (kind === K.Value) edges.push({ offset: capture.offset, kind: 255 });
			else if (kind === K.Fn) edges.push({ offset: capture.offset, kind: 16 });
			else if (referenceKinds.has(kind)) edges.push({ offset: capture.offset, kind: recordReferenceTag(capture.type) });
		}
		if (captures.length !== 0) this.layouts.set(name, { name, descriptorKind: 3, bodyBytes: align(16 + size, 8), alignment, stride: 0,
			fields: captures.map(capture => ({ name: capture.name, type: capture.type, offset: capture.offset })), edges, exported: false });
		const result = { name, captures };
		this.environments.set(expression, result); return result;
	}

	public capturedMutable(declaration: SymbolID): boolean { return this.mutableCaptures.has(declaration); }
	public ownSignatures(): readonly ProgramSignature[] { return [...this.signatureTable.values()].sort((a,b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0); }
	public importedSignatures(): readonly ProgramSignature[] { return [...this.usedSignatures].sort().map(name => this.externalSignatures.get(name)!); }

	/** Source nodes keep their own type. The consuming edge owns representation conversion. */
	public conversions(expression: LuaExpression): readonly (SourceBoundaryConversion | undefined)[] | undefined {
		return this.boundaryConversions.get(expression);
	}

	private dynamicRepresentable(type: ProgramTypeReference): boolean {
		const kind = recordBaseKind(type);
		if (kind === K.U32 || kind === K.Word || kind === K.Addr || kind === K.Struct) return false;
		if (kind === K.Fn) {
			const signature = this.namedSignature(type.name);
			return signature.parameters.every(type => this.dynamicRepresentable(type)) && signature.results.every(type => this.dynamicRepresentable(type));
		}
		return true;
	}

	private convert(path: string, expression: LuaExpression, expected: ProgramTypeReference, actual: ProgramTypeReference, lane = 0): void {
		if (this.accepts(expected, actual)) return;
		const kind = expected.kind === K.Value && this.dynamicRepresentable(actual) ? 'box'
			: actual.kind === K.Value && this.dynamicRepresentable(expected) ? 'unbox' : undefined;
		if (kind === undefined) this.requireType(path, expression.span, expected, actual);
		const conversions = [...(this.boundaryConversions.get(expression) ?? [])];
		conversions[lane] = { source: actual, target: expected, kind: kind! };
		this.boundaryConversions.set(expression, conversions);
	}

	private namespaceOrigin(path: string, expression: LuaExpression): { path: string; expression: LuaExpression } | undefined {
		if (expression.kind !== S.IdentifierExpression && expression.kind !== S.MemberExpression && expression.kind !== S.IndexExpression && expression.kind !== S.CallExpression) return;
		const retained = this.namespaceValues.get(expression);
		if (retained !== undefined) return retained ?? undefined;
		const file = this.snapshot.getFileData(path)!;
		const target = getLuaModuleAliasTarget(file, readLuaExpressionSource(file, expression));
		const sourcePath = target === null ? undefined : this.snapshot.resolveModule(target.referrer, target.module);
		const module = sourcePath === undefined ? undefined : this.snapshot.getFileData(sourcePath);
		if (!file.chunk.constModule && module?.chunk.constModule !== true) {
			this.namespaceValues.set(expression, null); return;
		}
		const resolver = this.snapshot.symbolResolver;
		const trace = resolver.authoredSources.trace(resolver.writtenSources.expression(file, expression));
		if (trace.boundaries.length !== 0 || trace.terminals.length !== 1) { this.namespaceValues.set(expression, null); return; }
		const origin = trace.terminals[0], syntax = writtenSourceExpression(origin);
		if (syntax === undefined || syntax === expression) { this.namespaceValues.set(expression, null); return; }
		const result = { path: origin.file.file, expression: syntax };
		this.namespaceValues.set(expression, result); return result;
	}

	public isNamespace(path: string, expression: LuaExpression): boolean {
		if (this.namespaceTables.has(expression)) return true;
		const origin = this.namespaceOrigin(path, expression);
		if (origin !== undefined && this.namespaceTables.has(origin.expression)) return true;
		const file = this.snapshot.getFileData(path)!, target = getLuaModuleAliasTarget(file, readLuaExpressionSource(file, expression));
		if (target === null) return false;
		const module = this.snapshot.resolveModule(target.referrer, target.module) ?? target.module;
		return [...this.importedFunctions.keys()].some(key => key.startsWith(`${toLuaModulePath(module)}\0${target.memberPath.join('.')}${target.memberPath.length === 0 ? '' : '.'}`));
	}

	private importedFunction(path: string, expression: LuaExpression): ProgramSignature | undefined {
		if (expression.kind !== S.IdentifierExpression && expression.kind !== S.MemberExpression && expression.kind !== S.IndexExpression && expression.kind !== S.CallExpression) return;
		const file = this.snapshot.getFileData(path)!, target = getLuaModuleAliasTarget(file, readLuaExpressionSource(file, expression));
		if (target === null) return;
		const module = this.snapshot.resolveModule(target.referrer, target.module) ?? target.module;
		const signature = this.importedFunctions.get(`${toLuaModulePath(module)}\0${target.memberPath.join('.')}`);
		if (signature !== undefined) this.usedSignatures.add(signature.name);
		return signature;
	}

	public declared(declaration: Decl): ProgramTypeReference {
		const retained = this.declaredTypes.get(declaration.id);
		if (retained !== undefined) return retained;
		if (declaration.pointerType !== undefined) return primitive.get('addr')!;
		if (declaration.typeRef !== undefined) {
			const result = this.resolve(declaration.file, declaration.typeRef);
			this.declaredTypes.set(declaration.id, result); return result;
		}
		if (declaration.kind === 'parameter') {
			const owner = this.declarationOwners.get(declaration.id);
			if (owner !== undefined) this.signature(owner);
			const contextual = this.declaredTypes.get(declaration.id);
			if (contextual !== undefined) return contextual;
			this.fail(declaration.file, declaration.span, `Parameter '${declaration.name}' requires a concrete type or complete callable context.`);
		}
		if (declaration.kind === 'bss' || declaration.kind === 'data' || declaration.kind === 'rodata')
			return this.rawReadType(this.snapshot.symbolResolver.staticDeclarations.storage(declaration).typeRef);
		if (this.declarationBusy.has(declaration.id))
			this.fail(declaration.file, declaration.span, `Recursive declaration '${declaration.name}' requires an explicit concrete type.`);
		this.declarationBusy.add(declaration.id);
		try {
			const file = this.snapshot.getFileData(declaration.file)!;
			let result: ProgramTypeReference | undefined;
			for (const flow of file.functionValueFlows) if (flow.declaration === declaration.id) {
				const candidate = { kind: K.Fn, name: this.signature(flow.expression).name };
				if (result !== undefined && !this.accepts(result, candidate))
					this.fail(declaration.file, declaration.span, `Function '${declaration.name}' has incompatible assigned signatures.`);
				result = candidate;
			}
			for (const write of file.declarationValuesByDeclaration.get(declaration.id) ?? []) {
				const type = this.written(file, write, result);
				result = result === undefined ? type : this.join(declaration.file, write.syntax.span, result, type);
			}
			if (result === undefined) this.fail(declaration.file, declaration.span, `Declaration '${declaration.name}' has no concrete type; declare intentional dynamism as value.`);
			this.declaredTypes.set(declaration.id, result); return result;
		} finally { this.declarationBusy.delete(declaration.id); }
	}

	private written(file: FileSemanticData, write: DeclarationValueEntry, previous?: ProgramTypeReference, typedContext = false): ProgramTypeReference {
		const node = write.syntax;
		if (node.kind === S.LocalAssignmentStatement || node.kind === S.AssignmentStatement) {
			const expressions = node.kind === S.LocalAssignmentStatement ? node.values : node.right;
			if (typedContext && previous?.kind === K.Value && expressions[write.index] !== undefined)
				this.rejectUnsignedCallable(file.file, expressions[write.index]);
			if (previous !== undefined && (typedContext || previous.kind === K.U32) && expressions[write.index] !== undefined)
				this.contextualize(file.file, expressions[write.index], previous);
			const value = this.values(file.file, expressions)[write.index] ?? (expressions.length !== 0 && this.openResults(file.file, expressions[expressions.length - 1]) ? RECORD_VALUE : RECORD_NIL);
			return node.kind === S.AssignmentStatement && node.operator !== A.Assign
				? this.binaryResult(compoundOperators[node.operator]!, previous ?? RECORD_VALUE, value) : value;
		}
		if (node.kind === S.ForNumericStatement) return this.expression(file.file, node.start);
		if (node.kind === S.ForGenericStatement) {
			const iterator = this.values(file.file, node.iterators)[0];
			if (iterator?.kind === K.Value) return RECORD_VALUE;
			if (iterator !== undefined && recordBaseKind(iterator) === K.Fn) return this.namedSignature(iterator.name).results[write.index] ?? RECORD_VALUE;
			this.fail(file.file, node.span, 'A generic loop requires a concrete or explicitly dynamic iterator.');
		}
		if (node.kind === S.LocalFunctionStatement || node.kind === S.FunctionDeclarationStatement)
			return { kind: K.Fn, name: this.signature(node.functionExpression).name };
		this.fail(file.file, node.span, 'This declaration needs an explicit concrete type.');
	}

	public expression(path: string, expression: LuaExpression): ProgramTypeReference {
		const retained = this.expressionTypes.get(expression);
		if (retained !== undefined) return retained;
		const result = this.infer(path, expression);
		this.expressionTypes.set(expression, result); return result;
	}

	public scalarIntrinsic(path: string, expression: LuaCallExpression): ScalarIntrinsic | undefined {
		const name = scalarIntrinsicName(expression);
		if (name === undefined) return;
		const callee = expression.callee;
		const base = callee.kind === S.IdentifierExpression ? callee : callee.kind === S.MemberExpression ? callee.base : undefined;
		return base?.kind === S.IdentifierExpression && this.snapshot.getFileData(path)!.referencesBySyntax.get(base)?.referenceKind === 'intrinsic' ? name : undefined;
	}

	private unsignedCallable(path: string, expression: LuaExpression): boolean {
		const cached = this.unsignedCallables.get(expression);
		if (cached !== undefined) return cached;
		const sources: FunctionSource[] = [];
		if (expression.kind === S.FunctionExpression) sources.push(this.functions.get(expression)!);
		else if (expression.kind === S.IdentifierExpression || expression.kind === S.MemberExpression || expression.kind === S.IndexExpression
			|| expression.kind === S.CallExpression || expression.kind === S.BinaryExpression && (expression.operator === B.And || expression.operator === B.Or)) {
			const file = this.snapshot.getFileData(path)!;
			const source = readLuaExpressionSource(file, expression);
			if (source !== undefined) for (const id of this.snapshot.symbolResolver.definitionTypes.functionDeclarations(source))
				for (const flow of this.snapshot.symbolResolver.getDeclaredFunctions(id)) sources.push(this.functions.get(flow.expression)!);
		}
		const result = sources.some(source => source.flow.expression.parameters.some(parameter => parameter.typeRef !== undefined
			&& this.resolve(source.file.file, parameter.typeRef).kind === K.U32) || this.results(source.flow.expression).some(type => type.kind === K.U32));
		this.unsignedCallables.set(expression, result); return result;
	}

	private rejectUnsignedCallable(path: string, expression: LuaExpression): void {
		if (this.unsignedCallable(path, expression))
			this.fail(path, expression.span, 'A function with a u32 parameter or result cannot cross a dynamic Value boundary; call it directly with its concrete signature.');
	}

	/** Exact source integer, before the existing dynamic literal codec rounds to f32. */
	private integerLiteral(expression: LuaExpression): bigint | undefined {
		if (expression.kind === S.UnaryExpression && expression.operator === U.Negate) {
			const operand = this.integerLiteral(expression.operand);
			return operand === undefined ? undefined : -operand;
		}
		if (expression.kind !== S.NumericLiteralExpression) return;
		if (expression.spelling !== undefined) {
			if (!/^(?:[0-9]+|0[xX][0-9a-fA-F]+|0[bB][01]+)$/.test(expression.spelling)) return;
			return BigInt(expression.spelling);
		}
		return expression.value.kind === 'integer' ? BigInt(expression.value.word | 0) : undefined;
	}

	public literalConstant(expression: LuaExpression): NumberConstant | undefined { return this.literalValues.get(expression); }

	/** Context changes literals only; an already typed operand never changes signedness implicitly. */
	public contextualize(path: string, expression: LuaExpression, expected: ProgramTypeReference): void {
		if (expression.kind === S.BinaryExpression && (expression.operator === B.And || expression.operator === B.Or)) {
			this.selectorContexts.set(expression, expected);
			this.expressionTypes.delete(expression);
			return;
		}
		if (expression.kind === S.FunctionExpression && recordBaseKind(expected) === K.Fn) {
			this.functionContexts.set(expression, expected);
			this.signature(expression);
			this.expressionTypes.delete(expression);
			return;
		}
		if (expected.kind !== K.I32 && expected.kind !== K.U32 && expected.kind !== K.F32 && expected.kind !== K.Word && expected.kind !== K.Addr) return;
		const literal = this.integerLiteral(expression);
		if (literal !== undefined) {
			if (expected.kind === K.F32) return;
			const minimum = expected.kind === K.I32 ? -2147483648n : 0n;
			const maximum = expected.kind === K.I32 ? 2147483647n : 4294967295n;
			if (literal < minimum || literal > maximum) this.fail(path, expression.span, `Integer literal is outside ${recordTypeName(expected)} range.`);
			this.literalTypes.set(expression, expected);
			this.literalValues.set(expression, integerConstant(Number(literal)));
			this.expressionTypes.delete(expression);
			return;
		}
		if (expression.kind === S.UnaryExpression && (expression.operator === U.Negate || expression.operator === U.BitwiseNot)) {
			this.contextualize(path, expression.operand, expected); this.expressionTypes.delete(expression);
		} else if (expression.kind === S.BinaryExpression && expression.operator !== B.Concat
			&& !(expression.operator >= B.Equal && expression.operator <= B.GreaterEqual)
			&& expression.operator !== B.And && expression.operator !== B.Or) {
			this.contextualize(path, expression.left, expected);
			this.contextualize(path, expression.right, expression.operator === B.ShiftLeft || expression.operator === B.ShiftRight ? i32 : expected);
			this.expressionTypes.delete(expression);
		}
	}

	private infer(path: string, expression: LuaExpression): ProgramTypeReference {
		const literal = this.literalTypes.get(expression);
		if (literal !== undefined) return literal;
		const imported = this.importedFunction(path, expression);
		if (imported !== undefined) return { kind: K.Fn, name: imported.name };
		const origin = this.namespaceOrigin(path, expression);
		if (origin !== undefined && !this.namespaceTables.has(origin.expression)) return this.expression(origin.path, origin.expression);
		switch (expression.kind) {
			case S.NilLiteralExpression: return RECORD_NIL;
			case S.BooleanLiteralExpression: return bool;
			case S.NumericLiteralExpression: {
				const integer = this.integerLiteral(expression);
				if (integer !== undefined) {
					this.contextualize(path, expression, i32);
					return i32;
				}
				return f32;
			}
			case S.StringLiteralExpression: return primitive.get('string')!;
			case S.TableConstructorExpression: return primitive.get('table')!;
			case S.FunctionExpression: return { kind: K.Fn, name: this.signature(expression).name };
			case S.IdentifierExpression: {
				const file = this.snapshot.getFileData(path)!, reference = file.referencesBySyntax.get(expression);
				if (reference?.referenceKind === 'self' && reference.binding?.root.kind === 'owned')
					return this.receiverType(reference.binding.root.syntax as LuaFunctionExpression);
				const id = reference === undefined ? file.declarationIdsBySyntax.get(expression) : this.snapshot.symbolResolver.resolveReference(reference);
				if (id === undefined) this.fail(path, expression.span, `Unresolved type for '${expression.name}'; declare the boundary explicitly.`);
				return this.declared(this.snapshot.symbolResolver.getDeclaration(id));
			}
			case S.MemberExpression: {
				if (expression.base.kind === S.IdentifierExpression && expression.base.name === 'cop0'
					&& this.snapshot.getFileData(path)!.referencesBySyntax.get(expression.base)?.binding === undefined) return primitive.get('word')!;
				const raw = this.rawStorage(path, expression);
				if (raw !== undefined) return this.rawReadType(raw);
				const base = this.expression(path, expression.base), kind = recordBaseKind(base);
				if (kind === K.Array) {
					if (base.kind & RECORD_NULLABLE) this.fail(path, expression.span, 'Unbox a nullable reference before array access.');
					if (expression.member.name !== 'length') this.fail(path, expression.member.span, 'An array has only the readonly length property.');
					return i32;
				}
				if (kind === K.Table || kind === K.Value) return RECORD_VALUE;
				if (kind !== K.Record && kind !== K.Struct) this.fail(path, expression.span, 'This type has no named fields.');
				if (base.kind & RECORD_NULLABLE) this.fail(path, expression.span, 'Unbox a nullable reference to its nonnullable type before field access.');
				const field = this.layout(base).fields.find(field => field.name === expression.member.name);
				if (field === undefined) this.fail(path, expression.member.span, `Unknown field '${expression.member.name}' on '${base.name}'.`);
				return field.type;
			}
			case S.IndexExpression: {
				if (expression.base.kind === S.IdentifierExpression) {
					const access = getMemoryAccessKindForName(expression.base.name);
					if (access !== null) return access === 'binary32' || access === 'binary64' ? f32 : u32;
				}
				const raw = this.rawStorage(path, expression);
				if (raw !== undefined) return this.rawReadType(raw);
				const base = this.expression(path, expression.base);
				if (recordBaseKind(base) === K.Array) {
					if (base.kind & RECORD_NULLABLE) this.fail(path, expression.span, 'Unbox a nullable reference before array access.');
					this.require(path, expression.index, i32);
					return this.layout(base).elementType!;
				}
				if (recordBaseKind(base) === K.Table || base.kind === K.Value) {
					this.require(path, expression.index, RECORD_VALUE); return RECORD_VALUE;
				}
				this.fail(path, expression.span, 'This type cannot be indexed.');
			}
			case S.CallExpression: return this.callResults(path, expression)[0] ?? (this.openResults(path, expression) ? RECORD_VALUE : RECORD_NIL);
			case S.UnaryExpression: {
				if (expression.operator === U.Negate && this.integerLiteral(expression) !== undefined) {
					this.contextualize(path, expression, i32); return i32;
				}
				if (expression.operator === U.StringId) return primitive.get('addr')!;
				if (expression.operator === U.Dereference) {
					return this.rawReadType(this.rawStorage(path, expression.operand));
				}
				if (expression.operator === U.Not) return bool;
				if (expression.operator === U.Length) return i32;
				const operand = this.expression(path, expression.operand);
				if (operand.kind !== K.I32 && operand.kind !== K.U32 && operand.kind !== K.F32 && operand.kind !== K.Value
					&& !(expression.operator === U.BitwiseNot && operand.kind === K.Word)) this.fail(path, expression.span, 'Unary arithmetic requires a concrete numeric type or an explicit Value.');
				return operand;
			}
			case S.BinaryExpression: {
				if (expression.operator === B.And || expression.operator === B.Or) {
					const left = this.expression(path, expression.left), kind = recordBaseKind(left), and = expression.operator === B.And;
					const context = this.selectorContexts.get(expression);
					const falseOnly = kind === K.Nil || expression.left.kind === S.BooleanLiteralExpression && !expression.left.value,
						trueOnly = expression.left.kind === S.BooleanLiteralExpression && expression.left.value || kind !== K.Bool && kind !== K.Nil && kind !== K.Value && !(left.kind & RECORD_NULLABLE);
					if (context !== undefined) {
						if (!(and ? trueOnly : falseOnly)) this.convert(path, expression.left, context, !and && left.kind & RECORD_NULLABLE ? { kind, name: left.name } : left);
						if (!(and ? falseOnly : trueOnly)) this.require(path, expression.right, context);
						return context;
					}
					const right = this.expression(path, expression.right);
					if (falseOnly) return and ? left : right;
					if (trueOnly) return and ? right : left;
					if (left.kind & RECORD_NULLABLE && !and && this.accepts({ kind, name: left.name }, right)) return { kind, name: left.name };
					const result = this.join(path, expression.span, left, right);
					this.convert(path, expression.left, result, left); this.require(path, expression.right, result);
					return result;
				}
				let left = this.expression(path, expression.left), right = this.expression(path, expression.right);
				if (left.kind === K.U32 || right.kind === K.U32) {
					const shift = expression.operator === B.ShiftLeft || expression.operator === B.ShiftRight;
					if (left.kind !== K.U32 && !shift) this.contextualize(path, expression.left, u32);
					if (right.kind !== K.U32 && !shift) this.contextualize(path, expression.right, u32);
					left = this.expression(path, expression.left); right = this.expression(path, expression.right);
					if (left.kind !== K.U32 || right.kind !== (shift ? K.I32 : K.U32))
						this.fail(path, expression.span, shift ? 'A u32 shift requires an i32 shift count.' : 'u32 operands require the same unsigned type; use an explicit numeric conversion.');
					if (expression.operator === B.Concat) this.fail(path, expression.span, 'u32 has no implicit string conversion.');
				}
				if (left.kind === K.Value || right.kind === K.Value) {
					this.require(path, expression.left, RECORD_VALUE); this.require(path, expression.right, RECORD_VALUE);
					return expression.operator >= B.Equal && expression.operator <= B.GreaterEqual ? bool : RECORD_VALUE;
				}
				if (expression.operator >= B.Equal && expression.operator <= B.NotEqual) {
					if (!this.accepts(left, right) && !this.accepts(right, left)) this.fail(path, expression.span, 'Equality operands must have compatible types.');
					return bool;
				}
				if (left.kind === K.Addr && right.kind === K.Addr && expression.operator === B.Subtract) return i32;
				if (left.kind === K.Addr && (expression.operator === B.Add || expression.operator === B.Subtract) && right.kind === K.I32) return left;
				if (left.kind !== right.kind || left.name !== right.name) this.fail(path, expression.span, 'Arithmetic operands require the same concrete type.');
				if (left.kind !== K.I32 && left.kind !== K.U32 && left.kind !== K.F32
					&& !(left.kind === K.Word && expression.operator >= B.BitwiseOr && expression.operator <= B.ShiftRight)
					&& !(left.kind === K.String && (expression.operator === B.Concat || expression.operator >= B.LessThan && expression.operator <= B.GreaterEqual)))
					this.fail(path, expression.span, 'This operation is not defined for the concrete operand type.');
				return this.binaryResult(expression.operator, left, right);
			}
			case S.SizeOfExpression: case S.OffsetOfExpression: return u32;
			case S.VarargExpression: return RECORD_VALUE;
			default: throw new Error('Unregistered source expression.');
		}
	}
	private binaryResult(operator: B, left: ProgramTypeReference, right: ProgramTypeReference): ProgramTypeReference {
		if (operator >= B.Equal && operator <= B.GreaterEqual) return bool;
		if (operator >= B.BitwiseOr && operator <= B.ShiftRight) return left.kind === K.U32 || left.kind === K.Word ? left : i32;
		if (operator === B.Concat) return primitive.get('string')!;
		if (operator === B.And || operator === B.Or) return left;
		if (operator === B.Divide || operator === B.Exponent)
			return left.kind === right.kind && (left.kind === K.I32 || left.kind === K.U32 || left.kind === K.F32) ? f32 : RECORD_VALUE;
		if (left.kind === K.I32 && right.kind === K.I32) return i32;
		if (left.kind === K.U32 && right.kind === K.U32) return u32;
		if (left.kind === K.F32 && right.kind === K.F32) return f32;
		return RECORD_VALUE;
	}
	private rawReadType(type: LuaTypeReference | undefined): ProgramTypeReference {
		if (type === undefined) throw new Error('Raw storage has no declared representation.');
		if (type.name === 'value') return RECORD_VALUE;
		if (type.name === 'const_string_index') return primitive.get('string')!;
		if (type.name === 'f32' || type.name === 'f64') return f32;
		if (type.name === 'u8' || type.name === 'u16' || type.name === 'u32') return u32;
		if (type.name === 'word' || type.name === 'addr') return primitive.get(type.name)!;
		return i32;
	}

	private rawStorage(path: string, expression: LuaExpression): LuaTypeReference | undefined {
		if (expression.kind === S.IndexExpression) {
			const type = this.rawStorage(path, expression.base);
			return type === undefined ? undefined : { ...type, arrayLengths: type.arrayLengths.slice(1) };
		}
		if (expression.kind === S.MemberExpression) {
			const base = this.rawStorage(path, expression.base);
			if (base === undefined) return undefined;
			const declarations = this.snapshot.symbolResolver.staticDeclarations;
			const declaration = declarations.typeAt(this.snapshot.getFileData(path)!, base.name, expression.span);
			if (declaration?.typeKind !== 'struct') return undefined;
			return declarations.struct(declaration).fields.find(field => field.name === expression.member.name)?.typeRef;
		}
		if (expression.kind !== S.IdentifierExpression) return undefined;
		const file = this.snapshot.getFileData(path)!, reference = file.referencesBySyntax.get(expression);
		const id = reference === undefined ? undefined : this.snapshot.symbolResolver.resolveReference(reference);
		if (id === undefined) return undefined;
		const declaration = this.snapshot.symbolResolver.getDeclaration(id);
		if (declaration.pointerType !== undefined) return declaration.pointerType;
		if (declaration.kind === 'bss' || declaration.kind === 'data' || declaration.kind === 'rodata')
			return this.snapshot.symbolResolver.staticDeclarations.storage(declaration).typeRef;
	}

	public intrinsicName(path: string, expression: LuaCallExpression): string | undefined {
		if (expression.method !== null) return;
		const name = resolveStaticLuaExpressionPath(expression.callee);
		if (name === null) return;
		let base = expression.callee;
		while (base.kind === S.MemberExpression || base.kind === S.IndexExpression) base = base.base;
		if (base.kind !== S.IdentifierExpression) return;
		const reference = this.snapshot.getFileData(path)!.referencesBySyntax.get(base);
		if (reference?.binding !== undefined || reference?.target !== undefined) return;
		return name;
	}

	public callSignature(path: string, expression: LuaCallExpression): ProgramSignature | undefined {
		let type: ProgramTypeReference;
		if (expression.method === null) type = this.expression(path, expression.callee);
		else {
			const receiver = this.expression(path, expression.callee), kind = recordBaseKind(receiver);
			if (kind === K.Value || kind === K.Table) return;
			if (kind !== K.Record && kind !== K.Struct) this.fail(path, expression.span, 'Method dispatch needs a concrete receiver field signature.');
			const field = this.layout(receiver).fields.find(field => field.name === expression.method!.name);
			if (field === undefined) this.fail(path, expression.span, `Unknown callable field '${expression.method.name}'.`);
			type = field.type;
		}
		if (type.kind === K.Value) return;
		if (recordBaseKind(type) !== K.Fn || (type.kind & RECORD_NULLABLE) !== 0)
			this.fail(path, expression.callee.span, 'A call needs a known nonnullable callable signature.');
		return this.namedSignature(type.name);
	}

	private intrinsicResults(path: string, expression: LuaCallExpression): readonly ProgramTypeReference[] | undefined {
		const name = this.intrinsicName(path, expression);
		if (name === undefined) return;
		const word = primitive.get('word')!, addr = primitive.get('addr')!;
		if (name === 'word') return [word];
		if (name === 'addr') return [addr];
		if (name === 'require') {
			const module = expression.arguments[0];
			if (module?.kind !== S.StringLiteralExpression) this.fail(path, expression.span, 'A module import needs a literal module path.');
			const target = this.snapshot.resolveModule(path, module.value), file = target === undefined ? undefined : this.snapshot.getFileData(target);
			if (file === undefined) this.fail(path, expression.span, `No source result contract for module '${module.value}'.`);
			const value = file.moduleValues[0]?.statement.expressions[0];
			if (value === undefined) return [RECORD_NIL];
			return [this.expression(file.file, value)];
		}
		if (!name.startsWith('blua32.')) return;
		const operation = name.slice(7);
		if (['reserve_window', 'jump_link', 'jump_register', 'rfe', 'svc', 'fault', 'trace', 'trace_sink'].includes(operation)) return [];
		if (['word_eq','word_lt','word_le','flt_bits','fle_bits','feq_bits'].includes(operation)) return [bool];
		if (['iadd','isub','imul','mulhu','idiv','imod','fneg_bits','fadd_bits','fsub_bits','fmul_bits','fdiv_bits','itof_bits','tag','payload','float_bits'].includes(operation)) return [word];
		if (operation === 'register_basis') return [addr];
		if (operation === 'argument_count') return [i32];
		if (operation === 'float_from_bits') return [f32];
		if (operation === 'string_from_id') return [primitive.get('string')!];
		if (operation === 'value_from_words' || operation === 'svc_value') return [RECORD_VALUE];
		if (operation === 'svc_values' || operation === 'svc_resumable') return expression.arguments.map(() => RECORD_VALUE);
		if (operation === 'argument_suffix') return [];
		if (operation === 'closure' || operation === 'code_function') this.fail(path, expression.span, 'A callable must originate from its declared function, not an address cast.');
		this.fail(path, expression.span, `Unknown source intrinsic '${name}'.`);
	}

	public openResults(path: string, expression: LuaExpression): boolean {
		if (expression.kind === S.VarargExpression) return true;
		if (expression.kind !== S.CallExpression || !expression.expandsResults) return false;
		const intrinsic = this.intrinsicName(path, expression);
		if (intrinsic === 'blua32.argument_suffix') return true;
		if (this.intrinsicResults(path, expression) !== undefined || this.scalarIntrinsic(path, expression) !== undefined
			|| this.arrayConstructorType(path, expression) !== undefined || this.bufferConstructorType(path, expression) !== undefined
			|| this.constructorType(path, expression) !== undefined || this.isBufferResize(path, expression)) return false;
		return this.callSignature(path, expression)?.openResults ?? true;
	}

	public callResults(path: string, expression: LuaCallExpression): readonly ProgramTypeReference[] {
		const constructor = this.arrayConstructorType(path, expression) ?? this.bufferConstructorType(path, expression) ?? this.constructorType(path, expression);
		if (constructor !== undefined) return [constructor];
		if (this.isBufferResize(path, expression)) return [];
		const scalar = this.scalarIntrinsic(path, expression);
		if (scalar !== undefined) return [scalar === 'u32' || scalar === 'u32.bits' || scalar === 'f32.bits' ? u32
			: scalar === 'i32' || scalar === 'i32.bits' ? i32 : f32];
		return this.intrinsicResults(path, expression) ?? this.callSignature(path, expression)?.results ?? [];
	}

	public results(expression: LuaFunctionExpression): readonly ProgramTypeReference[] {
		return this.signature(expression).results;
	}

	public accepts(expected: ProgramTypeReference, actual: ProgramTypeReference): boolean {
		if (recordBaseKind(expected) === K.Fn && recordBaseKind(actual) === K.Fn
			&& (!(actual.kind & RECORD_NULLABLE) || !!(expected.kind & RECORD_NULLABLE))) {
			const a = this.namedSignature(actual.name), e = this.namedSignature(expected.name);
			return a.variadic === e.variadic && a.openResults === e.openResults && (a.effects & ~e.effects) === 0
				&& a.parameters.length === e.parameters.length && a.results.length === e.results.length
				&& a.parameters.every((type, index) => this.sameInvariantType(type, e.parameters[index]))
				&& a.results.every((type, index) => this.sameInvariantType(type, e.results[index]));
		}
		return sameRecordType(expected, actual) || !!(expected.kind & RECORD_NULLABLE) && (actual.kind === K.Nil
			|| recordBaseKind(expected) === actual.kind && expected.name === actual.name);
	}
	public require(path: string, expression: LuaExpression, expected: ProgramTypeReference): void {
		this.contextualize(path, expression, expected);
		this.convert(path, expression, expected, this.expression(path, expression));
	}
	private requireType(path: string, span: LuaSyntaxSpan, expected: ProgramTypeReference, actual: ProgramTypeReference): void {
		if (!this.accepts(expected, actual)) this.fail(path, span,
			`Expected ${recordTypeName(expected)}, received ${recordTypeName(actual)}.`);
	}
	private values(path: string, expressions: readonly LuaExpression[]): ProgramTypeReference[] {
		const result: ProgramTypeReference[] = [];
		for (let index = 0; index < expressions.length; ++index) {
			const expression = expressions[index];
			if (index === expressions.length - 1 && expression.kind === S.CallExpression && expression.expandsResults)
				result.push(...this.callResults(path, expression));
			else result.push(this.expression(path, expression));
		}
		return result;
	}
	private join(path: string, span: LuaSyntaxSpan, a: ProgramTypeReference, b: ProgramTypeReference): ProgramTypeReference {
		if (sameRecordType(a, b)) return a;
		if (a.kind === K.Value && this.dynamicRepresentable(b) || b.kind === K.Value && this.dynamicRepresentable(a)) return RECORD_VALUE;
		if (a.kind === K.Nil && referenceKinds.has(recordBaseKind(b))) return { kind: (b.kind | RECORD_NULLABLE) >>> 0, name: b.name };
		if (b.kind === K.Nil && referenceKinds.has(recordBaseKind(a))) return { kind: (a.kind | RECORD_NULLABLE) >>> 0, name: a.name };
		if (recordBaseKind(a) === recordBaseKind(b) && a.name === b.name) return { kind: (a.kind | b.kind) >>> 0, name: a.name };
		if (this.accepts(a, b)) return a;
		if (this.accepts(b, a)) return b;
		this.fail(path, span, `Cannot join ${recordTypeName(a)} and ${recordTypeName(b)}; use an explicit value boundary.`);
	}

	private acceptsNil(type: ProgramTypeReference): boolean { return type.kind === K.Value || type.kind === K.Nil || !!(type.kind & RECORD_NULLABLE); }

	private tuple(path: string, span: LuaSyntaxSpan, expressions: readonly LuaExpression[], expected: readonly ProgramTypeReference[], openExpected = false, nullableDefaults = false): void {
		const lanes: { expression: LuaExpression; index: number; type: ProgramTypeReference }[] = [];
		let open: LuaExpression | undefined;
		for (let index = 0; index < expressions.length; index++) {
			const expression = expressions[index], tail = index === expressions.length - 1;
			if (tail && expression.kind === S.CallExpression && expression.expandsResults) {
				this.callResults(path, expression).forEach((type, lane) => lanes.push({ expression, index: lane, type }));
				if (this.openResults(path, expression)) open = expression;
			} else if (tail && expression.kind === S.VarargExpression) open = expression;
			else {
				if (lanes.length < expected.length) this.contextualize(path, expression, expected[lanes.length]);
				lanes.push({ expression, index: 0, type: this.expression(path, expression) });
			}
		}
		const required = nullableDefaults ? expected.findLastIndex(type => !this.acceptsNil(type)) + 1 : expected.length;
		if (open === undefined && (lanes.length < required || !openExpected && lanes.length > expected.length))
			this.fail(path, span, `Expected ${expected.length} value(s), received ${lanes.length}; fixed tuple arity must match.`);
		if (open !== undefined) while (lanes.length < expected.length) lanes.push({ expression: open, index: lanes.filter(lane => lane.expression === open).length, type: RECORD_VALUE });
		for (let index = 0; index < lanes.length; index++) {
			if (index >= expected.length && !openExpected) break;
			const lane = lanes[index];
			this.convert(path, lane.expression, expected[index] ?? RECORD_VALUE, lane.type, lane.index);
		}
	}

	public validate(): void {
		if (this.validated) return;
		for (const [name, definition] of this.definitions) if (definition.node.kind === S.RecordDeclarationStatement || definition.node.exported)
			this.layout({ kind: definition.node.kind === S.RecordDeclarationStatement ? K.Record : K.Struct, name });
		// Establish authored signatures before checking any body or recursive call.
		for (const [expression] of this.functions) this.signature(expression);
		for (const file of this.snapshot.files) this.validateFile(file);
		// This census precedes lowering, so a writer knows it owns a Cell even if
		// the capturing child is encountered later in source order.
		for (const [expression] of this.functions) this.environment(expression);
		for (const file of this.snapshot.files) {
			for (const flow of file.functionValueFlows) this.validateEffects(file, flow.expression.body, this.signature(flow.expression).effects, file.chunk.unsafeModule);
			this.validateEffects(file, file.chunk, BLUA32_EFFECT_MASK, file.chunk.unsafeModule);
		}
		this.validated = true;
	}

	private validateFile(file: FileSemanticData): void {
		const path = file.file, inlinePayloads = new WeakSet<LuaExpression>(), initializers = new WeakSet<LuaExpression>();
		for (const [name, binding] of this.imports.get(path)!) this.named(path, name, binding.statement.span);
		for (const declaration of file.decls) {
			if (['type','property','module','label','keyword'].includes(declaration.kind)) continue;
			if (declaration.kind === 'bss' || declaration.kind === 'data' || declaration.kind === 'rodata') continue;
			const writes = file.declarationValuesByDeclaration.get(declaration.id) ?? [];
			if (writes.length === 1 && writes[0].syntax.kind === S.LocalAssignmentStatement) {
				const value = writes[0].syntax.values[writes[0].index];
				if (value !== undefined && this.isNamespace(path, value)) continue;
			}
			const type = this.declared(declaration);
			if (recordBaseKind(type) === K.Struct) this.fail(path, declaration.span, 'Inline struct locals require an activated flattened storage owner.');
		}
		for (const flow of file.functionValueFlows) {
			const signature = this.signature(flow.expression);
			if (signature.results.length !== 0 && flow.completion & (LuaCompletion.Fallthrough | LuaCompletion.Unresolved))
				this.fail(path, flow.expression.span, 'A function with results must return its declared tuple on every completing path.');
			for (const returned of flow.returns) this.tuple(path, returned.statement.span, returned.statement.expressions, signature.results, signature.openResults);
			const abi = flow.expression.abi;
			if (abi !== undefined) {
				if (!(signature.effects & E.Unsafe)) this.fail(path, abi.span, 'A raw ABI requires the unsafe effect.');
				if (abi.inputs.length !== signature.parameters.length || abi.outputs.length !== signature.results.length
					|| signature.variadic || signature.openResults) this.fail(path, abi.span, 'Raw ABI lanes must describe the exact fixed source tuple.');
				abi.inputs.forEach((lane, index) => this.requireType(path, abi.span, signature.parameters[index], this.resolve(path, lane.type)));
				abi.outputs.forEach((lane, index) => this.requireType(path, abi.span, signature.results[index], this.resolve(path, lane.type)));
				if (abi.entry === 'irq' && (abi.continuation !== 'rfe' || signature.results.length !== 0))
					this.fail(path, abi.span, 'An interrupt ABI requires rfe and no results.');
				for (const lane of abi.outputs) if (!abi.clobbers.includes(lane.lane)) this.fail(path, abi.span, 'Every written output lane must be declared in clobbers.');
			}
		}
		walkLuaAst(file.chunk, node => {
			if (node.kind === S.LocalAssignmentStatement) {
				if (node.values.length === 1 && this.isNamespace(path, node.values[0])) return false;
				const expected = node.names.map(name => this.declared(this.snapshot.symbolResolver.getDeclaration(file.declarationIdsBySyntax.get(name)!)));
				this.tuple(path, node.span, node.values, expected);
			} else if (node.kind === S.AssignmentStatement) {
				const expected = node.left.map(target => this.expression(path, target));
				for (const target of node.left) if (target.kind === S.MemberExpression) {
					const owner = this.expression(path, target.base);
					if (recordBaseKind(owner) === K.Array || this.bufferArrayType(owner) !== undefined) this.fail(path, target.span, 'This managed property is readonly.');
				}
				this.tuple(path, node.span, node.right, expected);
				for (let index = 0; index < node.left.length; index++) {
					const target = node.left[index];
					if (this.rawStore(path, target) && expected[index].kind !== K.Value && this.hasManagedEdges(expected[index])
						&& this.rawStorage(path, target)?.name !== 'const_string_index') this.fail(path, target.span, 'Raw memory cannot own managed references.');
					if (recordBaseKind(expected[index]) === K.Struct) { inlinePayloads.add(target); if (node.right[index] !== undefined) inlinePayloads.add(node.right[index]); }
				}
			} else if (node.kind === S.CallExpression) {
				if (this.isNamespace(path, node)) return false;
				if ((this.arrayConstructorType(path, node) ?? this.bufferConstructorType(path, node) ?? this.constructorType(path, node)) !== undefined
					&& node.argumentList === null && node.arguments[0] !== undefined) { initializers.add(node.arguments[0]); this.managedInitializers.add(node.arguments[0]); }
				this.validateCall(path, node, inlinePayloads);
			} else if (node.kind === S.TableConstructorExpression && !initializers.has(node) && !this.namespaceTables.has(node)) {
				for (const field of node.fields) {
					this.require(path, field.value, RECORD_VALUE);
					if (field.kind === LuaTableFieldKind.ExpressionKey) this.require(path, field.key, RECORD_VALUE);
				}
			} else if (node.kind === S.IfStatement || node.kind === S.WhileStatement || node.kind === S.RepeatStatement) {
				const conditions = node.kind === S.IfStatement ? node.clauses.map(clause => clause.condition) : [node.condition];
				for (const condition of conditions) if (condition !== null) this.expression(path, condition);
			} else if (node.kind === S.ForNumericStatement) {
				this.require(path, node.start, i32); this.require(path, node.limit, i32);
				if (node.step !== null && node.step !== undefined) this.require(path, node.step, i32);
			}
			if (node.kind === S.BinaryExpression || node.kind === S.UnaryExpression) this.expression(path, node);
			if (node.kind === S.MemberExpression || node.kind === S.IndexExpression) {
				if (this.isNamespace(path, node) || node.kind === S.MemberExpression && node.base.kind === S.IdentifierExpression
					&& ['blua32','cop0','i32','u32','f32','word','addr','buffer'].includes(node.base.name)) return;
				const type = this.expression(path, node);
				if (recordBaseKind(type) === K.Struct && !inlinePayloads.has(node)) {
					// A chained selection is a view into its existing managed owner.
					if (node.kind === S.MemberExpression) inlinePayloads.add(node.base);
				}
			}
		});
	}

	private hasManagedEdges(type: ProgramTypeReference): boolean {
		const kind = recordBaseKind(type);
		return referenceKinds.has(kind) || kind === K.Value || kind === K.Struct && this.layout(type).edges.length !== 0;
	}

	private validateEffects(file: FileSemanticData, root: LuaAstNode, allowed: number, unsafe: boolean): void {
		const path = file.file;
		const owner = file.functionValueFlows.find(flow => flow.expression.body === root);
		const captured = new Set(owner === undefined ? [] : this.environment(owner.expression).captures.map(capture => capture.declaration));
		if (owner !== undefined && (owner.declarationIds.some(id => this.snapshot.symbolResolver.getDeclaration(id).kind === 'parameter' && this.capturedMutable(id))
			|| this.receiverCapturedMutable(owner.expression)) && (expandEffects(E.Alloc) & ~allowed))
			this.fail(path, root.span, `Mutable captured parameters require undeclared effects: ${effectNames(expandEffects(E.Alloc) & ~allowed).join(', ')}.`);
		walkLuaAst(root, node => {
			if (node.kind === S.DoStatement && node.unsafe) { this.validateEffects(file, node.block, allowed, true); return false; }
			let effect = 0, raw = false;
			if (node.kind === S.FunctionExpression) {
				if (this.environment(node).captures.length !== 0) effect |= E.Alloc;
			} else if (node.kind === S.LocalAssignmentStatement) {
				for (const name of node.names) if (this.capturedMutable(file.declarationIdsBySyntax.get(name)!)) effect |= E.Alloc;
			} else if (node.kind === S.CallExpression) {
				if (this.isNamespace(path, node)) return false;
				const constructor = this.arrayConstructorType(path, node) ?? this.bufferConstructorType(path, node) ?? this.constructorType(path, node);
				const scalar = this.scalarIntrinsic(path, node), intrinsic = this.intrinsicName(path, node);
				if (constructor !== undefined) effect |= recordBaseKind(constructor) === K.Struct ? 0 : E.Alloc;
				else if (this.isBufferResize(path, node)) effect |= E.Alloc;
				else if (scalar !== undefined) effect |= scalar.endsWith('.bits') || scalar === 'f32.from_bits' || scalar === 'f32' ? 0 : E.Trap;
				else if (intrinsic === 'word' || intrinsic === 'addr') effect |= E.Trap;
				else if (intrinsic === 'require') effect |= E.ReadHeap;
				else if (intrinsic?.startsWith('blua32.')) {
					raw = true; effect |= E.Unsafe;
					if (/^blua32\.(?:svc|fault|rfe|jump|reserve)/.test(intrinsic)) effect |= E.Suspend | E.Trap;
					if (intrinsic === 'blua32.trace' || intrinsic === 'blua32.trace_sink') effect |= BLUA32_EFFECT_MASK;
				} else effect |= this.callSignature(path, node)?.effects ?? BLUA32_EFFECT_MASK;
			} else if (node.kind === S.TableConstructorExpression && !this.namespaceTables.has(node) && !this.managedInitializers.has(node)) effect |= E.Alloc;
			else if (node.kind === S.MemberExpression || node.kind === S.IndexExpression || node.kind === S.UnaryExpression && node.operator === U.Dereference) {
				if (node.kind === S.MemberExpression && node.base.kind === S.IdentifierExpression && node.base.name === 'cop0') { raw = true; effect |= E.Unsafe | E.Mmio; }
				else if (this.rawStore(path, node)) { raw = true; effect |= E.ReadHeap | E.Unsafe; if (this.rawStorage(path, node) === undefined) effect |= E.Mmio; }
				else if (node.kind !== S.UnaryExpression && !this.isNamespace(path, node)) {
					if (node.kind === S.MemberExpression && node.base.kind === S.IdentifierExpression && ['blua32','i32','u32','f32','word','addr','buffer'].includes(node.base.name)) return;
					const kind = recordBaseKind(this.expression(path, node.base));
					effect |= kind === K.Value || kind === K.Table ? BLUA32_EFFECT_MASK : E.ReadHeap;
				}
			} else if (node.kind === S.AssignmentStatement) {
				for (const target of node.left) if (target.kind !== S.IdentifierExpression || file.referencesBySyntax.get(target)?.target === undefined) effect |= E.WriteHeap;
			} else if (node.kind === S.BinaryExpression) {
				if ((node.operator === B.Divide || node.operator === B.FloorDivide || node.operator === B.Modulus)
					&& !(node.right.kind === S.NumericLiteralExpression && numberConstantValue(node.right.value) !== 0)) effect |= E.Trap;
				if (node.operator === B.Concat) effect |= E.Alloc;
				if (this.expression(path, node.left).kind === K.Value || this.expression(path, node.right).kind === K.Value)
					if (node.operator !== B.And && node.operator !== B.Or) effect |= BLUA32_EFFECT_MASK;
			} else if (node.kind === S.IdentifierExpression) {
				const reference = file.referencesBySyntax.get(node), id = reference === undefined ? undefined : this.snapshot.symbolResolver.resolveReference(reference);
				if (reference?.referenceKind === 'self' && captured.has(IMPLICIT_SELF_SYMBOL_HANDLE)) effect |= reference.isWrite ? E.WriteHeap : E.ReadHeap;
				if (id !== undefined) {
					const declaration = this.snapshot.symbolResolver.getDeclaration(id);
					if (declaration.isGlobal || this.capturedMutable(id) || captured.has(id)) effect |= reference?.isWrite ? E.WriteHeap : E.ReadHeap;
				}
			}
			if ('span' in node && this.boundaryConversions.has(node as LuaExpression)) {
				for (const conversion of this.boundaryConversions.get(node as LuaExpression)!) if (conversion?.kind === 'unbox') {
					effect |= E.Trap;
					const kind = recordBaseKind(conversion.target);
					if (kind === K.Record || kind === K.Array || kind === K.Fn) effect |= E.ReadHeap;
					if (kind === K.Fn) {
						const signature = this.namedSignature(conversion.target.name);
						if ([...signature.parameters, ...signature.results].some(type => recordBaseKind(type) === K.Fn)) effect |= E.Alloc;
					}
				}
			}
			effect = expandEffects(effect);
			if (raw && !unsafe) this.fail(path, node.span, 'Raw operations require an unsafe module or block.');
			if (effect & ~allowed) this.fail(path, node.span, `Operation requires undeclared effects: ${effectNames(effect & ~allowed).join(', ')}.`);
			if (node.kind === S.FunctionExpression) return false;
		});
	}

	private rawStore(path: string, target: LuaExpression): boolean {
		if (target.kind === S.UnaryExpression) return target.operator === U.Dereference;
		if (target.kind === S.MemberExpression) return this.rawStorage(path, target) !== undefined;
		return target.kind === S.IndexExpression && (this.rawStorage(path, target.base) !== undefined
			|| target.base.kind === S.IdentifierExpression && getMemoryAccessKindForName(target.base.name) !== null);
	}

	private validateCall(path: string, expression: LuaCallExpression, inlinePayloads: WeakSet<LuaExpression>): void {
		const scalar = this.scalarIntrinsic(path, expression);
		if (scalar !== undefined) {
			if (expression.arguments.length !== 1 || expression.typeArgument !== undefined)
				this.fail(path, expression.span, `${scalar} expects one scalar argument.`);
			const argument = expression.arguments[0];
			if (scalar === 'u32') {
				const literal = this.integerLiteral(argument);
				if (literal !== undefined && literal >= 0n) this.contextualize(path, argument, u32);
			}
			const source = this.expression(path, argument);
			if (scalar === 'f32.from_bits') this.require(path, argument, u32);
			else if (scalar === 'f32.bits') this.require(path, argument, f32);
			else if (scalar.endsWith('.bits')) {
				if (source.kind !== K.I32 && source.kind !== K.U32 && source.kind !== K.Word) this.fail(path, argument.span, `${scalar} requires an i32, u32 or word operand.`);
			} else if (source.kind !== K.I32 && source.kind !== K.U32 && source.kind !== K.F32)
				this.fail(path, argument.span, 'Numeric conversion requires a concrete i32, u32 or f32; unbox a dynamic value first.');
			return;
		}
		const buffer = this.bufferConstructorType(path, expression);
		const array = buffer === undefined ? this.arrayConstructorType(path, expression) : this.bufferArrayType(buffer);
		if (array !== undefined) {
			const element = this.layout(array).elementType!;
			const requireElement = (value: LuaExpression): void => {
				this.require(path, value, element);
				if (recordBaseKind(element) === K.Struct) inlinePayloads.add(value);
			};
			if (expression.argumentList === null) {
				const literal = expression.arguments[0];
				if (literal?.kind !== S.TableConstructorExpression) this.fail(path, expression.span, 'An array literal requires positional elements.');
				for (const field of literal.fields) {
					if (field.kind !== LuaTableFieldKind.Array) this.fail(path, field.span, 'An array literal requires positional elements.');
					requireElement(field.value);
				}
			} else {
				if (expression.arguments.length < 1 || expression.arguments.length > 2) this.fail(path, expression.span, 'Array construction requires a length and optional fill value.');
				this.require(path, expression.arguments[0], buffer === undefined ? i32 : { kind: K.U32, name: '' });
				if (expression.arguments.length === 2) requireElement(expression.arguments[1]);
				else if (!this.defaultable(element)) this.fail(path, expression.span, 'Array element type requires an explicit initializer.');
			}
			return;
		}
		if (this.isBufferResize(path, expression)) {
			if (expression.typeArgument !== undefined || expression.arguments.length < 2 || expression.arguments.length > 3)
				this.fail(path, expression.span, 'buffer.resize requires a buffer, a u32 length and an optional fill value.');
			const owner = this.expression(path, expression.arguments[0]), data = this.bufferArrayType(owner);
			if (data === undefined || owner.kind & RECORD_NULLABLE) this.fail(path, expression.span, 'buffer.resize requires a nonnullable buffer.');
			this.require(path, expression.arguments[1], { kind: K.U32, name: '' });
			if (expression.arguments.length === 3) {
				const element = this.layout(data).elementType!, fill = expression.arguments[2];
				this.require(path, fill, element);
				if (recordBaseKind(element) === K.Struct) inlinePayloads.add(fill);
			}
			return;
		}
		const constructor = this.constructorType(path, expression);
		if (constructor !== undefined) {
			const fields = this.layout(constructor).fields, supplied = new Set<string>();
			const initializer = expression.arguments[0];
			if (initializer.kind !== S.TableConstructorExpression) throw new Error('Invalid record constructor syntax.');
			for (const field of initializer.fields) {
				if (field.kind !== LuaTableFieldKind.IdentifierKey) this.fail(path, field.span, 'Record initializers use declared field names.');
				const expected = fields.find(candidate => candidate.name === field.name);
				if (expected === undefined || supplied.has(field.name)) this.fail(path, field.span, `Unknown or duplicate record field '${field.name}'.`);
				supplied.add(field.name); this.require(path, field.value, expected.type);
				if (recordBaseKind(expected.type) === K.Struct) inlinePayloads.add(field.value);
			}
			if (supplied.size !== fields.length) this.fail(path, initializer.span, 'Record constructors must initialize every declared field.');
			return;
		}
		const intrinsic = this.intrinsicName(path, expression);
		if (intrinsic === 'word' || intrinsic === 'addr') {
			if (expression.arguments.length !== 1) this.fail(path, expression.span, `${intrinsic} requires one exact word operand.`);
			const argument = expression.arguments[0], expected = primitive.get(intrinsic)!;
			this.contextualize(path, argument, expected);
			const type = this.expression(path, argument);
			if (![K.I32,K.U32,K.Word,K.Addr].includes(type.kind)) this.fail(path, argument.span, 'Word/address conversion requires an integer or raw word/address.');
			return;
		}
		if (intrinsic === 'require') { this.intrinsicResults(path, expression); return; }
		if (intrinsic?.startsWith('blua32.')) {
			this.intrinsicResults(path, expression);
			for (const argument of expression.arguments) this.expression(path, argument);
			return;
		}
		const signature = this.callSignature(path, expression);
		const arguments_ = expression.method === null ? expression.arguments : [expression.callee, ...expression.arguments];
		if (signature === undefined) {
			for (const argument of arguments_) this.require(path, argument, RECORD_VALUE);
			return;
		}
		this.tuple(path, expression.span, arguments_, signature.parameters, signature.variadic, true);
	}

	public ownTypes(): readonly ProgramRecordType[] {
		for (const name of this.arrayElements.keys()) this.layout({ kind: K.Array, name });
		return [...this.layouts.values()].sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
	}
	public importedTypes(): readonly ProgramRecordType[] {
		const queue = [...this.usedExternal];
		for (let index = 0; index < queue.length; ++index) {
			const type = this.external.get(queue[index])!;
			const references = type.fields.map(field => field.type);
			if (type.elementType !== undefined) references.push(type.elementType);
			for (const reference of references) if (reference.name && this.external.has(reference.name) && !this.usedExternal.has(reference.name)) {
				this.usedExternal.add(reference.name); queue.push(reference.name);
			}
		}
		return [...this.usedExternal].sort().map(name => this.external.get(name)!);
	}
	private fail(path: string, span: LuaSyntaxSpan, message: string): never { throw new StaticSourceError(message, path, span); }
}
