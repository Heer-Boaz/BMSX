import { BindingEffect } from '../../toolchain/ts/lua/semantic/binding_uses';
import { createPathModuleBindingsFixture } from '../helpers/lua_semantic_project';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildLuaFileSemanticData, LuaSemanticWorkspace } from '../../toolchain/ts/lua/semantic/model';
import { SourceChangeMap } from '../../toolchain/ts/text/source_changes';
import { semanticAnswers, semanticSnapshot } from '../helpers/semantic_test_harness';

const padding = 'do end\n'.repeat(80);
const body = 'local value = item.field\n'.repeat(80);

function edit(workspace: LuaSemanticWorkspace, offset: number, deletedLength: number, inserted: string) {
	const old = workspace.getFileData('reuse.lua')!;
	const source = old.source.slice(0, offset) + inserted + old.source.slice(offset + deletedLength);
	const updated = workspace.updateFile(old.file, source, SourceChangeMap.unchanged(old.source.length)
		.append([{ offset, deletedLength, insertedLength: inserted.length }]));
	assert.deepEqual(semanticAnswers(workspace.getSnapshot()), semanticAnswers(semanticSnapshot(buildLuaFileSemanticData(source, old.file))));
	return updated;
}

test('body edits skip unchanged sibling subtrees and retain their finished facts', () => {
	const workspace = new LuaSemanticWorkspace(createPathModuleBindingsFixture(['reuse.lua']));
	const source = `local item = { field = 1 }\n${padding}local function changed()\n${body}return item end\n`
		+ `local function retained()\n${body}return function() return item.field end end\nreturn retained()`;
	const old = workspace.updateFile('reuse.lua', source);
	const snapshot = workspace.getSnapshot();
	const answers = semanticAnswers(snapshot);
	const retained = old.functionValueFlows.find(flow => old.decls.find(decl => decl.id === flow.declaration)?.name === 'retained')!;
	const changedOffset = source.indexOf('local value');
	const current = edit(workspace, changedOffset, 0, 'do end; ');
	assert.equal(current.bindingWork.boundFunctions, 1);
	assert.equal(current.bindingWork.reusedFunctions, 2);
	assert.equal(current.functionValueFlows.find(flow => flow.id === retained.id), retained);
	assert.ok(current.bindingWork.visitedExpressions < old.bindingWork.visitedExpressions * 0.6);
	for (const reference of old.refs.filter(ref => old.chunk.locations.offset(ref.span.unit, ref.span.start) > source.indexOf('local function retained')
		&& old.chunk.locations.offset(ref.span.unit, ref.span.start) < old.chunk.locations.offset(retained.expression.span.unit, retained.expression.span.end))) {
		assert.ok(current.refs.includes(reference), 'unchanged subtree references are retained, not rebound');
	}
	const write = current.declarationValues.find(value => value.declId === retained.declaration)!;
	assert.equal(write.source, retained.functionValue, 'parent value producer consumes the retained body identity');
	assert.deepEqual(semanticAnswers(snapshot), answers);
	const undone = edit(workspace, changedOffset, 'do end; '.length, '');
	assert.equal(undone.bindingWork.reusedFunctions, 2);
	assert.deepEqual(semanticAnswers(snapshot), answers);
});

test('leading edits reattach file scopes without visiting retained bodies', () => {
	const workspace = new LuaSemanticWorkspace(createPathModuleBindingsFixture(['reuse.lua']));
	const source = `local item = {}\n${padding}function item:read()\n${body}published = self; return self end\n${padding}`;
	const old = workspace.updateFile('reuse.lua', source);
	const snapshot = workspace.getSnapshot();
	const answers = semanticAnswers(snapshot);
	const current = edit(workspace, 0, 0, '-- inserted\n');
	assert.notEqual(old.scopes[0].id, current.scopes[0].id);
	assert.equal(current.bindingWork.boundFunctions, 0);
	assert.equal(current.bindingWork.reusedFunctions, 1);
	const publication = current.decls.find(decl => decl.name === 'published')!;
	assert.equal(publication.scope, current.scopes[0].id);
	assert.equal(old.decls.find(decl => decl.name === 'published')!.scope, old.scopes[0].id);
	assert.deepEqual(semanticAnswers(snapshot), answers);
});

