import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { KeyInputEvent, KeyModifier } from '../../hosts/common/input/text';
import { configureFontVariant } from '../../ide/editor/ui/view/configuration';
import { setFieldText } from '../../ide/editor/ui/inline/text_field';
import { inputFocus, InputFocusScope } from '../../ide/input/focus';
import { pointerCapture } from '../../ide/input/pointer/capture';
import { api } from '../../ide/runtime/overlay_api';
import { SceneAuthoringContext } from '../../ide/workbench/contrib/scene_editor/authoring_context';
import { SceneDetailsControl } from '../../ide/workbench/contrib/scene_editor/details_control';
import { SceneDetailsViewState } from '../../ide/workbench/contrib/scene_editor/details_view';
import { resolveLuaTextFileModel } from '../../ide/workbench/services/working_copy/text_file_model';
import { createSceneSourceFixture } from '../helpers/scene_sources';
import { afterTest } from '../helpers/test_cleanup';

const PREFABS = `local prefab=require('cartlib/world/prefab')
prefab.define({def_id='node2',class=require('cartlib/world/object_2d')})
prefab.define({def_id='root2',class=require('cartlib/world/object_2d')})
prefab.define({def_id='node3',class=require('cartlib/world/object_3d'),transform = { xx = -2, xy = 1, xz = 0, yx = 0.5, yy = 3, yz = 0, zx = 0, zy = 0, zz = 0, ox = 17, oy = 19, oz = 23 }})
prefab.define({def_id='logic',class={}})`;

function fixture(t: TestContext, members: string, prefix = '') {
	configureFontVariant('tiny');
	const source = `local scenes=require('cartlib/world/scene_library')
${prefix}
scenes.register('main',{objects={${members}}})
scenes.register('other',{objects={{member_id='other',definition_id='node2'}}})`;
	const f = createSceneSourceFixture(t, source, 'scene.lua', undefined,
		[['cartlib/world/prefab.lua', 'return {define=function() end}'], ['prefabs.lua', PREFABS]]);
	const document = f.documents.get(f.model), authoring = new SceneAuthoringContext(f.model, f.documents,
		{ document, scene: document.scenes[0], sourceVersion: f.model.version }), view = new SceneDetailsViewState(authoring);
	const scope = new InputFocusScope(Symbol('semantic local position'), inputFocus.workbenchScope), parent = inputFocus.createTarget(null, scope);
	const bounds = { left: 0, top: 0, right: 320, bottom: 240 };
	const command = { isEnabled: () => true, run: () => {} };
	const control = new SceneDetailsControl({
		isEnabled: (id, target) => inputFocus.getCommand(id, target)?.isEnabled() ?? false,
		execute: (id, target) => inputFocus.executeCommand(id, target),
	}, scope, parent, { outline: command, details: command });
	control.setView(view, bounds);
	const select = (index: number) => {
		authoring.refresh(); const document = authoring.document!, scene = authoring.subject!;
		assert.equal(authoring.select(document, f.model.version, { kind: 'member', scene, entry: scene.objects[index], index }), true); control.update();
	};
	const provider = resolveLuaTextFileModel(f.models, f.sources.catalog,
		f.sources.catalog.resolveResource({ contextId: f.model.identity.contextId, path: 'prefabs.lua' })!);
	afterTest(t, () => { control.dispose(); view.dispose(); authoring.dispose(); inputFocus.setTarget(null); pointerCapture.interrupt(false); });
	select(0);
	return { ...f, source, authoring, view, control, select, provider };
}

for (const [definition, members] of [
	['node2', "position={x=offset,y=2}"],
	['node3', "position={x=offset,y=2,z=3}"],
] as const) test(`${definition} retains a proven aliased coordinate as source instead of allowing its replacement`, t => {
	const f = fixture(t, `{member_id='node',definition_id='${definition}',${members}}`, 'local offset<const> = 8');
	const x = f.control.controls[0], y = f.control.controls[1];
	assert.equal(f.authoring.selectedLocalTransform!.ox, 8, 'the pose remains readable');
	assert.equal(x.field.readOnly, true); assert.equal(x.field.focusTarget.focus(), false);
	assert.equal(f.view.properties[0].text, 'offset', 'the source expression is not replaced by its value');
	assert.equal(y.field.readOnly, false);
	assert.equal(f.authoring.captureLocalPosition()!.apply('x', 10), false);
	assert.equal(f.authoring.canTranslateSelectedMember(), false);
	assert.equal(f.authoring.captureTranslation(), undefined);
	setFieldText(y.field, '6', true); assert.equal(y.commit(), true); f.control.update();
	assert.equal(f.model.buffer.getText(), f.source.replace('y=2', 'y=6'));
	assert.ok(f.model.buffer.getText().includes('x=offset'));
	f.model.undo(); assert.equal(f.model.buffer.getText(), f.source); assert.equal(f.model.canUndo, false);
});

