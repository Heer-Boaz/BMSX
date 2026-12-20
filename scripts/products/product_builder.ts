import pc from 'picocolors';

import { getParamOrEnv, parseArgsVector } from '../lib/cli_arguments';
import { createCliUi } from '../lib/cli_ui';
import {
	buildBrowserPlayer,
	buildBrowserPlayerPackage,
	buildBrowserStudio,
	buildBrowserStudioPackage,
	buildMachineRuntime,
} from './browser_build';
import { buildLibretroProduct, packLinuxLibretro } from './libretro_build';
import { buildNodeHeadlessTooling, buildNodePlayer } from './node_build';
import { buildProcessScope } from './process_scope_build';
import { buildToolchainRelease } from './toolchain_release';
import { buildMiniRelease } from './snesmini_release';
import { packStudioRelease, packWebRelease } from './web_release';
import { buildHeadlessRelease } from './headless_release';
import { generateHostAtlases } from '../render/generate_host_system_atlas';
import { PROCESS_SCOPE_SUPPORTED } from 'studio/node/codex/process_scope/product';
import {
	javascriptProductFilename,
	type ProductBuildTarget,
} from './targets';

const KNOWN_FLAGS = new Set([
	'--debug',
	'--force',
	'--target',
	'-h',
	'--help',
]);
const FLAGS_WITH_VALUES = new Set([
	'--target',
]);
const ui = createCliUi({ bannerTitle: 'BMSX PRODUCT BUILDER', labelWidth: 14 });

function productBuildTarget(value: string): ProductBuildTarget {
	const normalized = value.toLowerCase();
	switch (normalized) {
		case 'libretro-wsl':
		case 'libretro-win':
		case 'machine-runtime':
		case 'web':
		case 'studio':
		case 'browser-player':
		case 'browser-studio':
		case 'node-cli-player':
		case 'node-headless-player':
		case 'node-headless-tooling':
		case 'node-host-tools':
		case 'toolchain':
		case 'headless':
		case 'snesmini':
		case 'libretro-linux-x64':
			return normalized;
		default:
			throw new Error(`Unknown product build target "${value}".`);
	}
}

function parseOptions(args: string[]): {
	target: ProductBuildTarget;
	debug: boolean;
	force: boolean;
} {
	const seenFlags = parseArgsVector(args, FLAGS_WITH_VALUES);
	const unknownFlags = [...seenFlags].filter(flag => !KNOWN_FLAGS.has(flag));
	if (unknownFlags.length > 0) {
		throw new Error(`Unrecognized argument(s): ${unknownFlags.join(', ')}`);
	}

	if (seenFlags.has('-h') || seenFlags.has('--help')) {
		ui.writeOut('Usage: <command> --target <product> [options]\n');
		ui.writeOut('Products:\n');
		ui.writeOut('  machine-runtime, browser-player, browser-studio\n');
		ui.writeOut('  node-cli-player, node-headless-player, node-headless-tooling\n');
		ui.writeOut('  node-host-tools (optional Studio server native tools)\n');
		ui.writeOut('  toolchain (the installable ROM builder with its BIOS builds, packed)\n');
		ui.writeOut('  libretro-linux-x64 (pack the prebuilt Linux libretro host and core)\n');
		ui.writeOut('  snesmini (pack the prebuilt SNES Mini runtime and deployment tools)\n');
		ui.writeOut('  web (the installable browser player and static site builder, packed)\n');
		ui.writeOut('  studio (standalone browser Studio, packed)\n');
		ui.writeOut('  headless (the installable headless host, packed)\n');
		ui.writeOut('  libretro-wsl, libretro-win\n');
		ui.writeOut('Options:\n');
		ui.writeOut('  --debug                   Build debug artifacts\n');
		ui.writeOut('  --force                   Force rebuild\n');
		process.exit(0);
	}

	return {
		target: productBuildTarget(
			getParamOrEnv(args, '--target', 'BMSX_PRODUCT_TARGET', 'browser-player', KNOWN_FLAGS),
		),
		debug: seenFlags.has('--debug'),
		force: seenFlags.has('--force'),
	};
}

