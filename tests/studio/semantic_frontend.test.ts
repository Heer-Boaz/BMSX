import { createPathModuleProjectFixture, createPathModuleBindingsFixture } from '../helpers/lua_semantic_project';
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	buildLuaSemanticFrontend,
	buildLuaSemanticFrontendFromSnapshot,
	type LuaSemanticFrontendFile,
	type LuaSemanticNavigationTarget,
} from '../../toolchain/ts/lua/semantic/frontend';
import { createLuaSemanticFrontendFromSnapshot } from '../../ide/editor/contrib/intellisense/semantic/workspace/index';
import { buildLuaFileSemanticData, LuaSemanticWorkspace } from '../../toolchain/ts/lua/semantic/model';
import { parseLuaChunk, parseLuaChunkWithRecovery } from '../../toolchain/ts/lua/analysis/parse';
import { LuaSyntaxKind } from '../../toolchain/ts/lua/syntax/ast';
import { wholeProgramSymbolAt } from '../helpers/semantic_test_harness';

for (const expression of ['pair()', '...']) test(`const initializer diagnostics respect grouped ${expression}`, () => {
	for (const grouped of [false, true]) {
		const source = `local function pair() return 17, 23 end
local function inspect(...)
 local left, right<const> = ${grouped ? `(${expression})` : expression}
end`;
		const diagnostics = buildLuaSemanticFrontend(...createPathModuleProjectFixture([{ path: 'grouped.lua', source }])).getFile('grouped.lua').diagnostics;
		assert.deepEqual(diagnostics.map(diagnostic => diagnostic.message), grouped
			? ["Constant local 'right' must have an initializer."] : []);
	}
});

test('semantic revisions identify immutable binder facts independently of shared syntax and workspace version numbers', () => {
	const source = 'return { answer = 42 }';
	const parsed = parseLuaChunk(source, 'revision.lua');
	const first = buildLuaFileSemanticData(source, 'revision.lua', parsed);
	const second = buildLuaFileSemanticData(source, 'revision.lua', parsed);
	assert.equal(first.chunk, second.chunk, 'binders consume the retained syntax generation');
	assert.notEqual(first.revision, second.revision, 'a distinct bind has its own fact revision');
	const workspace = new LuaSemanticWorkspace(createPathModuleBindingsFixture(['revision.lua']));
	workspace.updateFiles([first]);
	const initial = workspace.getSnapshot();
	workspace.updateFiles([second]);
	assert.notEqual(workspace.getSnapshot(), initial, 'an explicit new bind publishes its own fact generation');
	assert.equal(workspace.getSnapshot().getFileData('revision.lua'), second);
	assert.equal(initial.getFileData('revision.lua'), first);
	const another = new LuaSemanticWorkspace(createPathModuleBindingsFixture(['revision.lua']));
	another.updateFiles([first]);
	assert.equal(another.getSnapshot().version, initial.version);
	assert.notEqual(another.getSnapshot().revision, initial.revision, 'workspace reset cannot collide with a dependent cache');
});

test('LuaSemanticFrontend rejects host-published machine word globals', () => {
	const source = 'return sys_boot_cart, sys_vdp_stream_base, cart_manifest';
	const frontend = buildLuaSemanticFrontend(...createPathModuleProjectFixture([{ path: 'globals.lua', source }]));
	const diagnostics = frontend.getFile('globals.lua').diagnostics;
	assert.equal(diagnostics.length, 3);
	assert.equal(diagnostics[0].message, `'sys_boot_cart' is not defined.`);
	assert.equal(diagnostics[1].message, `'sys_vdp_stream_base' is not defined.`);
	assert.equal(diagnostics[2].message, `'cart_manifest' is not defined.`);
});

test('LuaSemanticFrontend rejects machine word value constants as implicit runtime globals', () => {
	const source = 'return sys_bus_fault_access_word, irq_vblank, sys_irq_flags, sys_irq_ack, sys_irq_mask';
	const frontend = buildLuaSemanticFrontend(...createPathModuleProjectFixture([{ path: 'abi_constant.lua', source }]));
	const diagnostics = frontend.getFile('abi_constant.lua').diagnostics;
	assert.equal(diagnostics.length, 5);
	assert.equal(diagnostics[0].message, `'sys_bus_fault_access_word' is not defined.`);
	assert.equal(diagnostics[1].message, `'irq_vblank' is not defined.`);
	assert.equal(diagnostics[2].message, `'sys_irq_flags' is not defined.`);
	assert.equal(diagnostics[3].message, `'sys_irq_ack' is not defined.`);
	assert.equal(diagnostics[4].message, `'sys_irq_mask' is not defined.`);
});

test('LuaSemanticFrontend preserves shadowed locals instead of retargeting them to outer const bindings', () => {
	const source = [
		'local outer<const> = 1',
		'local function read_shadow()',
		'\tlocal outer = 2',
		'\touter = outer + 1',
		'\treturn outer',
		'end',
		'return read_shadow()',
	].join('\n');
	const frontend = buildLuaSemanticFrontend(...createPathModuleProjectFixture([{ path: 'shadow.lua', source }]));
	assert.deepEqual(frontend.getFile('shadow.lua').diagnostics, []);
});

test('LuaSemanticFrontend follows compiler scoping for recursive const closures', () => {
	const source = [
		'local recurse<const> = function(value)',
		'\tif value == 0 then',
		'\t\treturn value',
		'\tend',
		'\treturn recurse(value - 1)',
		'end',
		'return recurse(2)',
	].join('\n');
	const frontend = buildLuaSemanticFrontend(...createPathModuleProjectFixture([{ path: 'recursive_const.lua', source }]));
	const recursiveCall = findPosition(source, '\treturn recurse', 'recurse');
	const target = firstNavigationTarget(frontend.getFile('recursive_const.lua'),
		recursiveCall.line,
		recursiveCall.column,
	);

	assert.deepEqual(frontend.getFile('recursive_const.lua').diagnostics, []);
	assert.deepEqual(target.range, {
		path: 'recursive_const.lua',
		start: { line: 1, column: 7 },
		end: { line: 1, column: 13 },
	});
});

test('LuaSemanticFrontend allows direct indexed memory-map access', () => {
	const source = [
		'local base = 0',
		'return mem[base], mem8[base], mem32le[base], memf32le[base]',
	].join('\n');
	const frontend = buildLuaSemanticFrontend(...createPathModuleProjectFixture([{ path: 'mem.lua', source }]));
	assert.deepEqual(frontend.getFile('mem.lua').diagnostics, []);
});

test('LuaSemanticFrontend does not flag member access on call results as undefined globals', () => {
	const source = [
		'local state = { nested = { transition_guards = 1 } }',
		'function state:get_nested()',
		'\treturn self.nested',
		'end',
		'return state:get_nested().transition_guards',
	].join('\n');
	const frontend = buildLuaSemanticFrontend(...createPathModuleProjectFixture([{ path: 'members.lua', source }]));
	assert.deepEqual(frontend.getFile('members.lua').diagnostics, []);
});

test('LuaSemanticFrontend returns every valid definition target', () => {
	const source = [
		'local left<const> = {}',
		'function left:run() end',
		'local right<const> = {}',
		'function right:run() end',
		'local selected<const> = left or right',
		'left:run()',
		'right:run()',
		'selected:run()',
	].join('\n');
	const frontend = buildLuaSemanticFrontend(...createPathModuleProjectFixture([{ path: 'alternatives.lua', source }]));
	const position = findPosition(source, 'selected:run()', 'run');
	const navigation = frontend.getFile('alternatives.lua').findNavigationAt(
		position.line,
		position.column,
	);
	assert.ok(navigation);
	assert.equal(navigation.label, 'selected:run');
	assert.deepEqual(navigation.origin, {
		path: 'alternatives.lua',
		start: position,
		end: { line: position.line, column: position.column + 2 },
	});

	assert.deepEqual(
		navigation.targets.map((target) => target.range.start.line),
		[2, 4],
	);
	const references = frontend.findReferencesByPosition(
		'alternatives.lua',
		position.line,
		position.column,
	);
	assert.ok(references);
	assert.equal(references.label, 'selected:run');
	assert.deepEqual(
		references.targets.map(target => target.range.start.line),
		[2, 4],
	);
	assert.deepEqual(
		references.references.map(reference => frontend.snapshot.getFileData(reference.file)!.chunk.locations.range(reference.span).start.line),
		[6, 7, 8],
	);
});