for (const name of ['future', 'item']) test(`consumed lexical ${name === 'future' ? 'misses' : 'bindings'} invalidate even through nested functions`, () => {
	const workspace = new LuaSemanticWorkspace(createPathModuleBindingsFixture(['reuse.lua']));
	const source = `local item = { field = 1 }\n${padding}local function retained()\n${padding}return function() return ${name}.field end end\n${padding}`;
	const old = workspace.updateFile('reuse.lua', source);
	const expression = old.functionValueFlows[1].expression;
	const insertion = `local ${name} = { field = 2 }\n`;
	const offset = source.indexOf('do end');
	const current = edit(workspace, offset, 0, insertion);
	assert.equal(current.functionValueFlows[1].expression, expression, 'syntax survives but its lexical input changes');
	assert.equal(current.bindingWork.boundFunctions, 2);
	assert.equal(current.bindingWork.reusedFunctions, 0);
	edit(workspace, offset, insertion.length, '');
});

test('unconsumed local insertions do not invalidate retained bodies', () => {
	const workspace = new LuaSemanticWorkspace(createPathModuleBindingsFixture(['reuse.lua']));
	const source = `local item = { field = 1 }\n${padding}local function retained()\n${body}return item end\n${padding}`;
	workspace.updateFile('reuse.lua', source);
	const current = edit(workspace, source.indexOf('do end') + 40 * 'do end\n'.length, 0, 'local unrelated = 2\n');
	assert.equal(current.bindingWork.boundFunctions, 0);
	assert.equal(current.bindingWork.reusedFunctions, 1);
});

test('reused raw bodies receive current builtin projections and preserve prior snapshots', () => {
	const workspace = new LuaSemanticWorkspace(createPathModuleBindingsFixture(['reuse.lua']));
	const source = `local function retained()\n${padding}return setmetatable({}, {}) end\n${padding}`;
	const old = workspace.updateFile('reuse.lua', source);
	assert.equal(old.functionValueFlows[0].assignments.length, 3);
	const current = edit(workspace, source.length, 0, 'setmetatable = replacement\n');
	assert.equal(current.bindingWork.reusedFunctions, 1);
	assert.equal(current.functionValueFlows[0].assignments.length, 0);
	assert.equal(old.functionValueFlows[0].assignments.length, 3);
});

test('independent cold syntax generations and different file owners cannot share cached facts', () => {
	const source = `local function retained()\n${padding}return missing end`;
	const first = buildLuaFileSemanticData(source, 'first.lua');
	const cold = buildLuaFileSemanticData(source, 'first.lua');
	const other = buildLuaFileSemanticData(source, 'second.lua', undefined, first.chunk);
	assert.equal(cold.bindingWork.reusedFunctions, 0);
	assert.equal(other.bindingWork.reusedFunctions, 0);
	assert.notEqual(first.functionValueFlows[0], cold.functionValueFlows[0]);
	assert.ok(other.decls.every(decl => decl.file === 'second.lua'));
});

test('cached lexical writes keep their enclosing storage and body-owned flow', () => {
	const workspace = new LuaSemanticWorkspace(createPathModuleBindingsFixture(['reuse.lua']));
	const source = `local item = {}\n${padding}local function write(input)\n${padding}item = input; item.field = input end\n${padding}`;
	const old = workspace.updateFile('reuse.lua', source);
	const priorWrites = old.declarationValues.filter(write => write.flow !== undefined);
	const current = edit(workspace, source.length, 0, 'local unrelated = 1\n');
	assert.equal(current.bindingWork.reusedFunctions, 1);
	for (const write of priorWrites) assert.ok(current.declarationValues.includes(write));
	assert.equal(current.functionValueFlows[0], old.functionValueFlows[0]);
	assert.equal(current.globalStorageDecls.length, 0);
});

