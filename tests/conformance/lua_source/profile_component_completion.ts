import { createPathModuleBindingsFixture } from '../../helpers/lua_semantic_project';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { buildLuaSemanticFrontendFromSnapshot } from '../../../toolchain/ts/lua/semantic/frontend';
import { buildLuaFileSemanticData, LuaSemanticWorkspace } from '../../../toolchain/ts/lua/semantic/model';

// npx tsx --tsconfig tsconfig.base.json --import ./tests/helpers/test_setup.ts \
//   tests/conformance/lua_source/profile_component_completion.ts <cart> <file in cart> <receiver:method>
// For example: nemesis_s enemies/noot.lua self:mark_for_disposal
const [cart, file, call] = process.argv.slice(2);
assert(cart && file && call?.includes(':'), 'Usage: profile_component_completion.ts <cart> <file in cart> <receiver:method>');
const method = call.slice(call.indexOf(':') + 1);

// The given cart is the corpus. Edits below are in-memory language-service inputs,
// not authoring evidence or changes to the files in the cart.
const sources = ['cartlib', 'machine/bios/res', `carts/${cart}`].flatMap(root =>
	readdirSync(root, { recursive: true }).filter(name => String(name).endsWith('.lua')).map(name => {
		const path = `${root}/${name}`;
		return { path, source: readFileSync(path, 'utf8') };
	}));
const path = `carts/${cart}/${file}`;
const original = sources.find(source => source.path === path)!.source;
const moduleReturn = /^return ([A-Za-z_]\w*)\s*$/m.exec(original);
assert(moduleReturn, `${path} does not return a named module table`);
const sourceUtf16 = sources.reduce((total, source) => total + source.source.length, 0);
const workspace = new LuaSemanticWorkspace(createPathModuleBindingsFixture(sources.map(source => source.path)));
workspace.updateFiles(sources.map(source => buildLuaFileSemanticData(source.source, source.path)));
const samples = [
	['cold', original],
	['edited statement', `local profile_edit<const> = 1\n${original}`],
	['added method', original.replace(moduleReturn[0], `function ${moduleReturn[1]}:unrelated_method() end\n${moduleReturn[0]}`)],
] as const;
for (const [phase, source] of samples) {
	const started = performance.now();
	workspace.updateFile(path, source);
	const snapshot = workspace.getSnapshot();
	const file = buildLuaSemanticFrontendFromSnapshot(snapshot).getFile(path);
	const lines = source.split('\n');
	const line = lines.findIndex(line => line.includes(call));
	assert(line !== -1, `${path} does not call ${call}`);
	const context = file.findMemberCompletionContextAt(line + 1, lines[line].indexOf(call) + call.length - method.length + 1)!;
	const declarations = file.getMemberCompletionDeclarations(context);
	const coldMs = performance.now() - started;
	const names = declarations.map(declaration => declaration.name);
	assert.ok(names.includes(method), `${call} is not offered at its own call site`);
	const metrics = snapshot.symbolResolver.getSemanticQueryMetrics();
	const warmStart = performance.now();
	const warmDeclarations = file.getMemberCompletionDeclarations(context);
	const warmMs = performance.now() - warmStart;
	assert.deepEqual(warmDeclarations, declarations);
	assert.deepEqual(snapshot.symbolResolver.getSemanticQueryMetrics(), metrics);
	console.log(JSON.stringify({ phase, files: sources.length, sourceUtf16,
		coldMs, warmMs, members: names, metrics,
		boundary: 'retained workspace; edit binding, snapshot, lazy query-store and completion; warm query separately; no UI or guest execution' }));
}
