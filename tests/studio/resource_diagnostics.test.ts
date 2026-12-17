import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test, type TestContext } from 'node:test';
import { CodeEditorInput } from '../../ide/workbench/contrib/code_editor/editor_input';
import { EditorTextModelService, editorTextModelService as models } from '../../ide/editor/model/model_service';
import { ResourceDiagnosticsService } from '../../ide/workbench/services/diagnostics/resource_diagnostics';
import type { ProgramCheckEngineFactory } from '../../ide/workbench/services/diagnostics/program_check_engine';
import { registerLuaSourceRecord, type LuaSourceRegistry } from '../../ide/runtime/source_registry';
import { setWorkspaceLuaSourceOverride, deleteWorkspaceLuaSourceOverride } from '../../ide/workspace/cache';
import { VirtualHeadlessClock } from '../../hosts/node/headless/clock';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { admitTestCartridgeContext, createTestBiosRuntimeSourceState } from '../helpers/runtime_sources';
import { createTestProgramCheckEngine } from '../helpers/program_check';
import { createProblemsPanelFixture } from '../helpers/problems_panel';
import { afterTest } from '../helpers/test_cleanup';

// Contract 9, language help: the Problems of open documents. A document's problems are what the
// compiler refuses in its context's program (tests/studio/problems.test.ts checks them against the
// corpus); this file checks when they are computed, published and withdrawn.

const SYSTEM_ROM = readFileSync('dist/system/bmsx-bios.debug.rom');

function fixture(t: TestContext, createEngine: ProgramCheckEngineFactory = createTestProgramCheckEngine, owner: EditorTextModelService = models) {
	const sources = createTestBiosRuntimeSourceState(SYSTEM_ROM);
	const clock = new VirtualHeadlessClock();
	let checks = 0;
	const service = new ResourceDiagnosticsService(owner, sources, clock, PSX_MACHINE_SPEC.ramBytes, () => {
		const engine = createEngine();
		return { check: (check, rom) => { checks++; return engine.check(check, rom); }, dispose: () => engine.dispose() };
	});
	afterTest(t, () => { service.dispose(); owner.clear(); });
	/** A cart project whose entry is program.lua, with these saved files. */
	const project = (contextId: string, files: Readonly<Record<string, string>>): LuaSourceRegistry => {
		const registry: LuaSourceRegistry = { records: [], path2lua: {}, module2lua: {}, entrySourcePath: 'program.lua', projectRootPath: '', can_boot_from_source: true, revision: 0 };
		for (const [path, text] of Object.entries(files)) add(registry, path, text);
		admitTestCartridgeContext(sources.catalog, contextId, registry);
		return registry;
	};
	const open = (contextId: string, path: string, text: string) => owner.retain(sources.catalog.resolveResource({ contextId, path })!, 'lua', text);
	return { service, clock, sources, project, open, checks: () => checks };
}

function add(registry: LuaSourceRegistry, path: string, text: string): void {
	registerLuaSourceRecord(registry, { resid: path, type: 'lua', src: text, base_src: text, base_update_timestamp: 0, source_path: path,
		normalized_source_path: path, module_path: path.slice(0, -4), update_timestamp: 0, generated: false, sourceKind: 'project', program_module: true });
}

const messages = (service: ResourceDiagnosticsService) => service.diagnostics.map(({ model, row, message }) => `${model.identity.path}:${row} ${message}`);

test('open documents get the refusals of their program; other modes are unsupported coverage, not a clean result', async t => {
	const { service, project, open } = fixture(t);
	project('cart', { 'program.lua': 'require("helper")\nreturn missing_entry', 'helper.lua': 'return missing_helper' });
	const program = open('cart', 'program.lua', 'require("helper")\nreturn missing_entry');
	const helper = open('cart', 'helper.lua', 'return missing_helper');
	const yaml = models.retain({ contextLabel: 'Fixture project', sourceFilePath: 'level.yaml', location: { kind: 'workspace' as const, path: 'level.yaml' },
		contextId: 'cart', path: 'level.yaml', source: { type: 'data', resid: 'level' } }, 'yaml', 'level: one');
	assert.equal(service.get(program)!.status, 'pending');
	assert.equal(service.get(yaml)!.status, 'unsupported');
	await service.computePending();
	assert.deepEqual(service.coverage, { ready: 2, pending: 0, unsupported: 1, failed: 0 });
	assert.deepEqual(messages(service), ["program.lua:1 'missing_entry' is not defined.", "helper.lua:0 'missing_helper' is not defined."]);
	for (const diagnostic of service.diagnostics) assert.equal(diagnostic.version, diagnostic.model.version);
	assert.equal(service.get(helper)!.status, 'ready');
});

