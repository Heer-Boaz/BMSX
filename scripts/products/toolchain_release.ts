import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve } from 'node:path';

import { build } from 'esbuild';
import ts from 'typescript';

import { romBuildFiles } from '../../toolchain/ts/rompack/build_manifest';
import { SYSTEM_ROM_NAME } from '../../toolchain/ts/rompack/system';
import { RomArtifactStore } from '../rompacker/artifacts';
import { sourceTreeIdentity, TOOLCHAIN_ROOTS } from '../rompacker/build_state';

/** The toolchain as a cart project installs it: the package's bin (the ROM builder and inspector),
 * the modules it exports with their declarations, and the BIOS builds they link against. It holds no
 * BMSX source. */
const PACKAGE = 'bmsx';
const RELEASE_DIRECTORY = 'dist/release';
const SYSTEM_BUILD = resolve('scripts/rompacker/system_build.ts');
const RELEASED_SYSTEM = resolve('scripts/rompacker/released_system.ts');

/** The modules the development kit publishes, each at `bmsx/<entry>`, with the package's bin. This list
 * is the kit's API, chosen here: the workspace's own exports also serve the monorepo and are no
 * part of it. A game engine converts its assets into objects with these and links them with the bin. */
const PUBLIC_ENTRY_POINTS = [
	// The machine's formats.
	'spec/bmsx/memory_map', 'spec/bmsx/rom_package', 'spec/gx/gp0', 'spec/imgdec/stream',
	'spec/rompack/format', 'spec/rompack/image', 'spec/rompack/manifest',
	// The data structures of those formats.
	'common/affine3', 'common/badp_decoder', 'common/byte_hex_string', 'common/endian', 'common/rect',
	'common/rgba_image', 'common/serializer/binencoder', 'common/vector',
	// Object files, the link and its index, as tools that make objects or read ROMs use them.
	'toolchain/ts/lua/compiler/program_object', 'toolchain/ts/lua/module_path', 'toolchain/ts/lua/source_paths',
	'toolchain/ts/lua/syntax/string_literal',
	'toolchain/ts/rompack/build_manifest', 'toolchain/ts/rompack/blua32_bios_imports', 'toolchain/ts/rompack/blua32_diagnostics', 'toolchain/ts/rompack/blua32_image',
	'toolchain/ts/rompack/blua32_image_builder', 'toolchain/ts/rompack/blua32_linker', 'toolchain/ts/rompack/blua32_symbols',
	'toolchain/ts/rompack/header_encode', 'toolchain/ts/rompack/rom_build', 'toolchain/ts/rompack/rom_image_replace',
	'toolchain/ts/rompack/rom_index', 'toolchain/ts/rompack/rom_inspection', 'toolchain/ts/rompack/rom_prefix_layout',
	'toolchain/ts/rompack/scenario_test',
	// The tool plumbing those tools share with the bin.
	'scripts/lib/build_reporter', 'scripts/lib/file_access', 'scripts/rominspector/entry_view', 'scripts/rominspector/inspector',
	'scripts/rompacker/artifacts', 'scripts/rompacker/build_inputs', 'scripts/rompacker/build_state',
	'scripts/rompacker/cart_source_files', 'scripts/rompacker/rombuilder', 'scripts/rompacker/system_build',
];

/** A release's declaration tree: the sources under `root`, their declarations in the same layout under `types`. */
type DeclarationTree = { root: string; types: string; options: ts.CompilerOptions };

function declarationPath(tree: DeclarationTree, source: string): string {
	return join(tree.types, relative(tree.root, source)).replace(/\.ts$/, '.d.ts');
}

/** `literal`, written in `file`, as a path within the tree when it resolves to a BMSX source. */
function localSpecifier(tree: DeclarationTree, file: string, literal: ts.Expression, factory: ts.NodeFactory): ts.Expression {
	if (!ts.isStringLiteral(literal)) return literal;
	const target = ts.resolveModuleName(literal.text, file, tree.options, ts.sys).resolvedModule?.resolvedFileName;
	if (target === undefined || !target.startsWith(`${tree.root}/`) || target.includes('/node_modules/') || target.endsWith('.d.ts')) return literal;
	const path = relative(dirname(declarationPath(tree, file)), declarationPath(tree, target)).replace(/\.d\.ts$/, '.js');
	return factory.createStringLiteral(path.startsWith('.') ? path : `./${path}`);
}

/** Rewrites every import, export and import type of a declaration file with `localSpecifier`. */
function localizeSpecifiers(tree: DeclarationTree): ts.TransformerFactory<ts.SourceFile | ts.Bundle> {
	return context => file => {
		const { factory } = context, name = (file as ts.SourceFile).fileName;
		const visit = (node: ts.Node): ts.Node => {
			if (ts.isImportDeclaration(node)) return factory.updateImportDeclaration(node, node.modifiers, node.importClause, localSpecifier(tree, name, node.moduleSpecifier, factory), node.attributes);
			if (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined) {
				return factory.updateExportDeclaration(node, node.modifiers, node.isTypeOnly, node.exportClause, localSpecifier(tree, name, node.moduleSpecifier, factory), node.attributes);
			}
			if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
				return factory.updateImportTypeNode(node, factory.updateLiteralTypeNode(node.argument, localSpecifier(tree, name, node.argument.literal, factory) as ts.StringLiteral),
					node.attributes, node.qualifier && ts.visitNode(node.qualifier, visit) as ts.EntityName, node.typeArguments?.map(argument => ts.visitNode(argument, visit) as ts.TypeNode), node.isTypeOf);
			}
			return ts.visitEachChild(node, visit, context);
		};
		return ts.visitNode(file, visit) as ts.SourceFile;
	};
}