test('an aliased complete position remains a source expression and never becomes a replacement table', t => {
	const f = fixture(t, "{member_id='node',definition_id='node2',position=shared}", 'local shared<const> = {x=8,y=2}');
	assert.equal(f.authoring.selectedLocalTransform!.ox, 8);
	assert.equal(f.authoring.captureTranslation(), undefined);
	assert.equal(f.control.controls[0].field.readOnly, true); assert.equal(f.control.controls[1].field.readOnly, true);
	assert.equal(f.authoring.captureLocalPosition()?.apply('x', 10), false);
	assert.ok(f.view.detailsText.some(line => line.text === 'shared'), 'the actual position expression remains visible');
	assert.equal(f.model.buffer.getText(), f.source); assert.equal(f.model.canUndo, false);
});

test('an unproved position remains visible as authored source without inventing an editable pose', t => {
	const f = fixture(t, "{member_id='node',definition_id='node2',position={x=compute(),y=0}}");
	assert.equal(f.authoring.selectedLocalTransform, undefined);
	assert.equal(f.authoring.captureLocalPosition(), undefined); assert.equal(f.authoring.captureTranslation(), undefined);
	assert.equal(f.control.controls[0].field.readOnly, true); assert.equal(f.control.controls[1].field.readOnly, true);
	const content = f.view.detailsText.map(line => line.text).join('');
	assert.ok(content.includes('{x=compute(),y=0}'), 'authored source, not a fabricated position, remains visible');
	assert.equal(f.model.buffer.getText(), f.source); assert.equal(f.model.canUndo, false);
});

test('an omitted coordinate stays editable beside a source expression and preserves inherited values', t => {
	const f = fixture(t, "{member_id='node',definition_id='node2',position={x=offset}}", 'local offset<const> = 8');
	assert.equal(f.control.controls[0].field.readOnly, true); assert.equal(f.control.controls[1].field.readOnly, false);
	setFieldText(f.control.controls[1].field, '6', true); assert.equal(f.control.controls[1].commit(), true); f.control.update();
	assert.ok(f.model.buffer.getText().includes('x=offset'));
	assert.equal(f.authoring.selectedLocalTransform!.ox, 8); assert.equal(f.authoring.selectedLocalTransform!.oy, 6);
	f.model.undo(); assert.equal(f.model.buffer.getText(), f.source); assert.equal(f.model.canUndo, false);
});

test('an explicit nil coordinate can become a numeric instance override without editing its provider', t => {
	const f = fixture(t, "{member_id='node',definition_id='node2',position={x=nil,y=2}}");
	const x = f.control.controls[0]; assert.equal(x.field.readOnly, false);
	setFieldText(x.field, '5', true); assert.equal(x.commit(), true); f.control.update();
	assert.equal(f.model.buffer.getText(), f.source.replace('x=nil', 'x=5'));
	f.model.undo(); assert.equal(f.model.buffer.getText(), f.source);
});

test('a position draft is retired rather than overwriting a newer source expression', t => {
	const f = fixture(t, "{member_id='node',definition_id='node2',position={x=8,y=2}}", 'local offset<const> = 8');
	const x = f.control.controls[0]; assert.equal(x.field.focusTarget.focus(), true); setFieldText(x.field, '9', true);
	const offset = f.model.buffer.getText().indexOf('x=8') + 2;
	f.model.pushEditOperations([{ offset, deleteLength: 1, text: 'offset' }]); f.control.update();
	const after = f.model.buffer.getText();
	assert.equal(x.field.readOnly, true); assert.equal(x.pending, false);
	assert.equal(x.commit(), true); assert.equal(f.model.buffer.getText(), after);
	assert.ok(after.includes('x=offset'));
});

