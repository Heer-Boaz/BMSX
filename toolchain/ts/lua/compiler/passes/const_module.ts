import {
	LuaAssignmentOperator,
	LuaSyntaxKind,
	LuaTableFieldKind,
	type LuaAssignmentStatement,
	type LuaCallExpression,
	type LuaChunk,
	type LuaExpression,
	type LuaFunctionExpression,
	type LuaIdentifierExpression,
	type LuaIndexExpression,
	type LuaLocalAssignmentStatement,
	type LuaLocalFunctionStatement,
	type LuaMemberExpression,
	type LuaStringLiteralExpression,
	type LuaTableConstructorExpression,
} from '../../syntax/ast';
import type { LuaSemanticFrontendFile } from '../../semantic/frontend';
import { getBoundDeclaration, getBoundIdentifierReference } from '../bound_reference';
import { evaluateStaticBinaryOperator, evaluateStaticUnaryOperator } from '../../static/scalar';
import { integerConstant } from '../../number';
import {
	ProgramStaticTable,
	canonicalStaticKey,
	type StaticKey,
	type StaticReference,
	type StaticValue,
} from '../static_value';

/** A function of a const module: compiled once its module's static values are known. */
export type ConstModuleFunction = {
	protoId: string;
	expression: LuaFunctionExpression;
	displayName: string;
};

/**
 * A `module<const>` evaluated before any of its code compiles. Its body never
 * runs: its export and every top-level `<const>` local and local function are
 * static values, its functions are ROM functions named by prototype id.
 */
export type ConstModule = {
	value: StaticValue;
	/** The top-level declarations with a static value, by declaration id. */
	symbols: ReadonlyMap<string, StaticValue>;
	functions: ConstModuleFunction[];
};

/** What a const module's static expressions may name outside the module. */
export type ConstModuleScope = {
	/** `require(name)`: the value of a const module; undefined for any other module. */
	moduleValue(name: string): StaticValue | undefined;
	/** A global that holds a known function or ROM table from reset: a boot primitive or a linked BIOS global. */
	globalValue(name: string): StaticReference | undefined;
};

class ConstModuleEvaluator {
	private readonly symbols = new Map<string, StaticValue>();
	private readonly functions: ConstModuleFunction[] = [];
	private readonly protoIds = new Set<string>();

	public constructor(
		private readonly modulePath: string,
		private readonly moduleProtoId: string,
		private readonly semantics: LuaSemanticFrontendFile,
		private readonly staticStorage: boolean,
		private readonly scope: ConstModuleScope,
	) {}

	public evaluate(chunk: LuaChunk, returnExpression: LuaExpression, linkValues: ReadonlyMap<string, number> | undefined): ConstModule {
		const cursor = chunk.body.cursor();
		for (; cursor.statement !== undefined; cursor.advance()) {
			const statement = cursor.statement;
			switch (statement.kind) {
				case LuaSyntaxKind.LocalFunctionStatement: {
					const local = statement as LuaLocalFunctionStatement;
					const declaration = getBoundDeclaration(this.semantics, local.name);
					this.symbols.set(declaration.id, this.functionValue(local.functionExpression, `local:${declaration.name}`, declaration.name));
					break;
				}
				case LuaSyntaxKind.LocalAssignmentStatement: {
					const local = statement as LuaLocalAssignmentStatement;
					if (local.values.length === 0) this.forwardDeclaredFunctions(local, cursor);
					else this.constLocals(local);
					break;
				}
				case LuaSyntaxKind.ReturnStatement:
				case LuaSyntaxKind.StructDeclarationStatement:
				case LuaSyntaxKind.BssDeclarationStatement:
				case LuaSyntaxKind.DataDeclarationStatement:
				case LuaSyntaxKind.RodataDeclarationStatement:
					break;
				default:
					throw new Error(`Const module '${this.modulePath}' body never runs; only declarations and the return may appear at its top level.`);
			}
		}
		const value = this.value(returnExpression, '');
		if (value === undefined) {
			throw new Error(`Const module '${this.modulePath}' export is not a compile-time value.`);
		}
		if (linkValues !== undefined) {
			if (value.kind !== 'table' || value.table.kind !== 'program') {
				throw new Error(`Const module '${this.modulePath}' has link values but exports no table.`);
			}
			for (const [exportPath, address] of linkValues) {
				// A dotted path names a field of a nested table.
				const keys = exportPath.split('.');
				let table: ProgramStaticTable = value.table;
				for (let index = 0; index < keys.length - 1; index += 1) {
					const nested = table.get({ kind: 'string', value: keys[index] });
					if (nested === undefined || nested.kind !== 'table' || nested.table.kind !== 'program') {
						throw new Error(`Const module '${this.modulePath}' has no table at link value '${exportPath}'.`);
					}
					table = nested.table;
				}
				table.set({ kind: 'string', value: keys[keys.length - 1] }, {
					kind: 'link_value',
					modulePath: this.modulePath,
					expression: { kind: 'export', exportPath, value: integerConstant(address) },
				});
			}
		}
		return { value, symbols: this.symbols, functions: this.functions };
	}