test('loop-bound closures retain unknown numeric reads and nested lexical facts', () => {
	const workspace = new LuaSemanticWorkspace(createPathModuleBindingsFixture(['reuse.lua']));
	const source = `local item = {}\nfor index = 1, 3 do\n${padding}local function read()\n${body}return index end\n${padding}end\n${padding}`;
	const old = workspace.updateFile('reuse.lua', source);
	assert.equal(old.functionValueFlows[0].returns[0].firstValue.root.kind, 'unknown');
	const current = edit(workspace, source.length, 0, 'local unrelated = 1\n');
	assert.equal(current.bindingWork.reusedFunctions, 1);
	assert.equal(current.functionValueFlows[0], old.functionValueFlows[0]);
	assert.equal(current.functionValueFlows[0].returns[0].firstValue.root.kind, 'unknown');
});

test('recursive const closures and explicit self parameters preserve lexical activation', () => {
	const workspace = new LuaSemanticWorkspace(createPathModuleBindingsFixture(['reuse.lua']));
	const source = `local item = {}\n${padding}local recur<const> = function(self)\n${padding}return recur(self) end\nfunction item.read(self)\n${body}return self end\n${padding}`;
	const old = workspace.updateFile('reuse.lua', source);
	const current = edit(workspace, source.length, 0, 'do end\n');
	assert.equal(current.bindingWork.reusedFunctions, 2);
	assert.equal(current.functionValueFlows[0], old.functionValueFlows[0]);
	assert.equal(current.functionValueFlows[1], old.functionValueFlows[1]);
});

test('editing an outer body reuses nested bodies without retaining their previous parent attachment', () => {
	const workspace = new LuaSemanticWorkspace(createPathModuleBindingsFixture(['reuse.lua']));
	const source = `local item = { field = 1 }\n${padding}local function outer()\n${padding}local function inner()\n${body}return item.field end\n${padding}return inner end\n${padding}`;
	const old = workspace.updateFile('reuse.lua', source);
	const inner = old.functionValueFlows[0];
	const outer = old.functionValueFlows[1];
	const before = semanticAnswers(workspace.getSnapshot());
	const offset = source.indexOf('local function outer()') + 'local function outer()\n'.length + 20 * 'do end\n'.length;
	const current = edit(workspace, offset, 0, 'do end; ');
	assert.equal(current.bindingWork.boundFunctions, 1);
	assert.equal(current.bindingWork.reusedFunctions, 1);
	assert.equal(current.functionValueFlows[0], inner);
	assert.notEqual(current.functionValueFlows[1].id, outer.id);
	assert.equal(current.scopeParents.get(inner.id), current.functionValueFlows[1].id);
	assert.equal(old.scopeParents.get(inner.id), outer.id);
	assert.deepEqual(semanticAnswers(semanticSnapshot(old)), before);
});

test('cached descendants propagate lexical misses through every retained ancestor', () => {
	const workspace = new LuaSemanticWorkspace(createPathModuleBindingsFixture(['reuse.lua']));
	const source = `${padding}local function outer()\n${padding}return function()\n${padding}return function() return future.field end end end\n${padding}`;
	const old = workspace.updateFile('reuse.lua', source);
	// First rebind outer while retaining its child: validation itself must
	// register the child's transitive miss as an input of this new outer.
	const offset = source.indexOf('local function outer()') + 'local function outer()\n'.length + 20 * 'do end\n'.length;
	const middle = edit(workspace, offset, 0, 'do end; ');
	assert.equal(middle.bindingWork.boundFunctions, 1);
	assert.equal(middle.bindingWork.reusedFunctions, 2);
	assert.equal(middle.functionValueFlows[0], old.functionValueFlows[0]);
	const current = edit(workspace, 0, 0, 'local future = { field = 1 }\n');
	assert.equal(current.bindingWork.boundFunctions, 3);
	assert.equal(current.bindingWork.reusedFunctions, 0);
});