for (const value of [Infinity, -Infinity, NaN] as const) test(`generated Number source remains editable when the value is ${String(value)}`, t => {
	const f = fixture(t, "{member_id='node',definition_id='node2',position={x=8,y=2}}");
	assert.equal(f.authoring.captureLocalPosition()!.apply('x', value), true); f.control.update();
	assert.ok(Object.is(f.authoring.selectedLocalTransform!.ox, value));
	const x = f.control.controls[0]; assert.equal(x.field.readOnly, false);
	setFieldText(x.field, '5', true); assert.equal(x.commit(), true); f.control.update();
	assert.equal(f.authoring.selectedLocalTransform!.ox, 5);
	setFieldText(x.field, '6', true); assert.equal(x.commit(), true); f.control.update();
	assert.equal(f.authoring.selectedLocalTransform!.ox, 6);
	f.model.undo(); f.model.undo(); f.model.undo();
	assert.equal(f.model.buffer.getText(), f.source); assert.equal(f.model.canUndo, false);
});

for (const font of ['tiny', 'msx'] as const) test(`${font} vector layout groups independently editable axes and wraps when narrow`, t => {
	const f = fixture(t, `{member_id='node',definition_id='node3',position={x=1.25,y=2.5,z=3.75}}`);
	configureFontVariant(font);
	const bounds = { left: 0, top: 0, right: 320, bottom: 240 };
	f.control.layout(bounds);
	const [x, y, z] = f.view.properties.map(property => property.contentBounds);
	// This is a focused layout algorithm contract: columns group without overlapping.
	assert.equal(x.top, y.top); assert.equal(y.top, z.top);
	assert.ok(x.right < y.left && y.right < z.left);
	bounds.right = 50; f.control.layout(bounds);
	assert.ok(x.top < y.top && y.top < z.top);
	const field = f.control.controls[1];
	assert.equal(f.control.controls[0].field.focusTarget.focus(), true);
	assert.equal(inputFocus.moveFocus(false), true);
	assert.equal(inputFocus.target, field.field.focusTarget);
	assert.equal(field.field.text, '2.5');
	setFieldText(field.field, '7.125', true);
	assert.equal(field.commit(), true); f.control.update();
	assert.equal(f.authoring.selectedLocalTransform!.oy, 7.125);
	f.model.undo(); f.control.update(); assert.equal(f.model.buffer.getText(), f.source);
});

test('implicit identity is a semantic local position; accepting unchanged values writes nothing', t => {
	const f = fixture(t, `{member_id='node',definition_id='node2'}`), field = f.control.controls[0], version = f.model.version;
	assert.deepEqual(f.view.properties.map(property => property.descriptor.value), [0, 0]);
	assert.equal(field.field.readOnly, false); assert.equal(f.control.controls[2].field.readOnly, true);
	setFieldText(field.field, '0x0', true); assert.equal(field.commit(), true); f.control.update();
	assert.equal(f.model.version, version); assert.equal(f.model.buffer.getText(), f.source); assert.equal(f.model.canUndo, false);
	setFieldText(field.field, '12.5', true); assert.equal(field.commit(), true); f.control.update();
	assert.equal(f.authoring.selectedLocalTransform!.ox, 12.5); assert.equal(f.authoring.selectedLocalTransform!.oy, 0);
	assert.equal(f.provider.buffer.getText(), PREFABS, 'the instance override never rewrites a shared prefab default');
	f.model.undo(); f.control.update(); assert.equal(f.model.buffer.getText(), f.source); assert.equal(f.model.canUndo, false);
	assert.deepEqual(f.view.properties.map(property => property.descriptor.value), [0, 0]);
});

test('inherited 3D origin is editable without discarding the prefab shear, reflection or singular basis', t => {
	const f = fixture(t, `{member_id='node',definition_id='node3'}`), initial = { ...f.authoring.selectedLocalTransform! };
	assert.deepEqual(f.view.properties.map(property => property.descriptor.value), [17, 19, 23]);
	setFieldText(f.control.controls[2].field, '-0.125', true); assert.equal(f.control.controls[2].commit(), true); f.control.update();
	assert.deepEqual(f.authoring.selectedLocalTransform, { ...initial, oz: -0.125 });
	assert.equal(f.provider.buffer.getText(), PREFABS); const changed = f.model.buffer.getText();
	f.model.undo(); f.control.update(); assert.equal(f.model.buffer.getText(), f.source); assert.equal(f.model.canUndo, false);
	f.model.redo(); f.control.update(); assert.equal(f.model.buffer.getText(), changed); assert.equal(f.authoring.selectedLocalTransform!.family, '3d');
});