test('LuaSemanticFrontend treats implicit global writes inside nested scopes as globals', () => {
	const source = [
		'local vdp_stream_base<const> = 0',
		'while true do',
		'\tvdp_stream_cursor = vdp_stream_base',
		'\tlocal used_bytes<const> = vdp_stream_cursor - vdp_stream_base',
		'\tbreak',
		'end',
	].join('\n');
	const frontend = buildLuaSemanticFrontend(...createPathModuleProjectFixture([{ path: 'globalscope.lua', source }]));
	assert.deepEqual(frontend.getFile('globalscope.lua').diagnostics, []);
});

test('LuaSemanticFrontend binds declarations and references to retained syntax identity', () => {
	const source = 'value = 1';
	const path = 'syntax_identity.lua';
	const retainedChunk = parseLuaChunk(source, path).chunk;
	const frontend = buildLuaSemanticFrontend(...createPathModuleProjectFixture([{ path, source, chunk: retainedChunk }]));
	const assignment = retainedChunk.body.get(0)!;
	assert.equal(assignment.kind, LuaSyntaxKind.AssignmentStatement);
	const identifier = assignment.left[0];
	assert.equal(identifier.kind, LuaSyntaxKind.IdentifierExpression);

	const file = frontend.getFile(path);
	const declaration = file.getDeclaration(identifier);
	const reference = file.getReference(identifier);
	assert.ok(declaration);
	assert.ok(reference);
	assert.equal(reference.kind, 'global_access');
	assert.equal(reference.decl, declaration);
	const occurrence = frontend.snapshot.getFileData(path)!.referencesBySyntax.get(identifier)!;
	assert.equal(occurrence.target, declaration.id);
	assert.equal(occurrence.isWrite, true);

	const reparsedAssignment = parseLuaChunk(source, path).chunk.body.get(0)!;
	assert.equal(reparsedAssignment.kind, LuaSyntaxKind.AssignmentStatement);
	const reparsedIdentifier = reparsedAssignment.left[0];
	assert.equal(reparsedIdentifier.kind, LuaSyntaxKind.IdentifierExpression);
	assert.equal(file.getDeclaration(reparsedIdentifier), undefined);
	assert.equal(file.getReference(reparsedIdentifier), undefined);
});

test('LuaSemanticFrontend allows omitted trailing optional arguments for user functions', () => {
	const source = [
		'local function add(a, b, c)',
		'\tif c then',
		'\t\treturn a + b + c',
		'\tend',
		'\treturn a + b',
		'end',
		'return add(1, 2)',
	].join('\n');
	const frontend = buildLuaSemanticFrontend(...createPathModuleProjectFixture([{ path: 'optional_args.lua', source }]));
	assert.deepEqual(frontend.getFile('optional_args.lua').diagnostics, []);
});

test('LuaSemanticFrontend binds method self independently of out-of-scope sibling locals', () => {
	const source = [
		'local t = {}',
		'function t.new()',
		'\tlocal self<const> = {}',
		'\treturn self',
		'end',
		'function t:add_space(space_id)',
		'\treturn self',
		'end',
	].join('\n');
	const parsed = parseLuaChunk(source, 'method_self.lua');
	const frontend = buildLuaSemanticFrontend(...createPathModuleProjectFixture([{ path: 'method_self.lua', source, parsed }]));
	const file = frontend.getFile('method_self.lua');
	const method = parsed.chunk.body.get(2)!;
	assert.equal(method.kind, LuaSyntaxKind.FunctionDeclarationStatement);
	const returnStatement = method.functionExpression.body.body.get(0)!;
	assert.equal(returnStatement.kind, LuaSyntaxKind.ReturnStatement);
	const self = returnStatement.expressions[0];
	assert.equal(self.kind, LuaSyntaxKind.IdentifierExpression);
	const ref = file.getReference(self);
	assert.ok(ref);
	assert.equal(ref.kind, 'implicit_self');
	assert.deepEqual(file.diagnostics, []);
});

test('LuaSemanticFrontend does not treat self as an ambient global outside methods', () => {
	const frontend = buildLuaSemanticFrontend(...createPathModuleProjectFixture([{ path: 'plain_self.lua', source: 'return self' }]));
	const diagnostics = frontend.getFile('plain_self.lua').diagnostics;
	assert.equal(diagnostics.length, 1);
	assert.equal(diagnostics[0].message, `'self' is not defined.`);
});

test('LuaSemanticFrontend resolves navigation targets by lexical scope instead of first textual occurrence', () => {
	const source = [
		'local value = 1',
		'local function outer()',
		'\tlocal value = 2',
		'\treturn value',
		'end',
		'return value',
	].join('\n');
	const frontend = buildLuaSemanticFrontend(...createPathModuleProjectFixture([{ path: 'scope.lua', source }]));
	const file = frontend.getFile('scope.lua');
	const innerPosition = findPosition(source, '\treturn value', 'value');
	const innerTarget = firstNavigationTarget(file, innerPosition.line, innerPosition.column);
	assert.deepEqual(innerTarget.range, {
		path: 'scope.lua',
		start: { line: 3, column: 8 },
		end: { line: 3, column: 12 },
	});
	const outerTarget = firstNavigationTarget(file, 6, 8);
	assert.deepEqual(outerTarget.range, {
		path: 'scope.lua',
		start: { line: 1, column: 7 },
		end: { line: 1, column: 11 },
	});
});

test('LuaSemanticFrontend owns visible declarations and lexical shadowing', () => {
	const lines = [
		'local outer = 1',
		'local function inspect(parameter)',
		'\tlocal retained = parameter',
		'\tdo',
		'\t\tlocal outer = retained',
		'\t\treturn outer',
		'\tend',
		'\treturn retained',
		'end',
		'return outer',
	];
	const frontend = buildLuaSemanticFrontend(...createPathModuleProjectFixture([{ path: 'visible.lua', source: lines.join('\n') }]));
	const file = frontend.getFile('visible.lua');
	const nested = file.getVisibleDeclarationsAt(6, lines[5].length + 1);
	const nestedByName = new Map(nested.map(declaration => [declaration.name, declaration]));

	assert.deepEqual(Array.from(nestedByName.keys()).sort(), [
		'inspect',
		'outer',
		'parameter',
		'retained',
	]);
	assert.equal(file.locations.range(nestedByName.get('outer')!.span).start.line, 5);
	assert.deepEqual(
		file.getVisibleDeclarationsAt(8, lines[7].length + 1)
			.map(declaration => declaration.name)
			.sort(),
		['inspect', 'outer', 'parameter', 'retained'],
	);
	assert.deepEqual(
		file.getVisibleDeclarationsAt(10, lines[9].length + 1)
			.map(declaration => declaration.name)
			.sort(),
		['inspect', 'outer'],
	);
});

test('LuaSemanticFrontend applies local declaration visibility after its initializer', () => {
	const lines = [
		'local value = 1',
		'local function inspect()',
		'\tlocal value = value',
		'\treturn value',
		'end',
	];
	const frontend = buildLuaSemanticFrontend(...createPathModuleProjectFixture([{ path: 'local_effect.lua', source: lines.join('\n') }]));
	const file = frontend.getFile('local_effect.lua');
	const initializerColumn = lines[2].lastIndexOf('value') + 1;
	const initializerValue = file.getVisibleDeclarationsAt(3, initializerColumn)
		.find(declaration => declaration.name === 'value');
	const bodyValue = file.getVisibleDeclarationsAt(4, lines[3].length + 1)
		.find(declaration => declaration.name === 'value');

	assert.equal(file.locations.range(initializerValue!.span).start.line, 1);
	assert.equal(file.locations.range(bodyValue!.span).start.line, 3);
});

test('LuaSemanticFrontend retains parameters and loop variables on blank body lines', () => {
	const source = [
		'local function inspect(parameter)',
		'',
		'end',
		'for index = 1, 3 do',
		'',
		'end',
	].join('\n');
	const frontend = buildLuaSemanticFrontend(...createPathModuleProjectFixture([{ path: 'blank_body.lua', source }]));
	const file = frontend.getFile('blank_body.lua');

	assert.equal(
		file.getVisibleDeclarationsAt(2, 1).some(declaration => declaration.name === 'parameter'),
		true,
	);
	assert.equal(
		file.getVisibleDeclarationsAt(5, 1).some(declaration => declaration.name === 'index'),
		true,
	);
});