test('a document outside the program has its syntax checked, and nothing else', async t => {
	const { service, project, open } = fixture(t);
	project('cart', { 'program.lua': 'return 1', 'notes.lua': 'return missing', 'broken.lua': 'local x =' });
	open('cart', 'notes.lua', 'return missing');
	open('cart', 'broken.lua', 'local x =');
	await service.computePending();
	assert.equal(service.diagnostics.length, 1);
	assert.equal(service.diagnostics[0].model.identity.path, 'broken.lua');
});

test('the working copy is checked, unopened modules come from the project, and a source change retires the results', async t => {
	const { service, project, open } = fixture(t);
	const registry = project('cart', { 'program.lua': 'require("provider")\nreturn shared', 'provider.lua': 'shared = 1' });
	const program = open('cart', 'program.lua', 'require("provider")\nreturn shared');
	await service.computePending();
	assert.deepEqual(messages(service), []);
	setWorkspaceLuaSourceOverride(registry, 'provider.lua', 'renamed = 1');
	assert.equal(service.get(program)!.status, 'pending', 'a saved source change retires the context\'s results');
	await service.computePending();
	assert.deepEqual(messages(service), ["program.lua:1 'shared' is not defined."]);
	const provider = open('cart', 'provider.lua', 'shared = 2');
	await service.computePending();
	assert.deepEqual(messages(service), [], 'the working copy shadows the saved source');
	provider.pushEditOperations([{ offset: 0, deleteLength: 6, text: 'other' }]);
	assert.equal(service.get(program)!.status, 'pending', 'an edit of a module retires its dependants\' results at once');
	assert.deepEqual(messages(service), []);
	await service.computePending();
	assert.deepEqual(messages(service), ["program.lua:1 'shared' is not defined."]);
	deleteWorkspaceLuaSourceOverride(registry, 'provider.lua');
});

test('an edit made during a check is not overwritten by that check\'s result', async t => {
	const { service, project, open } = fixture(t);
	project('cart', { 'program.lua': 'return missing' });
	const program = open('cart', 'program.lua', 'return missing');
	const pending = service.computePending();
	program.pushEditOperations([{ offset: 0, deleteLength: program.buffer.length, text: 'return 1' }]);
	await pending;
	const result = service.get(program)!;
	assert.ok(result.status === 'ready' && result.version === program.version);
	assert.deepEqual(result.diagnostics, []);
});

test('contexts are checked apart; repeated reads and visibility changes do not check again', async t => {
	const { service, clock, project, open, checks } = fixture(t);
	project('first', { 'same.lua': 'return missing_first', 'program.lua': 'require("same")' });
	project('second', { 'same.lua': 'return missing_second', 'program.lua': 'require("same")' });
	const first = open('first', 'same.lua', 'return missing_first'), second = open('second', 'same.lua', 'return missing_second');
	await service.computePending();
	const firstResult = service.get(first)!, secondResult = service.get(second)!, count = checks();
	assert.ok(firstResult.status === 'ready' && secondResult.status === 'ready');
	assert.deepEqual(firstResult.byRow.get(0), firstResult.diagnostics);
	assert.notEqual(firstResult.byRow, secondResult.byRow);
	const view = new CodeEditorInput(first), sibling = new CodeEditorInput(first);
	afterTest(t, () => sibling.dispose());
	view.dispose();
	assert.equal(service.get(sibling.workingCopy), firstResult, 'closing a view does not retire the document\'s problems');
	let changes = 0; service.onDidChange(() => changes++);
	for (let index = 0; index < 10; index++) {
		service.setEnabled(true); clock.advance(1000); service.setEnabled(false);
		await service.computePending();
	}
	assert.equal(checks(), count);
	assert.equal(changes, 0);
	first.pushEditOperations([{ offset: 0, deleteLength: first.buffer.length, text: 'return 1' }]);
	assert.equal(service.get(second), secondResult, 'another context keeps its results');
	await service.computePending();
	const fresh = service.get(first)!;
	assert.ok(fresh.status === 'ready');
	assert.deepEqual(fresh.diagnostics, []);
	assert.equal(service.get(second), secondResult);
	models.clear();
	assert.deepEqual(service.coverage, { ready: 0, pending: 0, unsupported: 0, failed: 0 });
});

