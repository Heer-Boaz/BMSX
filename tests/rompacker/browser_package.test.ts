import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { promisify } from 'node:util';
import { decodeHTML } from 'entities';
import { encodeBinary } from 'bmsx-common/serializer/binencoder';
import { CART_ROM_HEADER_SIZE } from 'bmsx-spec/bmsx/rom_package';
import { BROWSER_ICONS } from '../../scripts/products/browser_icons';
import { packageBrowserGame } from '../../scripts/products/browser_package';
import { cartDistribution } from '../../scripts/products/cart_distribution';
import { PLAYER_INPUT_TRACE_SCRIPT, PLAYER_MANIFEST, renderPlayerPage } from '../../scripts/products/player_page';
import { writeCartRomHeader } from '../../toolchain/ts/rompack/header_encode';
import { afterTest } from '../helpers/test_cleanup';

const run = promisify(execFile);

async function fixture(t: TestContext) {
	const root = await mkdtemp(join(tmpdir(), 'bmsx-browser-package-'));
	afterTest(t, () => rm(root, { recursive: true, force: true }));
	const id = 'a'.repeat(64), distribution = join(root, 'dist'), host = join(root, 'host');
	await mkdir(join(distribution, 'system'), { recursive: true });
	await mkdir(host);
	const title = 'Piet & "Test" $& {{BMSX_SYSTEM_ROM}}';
	const manifest = encodeBinary({ title, hardware: [{ type: 'rom' }] });
	const cart = new Uint8Array(CART_ROM_HEADER_SIZE + manifest.byteLength);
	writeCartRomHeader(cart, {
		headerSize: CART_ROM_HEADER_SIZE, manifestOffset: CART_ROM_HEADER_SIZE, manifestLength: manifest.byteLength,
		dataOffset: 0, dataLength: 0,
		blua32ImageOffset: 0, blua32ImageByteCount: 0, blua32StartupFunctionAddress: 0,
		blua32IrqFunctionAddress: 0, blua32ExceptionFunctionAddress: 0,
		blua32DiagnosticDirectoryOffset: 0,
	});
	cart.set(manifest, CART_ROM_HEADER_SIZE);
	const system = Buffer.from([1, 2, 3, 4]);
	const rom = join(distribution, 'cart.rom');
	await writeFile(rom, cart);
	await writeFile(join(distribution, 'system/bmsx-bios.rom'), system);
	await writeFile(join(host, 'engine.js'), '/* selected host */');
	for (const icon of BROWSER_ICONS) await writeFile(join(host, icon), Buffer.from([9]));
	await writeFile(join(host, PLAYER_MANIFEST), JSON.stringify({ name: 'BMSX', short_name: 'BMSX', start_url: './', scope: './' }));
	await writeFile(join(host, 'player.template.html'), '<title>{{BMSX_TITLE}}</title><body data-default-rom="{{BMSX_CARTRIDGE}}" data-system-rom="{{BMSX_SYSTEM_ROM}}">');
	await writeFile(join(host, 'player.input-trace.template.html'), '<title>{{BMSX_TITLE}}</title><body data-default-rom="{{BMSX_CARTRIDGE}}" data-system-rom="{{BMSX_SYSTEM_ROM}}"><div id="player-surface"></div>'
		+ `<script src="${PLAYER_INPUT_TRACE_SCRIPT}" crossorigin="anonymous"></script><script src="engine.js" crossorigin="anonymous"></script>`);
	await writeFile(join(host, PLAYER_INPUT_TRACE_SCRIPT), '/* selected early input observer */');
	const args = ['--import', 'tsx', 'scripts/products/deploy_builder.ts', '--rom', rom, '--host-dir', host];
	return { root, id, args, title, cart, system, host, distribution, distributed: cartDistribution(rom) };
}

