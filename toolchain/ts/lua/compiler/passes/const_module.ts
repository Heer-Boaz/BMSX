import {
	LuaAssignmentOperator,
	LuaSyntaxKind,
	LuaTableFieldKind,
	type LuaAssignmentStatement,
	type LuaCallExpression,
	type LuaChunk,
	type LuaExpression,
	type LuaFunctionDeclarationStatement,
	type LuaFunctionExpression,
	type LuaIdentifierExpression,
	type LuaIndexExpression,
	type LuaLocalAssignmentStatement,
	type LuaLocalFunctionStatement,
	type LuaMemberExpression,
	type LuaNode,
	type LuaSourceRange,
	type LuaStringLiteralExpression,
	type LuaTableConstructorExpression,
} from '../../syntax/ast';
import type { LuaSemanticFrontendFile } from '../../semantic/frontend';
import { compileError, type LuaCompileError } from '../../errors';
import { getBoundDeclaration, getBoundIdentifierReference } from '../bound_reference';
import { evaluateStaticBinaryOperator, evaluateStaticUnaryOperator } from '../../static/scalar';
import { integerConstant } from '../../number';
import {
	ProgramStaticTable,
	canonicalStaticKey,
	type ProgramSystemView,
	type StaticKey,
	type StaticReference,
	storageAddress,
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
 * runs: its export and every top-level local and local function are static
 * values, its functions are ROM functions named by prototype id.
 */
export type ConstModule = {
	value: StaticValue;
	/** The top-level locals with a static value, by declaration id: each holds its value at the end of the body. */
	symbols: ReadonlyMap<string, StaticValue>;
	/** The top-level locals that name a module whose body runs, by declaration id: its path. */
	runtimeModules: ReadonlyMap<string, string>;
	functions: ConstModuleFunction[];
};

/** What a const module's static expressions may name outside the module. */
export type ConstModuleScope = {
	readonly system: ProgramSystemView;
	readonly constructors: Map<string, TableConstructor>;
	/** `require(name)`: the value of a const module; undefined for any other module. */
	moduleValue(name: string, at: LuaSourceRange): StaticValue | undefined;
	/** `require(name)` of a program module whose body runs: its path. */
	runtimeModule(name: string, at: LuaSourceRange): string | undefined;
	/** A global that holds a known function or ROM table from reset: a boot primitive or a linked BIOS global. */
	globalValue(name: string): StaticReference | undefined;
};

// Only a single return of a table literal is a source constructor. Resolve
// captured constants in the defining module; new tables belong to the caller.
type TableConstructor = {
	owner: ConstModuleEvaluator;
	parameters: ReadonlyMap<string, number>;
	result: LuaTableConstructorExpression;
};

type Invocation = {
	ctor: TableConstructor;
	args: readonly StaticValue[];
	tables: Set<ProgramStaticTable>;
	caller?: Invocation;
};

type AssignmentTarget =
	| { kind: 'local'; symbolHandle: string; name: string }
	| { kind: 'field'; table: ProgramStaticTable; key: StaticKey; path: string };

const NIL: StaticValue = { kind: 'nil' };

/**
 * Interpret straight-line declarations and assignments in source order.
 * Constructor calls see the bindings at the call site in time, not the
 * final values used when compiling function bodies for runtime. A table
 * from another module is final; only locally created tables may change.
 */
class ConstModuleEvaluator {
	private readonly symbols = new Map<string, StaticValue>();
	private readonly runtimeModules = new Map<string, string>();
	private readonly functions: ConstModuleFunction[] = [];
	private readonly protoIds = new Set<string>();
	private readonly ownTables = new Set<ProgramStaticTable>();
	private linkValues: ReadonlyMap<string, number> | undefined;
	/** The local the export names: link values are its table's fields from the table's creation. */
	private exportSymbol: string | null = null;

	public constructor(
		private readonly modulePath: string,
		private readonly moduleProtoId: string,
		private readonly semantics: LuaSemanticFrontendFile,
		private readonly staticStorage: boolean,
		private readonly scope: ConstModuleScope,
	) {}

	/** The authored node that makes the module invalid owns the diagnostic's range. */
	private refuse(message: string, node: LuaNode): LuaCompileError {
		return compileError('const-module', message, this.semantics.locations.range(node.span));
	}

	public evaluate(chunk: LuaChunk, returnExpression: LuaExpression, linkValues: ReadonlyMap<string, number> | undefined): ConstModule {
		this.linkValues = linkValues;
		if (linkValues !== undefined && returnExpression.kind === LuaSyntaxKind.IdentifierExpression) {
			this.exportSymbol = getBoundIdentifierReference(this.semantics, returnExpression as LuaIdentifierExpression).id;
		}
		for (const cursor = chunk.body.cursor(); cursor.statement !== undefined; cursor.advance()) {
			const statement = cursor.statement;
			switch (statement.kind) {
				case LuaSyntaxKind.LocalFunctionStatement: {
					const local = statement as LuaLocalFunctionStatement;
					const declaration = getBoundDeclaration(this.semantics, local.name);
					this.symbols.set(declaration.id, this.functionValue(local.functionExpression, `local:${declaration.name}`, declaration.name));
					break;
				}
				case LuaSyntaxKind.LocalAssignmentStatement:
					this.local(statement as LuaLocalAssignmentStatement);
					break;
				case LuaSyntaxKind.AssignmentStatement:
					this.assignment(statement as LuaAssignmentStatement);
					break;
				case LuaSyntaxKind.FunctionDeclarationStatement:
					this.functionDeclaration(statement as LuaFunctionDeclarationStatement);
					break;
				case LuaSyntaxKind.ReturnStatement:
				case LuaSyntaxKind.StructDeclarationStatement:
				case LuaSyntaxKind.BssDeclarationStatement:
				case LuaSyntaxKind.DataDeclarationStatement:
				case LuaSyntaxKind.RodataDeclarationStatement:
					break;
				default:
					throw this.refuse(`Const module '${this.modulePath}' body never runs; its top level holds declarations and assignments of compile-time values only.`, statement);
			}
		}
		const value = this.value(returnExpression, '');
		if (value === undefined) {
			throw this.refuse(`Const module '${this.modulePath}' export is not a compile-time value.`, returnExpression);
		}
		if (this.linkValues !== undefined) {
			if (value.kind !== 'table' || value.table.kind !== 'program') {
				throw new Error(`[ConstModule] '${this.modulePath}' has link values but exports no table.`);
			}
			this.link(value.table);
		}
		return { value, symbols: this.symbols, runtimeModules: this.runtimeModules, functions: this.functions };
	}

	// A local without a value is nil until an assignment gives it one. A local
	// naming a module whose body runs reads that module's root when a function
	// uses it, as a nested reader of such a local does in any module.
	private local(local: LuaLocalAssignmentStatement): void {
		const values = new Array<StaticValue | string>(local.names.length);
		for (let index = 0; index < local.values.length; index += 1) {
			const expression = local.values[index];
			const name = index < local.names.length ? getBoundDeclaration(this.semantics, local.names[index]).name : '';
			const runtimeModule = expression.kind === LuaSyntaxKind.CallExpression
				? requiredModuleName(expression as LuaCallExpression, this.semantics)
				: undefined;
			const runtimePath = runtimeModule === undefined ? undefined : this.scope.runtimeModule(runtimeModule, this.semantics.locations.range(expression.span));
			const value = runtimePath ?? (expression.kind === LuaSyntaxKind.FunctionExpression
				? this.functionValue(expression as LuaFunctionExpression, `local:${name}`, name)
				: this.value(expression, name));
			if (value === undefined) throw this.refuse(`Const module '${this.modulePath}' local '${name}' is not a compile-time value.`, expression);
			if (index < values.length) values[index] = value;
		}
		for (let index = 0; index < local.names.length; index += 1) {
			const declaration = getBoundDeclaration(this.semantics, local.names[index]);
			if (local.attributes[index] === 'close') {
				throw this.refuse(`Const module '${this.modulePath}' local '${declaration.name}' is to-be-closed; the module body never runs.`, local.names[index]);
			}
			this.bind(declaration.id, values[index] ?? NIL);
		}
	}

	private link(table: ProgramStaticTable): void {
		const linkValues = this.linkValues!;
		this.linkValues = undefined;
		for (const [exportPath, address] of linkValues) {
			// A dotted path names a field of a nested table.
			const keys = exportPath.split('.');
			let target = table;
			for (let index = 0; index < keys.length - 1; index += 1) {
				const nested = target.get({ kind: 'string', value: keys[index] });
				if (nested === undefined || nested.kind !== 'table' || nested.table.kind !== 'program') {
					throw new Error(`[ConstModule] '${this.modulePath}' has no table at link value '${exportPath}'.`);
				}
				target = nested.table;
			}
			target.set({ kind: 'string', value: keys[keys.length - 1] }, {
				kind: 'link_value',
				modulePath: this.modulePath,
				expression: { kind: 'export', exportPath, value: integerConstant(address) },
			});
		}
	}

	private bind(symbolHandle: string, value: StaticValue | string): void {
		if (symbolHandle === this.exportSymbol && this.linkValues !== undefined && typeof value !== 'string'
			&& value.kind === 'table' && value.table.kind === 'program') this.link(value.table);
		if (typeof value === 'string') {
			this.symbols.delete(symbolHandle);
			this.runtimeModules.set(symbolHandle, value);
			return;
		}
		this.runtimeModules.delete(symbolHandle);
		this.symbols.set(symbolHandle, value);
	}

	// Lua evaluates the targets' tables and keys, then the values, then assigns.
	private assignment(statement: LuaAssignmentStatement): void {
		if (statement.operator !== LuaAssignmentOperator.Assign) {
			throw this.refuse(`Const module '${this.modulePath}' body never runs; a compound assignment needs a value of its own.`, statement);
		}
		const targets = statement.left.map(target => this.target(target));
		const values = new Array<StaticValue>(targets.length);
		for (let index = 0; index < statement.right.length; index += 1) {
			const expression = statement.right[index];
			const target = index < targets.length ? targets[index] : undefined;
			const name = target === undefined ? '' : target.kind === 'local' ? target.name : target.path;
			const value = expression.kind === LuaSyntaxKind.FunctionExpression
				? this.functionValue(expression as LuaFunctionExpression, target?.kind === 'local' ? `local:${name}` : `field:${name}`, name)
				: this.value(expression, name);
			if (value === undefined) throw this.refuse(`Const module '${this.modulePath}' assigns '${name}' a value that is not a compile-time value.`, expression);
			if (index < values.length) values[index] = value;
		}
		for (let index = 0; index < targets.length; index += 1) {
			const target = targets[index];
			const value = values[index] ?? NIL;
			if (target.kind === 'local') this.bind(target.symbolHandle, value);
			else target.table.set(target.key, value);
		}
	}

	private functionDeclaration(statement: LuaFunctionDeclarationStatement): void {
		const path = statement.name.path;
		const method = statement.name.method;
		const names = path.map(identifier => identifier.name).join('.');
		const displayName = method === null ? names : `${names}.${method.name}`;
		if (path.length === 1 && method === null) {
			const target = this.localTarget(path[0]);
			this.bind(target.symbolHandle, this.functionValue(statement.functionExpression, `local:${target.name}`, target.name));
			return;
		}
		let base: StaticValue | undefined = this.value(path[0], '');
		const last = method === null ? path.length - 1 : path.length;
		for (let index = 1; index < last && base !== undefined; index += 1) {
			base = base.kind === 'table' ? base.table.get({ kind: 'string', value: path[index].name }) ?? NIL : undefined;
		}
		const table = this.ownTable(base, method === null ? names.slice(0, names.lastIndexOf('.')) : names, path[0]);
		const key = method === null ? path[last].name : method.name;
		table.set({ kind: 'string', value: key }, this.functionValue(statement.functionExpression, `field:${displayName}`, displayName, method !== null));
	}

	private target(expression: LuaExpression): AssignmentTarget {
		switch (expression.kind) {
			case LuaSyntaxKind.IdentifierExpression:
				return this.localTarget(expression as LuaIdentifierExpression);
			case LuaSyntaxKind.MemberExpression: {
				const member = expression as LuaMemberExpression;
				const basePath = displayPath(member.base);
				return {
					kind: 'field',
					table: this.ownTable(this.value(member.base, ''), basePath, member.base),
					key: { kind: 'string', value: member.member.name },
					path: `${basePath}.${member.member.name}`,
				};
			}
			case LuaSyntaxKind.IndexExpression: {
				const index = expression as LuaIndexExpression;
				const basePath = displayPath(index.base);
				const table = this.ownTable(this.value(index.base, ''), basePath, index.base);
				const key = this.value(index.index, basePath);
				const canonical = key !== undefined && isStaticKey(key) ? canonicalStaticKey(key) : undefined;
				if (canonical === undefined) throw this.refuse(`Const module '${this.modulePath}' has a key in '${basePath}' that is not a compile-time value.`, index.index);
				return { kind: 'field', table, key: canonical, path: canonical.kind === 'string' ? `${basePath}.${canonical.value}` : basePath };
			}
			default:
				throw this.refuse(`Const module '${this.modulePath}' body never runs; it can only assign its locals and its tables.`, expression);
		}
	}

	private localTarget(identifier: LuaIdentifierExpression): Extract<AssignmentTarget, { kind: 'local' }> {
		const reference = getBoundIdentifierReference(this.semantics, identifier);
		if (reference.id === null || reference.kind === 'implicit_self') {
			throw this.refuse(`Const module '${this.modulePath}' assigns global '${identifier.name}'; the module body never runs.`, identifier);
		}
		return { kind: 'local', symbolHandle: reference.id, name: reference.name };
	}

	// Another module's tables are final; this module changes only those it creates.
	private ownTable(value: StaticValue | undefined, path: string, base: LuaNode): ProgramStaticTable {
		if (value === undefined || value.kind !== 'table' || value.table.kind !== 'program' || !this.ownTables.has(value.table)) {
			throw this.refuse(`Const module '${this.modulePath}' assigns a field of '${path}', which is not a table this module creates.`, base);
		}
		return value.table;
	}

	private functionValue(expression: LuaFunctionExpression, hint: string, displayName: string, method = false): StaticReference {
		let protoId = `${this.moduleProtoId}/${hint}`;
		for (let ordinal = 2; this.protoIds.has(protoId); ordinal += 1) protoId = `${this.moduleProtoId}/${hint}#${ordinal}`;
		this.protoIds.add(protoId);
		this.functions.push({ protoId, expression, displayName });
		const body = expression.body.body;
		if (!method && !expression.hasVararg && body.length === 1) {
			const statement = body.get(0)!;
			if (statement.kind === LuaSyntaxKind.ReturnStatement && statement.expressions.length === 1) {
				const result = statement.expressions[0];
				if (result.kind === LuaSyntaxKind.TableConstructorExpression) {
					const parameters = new Map<string, number>();
					for (const [index, parameter] of expression.parameters.entries()) {
						parameters.set(getBoundDeclaration(this.semantics, parameter).id, index);
					}
					this.scope.constructors.set(protoId, { owner: this, parameters, result });
				}
			}
		}
		return { kind: 'function', value: { kind: 'rom_function', protoId } };
	}

	private construct(call: LuaCallExpression, path: string, caller?: Invocation): StaticValue | undefined {
		if (call.method !== null) return undefined;
		const callee = this.value(call.callee, path, caller);
		if (callee?.kind !== 'function' || callee.value.kind === 'builtin') return undefined;
		const args: StaticValue[] = [];
		for (const argument of call.arguments) {
			const value = this.value(argument, path, caller);
			if (value === undefined) return undefined;
			args.push(value);
		}
		const tables = caller === undefined ? this.ownTables : caller.tables;
		if (callee.value.kind === 'system_function') {
			const table = this.scope.system.construct(callee.value.address, args);
			if (table === undefined) return undefined;
			tables.add(table);
			return { kind: 'table', table };
		}
		const ctor = this.scope.constructors.get(callee.value.protoId);
		if (ctor === undefined) return undefined;
		for (let frame = caller; frame !== undefined; frame = frame.caller) {
			if (frame.ctor === ctor) return undefined;
		}
		return ctor.owner.table(ctor.result, path, { ctor, args, tables, caller });
	}

	// The value an expression always has, or undefined when it has none before the program runs.
	private value(expression: LuaExpression, path: string, frame?: Invocation): StaticValue | undefined {
		switch (expression.kind) {
			case LuaSyntaxKind.NumericLiteralExpression: return { kind: 'number', value: expression.value };
			case LuaSyntaxKind.StringLiteralExpression: return { kind: 'string', value: expression.value };
			case LuaSyntaxKind.BooleanLiteralExpression: return { kind: 'boolean', value: expression.value };
			case LuaSyntaxKind.NilLiteralExpression: return NIL;
			case LuaSyntaxKind.FunctionExpression:
				if (frame !== undefined) return undefined;
				return this.functionValue(expression as LuaFunctionExpression, `field:${path}`, path === '' ? this.modulePath : path);
			case LuaSyntaxKind.IdentifierExpression: return this.identifier(expression as LuaIdentifierExpression, frame);
			case LuaSyntaxKind.TableConstructorExpression: return this.table(expression as LuaTableConstructorExpression, path, frame);
			case LuaSyntaxKind.CallExpression: {
				const call = expression as LuaCallExpression;
				const name = requiredModuleName(call, this.semantics);
				return name === undefined ? this.construct(call, path, frame) : this.scope.moduleValue(name, this.semantics.locations.range(call.span));
			}
			case LuaSyntaxKind.MemberExpression: {
				const member = expression as LuaMemberExpression;
				return this.index(member.base, { kind: 'string', value: member.member.name }, frame);
			}
			case LuaSyntaxKind.IndexExpression: {
				const index = expression as LuaIndexExpression;
				const key = this.value(index.index, path, frame);
				return key === undefined || !isStaticKey(key) ? undefined : this.index(index.base, key, frame);
			}
			case LuaSyntaxKind.UnaryExpression: {
				const operand = this.value(expression.operand, path, frame);
				return operand === undefined || !isScalar(operand) ? undefined : evaluateStaticUnaryOperator(expression.operator, operand);
			}
			case LuaSyntaxKind.BinaryExpression: {
				const left = this.value(expression.left, path, frame), right = this.value(expression.right, path, frame);
				return left === undefined || right === undefined || !isScalar(left) || !isScalar(right)
					? undefined : evaluateStaticBinaryOperator(expression.operator, left, right);
			}
			default: return undefined;
		}
	}

	private identifier(expression: LuaIdentifierExpression, frame?: Invocation): StaticValue | undefined {
		const reference = getBoundIdentifierReference(this.semantics, expression);
		if (this.staticStorage) {
			const address = storageAddress(reference);
			if (address) return address;
		}
		if (reference.kind === 'global_access') return this.scope.globalValue(reference.name);
		if (reference.kind === 'parameter') {
			const index = frame!.ctor.parameters.get(reference.id)!;
			return index < frame!.args.length ? frame!.args[index] : NIL;
		}
		return this.symbols.get(reference.id);
	}

	private index(base: LuaExpression, rawKey: StaticKey, frame?: Invocation): StaticValue | undefined {
		const table = this.value(base, '', frame);
		const key = canonicalStaticKey(rawKey);
		if (table === undefined || table.kind !== 'table' || key === undefined) return undefined;
		return table.table.get(key) ?? NIL;
	}

	// lj_parse.c expr_table: positions 1..n, then keyed fields in source order.
	private table(expression: LuaTableConstructorExpression, path: string, frame?: Invocation): StaticValue {
		const table = new ProgramStaticTable();
		(frame === undefined ? this.ownTables : frame.tables).add(table);
		for (const field of expression.fields) {
			if (field.kind === LuaTableFieldKind.Array) {
				const fieldPath = `${path}[${table.array.length + 1}]`;
				table.array.push(this.fieldValue(field.value, fieldPath, frame));
			}
		}
		for (const field of expression.fields) {
			if (field.kind === LuaTableFieldKind.Array) continue;
			let key: StaticKey;
			if (field.kind === LuaTableFieldKind.IdentifierKey) key = { kind: 'string', value: field.name };
			else {
				const value = this.value(field.key, path, frame);
				const canonical = value !== undefined && isStaticKey(value) ? canonicalStaticKey(value) : undefined;
				if (canonical === undefined) {
					throw this.refuse(`Const module '${this.modulePath}' has a key in '${path}' that is not a compile-time value.`, field.key);
				}
				key = canonical;
			}
			table.set(key, this.fieldValue(field.value, key.kind === 'string' ? (path === '' ? key.value : `${path}.${key.value}`) : path, frame));
		}
		return { kind: 'table', table };
	}

	private fieldValue(expression: LuaExpression, path: string, frame?: Invocation): StaticValue {
		const value = this.value(expression, path, frame);
		if (value === undefined) throw this.refuse(`Const module '${this.modulePath}' field '${path}' is not a compile-time value.`, expression);
		return value;
	}
}

/** The source spelling of an assignment base, for names and messages. */
function displayPath(expression: LuaExpression): string {
	switch (expression.kind) {
		case LuaSyntaxKind.IdentifierExpression: return (expression as LuaIdentifierExpression).name;
		case LuaSyntaxKind.MemberExpression: {
			const member = expression as LuaMemberExpression;
			return `${displayPath(member.base)}.${member.member.name}`;
		}
		case LuaSyntaxKind.IndexExpression: return `${displayPath((expression as LuaIndexExpression).base)}[]`;
		default: return '?';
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
	if (getBoundIdentifierReference(semantics, call.callee as LuaIdentifierExpression).id !== null) return undefined;
	if (call.arguments.length !== 1 || call.arguments[0].kind !== LuaSyntaxKind.StringLiteralExpression) {
		throw compileError('require', 'Compile-time require expects exactly one literal module path.', semantics.locations.range(call.span));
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