test('explicit local-axis acceptance changes only that numeric token and keeps parent, basis and comments byte-identical', t => {
	const f = fixture(t, `{member_id='parent',definition_id='node2'},
 {member_id='child',definition_id='node2',parent='parent',transform = { xx = 2, xy = 0.5, yx = -1, yy = 3, ox = 0, oy = 0 },position={x=(12.25),y=-3.5},options={note='untouched'}}`);
	f.select(1); const field = f.control.controls[0];
	setFieldText(field.field, '42.5', true); assert.equal(field.commit(), true); f.control.update();
	assert.equal(f.model.buffer.getText(), f.source.replace('12.25', '42.5'));
	f.model.undo(); f.control.update(); assert.equal(f.model.buffer.getText(), f.source); assert.equal(f.model.canUndo, false);
});

test('a singular parent cannot veto a local-origin edit that needs no world inverse', t => {
	const f = fixture(t, `{member_id='parent',definition_id='node2',transform = { xx = 0, xy = 0, yx = 0, yy = 0, ox = 100, oy = 200 }},
 {member_id='child',definition_id='node2',parent='parent',transform = { xx = 2, xy = 0, yx = 1, yy = 3, ox = 0, oy = 0 },position={x=7,y=8}}`);
	f.select(1); assert.equal(f.authoring.canTranslateSelectedMember(), false);
	assert.deepEqual(f.view.properties.map(property => property.descriptor.value), [7, 8]); assert.equal(f.control.controls[0].field.readOnly, false);
	setFieldText(f.control.controls[0].field, '19', true); assert.equal(f.control.controls[0].commit(), true); f.control.update();
	assert.equal(f.model.buffer.getText(), f.source.replace('x=7', 'x=19'));
	assert.equal(f.authoring.selectedLocalTransform!.ox, 19);
	f.model.undo(); assert.equal(f.model.buffer.getText(), f.source); assert.equal(f.model.canUndo, false);
});

test('Escape cancels a semantic position draft before any default override is materialized', t => {
	const f = fixture(t, `{member_id='node',definition_id='root2'}`), field = f.control.controls[0];
	field.field.focusTarget.focus(); setFieldText(field.field, '73', true);
	inputFocus.handleKeyboard(new KeyInputEvent('Escape', KeyModifier.none));
	assert.equal(field.pending, false); assert.equal(field.field.text, '0'); assert.equal(f.model.buffer.getText(), f.source); assert.equal(f.model.canUndo, false);
});

test('compact pixel readings keep exact fractional drafts and source through focus, cancel and unchanged acceptance', t => {
	const f = fixture(t, `{member_id='node',definition_id='node2',position={x=0.7761194029850,y=8.6567164179104}}`);
	const version = f.model.version, field = f.control.controls[0];
	assert.deepEqual(f.view.properties.map(property => property.text), ['0.78', '8.66']);
	assert.equal(field.field.text, String(Math.fround(0.776119402985)));
	assert.equal(field.field.focusTarget.focus(), true);
	assert.equal(field.pending, false);
	inputFocus.handleKeyboard(new KeyInputEvent('Enter', KeyModifier.none));
	assert.equal(f.model.buffer.getText(), f.source); assert.equal(f.model.version, version); assert.equal(f.model.canUndo, false);
	field.field.focusTarget.focus(); setFieldText(field.field, '9.75', true);
	inputFocus.handleKeyboard(new KeyInputEvent('Escape', KeyModifier.none));
	assert.equal(field.field.text, String(Math.fround(0.776119402985))); assert.equal(field.pending, false);
	field.field.focusTarget.focus(); setFieldText(field.field, '0.7761194029850', true);
	inputFocus.handleKeyboard(new KeyInputEvent('Enter', KeyModifier.none));
	f.control.update();
	assert.equal(f.model.buffer.getText(), f.source); assert.equal(f.model.version, version);
	assert.equal(f.model.dirty, false); assert.equal(f.model.canUndo, false);
});