	// Every top-level local is a `<const>` with a static value: the body never
	// runs, so no other local could ever hold a value.
	private constLocals(local: LuaLocalAssignmentStatement): void {
		if (local.values.length !== local.names.length) {
			throw new Error(`Const module '${this.modulePath}' declares locals without one value each.`);
		}
		for (let index = 0; index < local.names.length; index += 1) {
			const declaration = getBoundDeclaration(this.semantics, local.names[index]);
			if (local.attributes[index] !== 'const') {
				throw new Error(`Const module '${this.modulePath}' local '${declaration.name}' must be <const>; the module body never runs.`);
			}
			const value = local.values[index].kind === LuaSyntaxKind.FunctionExpression
				? this.functionValue(local.values[index] as LuaFunctionExpression, `local:${declaration.name}`, declaration.name)
				: this.value(local.values[index], declaration.name);
			if (value === undefined) {
				throw new Error(`Const module '${this.modulePath}' local '${declaration.name}' is not a compile-time value.`);
			}
			this.symbols.set(declaration.id, value);
		}
	}

	// `local a, b` directly followed by `a = function ... end` and
	// `b = function ... end`: what `local function` means for mutual recursion.
	// Nothing reads the names before their assignment, since creating a
	// function runs no code; no later statement may write them.
	private forwardDeclaredFunctions(local: LuaLocalAssignmentStatement, cursor: ReturnType<LuaChunk['body']['cursor']>): void {
		for (const name of local.names) {
			cursor.advance();
			const statement = cursor.statement;
			const declaration = getBoundDeclaration(this.semantics, name);
			if (statement === undefined || statement.kind !== LuaSyntaxKind.AssignmentStatement) {
				throw new Error(`Const module '${this.modulePath}' local '${declaration.name}' needs a value; the module body never runs.`);
			}
			const assignment = statement as LuaAssignmentStatement;
			const target = assignment.left[0];
			if (assignment.operator !== LuaAssignmentOperator.Assign || assignment.left.length !== 1 || assignment.right.length !== 1
				|| target.kind !== LuaSyntaxKind.IdentifierExpression
				|| getBoundIdentifierReference(this.semantics, target as LuaIdentifierExpression).decl?.id !== declaration.id
				|| assignment.right[0].kind !== LuaSyntaxKind.FunctionExpression) {
				throw new Error(`Const module '${this.modulePath}' local '${declaration.name}' must be assigned a function directly after its declaration.`);
			}
			this.symbols.set(declaration.id, this.functionValue(assignment.right[0] as LuaFunctionExpression, `local:${declaration.name}`, declaration.name));
		}
	}

	private functionValue(expression: LuaFunctionExpression, hint: string, displayName: string): StaticReference {
		let protoId = `${this.moduleProtoId}/${hint}`;
		for (let ordinal = 2; this.protoIds.has(protoId); ordinal += 1) protoId = `${this.moduleProtoId}/${hint}#${ordinal}`;
		this.protoIds.add(protoId);
		this.functions.push({ protoId, expression, displayName });
		return { kind: 'function', value: { kind: 'rom_function', protoId } };
	}

	// The value an expression always has, or undefined when it has none before the program runs.
	private value(expression: LuaExpression, path: string): StaticValue | undefined {
		switch (expression.kind) {
			case LuaSyntaxKind.NumericLiteralExpression: return { kind: 'number', value: expression.value };
			case LuaSyntaxKind.StringLiteralExpression: return { kind: 'string', value: expression.value };
			case LuaSyntaxKind.BooleanLiteralExpression: return { kind: 'boolean', value: expression.value };
			case LuaSyntaxKind.NilLiteralExpression: return { kind: 'nil' };
			case LuaSyntaxKind.FunctionExpression:
				return this.functionValue(expression as LuaFunctionExpression, `field:${path}`, path === '' ? this.modulePath : path);
			case LuaSyntaxKind.IdentifierExpression: return this.identifier(expression as LuaIdentifierExpression);
			case LuaSyntaxKind.TableConstructorExpression: return this.table(expression as LuaTableConstructorExpression, path);
			case LuaSyntaxKind.CallExpression: {
				const call = expression as LuaCallExpression;
				const name = requiredModuleName(call, this.semantics);
				return name === undefined ? undefined : this.scope.moduleValue(name);
			}
			case LuaSyntaxKind.MemberExpression: {
				const member = expression as LuaMemberExpression;
				return this.index(member.base, { kind: 'string', value: member.member.name });
			}
			case LuaSyntaxKind.IndexExpression: {
				const index = expression as LuaIndexExpression;
				const key = this.value(index.index, path);
				return key === undefined || !isStaticKey(key) ? undefined : this.index(index.base, key);
			}
			case LuaSyntaxKind.UnaryExpression: {
				const operand = this.value(expression.operand, path);
				return operand === undefined || !isScalar(operand) ? undefined : evaluateStaticUnaryOperator(expression.operator, operand);
			}
			case LuaSyntaxKind.BinaryExpression: {
				const left = this.value(expression.left, path), right = this.value(expression.right, path);
				return left === undefined || right === undefined || !isScalar(left) || !isScalar(right)
					? undefined : evaluateStaticBinaryOperator(expression.operator, left, right);
			}
			default: return undefined;
		}
	}