test('LuaSemanticFrontend completes an incomplete implicit-self receiver from the retained method scope', () => {
	const lines = [
		'local actor<const> = {}',
		'function actor:blink() end',
		'function actor:update()',
		'\tself.',
		'end',
		'return actor',
	];
	const source = lines.join('\n');
	const parsed = parseLuaChunkWithRecovery(source, 'incomplete_member.lua');
	const workspace = new LuaSemanticWorkspace(createPathModuleBindingsFixture(['incomplete_member.lua']));
	workspace.updateFiles([
		buildLuaFileSemanticData(source, 'incomplete_member.lua', parsed),
	]);
	const frontend = createLuaSemanticFrontendFromSnapshot(workspace.getSnapshot());
	const file = frontend.getFile('incomplete_member.lua');
	const context = file.findMemberCompletionContextAt(4, lines[3].length + 1);

	assert.ok(parsed.syntaxError);
	assert.ok(context);
	assert.equal(context.operator, '.');
	assert.deepEqual(context.namePath, ['self']);
	assert.deepEqual(
		file.getMemberCompletionDeclarations(context).map(member => member.name),
		['blink', 'update'],
	);
});

test('LuaSemanticFrontend completes members on a recovered call-result receiver', () => {
	const lines = [
		'local function build()',
		'\treturn { ready = true, update = function() end }',
		'end',
		'build().',
	];
	const source = lines.join('\n');
	const parsed = parseLuaChunkWithRecovery(source, 'call_result_member.lua');
	const workspace = new LuaSemanticWorkspace(createPathModuleBindingsFixture(['call_result_member.lua']));
	workspace.updateFiles([
		buildLuaFileSemanticData(source, 'call_result_member.lua', parsed),
	]);
	const file = createLuaSemanticFrontendFromSnapshot(workspace.getSnapshot())
		.getFile('call_result_member.lua');
	const column = lines[3].length + 1;
	const context = file.findMemberCompletionContextAt(4, column);

	assert.ok(parsed.syntaxError);
	assert.ok(context);
	assert.equal(context.namePath, undefined);
	assert.deepEqual(
		file.getMemberCompletionDeclarations(context).map(member => member.name),
		['ready', 'update'],
	);
});

test('LuaSemanticFrontend retains a typed method prefix for completion', () => {
	const lines = [
		'local actor<const> = {}',
		'function actor:blink() end',
		'function actor:update()',
		'\tself:bl',
		'end',
		'return actor',
	];
	const source = lines.join('\n');
	const parsed = parseLuaChunkWithRecovery(source, 'method_prefix.lua');
	const workspace = new LuaSemanticWorkspace(createPathModuleBindingsFixture(['method_prefix.lua']));
	workspace.updateFiles([
		buildLuaFileSemanticData(source, 'method_prefix.lua', parsed),
	]);
	const file = createLuaSemanticFrontendFromSnapshot(workspace.getSnapshot())
		.getFile('method_prefix.lua');
	const memberColumn = lines[3].indexOf('bl') + 1;
	const context = file.findMemberCompletionContextAt(4, memberColumn);

	assert.ok(parsed.syntaxError);
	assert.ok(context);
	assert.equal(context.operator, ':');
	assert.deepEqual(
		file.getMemberCompletionDeclarations(context).map(member => member.name),
		['blink', 'update'],
	);
});

test('LuaSemanticFrontend retains BLua pointer-member completion syntax', () => {
	const lines = [
		'local target<const> = { value = 1 }',
		'target->',
	];
	const source = lines.join('\n');
	const parsed = parseLuaChunkWithRecovery(source, 'pointer_member.lua');
	const workspace = new LuaSemanticWorkspace(createPathModuleBindingsFixture(['pointer_member.lua']));
	workspace.updateFiles([
		buildLuaFileSemanticData(source, 'pointer_member.lua', parsed),
	]);
	const file = createLuaSemanticFrontendFromSnapshot(workspace.getSnapshot())
		.getFile('pointer_member.lua');
	const context = file.findMemberCompletionContextAt(2, lines[1].length + 1);

	assert.ok(parsed.syntaxError);
	assert.ok(context);
	assert.equal(context.operator, '->');
	assert.deepEqual(
		file.getMemberCompletionDeclarations(context).map(member => member.name),
		['value'],
	);
});

test('LuaSemanticFrontend completes members from module, nested and prototype definitions, not effects of other functions', () => {
	const usageLines = [
		"local api<const> = require('api')",
		'local base<const> = { inherited = 1 }',
		'local derived<const> = setmetatable({ own = 2 }, { __index = base })',
		'local function extend(target)',
		'\ttarget.added = 3',
		'end',
		'extend(derived)',
		'return api.direct, api.nested.build, derived.own',
	];
	const frontend = buildLuaSemanticFrontend(...createPathModuleProjectFixture([
		{
			path: 'api.lua',
			source: [
				'local api<const> = { direct = 1, nested = { build = 2 } }',
				'return api',
			].join('\n'),
		},
		{ path: 'usage.lua', source: usageLines.join('\n') },
	]));
	const file = frontend.getFile('usage.lua');
	const usage = usageLines[7];
	const direct = file.findMemberCompletionContextAt(8, usage.indexOf('direct') + 1);
	const build = file.findMemberCompletionContextAt(8, usage.indexOf('build') + 1);
	const own = file.findMemberCompletionContextAt(8, usage.indexOf('own') + 1);
	assert.ok(direct);
	assert.ok(build);
	assert.ok(own);

	assert.deepEqual(
		file.getMemberCompletionDeclarations(direct).map(member => member.name),
		['direct', 'nested'],
	);
	assert.deepEqual(
		file.getMemberCompletionDeclarations(build).map(member => member.name),
		['build'],
	);
	// `extend(derived)` writes `added` through another function's parameter;
	// like a language server, completion follows definitions only.
	assert.deepEqual(
		file.getMemberCompletionDeclarations(own).map(member => member.name),
		['inherited', 'own'],
	);
});

test('the whole-program solver follows a callback parameter returned by another function', () => {
	const source = `local function selected(value) return value end
local function dispatch(action, target)
	local callback = selected(action)
	callback(target)
end
local function initialize(value) value.ready = { answer = 42 } end
local function unrelated(value) value.other = true end
local object = {}
dispatch(initialize, object)
return object.ready.answer`;
	const frontend = buildLuaSemanticFrontend(...createPathModuleProjectFixture([{ path: 'callback.lua', source }]));
	const file = frontend.getFile('callback.lua');
	const position = findPosition(source, 'return object.ready.answer', 'answer');
	const target = wholeProgramSymbolAt(frontend.snapshot, 'callback.lua', position.line, position.column);
	assert.ok(target);
	assert.equal(target.range.start.line, 6);
	const receiver = file.findMemberCompletionContextAt(position.line, 'return object.'.length + 1);
	assert.ok(receiver);
	assert.deepEqual(frontend.snapshot.symbolResolver.getWholeProgramMembers(receiver.receiver).map(member => member.name), ['ready']);
	// Interactive navigation follows definitions only: the callback's write is not one.
	assert.equal(firstNavigationTarget(file, position.line, position.column) ?? null, null);
});

test('LuaSemanticFrontend retains repeat locals through the until condition', () => {
	const source = [
		'repeat',
		'\tlocal ready = true',
		'until ready',
	].join('\n');
	const frontend = buildLuaSemanticFrontend(...createPathModuleProjectFixture([{ path: 'repeat_scope.lua', source }]));
	const file = frontend.getFile('repeat_scope.lua');
	const target = firstNavigationTarget(file, 3, 7);

	assert.deepEqual(file.diagnostics, []);
	assert.equal(target?.range.start.line, 2);
});