test('editing a compact pixel reading accepts the entered value rather than restoring hidden precision', t => {
	const f = fixture(t, `{member_id='node',definition_id='node2',position={x=0.7761194029850,y=8.6567164179104}}`);
	const field = f.control.controls[0]; field.field.focusTarget.focus(); setFieldText(field.field, '0.78', true);
	inputFocus.handleKeyboard(new KeyInputEvent('Enter', KeyModifier.none)); f.control.update();
	assert.equal(f.model.buffer.getText(), f.source.replace('0.7761194029850', String(Math.fround(0.78))));
	assert.equal(f.authoring.selectedLocalTransform!.ox, Math.fround(0.78));
	f.model.undo(); f.control.update(); assert.equal(f.model.buffer.getText(), f.source);
});

test('compact 3D readings retain significant small values and expose exact drafts without rounding canonical source', t => {
	const f = fixture(t, `{member_id='node',definition_id='node3',position={x=0.7761194029850,y=8.6567164179104,z=0.0000123456789}}`);
	const position = [0.776119402985, 8.6567164179104, 0.0000123456789];
	assert.equal(f.view.properties.length, position.length);
	f.view.properties.forEach((property, i) => assert.ok(Math.abs(Number(property.text) / position[i] - 1) < 1e-6));
	assert.equal(f.control.controls[0].field.text, String(Math.fround(0.776119402985))); assert.equal(f.model.buffer.getText(), f.source);
	const field = f.control.controls[2]; field.field.focusTarget.focus();
	assert.equal(field.field.text, String(Math.fround(0.0000123456789)));
	inputFocus.handleKeyboard(new KeyInputEvent('Enter', KeyModifier.none)); f.control.update();
	assert.equal(f.model.buffer.getText(), f.source); assert.equal(f.model.canUndo, false);
});

test('two-decimal pixel readings preserve whole-pixel digits and omit insignificant trailing zeros', t => {
	const f = fixture(t, `{member_id='node',definition_id='node2',position={x=1234.56789,y=-8.5}}`);
	assert.deepEqual(f.view.properties.map(property => property.text), ['1234.57', '-8.5']);
	assert.equal(f.control.controls[0].field.text, String(Math.fround(1234.56789))); assert.equal(f.model.buffer.getText(), f.source);
});

for (const font of ['tiny', 'msx'] as const) test(`${font} Details paints compact idle pixels and exact focused drafts without the internal authored heading`, t => {
	const f = fixture(t, `{member_id='node',definition_id='node2',position={x=0.7761194029850,y=8.6567164179104},options={order=7}}`);
	configureFontVariant(font); f.control.update();
	const labels: string[] = [];
	for (const method of ['pushClipRect', 'popClipRect', 'fill_rect', 'fill_rect_color', 'blit_rect'] as const) t.mock.method(api, method, () => {});
	t.mock.method(api, 'blit_text_inline_with_font', text => labels.push(text));
	t.mock.method(api, 'blit_text_inline_span_with_font', (text, start, end) => labels.push(text.slice(start, end)));
	f.control.draw();
	assert.ok(labels.includes('0.78') && labels.includes('8.66'));
	assert.equal(labels.includes(String(Math.fround(0.776119402985))), false);
	// The user explicitly removed this internal heading, not the Order property.
	assert.equal(labels.includes('AUTHORED VALUES'), false); assert.ok(labels.includes('ORDER'));
	f.control.controls[0].field.focusTarget.focus(); labels.length = 0; f.control.draw();
	assert.ok(labels.includes(String(Math.fround(0.776119402985)))); assert.equal(labels.includes('0.78'), false);
	assert.equal(f.model.buffer.getText(), f.source); assert.equal(f.model.canUndo, false);
});

