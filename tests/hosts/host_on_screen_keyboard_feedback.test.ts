import assert from 'node:assert/strict';
import test from 'node:test';
import { HostOnScreenKeyboard } from '../../hosts/common/host_on_screen_keyboard';
import { OnScreenKeyboard } from '../../hosts/common/input/on_screen_keyboard';
import { OnScreenKeyboardCommand, NATIVE_KEYBOARD_PAGES, ON_SCREEN_KEY_INDEX_BY_CODE } from '../../hosts/common/input/on_screen_keyboard_keys';
import { Input } from '../../hosts/common/input/manager';
import { hidKeyUsageForCode } from '../../hosts/common/input/hid_keys';
import { VirtualHeadlessClock } from '../../hosts/node/headless/clock';
import { createInputControllerSnapshot } from '../../machine/ts/machine/devices/input/contracts';
import { beginHeadlessHost2D, renderHeadlessHost2DEntry } from '../../machine/ts/render/headless/host_2d';
import { Font } from '../../machine/ts/render/shared/bmsx_font';
import { createHostOverlayFixture } from '../helpers/host_overlay';
import { afterTest } from '../helpers/test_cleanup';

const Q = ON_SCREEN_KEY_INDEX_BY_CODE.get('KeyQ'), W = ON_SCREEN_KEY_INDEX_BY_CODE.get('KeyW');
const SHIFT = ON_SCREEN_KEY_INDEX_BY_CODE.get('ShiftLeft');

function fixture() {
	const clock = new VirtualHeadlessClock();
	const input = new Input(clock, { devices: () => [], subscribe: () => () => {} }, -1);
	const width = 256, height = 192;
	const { presenter, queue, backend } = createHostOverlayFixture(width, height);
	presenter.default_font = new Font();
	const keyboard = new OnScreenKeyboard(input, NATIVE_KEYBOARD_PAGES);
	keyboard.open();
	const view = new HostOnScreenKeyboard(presenter, keyboard);
	const snapshot = createInputControllerSnapshot();
	return {
		input, keyboard, presenter,
		// Read the actual rendered frame, or just pixels belonging to a hittable
		// key. No dependence on theme colors, shadow layers or command numbers.
		paint(key?: number, source = view) {
			source.queueRenderCommands();
			const frame = queue.consumeHostMenuFrame(), pixels = backend.framebufferPixels;
			pixels.fill(0);
			beginHeadlessHost2D(backend.hostOverlayContext, pixels, width, height, frame.logicalWidth, frame.logicalHeight);
			for (let i = 0; i < frame.commandCount; ++i)
				renderHeadlessHost2DEntry(backend.hostOverlayContext, frame.commandKinds[i], frame.commandRefs[i]);
			const words = new Uint32Array(pixels.buffer, pixels.byteOffset, width * height);
			if (key === undefined) return words.slice();
			const region = words.filter((_, offset) => source.hitTestAt(offset % width, (offset / width) | 0) === key);
			assert.ok(region.some(pixel => pixel !== 0), 'the key has a visible hit target');
			return region;
		},
		pressed(code: string) {
			clock.advance(1);
			input.pollInput();
			input.sampleInputControllerSnapshot(snapshot, 0);
			const usage = hidKeyUsageForCode(code);
			return (snapshot.keyWords[usage >>> 5] & (1 << (usage & 31))) !== 0;
		},
	};
}

test('the painted keyboard distinguishes focus, held input and release feedback', t => {
	const f = fixture(); afterTest(t, () => f.input.dispose());
	f.keyboard.selectKey(W); const idle = f.paint(Q);
	f.keyboard.selectKey(Q); const selected = f.paint(Q);
	assert.notDeepEqual(selected, idle);
	assert.equal(f.pressed('KeyQ'), false);
	f.keyboard.activate(0); f.keyboard.activate(1);
	assert.equal(f.pressed('KeyQ'), true);
	const held = f.paint(Q);
	assert.notDeepEqual(held, selected); assert.notDeepEqual(held, idle);
	f.keyboard.moveHorizontal(1); f.keyboard.releaseSource(0);
	f.keyboard.updateFeedback(5000);
	assert.equal(f.pressed('KeyQ'), true, 'the second contact retains Q across focus changes');
	assert.notDeepEqual(f.paint(Q), idle);
	f.keyboard.releaseSource(1);
	assert.equal(f.pressed('KeyQ'), false, 'visual feedback never delays the guest key up');
	assert.notDeepEqual(f.paint(Q), idle);
	f.keyboard.updateFeedback(6000); assert.deepEqual(f.paint(Q), idle);
});

test('release feedback is per key; a new hold survives the previous release deadline and close cancels both', t => {
	const f = fixture(); afterTest(t, () => f.input.dispose());
	const backspace = ON_SCREEN_KEY_INDEX_BY_CODE.get('Backspace');
	f.keyboard.activate(0); f.keyboard.command(1, OnScreenKeyboardCommand.Backspace);
	f.keyboard.releaseSource(0); f.keyboard.updateFeedback(10);
	f.keyboard.activate(0); f.keyboard.releaseSource(1); f.keyboard.updateFeedback(1000);
	assert.equal(f.pressed('KeyQ'), true); assert.equal(f.pressed('Backspace'), false);
	assert.ok(f.keyboard.isKeyHighlighted(Q)); assert.ok(!f.keyboard.isKeyHighlighted(backspace));
	f.keyboard.close(); f.keyboard.open();
	assert.equal(f.pressed('KeyQ'), false);
	assert.ok(!f.keyboard.isKeyHighlighted(Q)); assert.ok(!f.keyboard.isKeyHighlighted(backspace));
});

test('Home and End acknowledge forwarded keys even though neither is a visible key on the text page', t => {
	const f = fixture(); afterTest(t, () => f.input.dispose());
	const idle = f.paint();
	f.keyboard.command(0, OnScreenKeyboardCommand.Home);
	assert.equal(f.pressed('Home'), true); assert.notDeepEqual(f.paint(), idle);
	f.keyboard.command(1, OnScreenKeyboardCommand.End); f.keyboard.releaseSource(0);
	f.keyboard.updateFeedback(1000);
	assert.equal(f.pressed('Home'), false); assert.equal(f.pressed('End'), true);
	assert.notDeepEqual(f.paint(), idle);
	f.keyboard.releaseSource(1);
	assert.equal(f.pressed('End'), false);
	f.keyboard.updateFeedback(2000); assert.deepEqual(f.paint(), idle);
});

test('releasing Shift after construction but before first paint does not leave a stale uppercase key', t => {
	const f = fixture(); afterTest(t, () => f.input.dispose());
	const lower = f.paint(Q);
	f.keyboard.pressKey(0, SHIFT);
	const constructedWhileShifted = new HostOnScreenKeyboard(f.presenter, f.keyboard);
	assert.equal(f.keyboard.label(Q), 'Q');
	assert.notDeepEqual(f.paint(Q), lower);
	f.keyboard.releaseSource(0);
	assert.equal(f.keyboard.label(Q), 'q');
	assert.deepEqual(f.paint(Q, constructedWhileShifted), lower);
});