test('LuaSemanticFrontend keeps table field definitions out of unqualified storage references', () => {
	const source = [
		'bss counter: word',
		'return { counter = counter }',
	].join('\n');
	const frontend = buildLuaSemanticFrontend(...createPathModuleProjectFixture([{ path: 'storage.lua', source }]));
	const file = frontend.getFile('storage.lua');
	const keyTarget = firstNavigationTarget(file, 2, 10);
	assert.deepEqual(keyTarget.range, {
		path: 'storage.lua',
		start: { line: 2, column: 10 },
		end: { line: 2, column: 16 },
	});
	const valueTarget = firstNavigationTarget(file, 2, 20);
	assert.deepEqual(valueTarget.range, {
		path: 'storage.lua',
		start: { line: 1, column: 5 },
		end: { line: 1, column: 11 },
	});
});

test('LuaSemanticFrontend keeps ordinary strings and comments out of identifier navigation', () => {
	const source = [
		'local target = 1',
		'-- target',
		'local text = "target"',
		'return target',
	].join('\n');
	const frontend = buildLuaSemanticFrontend(...createPathModuleProjectFixture([{ path: 'literals.lua', source }]));
	const file = frontend.getFile('literals.lua');
	const commentPosition = findPosition(source, '-- target', 'target');
	const stringPosition = findPosition(source, 'local text = "target"', 'target');
	const livePosition = findPosition(source, 'return target', 'target');
	assert.equal(file.findNavigationAt(commentPosition.line, commentPosition.column), null);
	assert.equal(file.findNavigationAt(stringPosition.line, stringPosition.column), null);
	const liveTarget = firstNavigationTarget(file, livePosition.line, livePosition.column);
	assert.deepEqual(liveTarget.range, {
		path: 'literals.lua',
		start: { line: 1, column: 7 },
		end: { line: 1, column: 12 },
	});
});

test('LuaSemanticFrontend resolves require strings to their target module files', () => {
	const entrySource = [
		'local util<const> = require("lib/util")',
		'return util',
	].join('\n');
	const utilSource = [
		'local m = {}',
		'return m',
	].join('\n');
	const frontend = buildLuaSemanticFrontend(...createPathModuleProjectFixture([
		{ path: 'main.lua', source: entrySource },
		{ path: 'lib/util.lua', source: utilSource },
	]));
	const file = frontend.getFile('main.lua');
	const requirePosition = findPosition(entrySource, 'require("lib/util")', 'lib/util');
	const navigation = file.findNavigationAt(requirePosition.line, requirePosition.column);
	assert.ok(navigation);
	assert.equal(navigation.label, 'lib/util');
	assert.deepEqual(navigation.origin, {
		path: 'main.lua',
		start: { line: requirePosition.line, column: requirePosition.column - 1 },
		end: { line: requirePosition.line, column: requirePosition.column + 'lib/util'.length },
	});
	assert.equal(navigation.targets.length, 1);
	const target = navigation.targets[0];
	assert.deepEqual(target, {
		kind: 'require_module',
		moduleName: 'lib/util',
		range: {
			path: 'lib/util.lua',
			start: { line: 1, column: 1 },
			end: { line: 2, column: 9 },
		},
	});
});

test('LuaSemanticFrontend navigates compiler require syntax unless shadowed lexically', () => {
	const entrySource = [
		'require("lib/util")',
		'local function load(require)',
		'\treturn require("lib/util")',
		'end',
		'require = function(name)',
		'\treturn name',
		'end',
		'local util<const> = require("lib/util")',
	].join('\n');
	const frontend = buildLuaSemanticFrontend(...createPathModuleProjectFixture([
		{ path: 'main.lua', source: entrySource },
		{ path: 'lib/util.lua', source: 'return {}' },
	]));
	const source = frontend.snapshot.getFileData('main.lua');
	assert.ok(source);
	assert.equal(source.moduleReferences.length, 2);
	assert.equal(source.moduleReferences[0].value, 'lib/util');
	assert.deepEqual(source.chunk.locations.range(source.moduleReferences[0].span), {
		path: 'main.lua',
		start: { line: 1, column: 9 },
		end: { line: 1, column: 18 },
	});

	const builtinPosition = findPosition(entrySource, 'require("lib/util")', 'lib/util');
	const shadowedPosition = findPosition(entrySource, '\treturn require("lib/util")', 'lib/util');
	const assignedPosition = findPosition(entrySource, 'local util<const> = require("lib/util")', 'lib/util');
	assert.ok(frontend.getFile('main.lua').findNavigationAt(builtinPosition.line, builtinPosition.column));
	assert.equal(
		frontend.getFile('main.lua').findNavigationAt(shadowedPosition.line, shadowedPosition.column),
		null,
	);
	assert.ok(frontend.getFile('main.lua').findNavigationAt(assignedPosition.line, assignedPosition.column));
});

test('LuaSemanticFrontend can build from immutable analysis snapshots without reparsing source state', () => {
	const workspace = new LuaSemanticWorkspace(createPathModuleBindingsFixture(['main.lua', 'lib/util.lua']));
	const mainSource = [
		'local util<const> = require("lib/util")',
		'return util.answer',
	].join('\n');
	const utilSource = [
		'local m = { answer = 42 }',
		'return m',
	].join('\n');
	workspace.updateFile('main.lua', mainSource);
	workspace.updateFile('lib/util.lua', utilSource);

	const frontend = buildLuaSemanticFrontend(...createPathModuleProjectFixture([
		{ path: 'main.lua', source: mainSource, analysis: workspace.getFileData('main.lua') },
		{ path: 'lib/util.lua', source: utilSource, analysis: workspace.getFileData('lib/util.lua') },
	]));
	const requirePosition = findPosition(mainSource, 'require("lib/util")', 'lib/util');
	const target = firstNavigationTarget(frontend.getFile('main.lua'), requirePosition.line, requirePosition.column);
	assert.deepEqual(target, {
		kind: 'require_module',
		moduleName: 'lib/util',
		range: {
			path: 'lib/util.lua',
			start: { line: 1, column: 1 },
			end: { line: 2, column: 9 },
		},
	});
});

test('workspace semantic frontends are cached per version and remain immutable across updates', () => {
	const workspace = new LuaSemanticWorkspace(createPathModuleBindingsFixture(['main.lua']));
	const initialSource = [
		'local value = 1',
		'return value',
	].join('\n');
	workspace.updateFile('main.lua', initialSource);
	const firstSnapshot = workspace.getSnapshot();
	const first = createLuaSemanticFrontendFromSnapshot(firstSnapshot);
	const firstAgain = createLuaSemanticFrontendFromSnapshot(firstSnapshot);
	assert.equal(first.snapshot, firstSnapshot, 'frontend retains the prepared workspace program');
	assert.equal(first, firstAgain);
	workspace.updateFile('main.lua', initialSource);
	assert.equal(workspace.getSnapshot(), firstSnapshot, 'unchanged source retains the program generation');
	const oldTarget = firstNavigationTarget(first.getFile('main.lua'), 2, 8);
	assert.ok(oldTarget);
	assert.deepEqual(oldTarget.range, {
		path: 'main.lua',
		start: { line: 1, column: 7 },
		end: { line: 1, column: 11 },
	});

	workspace.updateFile('main.lua', [
		'local answer = 1',
		'return answer',
	].join('\n'));
	const second = createLuaSemanticFrontendFromSnapshot(workspace.getSnapshot());
	assert.notEqual(first, second);
	const preservedTarget = firstNavigationTarget(first.getFile('main.lua'), 2, 8);
	const updatedTarget = firstNavigationTarget(second.getFile('main.lua'), 2, 8);
	assert.ok(preservedTarget);
	assert.deepEqual(preservedTarget.range, {
		path: 'main.lua',
		start: { line: 1, column: 7 },
		end: { line: 1, column: 11 },
	});
	assert.ok(updatedTarget);
	assert.deepEqual(updatedTarget.range, {
		path: 'main.lua',
		start: { line: 1, column: 7 },
		end: { line: 1, column: 12 },
	});
});

test('workspace semantic frontend cache follows retained environment identity', () => {
	const workspace = new LuaSemanticWorkspace(createPathModuleBindingsFixture(['main.lua']));
	workspace.updateFile('main.lua', 'return host_value');
	const snapshot = workspace.getSnapshot();
	const environment = { extraGlobalNames: ['host_value'] };
	const first = createLuaSemanticFrontendFromSnapshot(snapshot, environment);
	assert.equal(createLuaSemanticFrontendFromSnapshot(snapshot, environment), first);
	assert.notEqual(
		createLuaSemanticFrontendFromSnapshot(snapshot, { extraGlobalNames: ['host_value'] }),
		first,
	);
});