test('stale local-position requests cannot cross source, provider, selection or read-only authority', t => {
	const f = fixture(t, `{member_id='first',definition_id='node2'},{member_id='second',definition_id='node2'}`);
	let request = f.authoring.captureLocalPosition()!; f.select(1); assert.equal(request.apply('x', 10), false);
	request = f.authoring.captureLocalPosition()!;
	f.model.pushEditOperations([{ offset: 0, deleteLength: 0, text: '-- newer source\n' }]);
	assert.equal(request.apply('x', 10), false); f.control.update();
	request = f.authoring.captureLocalPosition()!; f.provider.pushEditOperations([{ offset: 0, deleteLength: 0, text: '-- newer provider\n' }]);
	assert.equal(request.apply('x', 10), false); f.control.update();
	request = f.authoring.captureLocalPosition()!;
	f.model.refreshResource({ ...f.model.resource, source: { ...f.model.resource.source, generated: true } });
	assert.equal(request.apply('x', 10), false); assert.equal(f.control.controls[0].field.readOnly, true);
	f.model.refreshResource({ ...f.model.resource, source: { ...f.model.resource.source, generated: false } });
	assert.equal(f.control.controls[0].field.readOnly, false);
	setFieldText(f.control.controls[0].field, '23', true); assert.equal(f.control.controls[0].commit(), true); f.control.update();
	assert.equal(f.authoring.selectedLocalTransform!.ox, 23);
});

test('unknown/nonspatial prefabs never gain semantic position from an array shape', t => {
	for (const definition of ['missing', 'logic']) {
		const f = fixture(t, `{member_id='node',definition_id='${definition}',position = { x = 17, y = 19 }}`);
		assert.equal(f.view.properties.length, 0); assert.equal(f.authoring.captureLocalPosition(), undefined);
		assert.equal(f.control.controls[0].field.readOnly, true); assert.equal(f.model.buffer.getText(), f.source);
	}
});

test('retained Details fields rebind their editing authority after scope retirement without a source change', t => {
	const f = fixture(t, `{member_id='node',definition_id='node2',position={x=16,y=24}}`);
	const version = f.model.version, field = f.control.controls[0];
	f.control.inputScope.retireContext(); f.control.update();
	assert.equal(f.model.version, version); assert.equal(f.model.buffer.getText(), f.source);
	assert.equal(field.field.focusTarget.focus(), true);
	setFieldText(field.field, '0.7761194029850746', true); assert.equal(field.commit(), true); f.control.update();
	assert.equal(f.authoring.selectedLocalTransform!.ox, Math.fround(0.7761194029850746));
	assert.equal(f.model.version, version + 1);
});

test('retained Details fields renew their request after an unchanged scene gets a new provider generation', t => {
	const f = fixture(t, `{member_id='node',definition_id='node2',position={x=16,y=24}}`);
	const document = f.authoring.document, version = f.model.version, field = f.control.controls[0];
	f.provider.pushEditOperations([{ offset: 0, deleteLength: 0, text: '-- refreshed provider\n' }]);
	f.control.update();
	assert.equal(f.authoring.document, document); assert.equal(f.model.version, version);
	assert.equal(field.field.focusTarget.focus(), true);
	setFieldText(field.field, '0.7761194029850746', true);
	assert.equal(field.commit(), true); f.control.update();
	assert.equal(f.authoring.selectedLocalTransform!.ox, Math.fround(0.7761194029850746));
	assert.equal(f.model.version, version + 1);
});

for (const valid of [true, false]) test(`provider renewal preserves an unchanged ${valid ? 'valid' : 'invalid'} position draft through acceptance`, t => {
	const f = fixture(t, `{member_id='node',definition_id='node2',position={x=16,y=24}}`);
	const field = f.control.controls[0]; field.field.focusTarget.focus();
	setFieldText(field.field, valid ? '12.75' : '-', true);
	f.provider.pushEditOperations([{ offset: 0, deleteLength: 0, text: '-- unrelated semantic generation\n' }]);
	assert.equal(field.commit(), valid); f.control.update();
	assert.equal(field.pending, !valid);
	assert.equal(f.authoring.selectedLocalTransform!.ox, valid ? 12.75 : 16);
	assert.equal(f.model.buffer.getText(), valid ? f.source.replace('x=16', 'x=12.75') : f.source);
});

test('provider renewal preserves an unchanged authored option draft without preserving its expired binding', t => {
	const f = fixture(t, `{member_id='node',definition_id='node2',options={order=7}}`);
	const option = f.control.options.controls[0]; assert.ok(option.kind === 'value');
	const field = option.control; field.field.focusTarget.focus();
	setFieldText(field.field, '9', true);
	f.provider.pushEditOperations([{ offset: 0, deleteLength: 0, text: '-- unrelated semantic generation\n' }]);
	assert.equal(field.commit(), true); f.control.update();
	assert.equal(field.pending, false);
	assert.equal(f.model.buffer.getText(), f.source.replace('order=7', 'order=9'));
});