async function main(): Promise<void> {
	ui.printBanner();
	const { target, debug, force } = parseOptions(process.argv.slice(2));
	ui.divider('Product');
	ui.bullet('Target', pc.cyan(target));
	ui.bullet('Debug', debug ? pc.green('enabled') : pc.dim('disabled'));

	// The native Studio server tools and the toolchain draw no host atlases.
	if (target !== 'node-host-tools' && target !== 'toolchain' && target !== 'snesmini' && target !== 'libretro-linux-x64') {
		ui.bullet('Host atlases', await generateHostAtlases() ? pc.green('generated') : pc.dim('up-to-date'));
	}

	switch (target) {
		case 'machine-runtime': {
			await buildMachineRuntime({ debug, force });
			ui.ok(
				`Machine runtime → ${pc.white(`dist/${javascriptProductFilename('machine-runtime', debug)}`)}`,
			);
			break;
		}
		case 'web':
		case 'browser-player': {
			if (target === 'web' && debug) throw new Error('The web SDK ships the Release player.');
			await buildBrowserPlayer({ debug, force });
			await buildBrowserPlayerPackage({
				debug,
				romName: '',
				title: 'BMSX',
				shortName: 'BMSX',
			});
			ui.ok(
				`Browser player → ${pc.white(`dist/${javascriptProductFilename('browser-player', debug)}`)}`,
			);
			ui.ok(`Browser player loader → ${pc.white('dist/index.html')}`);
			if (target === 'web') ui.ok(`Web release → ${pc.white(await packWebRelease())}`);
			ui.ok(`Browser manifest → ${pc.white('dist/manifest.webmanifest')}`);
			break;
		}
		case 'studio':
		case 'browser-studio': {
			await buildBrowserStudio({ debug, force });
			const product = await buildBrowserStudioPackage(debug);
			ui.ok(
				`Browser Studio → ${pc.white(`dist/${javascriptProductFilename('browser-studio', debug)}`)}`,
			);
			ui.ok(`Browser Studio loader → ${pc.white('dist/' + product.page)}`);
			ui.ok(`Browser Studio manifest → ${pc.white('dist/' + product.manifest)}`);
			if (target === 'studio') ui.ok(`Studio release → ${pc.white(await packStudioRelease(product))}`);
			break;
		}
		case 'node-cli-player': {
			await buildNodePlayer('cli', { debug, force });
			ui.ok(
				`Node CLI player → ${pc.white(`dist/${javascriptProductFilename('node-cli-player', debug)}`)}`,
			);
			break;
		}
		case 'node-headless-player': {
			await buildNodePlayer('headless', { debug, force });
			ui.ok(
				`Node headless player → ${pc.white(`dist/${javascriptProductFilename('node-headless-player', debug)}`)}`,
			);
			break;
		}
		case 'node-headless-tooling': {
			await buildNodeHeadlessTooling({ debug, force });
			ui.ok(
				`Node headless tooling → ${pc.white(`dist/${javascriptProductFilename('node-headless-tooling', debug)}`)}`,
			);
			break;
		}
		case 'libretro-wsl':
		case 'libretro-win': {
			const filename = await buildLibretroProduct(target, debug);
			ui.ok(`Libretro core → ${pc.white(`dist/${filename}`)}`);
			break;
		}
		case 'toolchain': {
			ui.ok(`Toolchain release → ${pc.white(await buildToolchainRelease())}`);
			break;
		}
		case 'libretro-linux-x64': {
			ui.ok(`Linux libretro release → ${pc.white(await packLinuxLibretro())}`);
			break;
		}
		case 'snesmini': {
			ui.ok(`SNES Mini release → ${pc.white(await buildMiniRelease())}`);
			break;
		}
		case 'headless': {
			ui.ok(`Headless release → ${pc.white(await buildHeadlessRelease())}`);
			break;
		}
		case 'node-host-tools': {
			if (PROCESS_SCOPE_SUPPORTED) ui.ok(`Node process scope → ${pc.white(await buildProcessScope({ debug, force }))}`);
			else ui.warn(`Owned Codex processes are unavailable on ${process.platform}; the remaining Studio server needs no native tool.`);
			break;
		}
	}
	ui.ok(`Product build complete → ${pc.cyan(target)}`);
	ui.writeOut('\n');
}

main().catch(error => {
	const message = error instanceof Error ? error.message : String(error);
	ui.writeOut(`${message}\n`, 'error');
	process.exit(1);
});
