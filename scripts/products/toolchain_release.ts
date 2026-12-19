import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve } from 'node:path';

import { build } from 'esbuild';
import ts from 'typescript';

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
	const emitted = ts.createProgram(modules.map(module => resolve(module)), tree.options).emit(undefined, undefined, undefined, true, { afterDeclarations: [localizeSpecifiers(tree)] });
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
	// The package serves each module it exports under the same specifier, bundled.
	const manifest = JSON.parse(await readFile('package.json', 'utf8')) as { exports: Record<string, string>; bin: Record<string, string> };
	const exported = Object.entries(manifest.exports).filter(([, target]) => target.endsWith('.ts')).map(([specifier, target]) => [specifier.slice(2), target] as const);
	const tools = Object.entries(manifest.bin).map(([command, target]) => [command, basename(target, '.ts'), target] as const);
	await rm(stage, { recursive: true, force: true });
	for (const debug of [false, true]) {
		run(['scripts/rompacker/bios.ts', ...debug ? ['--debug'] : []]);
		const artifact = await store.readExport(join('dist', 'system', `${SYSTEM_ROM_NAME}${debug ? '.debug' : ''}.rom`), 'The BIOS build was not exported.');
		const directory = join(stage, 'bios', debug ? 'debug' : 'release');
		for (const file of ['artifact.json', ...artifact.outputs.map(output => output.file)]) {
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