test('a scheduled check runs while the workbench shows it; after disposal nothing is checked or published', async t => {
	const { service, clock, project, open, checks } = fixture(t);
	project('cart', { 'program.lua': 'return 1' });
	const program = open('cart', 'program.lua', 'return 1');
	service.setEnabled(true); clock.advance(100); service.setEnabled(false); clock.advance(1000);
	assert.equal(checks(), 0, 'hiding cancels the scheduled check');
	assert.equal(service.get(program)!.status, 'pending');
	service.setEnabled(true); clock.advance(1000);
	await service.computePending();
	assert.equal(checks(), 1);
	assert.equal(service.get(program)!.status, 'ready');
	service.dispose(); models.clear();
	const reopened = open('cart', 'program.lua', 'return 1');
	clock.advance(1000);
	assert.equal(service.get(reopened), undefined);
	await assert.rejects(service.computePending(), /disposal/);
});

test('an internal compiler fault is the documents\' failed status, and the next check reports again', async t => {
	const fault = new Error('Internal compiler error: test');
	let failing = true;
	const { service, project, open } = fixture(t, () => {
		const engine = createTestProgramCheckEngine();
		return { check: (check, rom) => failing ? Promise.reject(fault) : engine.check(check, rom), dispose: () => engine.dispose() };
	});
	project('cart', { 'program.lua': 'return missing' });
	const program = open('cart', 'program.lua', 'return missing');
	await service.computePending();
	assert.deepEqual(service.get(program), { status: 'failed', model: program, version: program.version, error: fault });
	assert.equal(service.coverage.failed, 1);
	failing = false;
	program.pushEditOperations([{ offset: program.buffer.length, deleteLength: 0, text: '\n-- retry' }]);
	await service.computePending();
	assert.deepEqual(messages(service), ["program.lua:0 'missing' is not defined."]);
});

test('working copies of another model service are not this workspace\'s sources', async t => {
	const owned = new EditorTextModelService();
	const { service, sources, project, open } = fixture(t, createTestProgramCheckEngine, owned);
	project('cart', { 'program.lua': 'require("provider")\nreturn owned_global', 'provider.lua': 'owned_global = 1' });
	models.retain(sources.catalog.resolveResource({ contextId: 'cart', path: 'provider.lua' })!, 'lua', 'foreign = 1');
	afterTest(t, () => models.clear());
	open('cart', 'program.lua', 'require("provider")\nreturn owned_global');
	await service.computePending();
	assert.deepEqual(messages(service), []);
});

test('a newly opened document cannot move the Problems selection to the first resource', async t => {
	const { service, project, open } = fixture(t), panel = createProblemsPanelFixture(t).controller;
	const unsubscribe = service.onDidChange(() => panel.setDiagnostics(service.diagnostics, service.coverage));
	afterTest(t, unsubscribe);
	project('cart', { 'program.lua': 'require("intro")\nreturn missing_cart', 'intro.lua': 'return missing_intro', 'new.lua': 'return 1' });
	open('cart', 'program.lua', 'require("intro")\nreturn missing_cart'); const intro = open('cart', 'intro.lua', 'return missing_intro');
	await service.computePending(); panel.setSelectionIndex(1);
	assert.ok(panel.selectedDiagnostic!.model === intro);
	const previous = panel.selectedDiagnostic;
	open('cart', 'new.lua', 'return 1');
	assert.ok(service.coverage.pending > 0); assert.equal(service.diagnostics.length, 0);
	assert.equal(panel.selectedDiagnostic, undefined); assert.equal(panel.focusTarget.clipboard!.copy(), null);
	await service.computePending(); const result = service.get(intro)!;
	assert.ok(result.status === 'ready' && panel.selectedDiagnostic === result.diagnostics[0],
		'the fresh result reconnects the selected marker to its new row');
	assert.ok(panel.selectedDiagnostic !== previous); assert.equal(panel.selectedDiagnostic!.version, intro.version);
});
