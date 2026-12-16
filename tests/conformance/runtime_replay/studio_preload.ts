import { valuePayload } from '../../../machine/ts/spec/blua32/value';
import { valueInteger } from '../../../machine/ts/machine/cpu/values/value';
import { buildModuleSlotName } from '../../../toolchain/ts/lua/module_path';
import { traceSinkFieldName } from '../../../toolchain/ts/lua/compiler/trace_statement';
import { PRELOAD_TRACE_CHANNELS } from '../../helpers/preload_source_fixture';
import { getTextFileRuntimeSourceStatus } from '../../../ide/workbench/services/working_copy/runtime_source_status';
import { chooseBehavior } from './studio_behavior_picker';
import { type StudioFixture } from './studio_fixture';
import { check } from '../../helpers/studio_driver';

/** Tool-selected initialization survives the ordinary Studio source/install workflow. */
export async function runStudioPreload(test: StudioFixture) {
	const { runtime, ide, harness, guest, press, until, cycles, runMenuCommand, runPaletteCommand, rewind, history, settle } = test;
	await until(() => cycles() > runtime.timing.cpuHz * 13, 'preload: normal BIOS and independent source cart boot');
	await press('ControlRight', 'ShiftRight'); await runMenuCommand('pause');
	const moduleValue = (path: string) => guest.global(buildModuleSlotName(path));
	const registrations = () => guest.readStringMember(moduleValue('game'), 'registrations');
	const observation = moduleValue('observation');
	const recorded = (expectedType: string) => {
		const current = moduleValue('observation');
		const actor = guest.readStringMember(moduleValue('game'), 'actor');
		const bindings = valuePayload(guest.readStringMember(current, 'completed_bindings'));
		const program = guest.cpu.gc.tables.get(bindings, actor);
		const programs = valuePayload(guest.readStringMember(current, 'programs'));
		const capture = guest.cpu.gc.tables.get(programs, program);
		const nodes = guest.readStringMember(capture, 'nodes');
		const types = valuePayload(guest.readStringMember(nodes, 'type'));
		check(guest.readStringMember(capture, 'node_count') === valueInteger(2) && guest.formatValue(guest.cpu.gc.tables.getInteger(types, 1)) === expectedType,
			`preload: actual completed compilation retains ${expectedType}, including erased single-child structure`);
		return program;
	};
	const configuration = () => {
		const image = ide.sources.currentBlua32Media.cartridge!;
		check(JSON.stringify(image.symbols!.metadata.traceStatements) === JSON.stringify(PRELOAD_TRACE_CHANNELS)
			&& JSON.stringify(image.symbols!.metadata.preloadModules) === '["observation"]', 'preload: installed settings survive source rebuild');
		check(![...image.layout.strings.values()].includes(traceSinkFieldName('fixture.tick')),
			'preload: unrelated tick statement remains erased');
	};
	check(registrations() === valueInteger(1), 'preload: first registration occurred before entry');
	recorded('sequence'); configuration();
	await runPaletteCommand('Behavior Lens: Open Behavior Tree (BT)');
	await chooseBehavior(test, 'BT preload.tree');
	await runPaletteCommand('Behavior Tree: Inspect Runtime Instance');
	check(ide.editor.editorParts.activePart.quickInput.visible && ide.editor.editorParts.activePart.quickInput.model.list.rows.length === 1,
		'preload: ordinary Studio inspector attaches late to the actual indexed actor');
	await press('Enter'); await press('Escape');

	harness.openLuaSource('game.lua');
	const model = harness.getActiveEditorDocument().model;
	const position = model.buffer.getText().indexOf("type = 'sequence'") + "type = '".length;
	model.pushEditOperations([{ offset: position, deleteLength: 'sequence'.length, text: 'selector' }]);
	model.pushEditOperations([{ offset: model.buffer.length, deleteLength: 0, text: '\nlocal =\n' }]);
	const beforeFailure = ide.sources.currentBlua32Media, failurePosition = cycles();
	await runPaletteCommand('Run: Reboot'); await press('Enter');
	await until(() => ide.boots.latestOperation?.status === 'rejected', 'preload: invalid source is rejected by the normal compiler');
	check(ide.sources.currentBlua32Media === beforeFailure && cycles() === failurePosition && registrations() === valueInteger(1)
		&& moduleValue('observation') === observation, 'preload: failed compilation neither installs settings nor resets observation');
	recorded('sequence');
	model.undo();
	const reboot = async (expectedType: string, previousObservation: ReturnType<typeof moduleValue>) => {
		const previous = ide.boots.latestOperation;
		await runPaletteCommand('Run: Reboot');
		check(test.ide.editor.actionPrompt.visible, 'preload: changed source goes through Save/Reboot');
		await press('Enter');
		await until(() => ide.boots.latestOperation !== previous && ide.boots.latestOperation?.result != null, 'preload: reboot completes');
		const result = ide.boots.latestOperation!.result!;
		check(result.status === 'reset', 'preload: ' + ('error' in result ? String(result.error) : result.status));
		await until(() => cycles() > runtime.timing.cpuHz * 13, 'preload: new cart runs');
		await press('ControlRight', 'ShiftRight'); await runMenuCommand('pause');
		check(registrations() === valueInteger(1) && moduleValue('observation') !== previousObservation,
			'preload: cold startup creates a new recorder before registration');
		configuration(); recorded(expectedType);
		check(getTextFileRuntimeSourceStatus(ide.sources, model) === 'applied', 'preload: authored source matches the rebooted installation');
	};
	await reboot('selector', observation);
	// Source Undo takes the same boot rebuild path, not merely reuse of existing code.
	const rebootedObservation = moduleValue('observation');
	harness.openLuaSource('game.lua'); await press('ControlLeft', 'KeyZ');
	await reboot('sequence', rebootedObservation);
	// The first BIOS checkpoint can predate registration of the tree.
	const registered = cycles();
	await runMenuCommand('pause');
	await until(() => history.latestCycles > registered + runtime.timing.cpuHz * 2, 'preload: snapshots include the observation tables');
	await press('ControlRight', 'ShiftRight'); await runMenuCommand('pause');
	rewind.seekTo(registered); await settle(); recorded('sequence');
	rewind.seekTo(history.latestCycles); await settle(); recorded('sequence');
	check(getTextFileRuntimeSourceStatus(ide.sources, model) === 'applied', 'preload: rewind retains the installed source revision');
	console.info('STUDIO: preloaded BT compilation, late instance inspection, source Reboot and rewind PASS');
	return { hostFrames: test.observations.hostFrames };
}