test('nested raw builtin sites compose using writes outside a reused outer contribution', () => {
	const workspace = new LuaSemanticWorkspace(createPathModuleBindingsFixture(['reuse.lua']));
	const source = `${padding}local function outer()\n${padding}return function() return setmetatable({}, {}) end end\n${padding}`;
	const old = workspace.updateFile('reuse.lua', source);
	const current = edit(workspace, source.length, 0, 'setmetatable = custom\n');
	assert.equal(current.bindingWork.reusedFunctions, 2);
	assert.equal(current.functionValueFlows[0].assignments.length, 0);
	assert.equal(old.functionValueFlows[0].assignments.length, 3);
});

test('moving retained locals into a nested block invalidates captured member scopes', () => {
	const workspace = new LuaSemanticWorkspace(createPathModuleBindingsFixture(['reuse.lua']));
	const source = `do\n${padding}${padding}local item = {}\n${padding}local function inner() item.field = 1 end\n${padding}end`;
	const old = workspace.updateFile('reuse.lua', source);
	const offset = 3 + padding.length;
	const end = source.lastIndexOf('end');
	const updated = source.slice(0, offset) + 'do\n' + source.slice(offset, end) + 'end\n' + source.slice(end);
	const current = workspace.updateFile('reuse.lua', updated, SourceChangeMap.unchanged(source.length).append([
		{ offset, deletedLength: 0, insertedLength: 3 },
		{ offset: end + 3, deletedLength: 0, insertedLength: 4 },
	]));
	assert.deepEqual(semanticAnswers(workspace.getSnapshot()), semanticAnswers(semanticSnapshot(buildLuaFileSemanticData(updated, 'reuse.lua'))));
	assert.equal(current.functionValueFlows[0].expression, old.functionValueFlows[0].expression, 'the function syntax survives the move');
	assert.equal(current.decls.find(decl => decl.name === 'item')!.id, old.decls.find(decl => decl.name === 'item')!.id);
	assert.equal(current.bindingWork.boundFunctions, 1);
	assert.equal(current.decls.find(decl => decl.name === 'field')!.scope, current.decls.find(decl => decl.name === 'item')!.scope);
});

test('nested member publications invalidate when their external lexical scope changes', () => {
	const workspace = new LuaSemanticWorkspace(createPathModuleBindingsFixture(['reuse.lua']));
	const source = `local function outer()\n${padding}local item = {}\nlocal function middle()\nlocal function inner() item.field = 1 end\nreturn inner end\nreturn middle end`;
	const old = workspace.updateFile('reuse.lua', source);
	const current = edit(workspace, source.indexOf('do end'), 0, 'do end; ');
	assert.equal(current.bindingWork.boundFunctions, 3);
	assert.equal(current.bindingWork.reusedFunctions, 0);
	const field = current.decls.find(decl => decl.name === 'field')!;
	assert.notEqual(field.scope, old.decls.find(decl => decl.name === 'field')!.scope);
});

test('reused captures contribute to this revision only, including through a non-reading parent', () => {
	const workspace = new LuaSemanticWorkspace(createPathModuleBindingsFixture(['reuse.lua']));
	const writer = 'item = 5';
	const source = `local item = 1\n${padding}local function parent()\n${padding}return function() ${writer} end end\n${padding}return item`;
	const initial = workspace.updateFile('reuse.lua', source);
	const current = edit(workspace, source.indexOf('do end') + 50, 0, ' ');
	assert.equal(current.bindingWork.reusedFunctions, 2);
	const id = current.decls[0].id;
	for (const flow of current.functionValueFlows) assert.deepEqual([...flow.outer!], [id]);
	const updated = edit(workspace, current.source.indexOf(writer), writer.length, 'return item');
	assert.equal(updated.bindingUses.effects.get(id), BindingEffect.Exposed);
	assert.equal(initial.bindingUses.effects.get(id), BindingEffect.Written | BindingEffect.NestedWrite | BindingEffect.Exposed);
	const cold = buildLuaFileSemanticData(updated.source, updated.file);
	assert.equal(cold.bindingUses.effects.get(cold.decls[0].id), updated.bindingUses.effects.get(id));
});

