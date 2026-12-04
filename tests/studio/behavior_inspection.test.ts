import { TEST_CARTRIDGE_CONTEXT_IDS } from '../helpers/runtime_sources';
import { resourceIdentityKey } from '../../ide/common/resource';
import { buildResourceLuaSemanticFixtureFile, createResourceModuleProjectFixture } from '../helpers/lua_semantic_project';
import assert from 'node:assert/strict';
import test from 'node:test';
import { EditorTextModel } from '../../ide/editor/model/text_model';
import { buildLuaSemanticWorkspaceSnapshot } from '../../toolchain/ts/lua/semantic/model';
import { buildBehaviorSourceDocument } from '../../ide/workbench/contrib/behavior_lens/recognizer';
import { createBehaviorLensViewState } from '../../ide/workbench/contrib/behavior_lens/view_model';
import { buildBehaviorInspection } from '../../ide/workbench/contrib/behavior_lens/inspection';
import { readLuaSourceRange } from '../../ide/language/lua/source_edits';
import { uppercaseOutsideStrings } from '../../ide/common/text';
import { EditorFont } from '../../ide/editor/ui/view/font';
import { editorViewState } from '../../ide/editor/ui/view/state';

const API_MODULES = ['cartlib/fsm/library'];

function fixture(authoredInitial = false) {
	const source = `local machines<const> = require('cartlib/fsm/library')
local callback<const> = function(owner)
 if owner.ready then return '../active' end
 return nil
end
machines.register('fixture.inspect', {
 ${authoredInitial ? "initial = 'idle'," : ''}
 states = {
  idle = { transition_guards = { can_enter = function(owner) return owner.enabled end }, update = callback },
  active = { update = callbacks.dynamic },
 }
})`;
	editorViewState.font = new EditorFont('tiny');
	const model = new EditorTextModel({ contextLabel: 'Fixture project', sourceFilePath: undefined, location: { kind: 'generated' as const, path: 'source_owned.lua' }, contextId: TEST_CARTRIDGE_CONTEXT_IDS[0], path: 'source_owned.lua', source: { type: 'lua', resid: 'independent', generated: true } }, 'lua', source);
	const document = buildBehaviorSourceDocument(model.resource, buildLuaSemanticWorkspaceSnapshot(...createResourceModuleProjectFixture([buildResourceLuaSemanticFixtureFile(source, model.resource)], API_MODULES)));
	const view = createBehaviorLensViewState(document, model, 'state-graph', assert.fail);
	view.selectionState.restore(document.definitions[0].rowKey, view.selectionState.selected);
	return { model, view };
}

test('FSM inspection keeps guards, full callback/return evidence and actual file ranges off the cards', () => {
	const { model, view } = fixture();
	const idle = view.source.nodes.find(node => node.kind === 'state' && node.label === 'idle')!;
	view.selectionState.select({ kind: 'node', rowKey: idle.rowKey });
	const items = buildBehaviorInspection(view);
	for (const item of items) if (item.source !== undefined) {
		assert.equal(item.source!.range.path, resourceIdentityKey({ contextId: TEST_CARTRIDGE_CONTEXT_IDS[0], path: 'source_owned.lua' }));
		assert.equal(item.value, uppercaseOutsideStrings(readLuaSourceRange(model.buffer, item.source!.range)));
	}
	assert.equal(model.readOnly, true, 'read-only authored documents still support full inspection');
	assert.equal(model.version, 1); assert.equal(model.dirty, false); assert.equal(model.canUndo, false);
});

test('FSM inspection offers entry navigation only for an authored initial field', () => {
	for (const authoredInitial of [false, true]) {
		const { model, view } = fixture(authoredInitial);
		view.selectionState.select({ kind: 'node', rowKey: view.selectionState.definitionRowKey! });
		const entries = buildBehaviorInspection(view).flatMap(({ source }) =>
			source?.stateSelection?.kind === 'state-entry' ? [readLuaSourceRange(model.buffer, source.range)] : []);
		assert.deepEqual(entries, authoredInitial ? ["initial = 'idle'"] : []);
		assert.equal(model.version, 1);
		assert.equal(model.dirty, false);
	}
});