test('workspace publishes immutable semantic snapshots per version', () => {
	const workspace = new LuaSemanticWorkspace(createPathModuleBindingsFixture(['main.lua']));
	workspace.updateFile('main.lua', [
		'local value = 1',
		'return value',
	].join('\n'));

	const firstSnapshot = workspace.getSnapshot();
	const firstData = firstSnapshot.getFileData('main.lua');
	assert.equal(firstSnapshot.files.length, 1);
	assert.equal(firstSnapshot.files[0], firstData, 'program stores the semantic file record itself');
	assert.equal(firstData.source, [
		'local value = 1',
		'return value',
	].join('\n'));

	workspace.updateFile('main.lua', [
		'local answer = 1',
		'return answer',
	].join('\n'));

	const secondSnapshot = workspace.getSnapshot();
	assert.notEqual(firstSnapshot, secondSnapshot);
	assert.equal(firstSnapshot.getFileData('main.lua'), firstData);
	assert.equal(firstSnapshot.getFileData('main.lua').source, [
		'local value = 1',
		'return value',
	].join('\n'));
	assert.equal(secondSnapshot.getFileData('main.lua').source, [
		'local answer = 1',
		'return answer',
	].join('\n'));
});

test('workspace resolves global receiver members per immutable snapshot without republishing unchanged files', () => {
	const workspace = new LuaSemanticWorkspace(createPathModuleBindingsFixture(['globals.lua', 'usage.lua']));
	workspace.updateFile('globals.lua', [
		'hero = {}',
		'function hero.walk()',
		'\treturn 1',
		'end',
	].join('\n'));
	workspace.updateFile('usage.lua', 'return hero.walk');

	const usageData = workspace.getFileData('usage.lua');
	const firstSnapshot = workspace.getSnapshot();
	const first = createLuaSemanticFrontendFromSnapshot(firstSnapshot);
	const firstTarget = firstNavigationTarget(first.getFile('usage.lua'), 1, 13);
	assert.ok(firstTarget);
	assert.deepEqual(firstTarget.range, {
		path: 'globals.lua',
		start: { line: 2, column: 15 },
		end: { line: 2, column: 18 },
	});

	workspace.updateFile('globals.lua', [
		'hero = {}',
		'function hero.run()',
		'\treturn 1',
		'end',
	].join('\n'));

	const secondSnapshot = workspace.getSnapshot();
	const second = createLuaSemanticFrontendFromSnapshot(secondSnapshot);
	assert.equal(workspace.getFileData('usage.lua'), usageData, 'unchanged file analysis is retained');
	assert.equal(secondSnapshot.files[1], usageData, 'new program retains the unchanged file record identity');
	assert.equal(first.snapshot, firstSnapshot);
	assert.equal(second.snapshot, secondSnapshot);
	const preservedTarget = firstNavigationTarget(first.getFile('usage.lua'), 1, 13);
	const updatedTarget = firstNavigationTarget(second.getFile('usage.lua'), 1, 13);
	assert.ok(preservedTarget);
	assert.deepEqual(preservedTarget.range, {
		path: 'globals.lua',
		start: { line: 2, column: 15 },
		end: { line: 2, column: 18 },
	});
	assert.equal(updatedTarget, null);
});

test('workspace rebinds direct global lookups immutably across updates', () => {
	const workspace = new LuaSemanticWorkspace(createPathModuleBindingsFixture(['globals.lua', 'usage.lua']));
	workspace.updateFile('globals.lua', 'hero = 1');
	workspace.updateFile('usage.lua', 'return hero');

	const first = createLuaSemanticFrontendFromSnapshot(workspace.getSnapshot());
	const firstTarget = firstNavigationTarget(first.getFile('usage.lua'), 1, 8);
	assert.ok(firstTarget);
	assert.deepEqual(firstTarget.range, {
		path: 'globals.lua',
		start: { line: 1, column: 1 },
		end: { line: 1, column: 4 },
	});

	workspace.updateFile('globals.lua', 'villain = 1');

	const second = createLuaSemanticFrontendFromSnapshot(workspace.getSnapshot());
	const preservedTarget = firstNavigationTarget(first.getFile('usage.lua'), 1, 8);
	const updatedTarget = firstNavigationTarget(second.getFile('usage.lua'), 1, 8);
	assert.ok(preservedTarget);
	assert.deepEqual(preservedTarget.range, {
		path: 'globals.lua',
		start: { line: 1, column: 1 },
		end: { line: 1, column: 4 },
	});
	assert.equal(updatedTarget, null);
});

test('LuaSemanticFrontend provides one incoming-call layer and groups call sites by caller', () => {
	const source = [
		'local function target() end',
		'local function direct()',
		'\ttarget()',
		'\ttarget()',
		'end',
		'local function indirect()',
		'\tdirect()',
		'end',
	].join('\n');
	const frontend = buildLuaSemanticFrontend(...createPathModuleProjectFixture([{ path: 'calls.lua', source }]));
	const targetPosition = findPosition(source, 'local function target', 'target');
	const target = frontend.findSymbolsByPosition('calls.lua', targetPosition.line, targetPosition.column);
	assert.ok(target);

	const directCalls = frontend.provideIncomingCalls(target.targets[0].id);
	assert.equal(directCalls.length, 1);
	assert.equal(directCalls[0].from.kind, 'symbol');
	assert.equal(directCalls[0].from.label, 'direct');
	assert.deepEqual(
		directCalls[0].fromRanges.map(range => range.start.line),
		[3, 4],
	);
	if (directCalls[0].from.kind !== 'symbol') {
		assert.fail('direct caller must resolve to its function declaration');
	}

	const indirectCalls = frontend.provideIncomingCalls(directCalls[0].from.symbolId);
	assert.equal(indirectCalls.length, 1);
	assert.equal(indirectCalls[0].from.label, 'indirect');
	assert.deepEqual(
		indirectCalls[0].fromRanges.map(range => range.start.line),
		[7],
	);
});

test('LuaSemanticFrontend provides one outgoing-call layer and groups call sites by callee', () => {
	const source = [
		'local function target() end',
		'local function direct()',
		'\ttarget()',
		'\ttarget()',
		'end',
		'local function indirect()',
		'\tdirect()',
		'end',
	].join('\n');
	const frontend = buildLuaSemanticFrontend(...createPathModuleProjectFixture([{ path: 'calls.lua', source }]));
	const indirectPosition = findPosition(source, 'local function indirect', 'indirect');
	const indirect = frontend.findSymbolsByPosition('calls.lua', indirectPosition.line, indirectPosition.column);
	assert.ok(indirect);

	const directCalls = frontend.provideOutgoingCalls(indirect.targets[0].id);
	assert.equal(directCalls.length, 1);
	assert.equal(directCalls[0].to.label, 'direct');
	assert.deepEqual(directCalls[0].fromRanges.map(range => range.start.line), [7]);

	const targetCalls = frontend.provideOutgoingCalls(directCalls[0].to.symbolId);
	assert.equal(targetCalls.length, 1);
	assert.equal(targetCalls[0].to.label, 'target');
	assert.deepEqual(targetCalls[0].fromRanges.map(range => range.start.line), [3, 4]);
});

test('LuaSemanticFrontend outgoing calls exclude nested callable bodies', () => {
	const source = [
		'local function outer_target() end',
		'local function nested_target() end',
		'local function outer()',
		'\touter_target()',
		'\tlocal function nested()',
		'\t\tnested_target()',
		'\tend',
		'end',
	].join('\n');
	const frontend = buildLuaSemanticFrontend(...createPathModuleProjectFixture([{ path: 'nested.lua', source }]));
	const outer = frontend.findSymbolsByPosition('nested.lua', 3, 16);
	assert.ok(outer);

	const calls = frontend.provideOutgoingCalls(outer.targets[0].id);
	assert.deepEqual(calls.map(call => call.to.label), ['outer_target']);
});

