import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

import { build, type BuildOptions } from 'esbuild';
import { glsl } from 'esbuild-plugin-glsl';

import { assertPlayerBundleBoundary, assertStudioBundleBoundary } from '../analysis/product_bundle_boundary';
import { BROWSER_ICONS } from './browser_icons';
import { expandBrowserKeyboardTemplate } from './browser_keyboard';
import { applyTemplateValues } from './html_template';
import { PLAYER_CARTRIDGE_SLOT, PLAYER_INPUT_TRACE_SCRIPT, PLAYER_MANIFEST, PLAYER_ROOT_SLOT, PLAYER_SYSTEM_ROM, PLAYER_TITLE_SLOT } from './player_page';
import { productNeedsRebuild } from './rebuild';
import { javascriptProductFilename } from './targets';
import { renderStudioPage, STANDALONE_STUDIO_CONFIGURATION, STUDIO_CONFIGURATION_ELEMENT, STUDIO_PAGES } from 'studio/browser/studio_page';

const MACHINE_RUNTIME_SOURCE_ROOTS = [
	'machine/ts',
	'package.json',
	'scripts/products/browser_build.ts',
] as const;
const BROWSER_PLAYER_SOURCE_ROOTS = [
	'hosts/browser',
	'package.json',
	'hosts/common',
	'machine/ts',
	'scripts/products/browser_build.ts',
] as const;
// Studio's entry points, by package name through its exports.
const packages = createRequire(import.meta.url);
const BROWSER_STUDIO_SOURCE_ROOTS = [
	'hosts/browser',
	'package.json',
	'hosts/common',
	'studio',
	'machine/ts',
	'scripts/products/browser_build.ts',
	'toolchain/ts',
	'package-lock.json',
] as const;

const BROWSER_IMAGE_PATHS = [
	'./hosts/browser/res/bmsx.png',
] as const;

type BrowserProductBuildOptions = {
	debug: boolean;
	force: boolean;
};

export function browserOptions(debug: boolean, debugBoot: boolean): BuildOptions {
	return {
		bundle: true,
		metafile: true,
		platform: 'browser',
		target: 'es2020',
		keepNames: true,
		minify: !debug,
		sourcemap: debug ? 'inline' : false,
		sourcesContent: debug,
		define: {
			'process.env.NODE_ENV': debug ? '"development"' : '"production"',
			'BMSX_BROWSER_DEBUG': debugBoot ? 'true' : 'false',
		},
		plugins: [
			// GX assembles its shared shader sources, including cross-directory
			// display fragments. These includes are not relative file paths.
			glsl({ minify: !debug, resolveIncludes: false }),
		],
		loader: {
			'.rgba': 'binary',
			'.png': 'dataurl',
			'.glsl': 'text',
			'.wgsl': 'text',
			'.json': 'json',
			'.html': 'text',
		},
	};
}

async function buildBrowserBundle(
	entryPoint: string,
	outfile: string,
	debug: boolean,
	format: 'esm' | 'iife',
	debugBoot = debug,
): Promise<Readonly<Record<string, unknown>>> {
	const result = await build({ ...browserOptions(debug, debugBoot), entryPoints: [entryPoint], format, outfile });
	return result.metafile.inputs;
}

async function ensureBrowserOutputDirectories(): Promise<void> {
	await mkdir('./dist', { recursive: true });
}

export async function buildMachineRuntime(options: BrowserProductBuildOptions): Promise<void> {
	const filename = javascriptProductFilename('machine-runtime', options.debug);
	const distPath = `./dist/${filename}`;
	if (!options.force && !await productNeedsRebuild(distPath, MACHINE_RUNTIME_SOURCE_ROOTS)) {
		return;
	}

	await ensureBrowserOutputDirectories();
	await buildBrowserBundle('./machine/ts/index.ts', distPath, options.debug, 'esm');
}

