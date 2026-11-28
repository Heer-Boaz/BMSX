import { nativeHeapReference } from '../../helpers/native_heap/reference';
import { inspectStockTableBorder } from '../../../toolchain/ts/firmware/stock_table_border';
import { valuePayload as tableAddressPayload } from '../../../machine/ts/machine/cpu/value';
import { valueInteger, valueNil, numberToHost } from '../../../machine/ts/machine/cpu/value';
import { openScene, editPosition } from './studio_scene_authoring';
import { buildModuleExportSlotName } from '../../../toolchain/ts/lua/module_path';
import { selectMember } from './studio_scene_source';
import { check, type StudioFixture } from './studio_fixture';
import { nemesisTitle, reachNemesisTitle } from './studio_nemesis_navigation';

export async function runStudioNemesisScenes(test: StudioFixture) {
	const { runtime, ide, tasks, harness, guest, press, click, until, runMenuCommand, cycles } = test;
	const world = () => guest.global(buildModuleExportSlotName('cartlib/world/world', []));
	const space = () => guest.formatValue(guest.readStringMember(world(), 'active_space_id'));
	const presentation = () => guest.readStringMember(nemesisTitle(test), 'presentation');
	const member = (name: string) => guest.readStringMember(guest.readStringMember(presentation(), 'members'), name);
	const registered = (id: string) => {
		const registry = guest.global(buildModuleExportSlotName('cartlib/registry', []));
		return guest.readStringMember(guest.readStringMember(registry, '_entries_by_id'), id);
	};
	await until(() => cycles() > runtime.timing.cpuHz * 13, 'boot the shipped Nemesis cart');
	await reachNemesisTitle(test);
	const oldTitle = nemesisTitle(test);
	const originalSelector = member('selector');
	check(guest.readStringMember(originalSelector, 'x') === valueInteger(80), 'unmodified selector starts at its authored position');
	await test.capture?.('title-before');
	await press('ControlRight', 'ShiftRight');
	await runMenuCommand('pause');
	const menu = await openScene(test, 'title');
	await selectMember(test, menu, 1);
	check(menu.view.details.properties[0].descriptor.value === 80, 'visible selector property matches the unmodified game');
	await click(menu.view.details.properties[0].bounds);
	await press('ControlLeft', 'KeyA');
	await press('Digit8'); await press('Digit8'); await press('Enter');
	check(menu.view.details.properties[0].descriptor.value === 88, 'pointer and typing change selector x');
	await press('ControlLeft', 'KeyZ');
	check(menu.view.details.properties[0].descriptor.value === 80, 'ordinary Undo restores authored placement');
	await press('ControlLeft', 'KeyY');
	check(menu.view.details.properties[0].descriptor.value === 88, 'ordinary Redo restores the edit');
	await press('ControlLeft', 'KeyS');
	await until(() => !menu.workingCopy.dirty, 'save title through the product workspace API');
	check(guest.readStringMember(originalSelector, 'x') === valueInteger(80),
		'source editing and saving do not secretly patch a live object');
	await test.capture?.('title-editor');
	const hangar = await openScene(test, 'hangar');
	await selectMember(test, hangar, 1);
	check(hangar.view.details.properties[0].descriptor.value === 48 && hangar.view.details.properties[1].descriptor.value === 129, 'ship has independently editable scene placement');
	for (const [index, keys] of [[0, ['Digit5', 'Digit6']], [1, ['Digit1', 'Digit2', 'Digit5']]] as const) {
		await click(hangar.view.details.properties[index].bounds);
		await press('ControlLeft', 'KeyA');
		for (const key of keys) await press(key);
		await press('Enter');
	}
	await press('ControlLeft', 'KeyS');
	await until(() => !hangar.workingCopy.dirty, 'save hangar through the product workspace API');
	await test.capture?.('hangar-editor');
	await editPosition(test, await openScene(test, 'intro', 2), 1, 0, 44);
	await editPosition(test, await openScene(test, 'story', 4), 1, 1, 148);
	await editPosition(test, await openScene(test, 'end_demo', 3), 1, 1, 10);
	await editPosition(test, await openScene(test, 'gameplay', 6), 3, 0, 88);
	// Stage actors are authored by the YAML map, not scene-library registrations.
	await test.capture?.('gameplay-editor');
	await runMenuCommand('reboot');
	await until(() => tasks.ready && harness.isCartActive() && world() !== valueNil()
		&& inspectStockTableBorder(nativeHeapReference(guest.cpu).gc.tables, tableAddressPayload(guest.readStringMember(world(), '_objects'))) >= 4
		&& !runtime.completionCallPending(), 'Reboot installs the saved scene sources and publishes the root composition');
	check(nemesisTitle(test) !== oldTitle, 'cold reboot created a fresh controller');
	const intro = guest.readStringMember(registered('nemesis_s.intro'), 'presentation');
	check(guest.readStringMember(guest.readStringMember(guest.readStringMember(intro, 'members'), 'logo'), 'x') === valueInteger(44),
		'rebooted intro consumes the separately authored logo placement');
	await press('Space');
	await until(() => space() === 'story'
		&& guest.readStringMember(registered('nemesis_s.story'), 'presentation') !== valueNil()
		&& !runtime.completionCallPending(), 'normal confirm admits the edited story composition');
	const story = guest.readStringMember(registered('nemesis_s.story'), 'presentation');
	check(guest.readStringMember(guest.readStringMember(guest.readStringMember(story, 'members'), 'primary_caption'), 'y') === valueInteger(148),
		'normal story playback consumes the edited caption position');
	await reachNemesisTitle(test);
	check(guest.readStringMember(member('selector'), 'x') === valueInteger(88),
		'the actual rebooted title consumes the edited scene, not the old placement');
	await test.capture?.('title-after');
	await press('Space');
	await until(() => presentation() !== valueNil() && member('ship') !== valueNil(), 'confirmation naturally enters the hangar scene');
	check(guest.readStringMember(member('ship'), 'x') === valueInteger(56)
		&& guest.readStringMember(member('ship'), 'start_y') === valueInteger(125),
		'the actual takeoff uses both edited ship coordinates');
	await until(() => guest.readStringMember(member('ship'), 'y') === valueInteger(69),
		'lift animates relative to edited y=125, reaching 125-56');
	await press('ControlRight', 'ShiftRight');
	await runMenuCommand('pause');
	await press('ControlRight', 'ShiftRight');
	await test.capture?.('hangar-after');
	check(guest.readStringMember(member('ship'), 'x') === valueInteger(56) && guest.readStringMember(member('ship'), 'y') === valueInteger(69),
		'game view displays the authored placement during the takeoff sequence');
	await press('ControlRight', 'ShiftRight');
	await runMenuCommand('pause');
	check(!ide.editor.isActive, 'Run Resume returns directly to gameplay');
	await until(() => space() === 'main', 'takeoff completes into gameplay');
	check(presentation() === valueNil(), 'gameplay releases the presentation scene');
	const player = registered('nemesis_s.player.1');
	check(guest.readStringMember(guest.readStringMember(player, 'start_point'), 'x') === valueInteger(88),
		'player admission and respawn share the edited scene start point');
	const stage = registered('nemesis_s.stage');
	await press('ControlRight', 'ShiftRight');
	await runMenuCommand('pause');
	harness.openLuaSource('title_screen.lua');
	const runtimeSource = harness.getActiveEditorDocument().model;
	runtimeSource.pushEditOperations([{ offset: runtimeSource.buffer.length, deleteLength: 0,
		text: '\n-- Scene workflow: keep playing after a source revision.\n' }]);
	await press('ControlLeft', 'ShiftLeft', 'KeyS');
	await press('Enter');
	await until(() => tasks.ready && !ide.editor.isActive && !ide.debugger.plans.controlActive
		&& !runtime.completionCallPending(), 'Hot Resume retains an already running gameplay scene');
	check(registered('nemesis_s.stage') === stage && registered('nemesis_s.player.1') === player,
		'live source installation preserves the stage and player');
	await until(() => numberToHost(guest.readStringMember(stage, 'actor_spawn_index')) > 1
		&& !runtime.completionCallPending(), 'ordinary play reaches the YAML-authored enemy formation');
	await test.capture?.('gameplay');
	await press('ControlRight', 'ShiftRight');
	await runMenuCommand('pause');
	const reopened = await openScene(test, 'hangar');
	await selectMember(test, reopened, 1);
	check(reopened.view.details.properties[0].descriptor.value === 56 && reopened.view.details.properties[1].descriptor.value === 125,
		'Studio readback after reboot and gameplay retains the saved placement');
	const endDemo = await openScene(test, 'end_demo');
	await selectMember(test, endDemo, 1);
	check(endDemo.view.details.properties[1].descriptor.value === 10, 'end-demo scene edit persists through reboot and gameplay');
	console.info('STUDIO: Nemesis presentation/gameplay authoring, reboot and relative animation PASS');
	return { hostFrames: test.observations.hostFrames, selectorX: 88, shipX: 56, shipY: 69 };
}