/** Declarations of the modules a release exports, in their sources' layout under `types/`. A specifier
 * that resolves to a BMSX source becomes a path within that tree, so the declarations need nothing but
 * the release and its dependencies. Returns each module's declaration file. */
function emitDeclarations(stage: string, modules: readonly string[]): Map<string, string> {
	const root = resolve('.'), types = join(stage, 'types');
	const base = ts.parseJsonConfigFileContent(ts.readConfigFile('tsconfig.base.json', ts.sys.readFile).config, ts.sys, root);
	const tree: DeclarationTree = { root, types, options: { ...base.options, noEmit: false, declaration: true, emitDeclarationOnly: true, outDir: types, rootDir: root } };
	// A source reached through a workspace package's link counts as an external library, which emits
	// nothing; as a root name it emits like the rest of the tree.
	const reached = ts.createProgram(modules.map(module => resolve(module)), tree.options).getSourceFiles().map(file => file.fileName)
		.filter(file => file.startsWith(`${root}/`) && !file.includes('/node_modules/') && !file.endsWith('.d.ts'));
	const emitted = ts.createProgram(reached, tree.options).emit(undefined, undefined, undefined, true, { afterDeclarations: [localizeSpecifiers(tree)] });
	if (emitted.emitSkipped || emitted.diagnostics.length !== 0) throw new Error(ts.formatDiagnostics(emitted.diagnostics, { getCanonicalFileName: name => name, getCurrentDirectory: () => root, getNewLine: () => '\n' }));
	return new Map(modules.map(module => [module, `./${relative(stage, declarationPath(tree, resolve(module)))}`]));
}

function run(args: readonly string[]): void {
	const result = spawnSync(process.execPath, ['--import', 'tsx', ...args], { stdio: 'inherit' });
	if (result.status !== 0) throw new Error(`${args.join(' ')} failed.`);
}

/** Build both BIOS recipes, bundle the tools with the BIOS builds in place of the BIOS sources, and
 * pack the result. Returns the tarball's path. */
export async function buildToolchainRelease(): Promise<string> {
	const store = new RomArtifactStore();
	const stage = join(RELEASE_DIRECTORY, PACKAGE);
	// The package serves each public module under its workspace specifier, bundled.
	const manifest = JSON.parse(await readFile('package.json', 'utf8')) as { exports: Record<string, string>; bin: Record<string, string> };
	const exported = PUBLIC_ENTRY_POINTS.map(entry => [entry, manifest.exports[`./${entry}`]] as const);
	const tools = Object.entries(manifest.bin).map(([command, target]) => [command, basename(target, '.ts'), target] as const);
	await rm(stage, { recursive: true, force: true });
	for (const debug of [false, true]) {
		run(['scripts/rompacker/bios.ts', ...debug ? ['--debug'] : []]);
		const artifact = await store.readExport(join('dist', 'system', `${SYSTEM_ROM_NAME}${debug ? '.debug' : ''}.rom`), 'The BIOS build was not exported.');
		const directory = join(stage, 'bios', debug ? 'debug' : 'release');
		for (const file of ['artifact.json', ...romBuildFiles(artifact).map(output => output.file)]) {
			await mkdir(dirname(join(directory, file)), { recursive: true });
			await copyFile(join(store.directory(artifact.id), file), join(directory, file));
		}
	}
	await build({
		entryPoints: { ...Object.fromEntries(tools.map(([, name, target]) => [name, target])), ...Object.fromEntries(exported) },
		outdir: stage,
		bundle: true,
		splitting: true,
		chunkNames: 'chunks/[name]-[hash]',
		platform: 'node',
		format: 'esm',
		target: 'node22',
		// Bundled CommonJS dependencies still call require.
		banner: { js: "#!/usr/bin/env node\nimport { createRequire as bmsxCreateRequire } from 'node:module';\nconst require = bmsxCreateRequire(import.meta.url);" },
		define: { BMSX_TOOLCHAIN_IDENTITY: JSON.stringify(sourceTreeIdentity(TOOLCHAIN_ROOTS, { kind: 'filesystem' })) },
		plugins: [{
			name: 'released-system',
			setup(context) {
				context.onLoad({ filter: /system_build\.ts$/ }, async args => args.path === SYSTEM_BUILD
					? { contents: await readFile(RELEASED_SYSTEM, 'utf8'), loader: 'ts', resolveDir: dirname(RELEASED_SYSTEM) }
					: undefined);
			},
		}],
		logLevel: 'warning',
	});
	const declarations = emitDeclarations(stage, exported.map(([, target]) => target));
	await writeFile(join(stage, 'package.json'), `${JSON.stringify({
		name: PACKAGE,
		version: '0.0.0',
		type: 'module',
		exports: { './package.json': './package.json',
			...Object.fromEntries(exported.map(([path, target]) => [`./${path}`, { types: declarations.get(target), default: `./${path}.js` }])) },
		bin: Object.fromEntries(tools.map(([command, name]) => [command, `./${name}.js`])),
		// The declarations name Node's own types; the JavaScript needs nothing.
		peerDependencies: { '@types/node': '*' },
		peerDependenciesMeta: { '@types/node': { optional: true } },
		engines: { node: '>=22.5' },
	}, null, '\t')}\n`);
	const packed = spawnSync('npm', ['pack', '--json', '--pack-destination', resolve(RELEASE_DIRECTORY)], { cwd: stage, encoding: 'utf8' });
	if (packed.status !== 0) throw new Error(packed.stderr);
	return join(RELEASE_DIRECTORY, (JSON.parse(packed.stdout) as Record<string, { filename: string }>)[PACKAGE].filename);
}