export async function buildBrowserPlayer(options: BrowserProductBuildOptions): Promise<void> {
	const filename = javascriptProductFilename('browser-player', options.debug);
	const distPath = `./dist/${filename}`;
	const tracePath = `./dist/${PLAYER_INPUT_TRACE_SCRIPT}`;
	if (!options.force && !await productNeedsRebuild(distPath, BROWSER_PLAYER_SOURCE_ROOTS)
		&& !await productNeedsRebuild(tracePath, BROWSER_PLAYER_SOURCE_ROOTS)) {
		return;
	}

	await ensureBrowserOutputDirectories();
	const inputs = await buildBrowserBundle('./hosts/browser/player.ts', distPath, options.debug, 'iife');
	assertPlayerBundleBoundary('Browser player', inputs);
	// Diagnostics are a separate, explicitly selected page asset, never part of the ordinary player startup.
	await buildInputTrace('dist', options.debug);
}

export async function buildInputTrace(directory: string, debug: boolean): Promise<void> {
	await buildBrowserBundle('./hosts/browser/input_trace_bootstrap.ts', `${directory}/${PLAYER_INPUT_TRACE_SCRIPT}`, debug, 'iife');
}

type StudioBuild = BrowserProductBuildOptions & { directory: string; debugBoot: boolean };

async function buildBrowserStudio({ directory, debug, debugBoot, force }: StudioBuild): Promise<void> {
	const filename = javascriptProductFilename('browser-studio', debugBoot);
	const distPath = `${directory}/${filename}`;
	const workerPath = `${directory}/graph-layout.worker.js`;
	const programCheckPath = `${directory}/program-check.worker.js`;
	if (!force && !await productNeedsRebuild(distPath, BROWSER_STUDIO_SOURCE_ROOTS)
		&& !await productNeedsRebuild(workerPath, BROWSER_STUDIO_SOURCE_ROOTS)
		&& !await productNeedsRebuild(programCheckPath, BROWSER_STUDIO_SOURCE_ROOTS)) {
		return;
	}

	await mkdir(directory, { recursive: true });
	const inputs = await buildBrowserBundle(packages.resolve('studio/browser/studio'), distPath, debug, 'iife', debugBoot);
	assertStudioBundleBoundary('Browser Studio UI', inputs);
	// Standalone worker assets: the layout engine and the program checks run off the Studio UI thread.
	await copyFile('./node_modules/elkjs/lib/elk-worker.min.js', workerPath);
	await buildBrowserBundle(packages.resolve('studio/browser/program_check_worker'), programCheckPath, debug, 'iife');
	await copyFile('./node_modules/elkjs/LICENSE.md', `${directory}/elkjs.LICENSE.txt`);
	await copyFile(packages.resolve('studio/common/third_party_notices.md'), `${directory}/studio.THIRD_PARTY_NOTICES.txt`);
}

async function readBrowserImageData(): Promise<Readonly<Record<string, string>>> {
	const entries = await Promise.all(BROWSER_IMAGE_PATHS.map(async path => {
		const image = await readFile(path);
		return [path, image.toString('base64')] as const;
	}));
	return Object.fromEntries(entries);
}

async function minifiedBrowserCss(): Promise<string> {
	const { minify } = await import('@node-minify/core');
	const { cleanCss } = await import('@node-minify/clean-css');
	return minify({
		compressor: cleanCss,
		content: await readFile('./hosts/browser/gamebase.css', 'utf8'),
	});
}

async function loadBrowserPageInputs(): Promise<{
	html: string;
	css: string;
	images: Readonly<Record<string, string>>;
}> {
	await ensureBrowserOutputDirectories();
	const [html, css, images] = await Promise.all([
		readFile('./hosts/browser/gamebase.html', 'utf8'),
		minifiedBrowserCss(),
		readBrowserImageData(),
	]);
	return { html: expandBrowserKeyboardTemplate(html), css, images };
}