test('LuaSemanticFrontend retains recursive calls as incoming call sites', () => {
	const source = [
		'local function recurse(value)',
		'\tif value > 0 then',
		'\t\treturn recurse(value - 1)',
		'\tend',
		'end',
	].join('\n');
	const frontend = buildLuaSemanticFrontend(...createPathModuleProjectFixture([{ path: 'recursive_calls.lua', source }]));
	const target = frontend.findSymbolsByPosition('recursive_calls.lua', 1, 16);
	assert.ok(target);

	const calls = frontend.provideIncomingCalls(target.targets[0].id);
	assert.equal(calls.length, 1);
	assert.equal(calls[0].from.label, 'recurse');
	assert.equal(calls[0].fromRanges[0].start.line, 3);
});

test('LuaSemanticFrontend classifies member and method calls at the reference producer', () => {
	const source = [
		'local target = {}',
		'function target.member() end',
		'function target:method() end',
		'local function caller()',
		'\tlocal member = target.member',
		'\ttarget.member()',
		'\ttarget:method()',
		'end',
	].join('\n');
	const frontend = buildLuaSemanticFrontend(...createPathModuleProjectFixture([{ path: 'member_calls.lua', source }]));
	const memberPosition = findPosition(source, 'function target.member', 'member');
	const methodPosition = findPosition(source, 'function target:method', 'method');
	const member = frontend.findSymbolsByPosition('member_calls.lua', memberPosition.line, memberPosition.column);
	const method = frontend.findSymbolsByPosition('member_calls.lua', methodPosition.line, methodPosition.column);
	assert.ok(member);
	assert.ok(method);

	const memberCalls = frontend.provideIncomingCalls(member.targets[0].id);
	const methodCalls = frontend.provideIncomingCalls(method.targets[0].id);
	assert.equal(memberCalls.length, 1);
	assert.equal(methodCalls.length, 1);
	assert.equal(memberCalls[0].from.label, 'caller');
	assert.equal(methodCalls[0].from.label, 'caller');
	assert.deepEqual(memberCalls[0].fromRanges.map(range => range.start.line), [6]);
	assert.deepEqual(methodCalls[0].fromRanges.map(range => range.start.line), [7]);

	const memberCallPosition = findPosition(source, '\ttarget.member()', 'member');
	const methodCallPosition = findPosition(source, '\ttarget:method()', 'method');
	assert.equal(
		frontend.findSymbolsByPosition('member_calls.lua', memberCallPosition.line, memberCallPosition.column)?.label,
		'target.member',
	);
	assert.equal(
		frontend.findSymbolsByPosition('member_calls.lua', methodCallPosition.line, methodCallPosition.column)?.label,
		'target:method',
	);
});

test('LuaSemanticFrontend incoming calls follow bound inherited methods without same-name guesses', () => {
	const baseSource = [
		'local base<const> = {}',
		'base.__index = base',
		'function base:spawn() end',
		'return base',
	].join('\n');
	const derivedSource = [
		"local base<const> = require('base')",
		'local derived<const> = {}',
		'derived.__index = derived',
		'setmetatable(derived, { __index = base })',
		'function derived.new()',
		'\treturn setmetatable({}, derived)',
		'end',
		'return derived',
	].join('\n');
	const usageSource = [
		"local derived<const> = require('derived')",
		'local unrelated<const> = {}',
		'function unrelated:spawn() end',
		'local function inherited_call()',
		'\tlocal value<const> = derived.new()',
		'\tvalue:spawn()',
		'end',
		'local function unrelated_calls(value)',
		'\tunrelated:spawn()',
		'\tvalue:spawn()',
		'end',
	].join('\n');
	const frontend = buildLuaSemanticFrontend(...createPathModuleProjectFixture([
		{ path: 'base.lua', source: baseSource },
		{ path: 'derived.lua', source: derivedSource },
		{ path: 'usage.lua', source: usageSource },
	]));
	const target = frontend.findSymbolsByPosition('base.lua', 3, 15);
	assert.ok(target);
	assert.equal(
		frontend.findSymbolsByPosition('usage.lua', 10, 8),
		null,
		'an unbound same-name call does not acquire a target from query order',
	);

	const first = frontend.provideIncomingCalls(target.targets[0].id);
	const firstMetrics = frontend.snapshot.symbolResolver.getSemanticQueryMetrics();
	const second = frontend.provideIncomingCalls(target.targets[0].id);
	const secondMetrics = frontend.snapshot.symbolResolver.getSemanticQueryMetrics();
	assert.deepEqual(first, second, 'the retained CallFacts are stable across repeated queries');
	assert.equal(
		secondMetrics.callFactPasses,
		firstMetrics.callFactPasses,
		'a repeated incoming expansion is a CallFacts cache hit',
	);
	assert.equal(first.length, 1);
	assert.equal(first[0].from.label, 'inherited_call');
	assert.deepEqual(first[0].fromRanges.map(range => range.start.line), [6]);
	assert.equal(
		frontend.findSymbolsByPosition('usage.lua', 10, 8),
		null,
		'an unbound same-name call remains unresolved after the call graph is retained',
	);
	const caller = frontend.findSymbolsByPosition('usage.lua', 4, 16);
	assert.ok(caller);
	const outgoing = frontend.provideOutgoingCalls(caller.targets[0].id);
	assert.equal(outgoing.length, 2);
	assert.deepEqual(outgoing.map(call => call.to.label), ['base.spawn', 'derived.new']);
	assert.deepEqual(outgoing.map(call => call.fromRanges[0].start.line), [6, 5]);
});

test('LuaSemanticFrontend retains dynamic lifecycle CallFacts for both hierarchy directions', () => {
	const hostSource = [
		'local host<const> = {}',
		'host.__index = host',
		'function host.new() return setmetatable({}, host) end',
		'function host:add(extension)',
		'\textension.owner = self',
		'\textension:on_attach()',
		'end',
		'return host',
	].join('\n');
	const controllerSource = [
		'local controller<const> = {}',
		'controller.__index = controller',
		'function controller.new() return setmetatable({}, controller) end',
		'function controller:on_attach() self.owner.controller = self end',
		'return controller',
	].join('\n');
	const noiseSource = [
		'local noise<const> = {}',
		'noise.__index = noise',
		'function noise:on_attach() end',
		'return noise',
	].join('\n');
	const mainSource = [
		"local host<const> = require('host')",
		"local controller<const> = require('controller')",
		'local owner<const> = host.new()',
		'owner:add(controller.new())',
	].join('\n');
	const frontend = buildLuaSemanticFrontend(...createPathModuleProjectFixture([
		{ path: 'host.lua', source: hostSource },
		{ path: 'controller.lua', source: controllerSource },
		{ path: 'noise.lua', source: noiseSource },
		{ path: 'main.lua', source: mainSource },
	]));
	const lifecycle = frontend.findSymbolsByPosition('controller.lua', 4, 21);
	const hostAdd = frontend.findSymbolsByPosition('host.lua', 4, 15);
	assert.ok(lifecycle);
	assert.ok(hostAdd);

	const incoming = frontend.provideIncomingCalls(lifecycle.targets[0].id);
	const retainedPasses = frontend.snapshot.symbolResolver.getSemanticQueryMetrics().callFactPasses;
	assert.equal(incoming.length, 1);
	assert.equal(incoming[0].from.label, 'host.add');
	assert.deepEqual(incoming[0].fromRanges.map(range => range.start.line), [6]);
	const outgoing = frontend.provideOutgoingCalls(hostAdd.targets[0].id);
	assert.equal(outgoing.length, 1);
	assert.equal(outgoing[0].to.label, 'controller.on_attach');
	assert.deepEqual(outgoing[0].fromRanges.map(range => range.start.line), [6]);
	frontend.provideIncomingCalls(lifecycle.targets[0].id);
	frontend.provideOutgoingCalls(hostAdd.targets[0].id);
	assert.equal(
		frontend.snapshot.symbolResolver.getSemanticQueryMetrics().callFactPasses,
		retainedPasses,
		'repeated hierarchy expansion reads the retained dynamic CallFacts',
	);
});