test('browser package takes the icons attached to the cart build and the host\'s otherwise', async t => {
	const { root, args, distribution } = await fixture(t);
	const icon = Buffer.from('cart icon');
	await mkdir(join(distribution, 'cart.d', 'artwork'), { recursive: true });
	await writeFile(join(distribution, 'cart.d', 'artwork', 'icon-512.png'), icon);
	const output = join(root, 'player');
	await run(process.execPath, [...args, '--output-dir', output]);
	const receipt = JSON.parse(await readFile(join(output, 'package.json'), 'utf8'));
	for (const file of BROWSER_ICONS) {
		assert.deepEqual(await readFile(join(output, file)), file === 'icon-512.png' ? icon : Buffer.from([9]));
		assert.ok(receipt.host.some((asset: { file: string }) => asset.file === file));
	}
});

test('local library game and iOS page launch their linked media relative to their own install scope', async t => {
	const { root, host, distributed, cart, system } = await fixture(t);
	const output = join(root, 'site', 'game');
	await packageBrowserGame(distributed, { host, output, variant: 'player-with-ios' });
	for (const directory of [output, join(output, 'ios')]) {
		const manifest = JSON.parse(await readFile(join(directory, PLAYER_MANIFEST), 'utf8'));
		const start = join(directory, manifest.start_url);
		assert.equal(join(directory, manifest.scope), start);
		const page = await readFile(join(start, 'index.html'), 'utf8');
		assert.deepEqual(await readFile(join(start, /data-default-rom="([^"]+)"/.exec(page)![1])), Buffer.from(cart));
		assert.deepEqual(await readFile(join(start, /data-system-rom="([^"]+)"/.exec(page)![1])), system);
	}
});

test('Azure player and iOS trace share one published cartridge and its linked BIOS', async t => {
	const { root, id, host, distributed, system } = await fixture(t);
	const output = join(root, 'site'), directory = join(root, 'media');
	const base = new URL(`https://media.example/${id}/`);
	const result = await packageBrowserGame(distributed, {
		host, output, variant: 'player-with-ios', media: { directory, base },
	});
	assert.deepEqual(result.files, [join(directory, 'system/bmsx-bios.rom'), join(directory, 'cart.rom')]);
	assert.deepEqual(await readFile(result.files[0]), system);
	assert.deepEqual(result.urls, [`${base}system/bmsx-bios.rom`, `${base}cart.rom`]);
	for (const path of [output, join(output, 'ios')]) {
		const page = await readFile(join(path, 'index.html'), 'utf8');
		assert.ok(page.includes(`data-system-rom="${result.urls[0]}"`));
		assert.ok(page.includes(`data-default-rom="${result.urls[1]}"`));
		assert.equal(page.includes(PLAYER_INPUT_TRACE_SCRIPT), path !== output);
	}
});

test('input trace is an explicit package asset loaded before the same selected engine', async t => {
	const { root, args } = await fixture(t);
	const ordinary = join(root, 'ordinary'), diagnostic = join(ordinary, 'ios');
	await run(process.execPath, [...args, '--output-dir', ordinary]);
	await run(process.execPath, [...args, '--output-dir', diagnostic, '--input-trace']);
	assert.ok(!(await readdir(ordinary)).includes(PLAYER_INPUT_TRACE_SCRIPT));
	assert.equal(await readFile(join(diagnostic, 'engine.js'), 'utf8'), await readFile(join(ordinary, 'engine.js'), 'utf8'));
	const page = await readFile(join(diagnostic, 'index.html'), 'utf8');
	assert.ok(page.indexOf(`src="${PLAYER_INPUT_TRACE_SCRIPT}"`) < page.indexOf('src="engine.js"'));
	const receipt = JSON.parse(await readFile(join(diagnostic, 'package.json'), 'utf8'));
	const traceAsset = receipt.host.find((asset: { file: string }) => asset.file === PLAYER_INPUT_TRACE_SCRIPT);
	assert.equal(traceAsset.digest, createHash('sha256').update(await readFile(join(diagnostic, PLAYER_INPUT_TRACE_SCRIPT))).digest('hex'));
});

test('player slots escape titles and URL attributes in one pass', () => {
	const page = renderPlayerPage('<title>{{BMSX_TITLE}}</title><body data-default-rom="{{BMSX_CARTRIDGE}}" data-system-rom="{{BMSX_SYSTEM_ROM}}">',
		'"<& $& {{BMSX_CARTRIDGE}}', 'https://media.test/cart.rom?a=1&b="two"', 'system/bmsx-bios.rom');
	assert.equal(page, '<title>&quot;&lt;&amp; $&amp; {{BMSX_CARTRIDGE}}</title><body data-default-rom="https://media.test/cart.rom?a=1&amp;b=&quot;two&quot;" data-system-rom="system/bmsx-bios.rom">');
});

for (const split of [false, true]) {
	test(`browser package keeps paired media ${split ? 'on its explicit separate origin' : 'beside the player'}`, async t => {
		const { root, id, args, title, cart, system } = await fixture(t);
		const output = join(root, 'player'), media = split ? join(root, 'media') : output;
		const base = `https://media.example/bmsx/${id}/`;
		await run(process.execPath, [...args, '--output-dir', output,
			...(split ? ['--media-base-url', base, '--media-output-dir', media] : [])]);
		const html = await readFile(join(output, 'index.html'), 'utf8');
		assert.equal(decodeHTML(html.match(/<title>(.*?)<\/title>/)![1]), title);
		assert.ok(html.includes(`data-default-rom="${split ? base : ''}cart.rom"`));
		assert.ok(html.includes(`data-system-rom="${split ? base : ''}system/bmsx-bios.rom"`));
		assert.deepEqual(new Uint8Array(await readFile(join(media, 'cart.rom'))), cart);
		assert.deepEqual(await readFile(join(media, 'system/bmsx-bios.rom')), system);
		const manifest = JSON.parse(await readFile(join(output, PLAYER_MANIFEST), 'utf8'));
		assert.deepEqual(manifest, { name: title, short_name: title, start_url: './', scope: './' });
		const receipt = JSON.parse(await readFile(join(output, 'package.json'), 'utf8'));
		assert.deepEqual(receipt.media, { system: `${split ? base : ''}system/bmsx-bios.rom`, cartridge: `${split ? base : ''}cart.rom` });
		for (const selected of receipt.host) {
			assert.equal(createHash('sha256').update(await readFile(join(output, selected.file))).digest('hex'), selected.digest);
		}
		if (split) assert.deepEqual((await readdir(output)).sort(), ['apple-touch-icon.png', 'icon-192.png', 'icon-512.png', 'engine.js', 'index.html', PLAYER_MANIFEST, 'package.json'].sort());
		assert.deepEqual(await readdir(join(media, 'system')), ['bmsx-bios.rom']);
	});
}

test('pushed media commits only this package\'s ROMs and is idempotent', async t => {
	const { root, id, args } = await fixture(t);
	const remote = join(root, 'remote.git'), pages = join(root, 'pages');
	const git = (...command: string[]) => run('git', ['-C', pages, ...command]);
	await run('git', ['init', '--quiet', '--bare', remote]);
	await run('git', ['clone', '--quiet', remote, pages]);
	await git('config', 'user.name', 'Test');
	await git('config', 'user.email', 'test@example.invalid');
	await writeFile(join(pages, 'index.html'), 'old root');
	await git('add', 'index.html');
	await git('commit', '--quiet', '--message', 'root');
	await git('push', '--quiet', '--set-upstream', 'origin', 'HEAD');
	await writeFile(join(pages, 'index.html'), 'unrelated local edit');
	const media = join(pages, 'bmsx-media', id);
	const publish = (output: string) => run(process.execPath, [...args, '--output-dir', join(root, output),
		'--media-base-url', `https://media.example/bmsx-media/${id}/`, '--media-output-dir', media, '--push-media']);
	assert.match((await publish('first')).stdout, /pushed/);
	const published = (await run('git', ['-C', remote, 'ls-tree', '-r', '--name-only', 'HEAD'])).stdout.trim().split('\n');
	assert.deepEqual(published, [`bmsx-media/${id}/cart.rom`, `bmsx-media/${id}/system/bmsx-bios.rom`, 'index.html']);
	assert.equal((await run('git', ['-C', remote, 'show', 'HEAD:index.html'])).stdout, 'old root');
	assert.match((await git('status', '--porcelain')).stdout, /^ M index\.html$/m);
	assert.match((await publish('second')).stdout, /unchanged/);
	assert.equal((await run('git', ['-C', remote, 'rev-list', '--count', 'HEAD'])).stdout.trim(), '2');
});
