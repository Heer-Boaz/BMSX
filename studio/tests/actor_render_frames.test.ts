import test from 'node:test';
import assert from 'node:assert/strict';
import { startStudio } from './helpers/studio_flow';

// The Actor Lab picks an actor in the picture on screen. For that the frame on screen
// carries where the cart's world drew each visual: Studio follows the world's command
// list from its begin to the end of world.render.

test('the frame on screen carries where the world drew each actor', async t => {
	const f = await startStudio(t);
	await f.waitForTestFrame();
	const { displayed } = f.ide.actorFrames;
	await f.until(() => displayed.quads.length > 0, 'a frame the world drew is on screen');
	const drawn: unknown[] = [];
	for (let index = 0; index < displayed.quads.length; index++) {
		const quad = displayed.quads.peek(index);
		drawn.push([quad.label, quad.ox, quad.oy, quad.ax, quad.by]);
	}
	// The runner and the bystander move; the three rectangles of the scene do not.
	assert.deepEqual(drawn.slice(0, 3), [
		['studio_test.actor #studio_test.first', 16, 24, 64, 48],
		['studio_test.actor #studio_test.second', 112, 64, 64, 48],
		['studio_test.actor #studio_test.third', 32, 128, 64, 48],
	]);
	assert.deepEqual(drawn.slice(3).map(quad => (quad as unknown[])[0]), ['studio_test.runner #runner', 'studio_test.bystander #bystander']);
});
