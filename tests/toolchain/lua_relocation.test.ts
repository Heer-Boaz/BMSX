import assert from 'node:assert/strict';
import test from 'node:test';
import { buildLuaFileSemanticData } from '../../toolchain/ts/lua/semantic/model';
import { LuaRelocationAnalysis } from '../../toolchain/ts/lua/semantic/relocation';
import { collectVisibleDeclarationsAt, findLuaFunctionScopeAt, findLuaLexicalBindingAt } from '../../toolchain/ts/lua/semantic/scope_query';
import { LuaSyntaxKind, type LuaTableConstructorExpression } from '../../toolchain/ts/lua/syntax/ast';
import { walkLuaAst } from '../../toolchain/ts/lua/syntax/ast/traversal';

const path = 'relocation.lua';

function fixture(source: string, from = 0, to = 1, index = 0) {
	const file = buildLuaFileSemanticData(source, path);
	assert.equal(file.syntaxError, null);
	const tables: LuaTableConstructorExpression[] = [];
	walkLuaAst(file.chunk, node => { if (node.kind === LuaSyntaxKind.TableConstructorExpression) tables.push(node); });
	const field = tables[from].fields[index];
	const target = tables[to];
	const analysis = new LuaRelocationAnalysis(file, file.chunk.locations.range(field.span));
	return { file, tables, field, target, analysis, changes: analysis.getBindingChangesAt(file.chunk.locations.range(target.span).start) };
}

test('scope producers retain actual lexical declarations, not global writes or anonymous table properties', () => {
	const { file, target } = fixture('assigned=1\npublish({ghost=4})\nlocal value=2\nlocal from={value}\nlocal to={assigned=3}', 1, 2);
	assert.deepEqual(file.scopes[0].declarations.map(decl => decl.name), ['value', 'from', 'to']);
	const position = file.chunk.locations.range(target.span).start;
	assert.deepEqual(collectVisibleDeclarationsAt(file, position.line, position.column).map(decl => decl.name), ['from', 'value']);
	assert.equal(findLuaLexicalBindingAt(file, 'assigned', position.line, position.column).kind, 'global');
	assert.equal(findLuaLexicalBindingAt(file, 'ghost', position.line, position.column).kind, 'global');
	assert.ok(file.decls.some(decl => decl.name === 'assigned' && decl.isGlobal), 'global navigation evidence is retained separately');
});

test('destination identity distinguishes equal-valued shadows, local/global changes and initializer visibility', () => {
	for (const [source, fromKind, toKind] of [
		['local value=1\nlocal from={value}\nlocal value=1\nlocal to={}', 'declaration', 'declaration'],
		['local from={value}\nlocal value=1\nlocal to={}', 'global', 'declaration'],
		['do local value=1; local from={value} end\nlocal to={}', 'declaration', 'global'],
		['local to={}\nlocal from={to}', 'declaration', 'global'],
	] as const) {
		const reverse = source.startsWith('local to=');
		const { changes } = fixture(source, reverse ? 1 : 0, reverse ? 0 : 1);
		assert.equal(changes.length, 1, source);
		const change = changes[0];
		assert.ok(change.kind === 'identifier');
		assert.equal(change.from.kind, fromKind);
		assert.equal(change.to.kind, toKind);
		if (change.from.kind === 'declaration' && change.to.kind === 'declaration') {
			assert.notEqual(change.from.declaration.id, change.to.declaration.id);
		}
	}
});

test('different lexical scopes preserve binding identity when the actual free declarations remain visible', () => {
	const { analysis, changes } = fixture('local value=1\ndo local from={value} end\ndo local to={} end');
	assert.equal(analysis.bindings.length, 1);
	assert.deepEqual(changes, []);
});

test('locals, parameters and recursive functions inside a moved callback travel with it; external writes remain dependencies', () => {
	const source = `local outside=1
local from={function(parameter)
	local held=outside
	local function recurse(n) if n>0 then return recurse(n-1) end return parameter+held end
	outside=outside+recurse(1)
	return outside
end}
local outside=2
local to={}`;
	const { analysis, changes } = fixture(source);
	assert.equal(analysis.bindings.length, 1, 'one dependency per actual external binding, not per use');
	assert.equal(changes.length, 1);
	assert.ok(changes[0].kind === 'identifier' && changes[0].reference.name === 'outside');
	const recursive = fixture('local from={function() local recurse<const> = function(n) if n>0 then return recurse(n-1) end return 1 end return recurse(1) end}\nlocal to={}');
	assert.deepEqual(recursive.analysis.bindings, []);
});

