import { LuaCompletion } from '../analysis/completion';
import { LuaAssignmentOperator as A, LuaBinaryOperator as B, LuaUnaryOperator as U, LuaSyntaxKind as S, LuaTableFieldKind,
	type LuaExpression, type LuaFunctionExpression, type LuaCallExpression, type LuaTypeReference,
	type LuaRecordDeclarationStatement, type LuaStructDeclarationStatement, type LuaTypeImportStatement } from '../syntax/ast';
import { walkLuaAst } from '../syntax/ast/traversal';
import type { LuaSyntaxSpan } from '../syntax/source_locations';
import type { Decl, FileSemanticData, LuaSemanticWorkspaceSnapshot, SymbolID, LuaCallSite } from '../semantic/model';
import { readLuaExpressionSource, type DeclarationValueEntry, type FunctionValueFlowEntry } from '../semantic/value_graph';
import { getMemoryAccessKindForName } from '../memory_access_syntax';
import { toLuaModulePath } from '../module_path';
import { StaticSourceError } from './errors';
import { integerConstant, type NumberConstant } from '../number';
import { scalarIntrinsicName, type ScalarIntrinsic } from '../scalar_intrinsics';
import { RecordTypeKind as K, RECORD_NULLABLE, RECORD_HEADER_BYTES, RECORD_VALUE, RECORD_NIL,
	recordBaseKind, recordReferenceTag, recordTypeName, sameRecordType,
	type ProgramTypeReference, type ProgramRecordType } from '../compiler/record_types';

const primitive = new Map<string, ProgramTypeReference>([
	['i32', { kind: K.I32, name: '' }], ['u32', { kind: K.U32, name: '' }], ['f32', { kind: K.F32, name: '' }], ['bool', { kind: K.Bool, name: '' }],
	['string', { kind: K.String, name: '' }], ['table', { kind: K.Table, name: '' }], ['thread', { kind: K.Thread, name: '' }], ['value', RECORD_VALUE],
]);
const i32 = primitive.get('i32')!, u32 = primitive.get('u32')!, f32 = primitive.get('f32')!, bool = primitive.get('bool')!;
const referenceKinds = new Set([K.String, K.Table, K.Thread, K.Record, K.Array]);
const compoundOperators: Readonly<Partial<Record<A, B>>> = {
	[A.AddAssign]: B.Add, [A.SubtractAssign]: B.Subtract, [A.MultiplyAssign]: B.Multiply,
	[A.DivideAssign]: B.Divide, [A.ModulusAssign]: B.Modulus, [A.ExponentAssign]: B.Exponent,
};
type Definition = { file: FileSemanticData; node: LuaRecordDeclarationStatement | LuaStructDeclarationStatement };
type FunctionSource = { file: FileSemanticData; flow: FunctionValueFlowEntry };
const align = (size: number, alignment: number): number => Math.ceil(size / alignment) * alignment;

/** Nominal source/layout facts for the existing compiler. No runtime type tables or constructor closures. */
export class RecordTypes {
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
	private readonly functionResults = new WeakMap<LuaFunctionExpression, readonly ProgramTypeReference[]>();
	private readonly functionBusy = new Set<LuaFunctionExpression>();
	private readonly functions = new Map<LuaFunctionExpression, FunctionSource>();
	private readonly callSites = new Map<LuaCallExpression, LuaCallSite>();
	private readonly calls = new WeakMap<LuaCallExpression, readonly FunctionSource[]>();
	private readonly typedFiles = new Set<string>();
	private readonly unsignedCallables = new WeakMap<LuaExpression, boolean>();
	private unsignedEnabled = false;
	private enabled = false;