function renderBrowserPage(
	inputs: {
		html: string;
		css: string;
		images: Readonly<Record<string, string>>;
	},
	title: string,
	manifest: string,
	script: string,
	defaultRom: string,
	systemRom: string,
	configuration: string,
	beforeHostScript = '',
): string {
	const imagePrefix = 'data:image/png;base64,';
	return applyTemplateValues(inputs.html, {
		'@@BMSX_PRODUCT_CONFIGURATION@@': configuration,
		'@@BMSX_BEFORE_HOST_SCRIPT@@': beforeHostScript,
		'/*#css*/': inputs.css,
		'#title': title,
		'@@BMSX_MANIFEST@@': manifest,
		'@@BMSX_HOST_SCRIPT@@': script,
		'@@BMSX_DEFAULT_ROM@@': defaultRom,
		'@@BMSX_SYSTEM_ROM@@': systemRom,
		'@@BMSX_LOGO@@': `${imagePrefix}${inputs.images['./hosts/browser/res/bmsx.png']}`,
	});
}

/** Each installable page owns its manifest; start_url is relative to the manifest, so a package works in any folder. */
async function writeBrowserManifest(directory: string, file: string, title: string, shortName: string, startUrl: string, orientation: 'any' | 'landscape'): Promise<void> {
	const manifestTemplate = await readFile('./hosts/browser/res/manifest.json', 'utf8');
	const manifest = manifestTemplate
		.replace('#title', title)
		.replace('#short_name', shortName)
		.replace('#start_url', startUrl)
		.replace('#orientation', orientation);
	await writeFile(`${directory}/${file}`, manifest);
	for (const icon of BROWSER_ICONS) await copyFile(`./hosts/browser/res/icons/${icon}`, `${directory}/${icon}`);
}

export async function buildBrowserPlayerPackage({ directory, debug, module }: { directory: string; debug: boolean; module: boolean }): Promise<void> {
	const inputs = await loadBrowserPageInputs();
	const script = (root: string) => `<script${module ? ' type="module"' : ''} src="${root}${javascriptProductFilename('browser-player', debug)}" crossorigin="anonymous"></script>`;
	const html = renderBrowserPage(inputs, 'BMSX', PLAYER_MANIFEST, script(''), '', PLAYER_SYSTEM_ROM, '');
	await writeFile(`${directory}/index.html`, html);
	const suffix = debug ? '.debug' : '';
	for (const trace of [false, true]) {
		const page = renderBrowserPage(inputs, PLAYER_TITLE_SLOT, PLAYER_MANIFEST, script(PLAYER_ROOT_SLOT), PLAYER_CARTRIDGE_SLOT, PLAYER_ROOT_SLOT + PLAYER_SYSTEM_ROM, '',
			trace ? `<script src="${PLAYER_ROOT_SLOT}${PLAYER_INPUT_TRACE_SCRIPT}" crossorigin="anonymous"></script>` : '');
		await writeFile(`${directory}/player${trace ? '.input-trace' : ''}${suffix}.template.html`, page);
	}
	await writeBrowserManifest(directory, PLAYER_MANIFEST, 'BMSX', 'BMSX', './', 'any');
}

export async function buildBrowserStudioPackage(options: StudioBuild) {
	await buildBrowserStudio(options);
	const { directory, debugBoot } = options;
	const inputs = await loadBrowserPageInputs();
	const product = STUDIO_PAGES.find(page => page.debug === debugBoot)!;
	const template = renderBrowserPage(
		inputs,
		'BMSX',
		product.manifest,
		`<script src="${javascriptProductFilename('browser-studio', debugBoot)}" crossorigin="anonymous"></script>`,
		'',
		'system/bmsx-bios.rom',
		STUDIO_CONFIGURATION_ELEMENT,
	);
	await Promise.all([
		writeFile(`${directory}/${product.template}`, template),
		writeFile(`${directory}/${product.page}`, renderStudioPage(template, STANDALONE_STUDIO_CONFIGURATION)),
		writeBrowserManifest(directory, product.manifest, 'BMSX Studio', 'Studio', product.page, 'landscape'),
	]);
	return product;
}