test('LuaSemanticFrontend provides nested multiline signature help from parser-owned argument lists', () => {
	const source = [
		'local function combine(first, second, third) return first end',
		'combine(',
		'\t1,',
		'\tmath.max(2, 3),',
		'\t4',
		')',
	].join('\n');
	const frontend = buildLuaSemanticFrontend(...createPathModuleProjectFixture([{ path: 'signature.lua', source }]));
	const outer = frontend.provideSignatureHelp('signature.lua', 4, 16);
	assert.ok(outer);
	assert.equal(outer.signatures[0].label, 'combine(first, second, third)');
	assert.equal(outer.activeParameter, 1);
	assert.deepEqual(outer.applicableRange, {
		path: 'signature.lua',
		start: { line: 2, column: 8 },
		end: { line: 6, column: 1 },
	});

	const nested = frontend.provideSignatureHelp('signature.lua', 4, 15);
	assert.ok(nested);
	assert.equal(nested.signatures[0].label, 'math.max(x, ...)');
	assert.equal(nested.activeParameter, 1);
	assert.deepEqual(nested.signatures[0].parameters, [
		{ start: 9, end: 10 },
		{ start: 12, end: 15 },
	]);
});

test('LuaSemanticFrontend projects Lua receiver semantics into method and dot-call signatures', () => {
	const source = [
		'local target<const> = {}',
		'function target:method(value, delay) end',
		'function target.function_style(receiver, value) end',
		'target:method(',
		'target.method(target,',
		'target:function_style(',
	].join('\n');
	const workspace = new LuaSemanticWorkspace(createPathModuleBindingsFixture(['receiver.lua']));
	workspace.updateFile('receiver.lua', source);
	const frontend = buildLuaSemanticFrontendFromSnapshot(workspace.getSnapshot());

	const method = frontend.provideSignatureHelp('receiver.lua', 4, 15);
	assert.ok(method);
	assert.equal(method.signatures[0].label, 'target:method(value, delay)');
	assert.equal(method.activeParameter, 0);

	const dot = frontend.provideSignatureHelp('receiver.lua', 5, 22);
	assert.ok(dot);
	assert.equal(dot.signatures[0].label, 'target.method(self, value, delay)');
	assert.equal(dot.activeParameter, 1);

	const colon = frontend.provideSignatureHelp('receiver.lua', 6, 23);
	assert.ok(colon);
	assert.equal(colon.signatures[0].label, 'target:function_style(value)');
	assert.equal(colon.activeParameter, 0);
});

test('LuaSemanticFrontend selects among exact dynamic signature targets without same-name guesses', () => {
	const source = [
		'local left<const> = {}',
		'function left:run(value) end',
		'local right<const> = {}',
		'function right:run(value, delay) end',
		'local selected<const> = left or right',
		'selected:run(1, 2)',
	].join('\n');
	const frontend = buildLuaSemanticFrontend(...createPathModuleProjectFixture([{ path: 'overloads.lua', source }]));
	const hint = frontend.provideSignatureHelp('overloads.lua', 6, 18);
	assert.ok(hint);
	assert.deepEqual(
		hint.signatures.map(signature => signature.label),
		['selected:run(value)', 'selected:run(value, delay)'],
	);
	assert.equal(hint.activeSignature, 1);
	assert.equal(hint.activeParameter, 1);
});

test('LuaSemanticFrontend follows module values to table-field function signatures', () => {
	const moduleSource = [
		'local module<const> = {',
		'\trun = function(target, value) return value end,',
		'}',
		'return module',
	].join('\n');
	const usageSource = [
		"local module<const> = require('module')",
		'module.run(target, ',
	].join('\n');
	const workspace = new LuaSemanticWorkspace(createPathModuleBindingsFixture(['module.lua', 'usage.lua']));
	workspace.updateFile('module.lua', moduleSource);
	workspace.updateFile('usage.lua', usageSource);
	const frontend = buildLuaSemanticFrontendFromSnapshot(workspace.getSnapshot());
	const hint = frontend.provideSignatureHelp('usage.lua', 2, 20);
	assert.ok(hint);
	assert.equal(hint.signatures[0].label, 'module.run(target, value)');
	assert.equal(hint.activeParameter, 1);
});

test('LuaSemanticFrontend follows callable aliases exported through a global module table', () => {
	const librarySource = [
		'local execute<const> = function(first, second) return first end',
		'return { execute = execute }',
	].join('\n');
	const workspace = new LuaSemanticWorkspace(createPathModuleBindingsFixture(['library.lua', 'boot.lua', 'usage.lua']));
	workspace.updateFile('library.lua', librarySource);
	workspace.updateFile('boot.lua', "library = require('library')");
	workspace.updateFile('usage.lua', 'library.execute(1, ');
	const frontend = buildLuaSemanticFrontendFromSnapshot(workspace.getSnapshot());
	const hint = frontend.provideSignatureHelp('usage.lua', 1, 20);

	assert.ok(hint);
	assert.equal(hint.signatures[0].label, 'library.execute(first, second)');
	assert.equal(hint.activeParameter, 1);
});

test('LuaSemanticFrontend resolves string-indexed table functions without path reconstruction in the provider', () => {
	const source = [
		'local api<const> = {',
		'\trun = function(first, second) return first + second end,',
		'}',
		"api['run'](1, ",
	].join('\n');
	const workspace = new LuaSemanticWorkspace(createPathModuleBindingsFixture(['indexed_call.lua']));
	workspace.updateFile('indexed_call.lua', source);
	const frontend = buildLuaSemanticFrontendFromSnapshot(workspace.getSnapshot());
	const hint = frontend.provideSignatureHelp('indexed_call.lua', 4, 15);
	assert.ok(hint);
	assert.equal(hint.signatures[0].label, 'api.run(first, second)');
	assert.equal(hint.activeParameter, 1);
});

test('LuaSemanticFrontend retains signature help while the current call is incomplete', () => {
	const source = [
		'local function apply(target, value) return value end',
		'apply(target, ',
	].join('\n');
	const workspace = new LuaSemanticWorkspace(createPathModuleBindingsFixture(['incomplete.lua']));
	workspace.updateFile('incomplete.lua', source);
	const frontend = buildLuaSemanticFrontendFromSnapshot(workspace.getSnapshot());
	const hint = frontend.provideSignatureHelp('incomplete.lua', 2, 15);
	assert.ok(hint);
	assert.equal(hint.signatures[0].label, 'apply(target, value)');
	assert.equal(hint.activeParameter, 1);
});

test('LuaSemanticFrontend does not replace a shadowing callable with a builtin signature', () => {
	const source = [
		'local load<const> = function() end',
		'load()',
	].join('\n');
	const frontend = buildLuaSemanticFrontend(...createPathModuleProjectFixture([{ path: 'shadow_builtin.lua', source }]));
	const hint = frontend.provideSignatureHelp('shadow_builtin.lua', 2, 6);
	assert.ok(hint);
	assert.equal(hint.signatures[0].label, 'load()');
	assert.deepEqual(frontend.getFile('shadow_builtin.lua').diagnostics, []);
});

test('LuaSemanticFrontend provides semantic hover from resolved declarations and builtin descriptors', () => {
	const source = [
		'local target<const> = {}',
		'function target:run(value, delay) return value end',
		'target:run(1, 2)',
		'math.max(1, 2)',
	].join('\n');
	const frontend = buildLuaSemanticFrontend(...createPathModuleProjectFixture([{ path: 'hover.lua', source }]));
	const methodPosition = findPosition(source, 'target:run(1, 2)', 'run');
	const method = frontend.provideHover('hover.lua', methodPosition.line, methodPosition.column);
	assert.ok(method);
	assert.deepEqual(method.contents, [{ label: '(method) target:run(value, delay)' }]);
	assert.deepEqual(method.applicableRange, {
		path: 'hover.lua',
		start: methodPosition,
		end: { line: methodPosition.line, column: methodPosition.column + 2 },
	});

	const builtinPosition = findPosition(source, 'math.max(1, 2)', 'max');
	const builtin = frontend.provideHover('hover.lua', builtinPosition.line, builtinPosition.column);
	assert.ok(builtin);
	assert.deepEqual(builtin.contents, [{ label: '(builtin) math.max(x, ...)' }]);

	const declaration = frontend.provideHover('hover.lua', 1, 7);
	assert.ok(declaration);
	assert.deepEqual(declaration.contents, [{ label: '(constant) target' }]);
});