	private identifier(expression: LuaIdentifierExpression): StaticValue | undefined {
		const reference = getBoundIdentifierReference(this.semantics, expression);
		const declaration = reference.decl;
		// A storage declaration binds as a global name of the module; an implicit global has no declaration.
		if (declaration && this.staticStorage
			&& (declaration.kind === 'bss' || declaration.kind === 'data' || declaration.kind === 'rodata')) {
			const kind = declaration.kind === 'bss' ? 'bss_addr' : declaration.kind === 'data' ? 'data_addr' : 'rodata_addr';
			return { kind, symbolHandle: declaration.id };
		}
		if (reference.kind === 'global') return this.scope.globalValue(reference.ref.name);
		return this.symbols.get(declaration.id);
	}

	private index(base: LuaExpression, rawKey: StaticKey): StaticValue | undefined {
		const table = this.value(base, '');
		const key = canonicalStaticKey(rawKey);
		if (table === undefined || table.kind !== 'table' || key === undefined) return undefined;
		return table.table.get(key) ?? { kind: 'nil' };
	}

	// lj_parse.c expr_table: positions 1..n, then keyed fields in source order.
	private table(expression: LuaTableConstructorExpression, path: string): StaticValue {
		const table = new ProgramStaticTable();
		for (const field of expression.fields) {
			if (field.kind === LuaTableFieldKind.Array) {
				const fieldPath = `${path}[${table.array.length + 1}]`;
				table.array.push(this.fieldValue(field.value, fieldPath));
			}
		}
		for (const field of expression.fields) {
			if (field.kind === LuaTableFieldKind.Array) continue;
			let key: StaticKey | undefined;
			if (field.kind === LuaTableFieldKind.IdentifierKey) key = { kind: 'string', value: field.name };
			else {
				const value = this.value(field.key, path);
				key = value !== undefined && isStaticKey(value) ? canonicalStaticKey(value) : undefined;
			}
			if (key === undefined) {
				throw new Error(`Const module '${this.modulePath}' has a key in '${path}' that is not a compile-time value.`);
			}
			table.set(key, this.fieldValue(field.value, key.kind === 'string' ? (path === '' ? key.value : `${path}.${key.value}`) : path));
		}
		return { kind: 'table', table };
	}

	private fieldValue(expression: LuaExpression, path: string): StaticValue {
		const value = this.value(expression, path);
		if (value === undefined) throw new Error(`Const module '${this.modulePath}' field '${path}' is not a compile-time value.`);
		return value;
	}
}

function isScalar(value: StaticValue): value is Extract<StaticValue, { kind: 'nil' | 'boolean' | 'number' | 'string' }> {
	return value.kind === 'nil' || value.kind === 'boolean' || value.kind === 'number' || value.kind === 'string';
}

function isStaticKey(value: StaticValue): value is StaticKey {
	return value.kind === 'boolean' || value.kind === 'number' || value.kind === 'string';
}

/** `require('<literal>')` of the builtin require: the module name. */
export function requiredModuleName(call: LuaCallExpression, semantics: LuaSemanticFrontendFile): string | undefined {
	if (call.method !== null || call.callee.kind !== LuaSyntaxKind.IdentifierExpression || call.callee.name !== 'require') return undefined;
	if (getBoundIdentifierReference(semantics, call.callee as LuaIdentifierExpression).kind === 'lexical') return undefined;
	if (call.arguments.length !== 1 || call.arguments[0].kind !== LuaSyntaxKind.StringLiteralExpression) {
		throw new Error('Compile-time require expects exactly one literal module path.');
	}
	return (call.arguments[0] as LuaStringLiteralExpression).value;
}

export function evaluateConstModule(
	modulePath: string,
	moduleProtoId: string,
	chunk: LuaChunk,
	returnExpression: LuaExpression,
	linkValues: ReadonlyMap<string, number> | undefined,
	semantics: LuaSemanticFrontendFile,
	staticStorage: boolean,
	scope: ConstModuleScope,
): ConstModule {
	return new ConstModuleEvaluator(modulePath, moduleProtoId, semantics, staticStorage, scope).evaluate(chunk, returnExpression, linkValues);
}