test('computed field keys participate; identifier keys and property/method labels do not become free names', () => {
	const { analysis, changes } = fixture('local key=1\nlocal object={}\nlocal from={[key]=object:method(object.property)}\nlocal key=2\nlocal to={}', 1, 2);
	assert.deepEqual(analysis.bindings.map(entry => entry.kind === 'identifier' ? entry.reference.name : '...'), ['key', 'object']);
	assert.equal(changes.length, 1);
	assert.ok(changes[0].kind === 'identifier' && changes[0].reference.name === 'key');
});

test('implicit receivers are method-owned even for unknown global classes, distinct from outer locals and inferred class values', () => {
	const { file, field, target, changes } = fixture('local self=99\nfunction unknown:first() local from={self} end\nfunction unknown:second() local to={} end');
	const binding = findLuaLexicalBindingAt(file, 'self', file.chunk.locations.range(field.span).start.line, file.chunk.locations.range(field.span).start.column);
	assert.equal(binding.kind, 'receiver');
	assert.equal(changes.length, 1);
	assert.ok(changes[0].kind === 'identifier' && changes[0].from.kind === 'receiver' && changes[0].to.kind === 'receiver');
	assert.notEqual(changes[0].from.scope, changes[0].to.scope);
	assert.ok(!collectVisibleDeclarationsAt(file, file.chunk.locations.range(target.span).start.line, file.chunk.locations.range(target.span).start.column).some(decl => decl.name === 'self'));
});

test('self capture follows its declaring method through plain nested functions, but explicit parameters/locals shadow it', () => {
	const same = fixture('function unknown:method() local from={function() return self end}\nlocal to={} end');
	assert.equal(same.analysis.bindings.length, 1);
	assert.deepEqual(same.changes, []);
	for (const shadow of ['local self=7', 'local function nested(self)']) {
		const source = `function unknown:method() local from={function() return self end}\n${shadow}\nlocal to={}\n${shadow.startsWith('local function') ? 'end\n' : ''}end`;
		const { changes } = fixture(source);
		assert.ok(changes[0].kind === 'identifier' && changes[0].from.kind === 'receiver' && changes[0].to.kind === 'declaration');
	}
	const ownParameter = fixture('local from={function(self) return self end}\nlocal to={}');
	assert.deepEqual(ownParameter.analysis.bindings, []);
	const ownMethod = fixture('local from={function() local own={}; function own:run(...) return self,... end return own end}\nlocal to={}', 0, 2);
	assert.deepEqual(ownMethod.analysis.bindings, [], 'a moved callback owns its nested method receiver and varargs');
});

test('varargs use the nearest function scope, not an enclosing variadic function; owned varargs travel with a callback', () => {
	const same = fixture('local function outer(...) do local from={...} end do local to={} end end');
	assert.equal(same.analysis.bindings.length, 1);
	assert.deepEqual(same.changes, []);
	const different = fixture('local function outer(...) local from={...} local function inner() local to={} end end');
	assert.equal(different.changes.length, 1);
	assert.equal(different.changes[0].kind, 'vararg');
	assert.notEqual(findLuaFunctionScopeAt(different.file, different.file.chunk.locations.range(different.field.span).start.line, different.file.chunk.locations.range(different.field.span).start.column),
		findLuaFunctionScopeAt(different.file, different.file.chunk.locations.range(different.target.span).start.line, different.file.chunk.locations.range(different.target.span).start.column));
	const own = fixture('local from={function(...) return ... end}\nlocal to={}');
	assert.deepEqual(own.analysis.bindings, []);
});

test('self and varargs are distinct dependencies even when the same method introduces both', () => {
	const { analysis, target, changes } = fixture('function unknown:first(...) local from={function() return self end, ...} end\nfunction unknown:second(...) local to={} end', 0, 1);
	// The complete constructor expression contains two external bindings.
	const from = analysis.source.chunk.body.get(0)!;
	assert.ok(from.kind === LuaSyntaxKind.FunctionDeclarationStatement);
	const constructor = from.functionExpression.body.body.get(0)!;
	assert.ok(constructor.kind === LuaSyntaxKind.LocalAssignmentStatement);
	const complete = new LuaRelocationAnalysis(analysis.source, analysis.source.chunk.locations.range(constructor.values[0].span));
	assert.deepEqual(complete.bindings.map(binding => binding.kind), ['identifier', 'vararg']);
	assert.equal(changes.length, 1);
	assert.equal(complete.getBindingChangesAt(analysis.source.chunk.locations.range(target.span).start).length, 2);
});