	public constructor(private readonly snapshot: LuaSemanticWorkspaceSnapshot, imports: readonly ProgramRecordType[] = []) {
		for (const type of imports) {
			this.external.set(type.name, type);
			if (type.elementType?.kind === K.U32 || type.fields.some(field => field.type.kind === K.U32)) this.unsignedEnabled = true;
		}
		for (const file of snapshot.files) {
			if (file.chunk.body.hasNominalTypes) this.typedFiles.add(file.file);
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
					if (node.kind === S.RecordDeclarationStatement || node.exported) this.typedFiles.add(file.file);
				} else if (node.kind === S.TypeImportStatement) {
					this.typedFiles.add(file.file);
					for (const binding of node.bindings) {
						if (bindings.has(binding.name.name)) this.fail(file.file, binding.name.span, `Duplicate type import '${binding.name.name}'.`);
						bindings.set(binding.name.name, { statement: node, importedName: binding.importedName });
					}
				}
			}
			for (const declaration of file.decls) if (declaration.typeRef !== undefined) {
				this.typedFiles.add(file.file);
				if (this.hasUnsignedReference(declaration.typeRef)) this.unsignedEnabled = true;
			}
			for (const flow of file.functionValueFlows) {
				this.functions.set(flow.expression, { file, flow });
				if (flow.expression.resultTypes !== undefined) {
					this.typedFiles.add(file.file);
					if (flow.expression.resultTypes.some(type => this.hasUnsignedReference(type))) this.unsignedEnabled = true;
				}
			}
			for (const site of file.callSites) {
				this.callSites.set(site.expression, site);
				if (site.expression.typeArgument !== undefined || site.expression.callee.kind === S.IdentifierExpression
					&& (site.expression.callee.name === 'box' || site.expression.callee.name === 'unbox')) this.typedFiles.add(file.file);
			}
			if (file.refs.some(reference => reference.referenceKind === 'intrinsic'
				&& (reference.name === 'i32' || reference.name === 'u32' || reference.name === 'f32'))) this.typedFiles.add(file.file);
			if (file.refs.some(reference => reference.referenceKind === 'intrinsic'
				&& (reference.name === 'u32' || reference.name === 'buffer' || reference.name === 'bits' || reference.name === 'from_bits'))) this.unsignedEnabled = true;
		}
		this.enabled = this.typedFiles.size !== 0;
	}

	public active(_path: string): boolean { return this.enabled; }
	public hasUnsigned(): boolean { return this.unsignedEnabled; }
	private hasUnsignedReference(reference: LuaTypeReference): boolean {
		return reference.name === 'u32' || reference.name === 'buffer' || reference.elementType !== undefined && this.hasUnsignedReference(reference.elementType);
	}

	public resolve(path: string, reference: LuaTypeReference): ProgramTypeReference {
		if (reference.arrayLengths.length !== 0) this.fail(path, reference.span, 'Packed storage fields are not active in managed types; use array<T>.');
		const type = reference.name === 'array' && reference.elementType !== undefined
			? this.arrayType(this.resolve(path, reference.elementType))
			: reference.name === 'buffer' && reference.elementType !== undefined
				? this.bufferType(this.resolve(path, reference.elementType))
			: primitive.get(reference.name) ?? this.named(path, reference.name, reference.span);
		if (type.kind === K.U32) this.unsignedEnabled = true;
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
		this.unsignedEnabled = true;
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
			if (external.elementType?.kind === K.U32 || external.fields.some(field => field.type.kind === K.U32)) this.unsignedEnabled = true;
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
				: referenceKinds.has(kind) ? [{ offset: 0, kind: recordReferenceTag(elementType) }] : [];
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

	public declared(declaration: Decl): ProgramTypeReference {
		const retained = this.declaredTypes.get(declaration.id);
		if (retained !== undefined) return retained;
		if (declaration.typeRef !== undefined) {
			const result = this.resolve(declaration.file, declaration.typeRef);
			this.declaredTypes.set(declaration.id, result); return result;
		}
		if (this.declarationBusy.has(declaration.id)) return RECORD_VALUE;
		this.declarationBusy.add(declaration.id);
		try {
			const file = this.snapshot.getFileData(declaration.file)!;
			let result: ProgramTypeReference | undefined;
			for (const write of file.declarationValuesByDeclaration.get(declaration.id) ?? []) {
				const type = this.written(file, write, result);
				result = result === undefined ? type : this.join(result, type);
				if (recordBaseKind(result) === K.Record || recordBaseKind(result) === K.Struct || recordBaseKind(result) === K.Array || result.kind === K.U32) break;
			}
			result ??= RECORD_VALUE; this.declaredTypes.set(declaration.id, result); return result;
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
			const value = this.values(file.file, expressions)[write.index] ?? RECORD_NIL;
			return node.kind === S.AssignmentStatement && node.operator !== A.Assign
				? this.binaryResult(compoundOperators[node.operator], previous ?? RECORD_VALUE, value) : value;
		}
		if (node.kind === S.ForNumericStatement) return this.expression(file.file, node.start);
		return RECORD_VALUE;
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
		if (!this.unsignedEnabled) return false;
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
		if (expected.kind !== K.I32 && expected.kind !== K.U32 && expected.kind !== K.F32) return;
		const literal = this.integerLiteral(expression);
		if (literal !== undefined) {
			if (expected.kind === K.F32) return;
			const minimum = expected.kind === K.U32 ? 0n : -2147483648n;
			const maximum = expected.kind === K.U32 ? 4294967295n : 2147483647n;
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
		switch (expression.kind) {
			case S.NilLiteralExpression: return RECORD_NIL;
			case S.BooleanLiteralExpression: return bool;
			case S.NumericLiteralExpression: return expression.value.kind === 'integer' ? i32 : f32;
			case S.StringLiteralExpression: return primitive.get('string')!;
			case S.TableConstructorExpression: return primitive.get('table')!;
			case S.IdentifierExpression: {
				const file = this.snapshot.getFileData(path)!, reference = file.referencesBySyntax.get(expression);
				const id = reference === undefined ? file.declarationIdsBySyntax.get(expression) : this.snapshot.symbolResolver.resolveReference(reference);
				return id === undefined ? RECORD_VALUE : this.declared(this.snapshot.symbolResolver.getDeclaration(id));
			}
			case S.MemberExpression: {
				const base = this.expression(path, expression.base), kind = recordBaseKind(base);
				if (kind === K.Array) {
					if (base.kind & RECORD_NULLABLE) this.fail(path, expression.span, 'Unbox a nullable reference before array access.');
					if (expression.member.name !== 'length') this.fail(path, expression.member.span, 'An array has only the readonly length property.');
					return i32;
				}
				if (kind !== K.Record && kind !== K.Struct) {
					return this.rawReadType(this.rawStorage(path, expression));
				}
				if (base.kind & RECORD_NULLABLE) this.fail(path, expression.span, 'Unbox a nullable reference to its nonnullable type before field access.');
				const field = this.layout(base).fields.find(field => field.name === expression.member.name);
				if (field === undefined) this.fail(path, expression.member.span, `Unknown field '${expression.member.name}' on '${base.name}'.`);
				return field.type;
			}
			case S.IndexExpression: {
				const base = this.expression(path, expression.base);
				if (recordBaseKind(base) === K.Array) {
					if (base.kind & RECORD_NULLABLE) this.fail(path, expression.span, 'Unbox a nullable reference before array access.');
					this.require(path, expression.index, i32);
					return this.layout(base).elementType!;
				}
				if (expression.base.kind === S.IdentifierExpression) {
					const access = getMemoryAccessKindForName(expression.base.name);
					if (access !== null) return access === 'binary32' || access === 'binary64' ? f32 : i32;
				}
				return this.rawReadType(this.rawStorage(path, expression.base));
			}
			case S.CallExpression: return this.callResults(path, expression)[0] ?? RECORD_NIL;
			case S.UnaryExpression:
				if (expression.operator === U.Dereference) {
					return this.rawReadType(this.rawStorage(path, expression.operand));
				}
				if (expression.operator === U.Not) return bool;
				if (expression.operator === U.Length) return i32;
				if (expression.operator === U.BitwiseNot) return this.expression(path, expression.operand).kind === K.U32 ? u32 : i32;
				return this.expression(path, expression.operand);
			case S.BinaryExpression: {
				let left = this.expression(path, expression.left), right = this.expression(path, expression.right);
				if (left.kind === K.U32 || right.kind === K.U32) {
					const shift = expression.operator === B.ShiftLeft || expression.operator === B.ShiftRight;
					if (left.kind !== K.U32 && !shift) this.contextualize(path, expression.left, u32);
					if (right.kind !== K.U32 && !shift) this.contextualize(path, expression.right, u32);
					left = this.expression(path, expression.left); right = this.expression(path, expression.right);
					if (left.kind !== K.U32 || right.kind !== (shift ? K.I32 : K.U32))
						this.fail(path, expression.span, shift ? 'A u32 shift requires an i32 shift count.' : 'u32 operands require the same unsigned type; use an explicit numeric conversion.');
					if (expression.operator === B.Concat || expression.operator === B.And || expression.operator === B.Or)
						this.fail(path, expression.span, 'u32 is not a dynamic Value; convert it before concatenation or truthiness.');
				}
				return this.binaryResult(expression.operator, left, right);
			}
			default: return RECORD_VALUE;
		}
	}
	private binaryResult(operator: B, left: ProgramTypeReference, right: ProgramTypeReference): ProgramTypeReference {
		if (operator >= B.Equal && operator <= B.GreaterEqual) return bool;
		if (operator >= B.BitwiseOr && operator <= B.ShiftRight) return left.kind === K.U32 ? u32 : i32;
		if (operator === B.Concat) return primitive.get('string')!;
		if (operator === B.And || operator === B.Or) return this.join(left, right);
		if (operator === B.Divide || operator === B.Exponent)
			return left.kind === right.kind && (left.kind === K.I32 || left.kind === K.U32 || left.kind === K.F32) ? f32 : RECORD_VALUE;
		if (left.kind === K.I32 && right.kind === K.I32) return i32;
		if (left.kind === K.U32 && right.kind === K.U32) return u32;
		if (left.kind === K.F32 && right.kind === K.F32) return f32;
		return RECORD_VALUE;
	}
	private rawReadType(type: LuaTypeReference | undefined): ProgramTypeReference {
		if (type === undefined || type.name === 'value') return RECORD_VALUE;
		if (type.name === 'string') return primitive.get('string')!;
		if (type.name === 'f32' || type.name === 'f64') return f32;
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

	private callees(expression: LuaCallExpression): readonly FunctionSource[] {
		const retained = this.calls.get(expression);
		if (retained !== undefined) return retained;
		let result: FunctionSource[] = [];
		if (expression.callee.kind === S.FunctionExpression) result = [this.functions.get(expression.callee)!];
		else {
			const site = this.callSites.get(expression);
			if (site !== undefined) for (const id of this.snapshot.symbolResolver.resolveCallableTargets(site))
				for (const flow of this.snapshot.symbolResolver.getDeclaredFunctions(id)) {
					const source = this.functions.get(flow.expression)!;
					if (!result.includes(source)) result.push(source);
				}
		}
		this.calls.set(expression, result); return result;
	}

	public callResults(path: string, expression: LuaCallExpression): readonly ProgramTypeReference[] {
		const constructor = this.arrayConstructorType(path, expression) ?? this.bufferConstructorType(path, expression) ?? this.constructorType(path, expression);
		if (constructor !== undefined) return [constructor];
		if (this.isBufferResize(path, expression)) return [];
		const scalar = this.scalarIntrinsic(path, expression);
		if (scalar !== undefined) return [scalar === 'u32' || scalar === 'u32.bits' || scalar === 'f32.bits' ? u32
			: scalar === 'i32' || scalar === 'i32.bits' ? i32 : f32];
		if (expression.callee.kind === S.IdentifierExpression && expression.method === null && this.snapshot.getFileData(path)!.referencesBySyntax.get(expression.callee)?.referenceKind === 'intrinsic') {
			if (expression.callee.name === 'box') return [RECORD_VALUE];
			if (expression.callee.name === 'i32') return [i32];
			if (expression.callee.name === 'f32') return [f32];
			if (expression.callee.name === 'unbox') {
				if (expression.typeArgument === undefined) this.fail(path, expression.span, 'unbox requires one concrete type argument.');
				return [this.resolve(path, expression.typeArgument)];
			}
		}
		let result: readonly ProgramTypeReference[] | undefined;
		for (const source of this.callees(expression)) {
			const candidate = this.results(source.flow.expression);
			if (result !== undefined) for (let index = 0; index < Math.max(result.length, candidate.length); ++index) {
				const a = result[index] ?? RECORD_NIL, b = candidate[index] ?? RECORD_NIL;
				if ((a.kind === K.U32 || b.kind === K.U32) && !sameRecordType(a,b))
					this.fail(path, expression.span, 'A u32 result cannot join a different callable result type.');
			}
			result = result === undefined ? candidate : Array.from({ length: Math.max(result.length, candidate.length) }, (_, index) =>
				this.join(result![index] ?? RECORD_NIL, candidate[index] ?? RECORD_NIL));
		}
		return result ?? [RECORD_VALUE];
	}

	public results(expression: LuaFunctionExpression): readonly ProgramTypeReference[] {
		const retained = this.functionResults.get(expression);
		if (retained !== undefined) return retained;
		const source = this.functions.get(expression)!;
		if (expression.resultTypes !== undefined) {
			const result = expression.resultTypes.map(reference => this.resolve(source.file.file, reference));
			this.functionResults.set(expression, result); return result;
		}
		if (this.functionBusy.has(expression)) return [RECORD_VALUE];
		this.functionBusy.add(expression);
		try {
			let result: ProgramTypeReference[] | undefined;
			for (const returned of source.flow.returns) {
				const candidate = this.values(source.file.file, returned.statement.expressions);
				if (result !== undefined) for (let index = 0; index < Math.max(result.length, candidate.length); ++index) {
					const a = result[index] ?? RECORD_NIL, b = candidate[index] ?? RECORD_NIL;
					if ((a.kind === K.U32 || b.kind === K.U32) && !sameRecordType(a,b))
						this.fail(source.file.file, returned.statement.span, 'A u32 result cannot join a different return type.');
				}
				if (result === undefined) result = candidate;
				else result = Array.from({ length: Math.max(result.length, candidate.length) }, (_, index) =>
					this.join(result![index] ?? RECORD_NIL, candidate[index] ?? RECORD_NIL));
			}
			result ??= [];
			if (source.flow.completion & LuaCompletion.Unresolved) result = result.map(() => RECORD_VALUE);
			else if (source.flow.completion & LuaCompletion.Fallthrough) result = result.map(type => this.join(type, RECORD_NIL));
			this.functionResults.set(expression, result); return result;
		} finally { this.functionBusy.delete(expression); }
	}

	public accepts(expected: ProgramTypeReference, actual: ProgramTypeReference): boolean {
		return sameRecordType(expected, actual) || !!(expected.kind & RECORD_NULLABLE) && (actual.kind === K.Nil
			|| recordBaseKind(expected) === actual.kind && expected.name === actual.name);
	}
	public require(path: string, expression: LuaExpression, expected: ProgramTypeReference): void {
		if (expected.kind === K.Value) this.rejectUnsignedCallable(path, expression);
		this.contextualize(path, expression, expected);
		this.requireType(path, expression.span, expected, this.expression(path, expression));
	}
	private requireType(path: string, span: LuaSyntaxSpan, expected: ProgramTypeReference, actual: ProgramTypeReference): void {
		if (!this.accepts(expected, actual)) this.fail(path, span,
			`Expected ${recordTypeName(expected)}, received ${recordTypeName(actual)}; use an explicit checked unbox at a value boundary.`);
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
	private join(a: ProgramTypeReference, b: ProgramTypeReference): ProgramTypeReference {
		if (sameRecordType(a, b)) return a;
		if (a.kind === K.Nil && referenceKinds.has(recordBaseKind(b))) return { kind: (b.kind | RECORD_NULLABLE) >>> 0, name: b.name };
		if (b.kind === K.Nil && referenceKinds.has(recordBaseKind(a))) return { kind: (a.kind | RECORD_NULLABLE) >>> 0, name: a.name };
		if (recordBaseKind(a) === recordBaseKind(b) && a.name === b.name) return { kind: (a.kind | b.kind) >>> 0, name: a.name };
		return RECORD_VALUE;
	}

	public validate(): void {
		if (!this.enabled) return;
		for (const [name, definition] of this.definitions) if (definition.node.kind === S.RecordDeclarationStatement || definition.node.exported)
			this.layout({ kind: definition.node.kind === S.RecordDeclarationStatement ? K.Record : K.Struct, name });
		// A module without type syntax can still receive a record from an imported
		// factory or call a typed export. Validate the complete source closure.
		for (const file of this.snapshot.files) {
			const path = file.file;
			for (const [name, binding] of this.imports.get(path)!) this.named(path, name, binding.statement.span);
			for (const declaration of file.decls) {
				if (declaration.typeRef === undefined && !this.unsignedEnabled) continue;
				const expected = this.declared(declaration);
				if (declaration.typeRef === undefined && expected.kind !== K.U32) continue;
				if (recordBaseKind(expected) === K.Struct) this.fail(path, declaration.span, 'Inline structs require a containing managed record or array.');
				for (const write of file.declarationValuesByDeclaration.get(declaration.id) ?? [])
					this.requireType(path, write.syntax.span, expected, this.written(file, write, expected, true));
			}
			for (const flow of file.functionValueFlows) if (flow.expression.resultTypes !== undefined) {
				const expected = this.results(flow.expression);
				if (expected.some(type => recordBaseKind(type) === K.Struct))
					this.fail(path, flow.expression.span, 'Inline structs cannot be function results; copy them directly into a containing managed record or array.');
				if (expected.length !== 0 && flow.completion & (LuaCompletion.Fallthrough | LuaCompletion.Unresolved))
					this.fail(path, flow.expression.span, 'A function with declared results must return them on every completing path.');
				for (const returned of flow.returns) {
					for (let index = 0; index < returned.statement.expressions.length && index < expected.length; ++index)
						this.contextualize(path, returned.statement.expressions[index], expected[index]);
					const actual = this.values(path, returned.statement.expressions);
					if (actual.length !== expected.length) this.fail(path, returned.statement.span, 'Declared result tuple has a different arity.');
					for (let index = 0; index < expected.length; ++index) this.requireType(path, returned.statement.span, expected[index], actual[index]);
				}
			}
			const inlinePayloads = new WeakSet<LuaExpression>();
			const initializers = new WeakSet<LuaExpression>();
			const functionReturns = new WeakSet(file.functionValueFlows.flatMap(flow => flow.returns.map(returned => returned.statement)));
			walkLuaAst(file.chunk, node => {
				if (node.kind === S.FunctionDeclarationStatement && this.unsignedCallable(path, node.functionExpression)) {
					const base = node.name.path[0], reference = file.referencesBySyntax.get(base);
					const id = reference === undefined ? undefined : this.snapshot.symbolResolver.resolveReference(reference);
					if (node.name.path.length !== 1 || node.name.method !== null || id === undefined || this.snapshot.symbolResolver.getDeclaration(id).isGlobal)
						this.fail(path, node.span, 'A function with a u32 parameter or result cannot be published through a global or Table value.');
				}
				if (node.kind === S.ReturnStatement && this.unsignedEnabled)
					for (const expression of node.expressions) this.rejectUnsignedCallable(path, expression);
				if (node.kind === S.ForNumericStatement) {
					if ([node.start, node.limit, node.step].some(value => value !== null && value !== undefined && this.expression(path, value).kind === K.U32))
						this.fail(path, node.span, 'Numeric for uses signed loop controls; use an explicit while comparison for u32.');
				}
				if (node.kind === S.IfStatement || node.kind === S.WhileStatement || node.kind === S.RepeatStatement) {
					const conditions = node.kind === S.IfStatement ? node.clauses.map(clause => clause.condition) : [node.condition];
					if (conditions.some(value => value !== null && this.expression(path, value).kind === K.U32))
						this.fail(path, node.span, 'u32 has no dynamic truthiness; compare it explicitly.');
				}
				if (node.kind === S.ReturnStatement && !functionReturns.has(node)
					&& this.values(path, node.expressions).some(type => type.kind === K.U32))
					this.fail(path, node.span, 'A module Value result cannot be u32; export a typed function or convert it explicitly.');
				if (node.kind === S.IndexExpression) {
					const kind = recordBaseKind(this.expression(path, node.base));
					if (kind === K.Record || kind === K.Struct) this.fail(path, node.span, 'Managed record fields require a declared field name.');
					this.expression(path, node);
				} else if (node.kind === S.MemberExpression) {
					// Chained field selection names a payload region of the same owner.
					// A standalone struct constructor followed by .field has no owner.
					if ((node.base.kind === S.MemberExpression || node.base.kind === S.IndexExpression) && recordBaseKind(this.expression(path, node.base)) === K.Struct)
						inlinePayloads.add(node.base);
					this.expression(path, node);
				} else if (node.kind === S.CallExpression) {
					if (this.arrayConstructorType(path, node) !== undefined || this.bufferConstructorType(path, node) !== undefined
						|| this.constructorType(path, node) !== undefined)
						if (node.argumentList === null && node.arguments[0] !== undefined) initializers.add(node.arguments[0]);
					this.validateCall(path, node, inlinePayloads);
				} else if (node.kind === S.TableConstructorExpression && !initializers.has(node)) {
					for (const field of node.fields) {
						this.rejectUnsignedCallable(path, field.value);
						if (this.expression(path, field.value).kind === K.U32)
							this.fail(path, field.span, 'A table stores dynamic Values; u32 requires an explicit conversion.');
						if (field.kind === LuaTableFieldKind.ExpressionKey && this.expression(path, field.key).kind === K.U32)
							this.fail(path, field.span, 'A table key cannot be u32; use an explicit conversion.');
					}
				}
				else if (node.kind === S.AssignmentStatement) {
					for (let index = 0; index < node.left.length && index < node.right.length; ++index)
						if (!this.rawStore(path, node.left[index])) {
							const expected = this.expression(path, node.left[index]);
							if (expected.kind === K.U32) this.contextualize(path, node.right[index], expected);
						}
					const values = this.values(path, node.right);
					for (let index = 0; index < node.left.length; ++index) {
						const target = node.left[index];
						if (this.rawStore(path, target)) {
							let actual = values[index] ?? RECORD_NIL;
							const written = node.right[index];
							if (actual.kind === K.Value && written?.kind === S.CallExpression && written.arguments.length === 1 && written.callee.kind === S.IdentifierExpression
								&& written.callee.name === 'box' && this.snapshot.getFileData(path)!.referencesBySyntax.get(written.callee)?.referenceKind === 'intrinsic') {
								actual = this.expression(path, written.arguments[0]);
							}
							const kind = recordBaseKind(actual);
							// The legacy raw string view stores a constant-pool index. It is
							// distinct from the managed reference representation.
							const storage = this.rawStorage(path, target.kind === S.UnaryExpression ? target.operand : target);
							const constantString = kind === K.String && storage?.name === 'string';
							if (!constantString && (referenceKinds.has(kind) || kind === K.Struct && this.layout(actual).edges.length !== 0))
								this.fail(path, target.span, 'Managed references cannot be stored in unregistered raw memory.');
							continue;
						}
						if (target.kind !== S.IdentifierExpression && target.kind !== S.MemberExpression && target.kind !== S.IndexExpression) continue;
						if (target.kind === S.IdentifierExpression && node.right[index] !== undefined) {
							const reference = file.referencesBySyntax.get(target);
							const id = reference === undefined ? undefined : this.snapshot.symbolResolver.resolveReference(reference);
							if (id === undefined || this.snapshot.symbolResolver.getDeclaration(id).isGlobal)
								this.rejectUnsignedCallable(path, node.right[index]);
						}
						const expected = this.expression(path, target);
						if (target.kind === S.MemberExpression || target.kind === S.IndexExpression) {
							const owner = recordBaseKind(this.expression(path, target.base));
							if (owner === K.Array && target.kind === S.MemberExpression) this.fail(path, target.span, 'Array length is readonly.');
							if (owner === K.Record && this.bufferArrayType(this.expression(path, target.base)) !== undefined)
								this.fail(path, target.span, 'Buffer data and length are readonly; use buffer.resize.');
							if (owner !== K.Record && owner !== K.Struct && owner !== K.Array) {
								if (node.right[index] !== undefined) this.rejectUnsignedCallable(path, node.right[index]);
								if (values[index]?.kind === K.U32) this.fail(path, target.span, 'A dynamic table field cannot store u32; use an explicit conversion.');
								continue;
							}
							if (recordBaseKind(expected) === K.Struct) {
								inlinePayloads.add(target);
								if (node.right[index] !== undefined) inlinePayloads.add(node.right[index]);
							}
						} else if (recordBaseKind(expected) !== K.Record && recordBaseKind(expected) !== K.Struct && recordBaseKind(expected) !== K.Array
							&& expected.kind !== K.U32 && values[index]?.kind !== K.U32) continue;
						const value = values[index] ?? RECORD_NIL;
						this.requireType(path, target.span, expected, node.operator === A.Assign ? value
							: this.binaryResult(compoundOperators[node.operator], expected, value));
					}
				}
				const identifierReference = node.kind === S.IdentifierExpression ? file.referencesBySyntax.get(node)?.referenceKind : undefined;
				if (node.kind === S.BinaryExpression) this.expression(path, node);
				if (node.kind === S.UnaryExpression && (node.operator === U.Not || node.operator === U.Length)
					&& this.expression(path, node.operand).kind === K.U32)
					this.fail(path, node.span, 'u32 has no dynamic truthiness or length; compare it explicitly.');
				if (node.kind === S.IndexExpression && recordBaseKind(this.expression(path, node.base)) !== K.Array
					&& !this.rawStore(path, node) && this.expression(path, node.index).kind === K.U32)
					this.fail(path, node.span, 'A dynamic table key cannot be u32; use an explicit conversion.');
				if (node.kind === S.UnaryExpression && node.operator === U.Length) {
					const operand = this.expression(path, node.operand);
					if (recordBaseKind(operand) === K.Array && operand.kind & RECORD_NULLABLE)
						this.fail(path, node.span, 'Unbox a nullable reference before array access.');
				}
				if ((node.kind === S.CallExpression || node.kind === S.MemberExpression || node.kind === S.IndexExpression
					|| node.kind === S.IdentifierExpression && (identifierReference === 'identifier' || identifierReference === 'self'))
					&& recordBaseKind(this.expression(path, node)) === K.Struct && !inlinePayloads.has(node))
					this.fail(path, node.span, 'Inline structs have no standalone value; copy them directly into a containing managed record or array.');
			});
		}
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
				if (source.kind !== K.I32 && source.kind !== K.U32) this.fail(path, argument.span, `${scalar} requires an i32 or u32 word.`);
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
		if (expression.callee.kind === S.IdentifierExpression && expression.method === null && this.snapshot.getFileData(path)!.referencesBySyntax.get(expression.callee)?.referenceKind === 'intrinsic') {
			const name = expression.callee.name;
			if (name === 'i32' || name === 'f32') {
				if (expression.arguments.length !== 1 || expression.typeArgument !== undefined) this.fail(path, expression.span, `${name} expects one numeric value.`);
				const source = this.expression(path, expression.arguments[0]);
				if (source.kind !== K.I32 && source.kind !== K.F32) this.fail(path, expression.span, 'Numeric conversion requires a concrete i32 or f32; unbox a dynamic value first.');
				return;
			}
			if (name === 'box' || name === 'unbox') {
				if (expression.arguments.length !== 1) this.fail(path, expression.span, `${name} requires exactly one argument.`);
				if (name === 'box') {
					if (expression.typeArgument !== undefined) this.fail(path, expression.span, 'box does not accept a type argument.');
						this.rejectUnsignedCallable(path, expression.arguments[0]);
					const kind = recordBaseKind(this.expression(path, expression.arguments[0]));
					if (kind === K.Struct) this.fail(path, expression.span, 'Inline structs cannot be boxed.');
					if (kind === K.U32) this.fail(path, expression.span, 'u32 cannot be boxed; convert it explicitly to i32 or f32.');
				} else {
					const type = this.callResults(path, expression)[0];
					if (recordBaseKind(type) === K.Struct || recordBaseKind(type) === K.Value)
						this.fail(path, expression.span, 'unbox requires a concrete scalar or reference type.');
					if (recordBaseKind(type) === K.U32) this.fail(path, expression.span, 'u32 has no Value tag; unbox i32 or f32 and convert explicitly.');
				}
				return;
			}
		}
		if (expression.callee.kind === S.IdentifierExpression && expression.method === null) {
			const name = expression.callee.name;
			const reference = this.snapshot.getFileData(path)!.referencesBySyntax.get(expression.callee);
			if (reference?.binding === undefined && reference?.target === undefined
				&& (name === 'pairs' || name === 'ipairs' || name === 'next' || name === 'setmetatable' || name === 'getmetatable')) {
				const argument = expression.arguments[0];
				if (argument !== undefined) {
					const kind = recordBaseKind(this.expression(path, argument));
					if (kind === K.Record || kind === K.Array) this.fail(path, expression.span, 'Table operations do not accept managed records or arrays.');
				}
			}
		}
		if (expression.callee.kind === S.MemberExpression && expression.callee.base.kind === S.IdentifierExpression
			&& expression.callee.base.name === 'table' && expression.arguments.length !== 0
			&& recordBaseKind(this.expression(path, expression.arguments[0])) === K.Array) {
			const reference = this.snapshot.getFileData(path)!.referencesBySyntax.get(expression.callee.base);
			if (reference?.binding === undefined && reference?.target === undefined)
				this.fail(path, expression.span, 'Table operations do not accept managed arrays.');
		}
		const callees = this.callees(expression);
		for (const argument of expression.arguments) this.rejectUnsignedCallable(path, argument);
		for (const source of callees) {
			const parameters = source.flow.expression.parameters;
			for (let index = 0; index < expression.arguments.length && index < parameters.length; ++index)
				if (parameters[index].typeRef !== undefined) this.contextualize(path, expression.arguments[index], this.resolve(source.file.file, parameters[index].typeRef!));
			const values = this.values(path, expression.arguments);
			if (!parameters.some(parameter => parameter.typeRef !== undefined) && !values.some(type => type.kind === K.U32)) continue;
			if (expression.method !== null) values.unshift(this.expression(path, expression.callee));
			const receiverCount = source.flow.implicitReceiver ? 1 : 0;
			const required = parameters.length + receiverCount;
			if (values.length < required || !source.flow.expression.hasVararg && values.length !== required)
				this.fail(path, expression.span, `Typed call expects ${required} argument(s), received ${values.length}; expanded tuple arity must match.`);
			for (let index = 0; index < values.length; ++index) {
				const parameter = parameters[index - receiverCount];
				if (parameter?.typeRef !== undefined) this.requireType(path, expression.span, this.resolve(source.file.file, parameter.typeRef), values[index]);
				else if (values[index].kind === K.U32) this.fail(path, expression.span, 'A u32 argument requires an explicitly typed u32 parameter.');
			}
		}
		if (callees.length === 0 && this.values(path, expression.arguments).some(type => type.kind === K.U32))
			this.fail(path, expression.span, 'u32 cannot cross an unknown or dynamic call; use an explicitly typed callee or convert the value.');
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