test('LuaSemanticFrontend preserves every exact hover target without same-name inference', () => {
	const source = [
		'local left<const> = {}',
		'function left:run(value) end',
		'local right<const> = {}',
		'function right:run(value, delay) end',
		'local selected<const> = left or right',
		'selected:run(1, 2)',
	].join('\n');
	const frontend = buildLuaSemanticFrontend(...createPathModuleProjectFixture([{ path: 'hover_targets.lua', source }]));
	const position = findPosition(source, 'selected:run(1, 2)', 'run');
	const hover = frontend.provideHover('hover_targets.lua', position.line, position.column);
	assert.ok(hover);
	assert.deepEqual(hover.contents, [
		{ label: '(method) left:run(value)' },
		{ label: '(method) right:run(value, delay)' },
	]);
});

test('LuaSemanticFrontend follows exported function values for hover signatures', () => {
	const source = [
		'local run<const> = function(first, ...) return first end',
		'exported = { run = run }',
		'exported.run(1, 2)',
	].join('\n');
	const frontend = buildLuaSemanticFrontend(...createPathModuleProjectFixture([{ path: 'hover_export.lua', source }]));
	const position = findPosition(source, 'exported.run(1, 2)', 'run');
	const hover = frontend.provideHover('hover_export.lua', position.line, position.column);
	assert.ok(hover);
	assert.deepEqual(hover.contents, [
		{ label: '(function) exported.run(first, ...)' },
	]);
});

test('LuaSemanticFrontend hover signatures follow definitions through aliases and member paths', () => {
	const source = [
		'local run<const> = function(first, ...) return first end',
		'exported = { run = run }',
		'local lib<const> = {}',
		'function lib.go(value) end',
		'lib.alias = lib.go',
		'local alias<const> = exported.run',
		'local indirect<const> = lib.alias',
		'return alias, indirect',
	].join('\n');
	const frontend = buildLuaSemanticFrontend(...createPathModuleProjectFixture([{ path: 'hover_alias.lua', source }]));
	const aliasPosition = findPosition(source, 'return alias, indirect', 'alias');
	assert.deepEqual(frontend.provideHover('hover_alias.lua', aliasPosition.line, aliasPosition.column)?.contents, [
		{ label: '(function) alias(first, ...)' },
	]);
	const indirectPosition = findPosition(source, 'return alias, indirect', 'indirect');
	assert.deepEqual(frontend.provideHover('hover_alias.lua', indirectPosition.line, indirectPosition.column)?.contents, [
		{ label: '(function) indirect(value)' },
	]);
});

test('LuaSemanticFrontend hover signatures keep every file defining a global member', () => {
	const first = ['shared = {}', 'function shared.run(first) end'].join('\n');
	const second = ['function shared.run(second) end', 'local alias<const> = shared.run', 'return alias'].join('\n');
	const frontend = buildLuaSemanticFrontend(...createPathModuleProjectFixture([{ path: 'first.lua', source: first }, { path: 'second.lua', source: second }]));
	const position = findPosition(second, 'return alias', 'alias');
	const labels = frontend.provideHover('second.lua', position.line, position.column)?.contents.map(content => content.label).sort();
	assert.deepEqual(labels, ['(function) alias(first)', '(function) alias(second)']);
});

test('LuaSemanticFrontend hover signatures follow required module exports', () => {
	const library = ['local util<const> = {}', 'function util.go(value) end', 'return util'].join('\n');
	const main = ["local util<const> = require('lib/util')", 'local go<const> = util.go', "local direct<const> = require('lib/util').go", 'return go, direct'].join('\n');
	const frontend = buildLuaSemanticFrontend(...createPathModuleProjectFixture([{ path: 'lib/util.lua', source: library }, { path: 'main.lua', source: main }]));
	for (const name of ['go', 'direct']) {
		const position = findPosition(main, 'return go, direct', name);
		assert.deepEqual(frontend.provideHover('main.lua', position.line, position.column)?.contents, [
			{ label: `(function) ${name}(value)` },
		]);
	}
});

test('LuaSemanticFrontend hover on a call-result binding does not start the may-call solver', () => {
	const source = [
		'local class<const> = {}',
		'function class.new() return setmetatable({}, { __index = class }) end',
		'function class:run() end',
		'local instance<const> = class.new()',
		'instance:run()',
	].join('\n');
	const frontend = buildLuaSemanticFrontend(...createPathModuleProjectFixture([{ path: 'hover_instance.lua', source }]));
	const position = findPosition(source, 'instance:run()', 'instance');
	assert.deepEqual(frontend.provideHover('hover_instance.lua', position.line, position.column)?.contents, [
		{ label: '(constant) instance' },
	]);
	assert.equal(frontend.snapshot.symbolResolver.getSemanticQueryMetrics().instantiatedCalls, 0);
});

test('LuaSemanticFrontend provides debugger expressions only for static Lua access paths', () => {
	const source = [
		'local target<const> = { value = 1 }',
		'function target:run() return self.value end',
		'target:run()',
		'target.value = 2',
		'return make_target().value',
	].join('\n');
	const frontend = buildLuaSemanticFrontend(...createPathModuleProjectFixture([{ path: 'evaluate.lua', source }]));
	const methodPosition = findPosition(source, 'target:run()', 'run');
	assert.deepEqual(
		frontend.provideEvaluatableExpression('evaluate.lua', methodPosition.line, methodPosition.column),
		{
			expression: 'target.run',
			range: {
				path: 'evaluate.lua',
				start: methodPosition,
				end: { line: methodPosition.line, column: methodPosition.column + 2 },
			},
		},
	);

	const fieldPosition = findPosition(source, 'target.value = 2', 'value');
	assert.equal(
		frontend.provideEvaluatableExpression('evaluate.lua', fieldPosition.line, fieldPosition.column)?.expression,
		'target.value',
	);
	const dynamicPosition = findPosition(source, 'return make_target().value', 'value');
	assert.equal(
		frontend.provideEvaluatableExpression('evaluate.lua', dynamicPosition.line, dynamicPosition.column),
		null,
	);
});

test('LuaSemanticFrontend does not rewrite non-identifier table keys into debugger paths', () => {
	const source = [
		'local target<const> = {}',
		'target["valid"] = 1',
		'target["not-valid"] = 2',
		'target["end"] = 3',
	].join('\n');
	const frontend = buildLuaSemanticFrontend(...createPathModuleProjectFixture([{ path: 'evaluate_keys.lua', source }]));
	const validKey = findPosition(source, 'target["valid"]', 'valid');
	const invalidKey = findPosition(source, 'target["not-valid"]', 'not-valid');
	const keywordKey = findPosition(source, 'target["end"]', 'end');
	assert.equal(
		frontend.provideEvaluatableExpression('evaluate_keys.lua', validKey.line, validKey.column)?.expression,
		'target.valid',
	);
	assert.equal(
		frontend.provideEvaluatableExpression('evaluate_keys.lua', invalidKey.line, invalidKey.column),
		null,
	);
	assert.equal(
		frontend.provideEvaluatableExpression('evaluate_keys.lua', keywordKey.line, keywordKey.column),
		null,
	);
});

function firstNavigationTarget(
	file: LuaSemanticFrontendFile,
	line: number,
	column: number,
): LuaSemanticNavigationTarget | null {
	const navigation = file.findNavigationAt(line, column);
	if (!navigation) {
		return null;
	}
	assert.ok(navigation.targets.length <= 1, 'expected at most one navigation target');
	return navigation.targets[0];
}

function findPosition(source: string, lineFragment: string, needle: string): { line: number; column: number } {
	const fragmentOffset = source.indexOf(lineFragment);
	if (fragmentOffset === -1) {
		throw new Error(`Unable to find '${lineFragment}'.`);
	}
	let lineEndOffset = fragmentOffset;
	while (lineEndOffset < source.length && source.charCodeAt(lineEndOffset) !== 10) {
		lineEndOffset += 1;
	}
	const needleOffset = source.indexOf(needle, fragmentOffset);
	if (needleOffset === -1 || needleOffset >= lineEndOffset) {
		throw new Error(`Unable to find '${needle}' inside '${lineFragment}'.`);
	}
	let line = 1;
	let lineOffset = 0;
	for (let offset = 0; offset < needleOffset; offset += 1) {
		if (source.charCodeAt(offset) === 10) {
			line += 1;
			lineOffset = offset + 1;
		}
	}
	return {
		line,
		column: needleOffset - lineOffset + 1,
	};
}