test('a shadowing edit redirects transitive nested writes without changing retained syntax', () => {
	const workspace = new LuaSemanticWorkspace(createPathModuleBindingsFixture(['reuse.lua']));
	const source = `local x = 1\n${padding}local function parent() return function() x = 2 end end\n${padding}`;
	const first = workspace.updateFile('reuse.lua', source);
	const updated = edit(workspace, source.indexOf('do end'), 0, 'local x = 3\n');
	assert.equal(updated.functionValueFlows[0].expression, first.functionValueFlows[0].expression);
	assert.equal(updated.bindingUses.effects.has(first.decls[0].id), false);
	assert.equal(updated.bindingUses.effects.get(updated.decls[1].id), BindingEffect.Written | BindingEffect.NestedWrite);
	for (const flow of updated.functionValueFlows) assert.deepEqual([...flow.outer!], [updated.decls[1].id]);
});

test('method receivers have distinct lexical homes and only the enclosing method captures its writer', () => {
	const file = buildLuaFileSemanticData(`
		local t = {}
		function t:outer()
			function t:inner() return self end
			return function() self = nil end
		end
	`, 'method.lua');
	const [inner, writer, outer] = file.functionValueFlows;
	const uses = file.bindingUses;
	assert.equal(uses.effects.get(outer.id), BindingEffect.Written | BindingEffect.NestedWrite);
	assert.equal(uses.effects.get(inner.id), BindingEffect.Exposed);
	assert.deepEqual([...writer.outer!], [outer.id]);
	assert.deepEqual([...outer.outer!], [file.decls[0].id]);
	assert.equal(inner.outer, undefined);
});

test('only complete forward groups suppress their initial writes', () => {
	const file = buildLuaFileSemanticData(`
		local a,b
		function a() return b() end
		b = function() a = nil end
		b = nil
		local c,d
		function c() return d() end
		do end
		function d() end
	`, 'forward.lua');
	const uses = file.bindingUses;
	assert.equal(uses.forwardGroups.size, 1);
	assert.deepEqual([...uses.forwardDefinitions.values()].map(fn => fn.name), ['a', 'b']);
	const [a,b,c,d] = file.decls;
	assert.equal(uses.effects.get(a.id), BindingEffect.Written | BindingEffect.NestedWrite);
	assert.equal(uses.effects.get(b.id), BindingEffect.Written | BindingEffect.Exposed);
	assert.equal(uses.effects.get(c.id), BindingEffect.Written);
	assert.equal(uses.effects.get(d.id), BindingEffect.Written | BindingEffect.Exposed);
	assert.equal(file.refs.filter(ref => ref.isWrite).length, 6);
});

test('entry reads and length preserve a private table, stores and receiver arguments expose it', () => {
	const file = buildLuaFileSemanticData(`
		local a,b,c,d,e = {},{},{},{},{}
		a.f()
		b.f = 1
		c[1] = 2
		d:f()
		return function() return #a, a[1], e end
	`, 'tables.lua');
	const [a,...others] = file.decls.slice(0, 5);
	assert.equal(file.bindingUses.effects.has(a.id), false);
	for (const decl of others) assert.equal(file.bindingUses.effects.get(decl.id), BindingEffect.Exposed);
});

test('function bindings distinguish fixed, expanding and conditional returns', () => {
	const file = buildLuaFileSemanticData(`
		local function zero() end
		local function one(p) if p then return nil end return (zero()) end
		local function two(p) if p then return 1,2 else return 3,4 end end
		local function mixed(p) if p then return 1 end end
		local function open(...) return 1, ... end
		local function last(p) if p then return zero() end return 1 end
	`, 'arity.lua');
	assert.deepEqual(file.functionValueFlows.map(flow => flow.resultCount), [0, 1, 2, undefined, undefined, undefined]);
});
