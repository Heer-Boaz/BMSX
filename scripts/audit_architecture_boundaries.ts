import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

type LayerRule = { name: string; paths: string[] };
type BoundaryRule = { from: string; deny: string[]; reason: string };
/** A package: the repository root or an npm workspace. Other packages reach it only by its name,
 * through its exports, and only if they declare it. What its exports and bin reach is what it
 * publishes: that code may reach only its dependencies and peer dependencies. */
type PackageRule = {
	name: string;
	root: string;
	exports: Readonly<Record<string, string>>;
	entries: string[];
	published: Set<string>;
	declared: Set<string>;
};
type PackageManifest = {
	name: string;
	exports?: Record<string, string>;
	bin?: Record<string, string>;
	dependencies?: Record<string, string>;
	peerDependencies?: Record<string, string>;
	devDependencies?: Record<string, string>;
};
type BoundaryConfig = {
	roots: string[];
	cppIncludeRoots: string[];
	layers: LayerRule[];
	rules: BoundaryRule[];
};
type BoundaryIssue = {
	file: string;
	line: number;
	column: number;
	sourceLayer: string;
	targetLayer: string;
	target: string;
	specifier: string;
	reason: string;
};
type PackageIssue = { file: string; line: number; column: number; text: string; problem: string };
type CliOptions = {
	configPath: string;
	failOnIssues: boolean;
	summaryOnly: boolean;
	packagesOnly: boolean;
};

const TS_EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts'];
const JS_EXTENSIONS = ['.mjs', '.js'];
const CPP_EXTENSIONS = ['.c', '.cc', '.cpp', '.cxx', '.h', '.hh', '.hpp', '.hxx', '.inl'];
const DEFAULT_CONFIG_PATH = 'scripts/architecture_boundary_rules.json';
/** A manifest field a package leaves out. */
const NO_ENTRIES: Readonly<Record<string, string>> = {};

function normalizePath(value: string): string {
	return value.split(path.sep).join('/');
}

function repoPath(value: string): string {
	return normalizePath(path.relative(process.cwd(), value));
}

function readConfig(configPath: string): BoundaryConfig {
	return JSON.parse(fs.readFileSync(path.join(process.cwd(), configPath), 'utf8')) as BoundaryConfig;
}

function parseArgs(args: string[]): CliOptions {
	let configPath = DEFAULT_CONFIG_PATH;
	let failOnIssues = false;
	let summaryOnly = false;
	let packagesOnly = false;
	for (let index = 0; index < args.length; index += 1) {
		const arg = args[index];
		if (arg === '--packages') {
			packagesOnly = true;
			continue;
		}
		if (arg === '--fail-on-issues') {
			failOnIssues = true;
			continue;
		}
		if (arg === '--summary-only') {
			summaryOnly = true;
			continue;
		}
		if (arg === '--config') {
			configPath = args[index + 1];
			index += 1;
			continue;
		}
		if (arg === '--help') {
			printHelp();
			process.exit(0);
		}
		throw new Error(`Unknown argument: ${arg}`);
	}
	return { configPath, failOnIssues, summaryOnly, packagesOnly };
}

function printHelp(): void {
	console.log('Usage: npx tsx scripts/audit_architecture_boundaries.ts [--packages] [--summary-only] [--fail-on-issues] [--config <path>]');
}

function collectFiles(root: string, out: string[]): void {
	const fullRoot = path.join(process.cwd(), root);
	if (!fs.existsSync(fullRoot)) return;
	for (const entry of fs.readdirSync(fullRoot, { withFileTypes: true })) {
		const full = path.join(fullRoot, entry.name);
		if (entry.isDirectory()) {
			if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
			collectFiles(repoPath(full), out);
			continue;
		}
		if (!entry.isFile()) continue;
		const extension = path.extname(entry.name);
		if (TS_EXTENSIONS.includes(extension) || JS_EXTENSIONS.includes(extension) || CPP_EXTENSIONS.includes(extension)) {
			out.push(repoPath(full));
		}
	}
}

function fileMatchesPattern(file: string, pattern: string): boolean {
	if (pattern.endsWith('/**')) {
		const prefix = pattern.slice(0, -3);
		return file === prefix || file.startsWith(`${prefix}/`);
	}
	if (pattern.endsWith('/*.ts')) {
		const prefix = pattern.slice(0, -5);
		return path.posix.dirname(file) === prefix && file.endsWith('.ts');
	}
	return file === pattern;
}

function layerForFile(file: string, config: BoundaryConfig): string | null {
	for (const layer of config.layers) {
		for (const pattern of layer.paths) {
			if (fileMatchesPattern(file, pattern)) return layer.name;
		}
	}
	return null;
}

function boundaryRuleFor(sourceLayer: string, targetLayer: string, config: BoundaryConfig): BoundaryRule | null {
	for (const rule of config.rules) {
		if (rule.from === sourceLayer && rule.deny.includes(targetLayer)) return rule;
	}
	return null;
}

function existingTsCandidate(base: string): string | null {
	const candidates = [
		base,
		`${base}.ts`,
		`${base}.tsx`,
		`${base}.mts`,
		`${base}.cts`,
		path.posix.join(base, 'index.ts'),
		path.posix.join(base, 'index.tsx'),
	];
	for (const candidate of candidates) {
		const fullPath = path.join(process.cwd(), candidate);
		if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) return candidate;
	}
	return null;
}

function packageFile(rule: PackageRule, target: string): string {
	return normalizePath(path.posix.join(rule.root, target));
}

/** A relative specifier names a file; a package name names one of that package's exports. */
function resolveTsImport(fromFile: string, specifier: string, packages: readonly PackageRule[]): string | null {
	if (specifier.startsWith('.')) {
		const base = normalizePath(path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), specifier)));
		return existingTsCandidate(base);
	}
	const rule = packageNamed(specifier, packages);
	if (rule === undefined) return null;
	const target = rule.exports[`.${specifier.slice(rule.name.length)}`];
	return target === undefined ? null : packageFile(rule, target);
}

function addIssue(
	issues: BoundaryIssue[],
	config: BoundaryConfig,
	file: string,
	line: number,
	column: number,
	sourceLayer: string | null,
	target: string | null,
	specifier: string,
): void {
	if (sourceLayer === null || target === null) return;
	const targetLayer = layerForFile(target, config);
	if (targetLayer === null || targetLayer === sourceLayer) return;
	const rule = boundaryRuleFor(sourceLayer, targetLayer, config);
	if (rule === null) return;
	issues.push({ file, line, column, sourceLayer, targetLayer, target, specifier, reason: rule.reason });
}

function walkTsFile(file: string, onNode: (node: ts.Node, source: ts.SourceFile) => void): void {
	const source = ts.createSourceFile(file, fs.readFileSync(path.join(process.cwd(), file), 'utf8'), ts.ScriptTarget.Latest, true);
	const visit = (node: ts.Node): void => {
		onNode(node, source);
		ts.forEachChild(node, visit);
	};
	visit(source);
}

/** The module specifiers of a file: static, type and dynamic imports, re-exports and requires. */
function moduleSpecifiers(file: string, onSpecifier: (specifier: ts.StringLiteralLike, source: ts.SourceFile) => void): void {
	walkTsFile(file, (node, source) => {
		if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteralLike(node.moduleSpecifier)) {
			onSpecifier(node.moduleSpecifier, source);
		} else if (ts.isCallExpression(node) && node.arguments.length === 1 && ts.isStringLiteralLike(node.arguments[0])
			&& (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) {
			onSpecifier(node.arguments[0], source);
		}
	});
}

function collectTsIssues(file: string, config: BoundaryConfig, packages: readonly PackageRule[], issues: BoundaryIssue[]): void {
	const sourceLayer = layerForFile(file, config);
	moduleSpecifiers(file, (specifier, source) => {
		const target = resolveTsImport(file, specifier.text, packages);
		const position = source.getLineAndCharacterOfPosition(specifier.getStart(source));
		addIssue(issues, config, file, position.line + 1, position.character + 1, sourceLayer, target, specifier.text);
	});
}

function existingCppCandidate(base: string): string | null {
	if (fs.existsSync(path.join(process.cwd(), base))) return base;
	return null;
}

function resolveCppInclude(fromFile: string, specifier: string, config: BoundaryConfig): string | null {
	const relative = existingCppCandidate(normalizePath(path.posix.normalize(
		path.posix.join(path.posix.dirname(fromFile), specifier),
	)));
	if (relative) return relative;
	for (const root of config.cppIncludeRoots) {
		const candidate = normalizePath(path.posix.join(root, specifier));
		const resolved = existingCppCandidate(candidate);
		if (resolved) return resolved;
	}
	return null;
}

function collectCppIssues(file: string, config: BoundaryConfig, issues: BoundaryIssue[]): void {
	const sourceLayer = layerForFile(file, config);
	const source = fs.readFileSync(path.join(process.cwd(), file), 'utf8');
	const lines = source.split('\n');
	for (let index = 0; index < lines.length; index += 1) {
		const match = /^\s*#\s*include\s+"([^"]+)"/.exec(lines[index]);
		if (match === null) continue;
		const specifier = match[1];
		const target = resolveCppInclude(file, specifier, config);
		addIssue(issues, config, file, index + 1, lines[index].indexOf(specifier) + 1, sourceLayer, target, specifier);
	}
}

function readPackage(root: string): PackageRule {
	const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as PackageManifest;
	const exports = manifest.exports ?? NO_ENTRIES;
	const published = new Set([...Object.keys(manifest.dependencies ?? NO_ENTRIES), ...Object.keys(manifest.peerDependencies ?? NO_ENTRIES)]);
	const rule: PackageRule = {
		name: manifest.name, root, exports, entries: [], published,
		declared: new Set([...published, ...Object.keys(manifest.devDependencies ?? NO_ENTRIES)]),
	};
	for (const target of [...Object.values(exports), ...Object.values(manifest.bin ?? NO_ENTRIES)]) {
		if (TS_EXTENSIONS.includes(path.extname(target)) || JS_EXTENSIONS.includes(path.extname(target))) rule.entries.push(packageFile(rule, target));
	}
	return rule;
}

/** The root package and the npm workspaces, deepest first. */
function readPackages(): PackageRule[] {
	const manifest = JSON.parse(fs.readFileSync('package.json', 'utf8')) as { workspaces: string[] };
	const packages = [readPackage('')];
	for (const pattern of manifest.workspaces) {
		const roots = pattern.endsWith('/*')
			? fs.readdirSync(pattern.slice(0, -2), { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => `${pattern.slice(0, -1)}${entry.name}`)
			: [pattern];
		for (const root of roots) if (fs.existsSync(path.join(root, 'package.json'))) packages.push(readPackage(root));
	}
	return packages.sort((left, right) => right.root.length - left.root.length);
}

function packageForFile(file: string, packages: readonly PackageRule[]): PackageRule {
	return packages.find(rule => rule.root === '' || file === rule.root || file.startsWith(`${rule.root}/`))!;
}

function packageNamed(specifier: string, packages: readonly PackageRule[]): PackageRule | undefined {
	return packages.find(rule => specifier === rule.name || specifier.startsWith(`${rule.name}/`));
}

function pushIssue(issues: PackageIssue[], file: string, node: ts.Node, source: ts.SourceFile, text: string, problem: string): void {
	const position = source.getLineAndCharacterOfPosition(node.getStart(source));
	issues.push({ file, line: position.line + 1, column: position.character + 1, text, problem });
}

/** Every relative string in a TS or JS file (static, type and dynamic imports, URLs and file paths
 * alike) stays in its package; every package it names is one it declares. */
function collectTsPackageIssues(file: string, packages: readonly PackageRule[], issues: PackageIssue[]): void {
	const owner = packageForFile(file, packages);
	walkTsFile(file, (node, source) => {
		if (!ts.isStringLiteralLike(node) || !(node.text.startsWith('./') || node.text.startsWith('../'))) return;
		const target = normalizePath(path.posix.normalize(path.posix.join(path.posix.dirname(file), node.text)));
		if (packageForFile(target, packages) !== owner) pushIssue(issues, file, node, source, node.text, `reaches ${target} past its package; import it by package name through its exports`);
	});
	moduleSpecifiers(file, (specifier, source) => {
		const named = packageNamed(specifier.text, packages);
		if (named !== undefined && named !== owner && !owner.declared.has(named.name)) {
			pushIssue(issues, file, specifier, source, specifier.text, `names ${named.name}, which ${owner.name} does not declare`);
		}
	});
}

/** What a package's exports and bin reach inside it may name only its dependencies and peer
 * dependencies: a dev dependency serves its tests and scripts, never what it publishes. */
function collectPublishedIssues(packages: readonly PackageRule[], issues: PackageIssue[]): void {
	for (const rule of packages) {
		const seen = new Set<string>();
		const pending = [...rule.entries];
		while (pending.length !== 0) {
			const file = pending.pop()!;
			if (seen.has(file)) continue;
			seen.add(file);
			if (!TS_EXTENSIONS.includes(path.extname(file)) && !JS_EXTENSIONS.includes(path.extname(file))) continue;
			moduleSpecifiers(file, (specifier, source) => {
				if (specifier.text.startsWith('.')) {
					const target = resolveTsImport(file, specifier.text, packages);
					if (target !== null && packageForFile(target, packages) === rule) pending.push(target);
					return;
				}
				const named = packageNamed(specifier.text, packages);
				if (named === undefined) return;
				if (named === rule) {
					const target = resolveTsImport(file, specifier.text, packages);
					if (target !== null) pending.push(target);
				} else if (!rule.published.has(named.name)) {
					pushIssue(issues, file, specifier, source, specifier.text, `is published by ${rule.name} but names ${named.name}, which is not among its dependencies`);
				}
			});
		}
	}
}

/** A path alias would name another package's files without its exports: no tsconfig declares one. */
function collectPathAliasIssues(issues: PackageIssue[]): void {
	const listed = spawnSync('git', ['ls-files', '-z', '--', '*tsconfig*.json'], { encoding: 'utf8' });
	for (const file of listed.stdout.split('\0').filter(Boolean)) {
		const options = (ts.readConfigFile(file, ts.sys.readFile).config as { compilerOptions?: { paths?: Record<string, string[]> } }).compilerOptions;
		if (options?.paths === undefined) continue;
		for (const alias of Object.keys(options.paths)) issues.push({ file, line: 0, column: 0, text: alias, problem: 'is a path alias; import another package by its name through its exports' });
	}
}

function printPackageIssues(issues: PackageIssue[]): void {
	console.log(`package_boundary_issues,${issues.length}`);
	for (const issue of issues) {
		console.log(`${issue.file}:${issue.line}:${issue.column}: '${issue.text}' ${issue.problem}.`);
	}
}

function printIssues(issues: BoundaryIssue[], summaryOnly: boolean): void {
	const byEdge = new Map<string, number>();
	for (const issue of issues) {
		const key = `${issue.sourceLayer} -> ${issue.targetLayer}`;
		byEdge.set(key, (byEdge.get(key) ?? 0) + 1);
	}
	console.log(`architecture_boundary_issues,${issues.length}`);
	for (const [edge, count] of [...byEdge.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))) {
		console.log(`${edge},${count}`);
	}
	if (summaryOnly) return;
	for (const issue of issues) {
		console.log(`${issue.file}:${issue.line}:${issue.column}: ${issue.sourceLayer} -> ${issue.targetLayer}: ${issue.reason} (${issue.specifier} -> ${issue.target})`);
	}
}

function main(): void {
	const options = parseArgs(process.argv.slice(2));
	const config = readConfig(options.configPath);
	const files: string[] = [];
	for (const root of config.roots) collectFiles(root, files);
	const packageIssues: PackageIssue[] = [];
	const packages = readPackages();
	collectPathAliasIssues(packageIssues);
	const listed = spawnSync('git', ['ls-files', '-z', '--', ...[...TS_EXTENSIONS, ...JS_EXTENSIONS, '.cjs'].map(extension => `*${extension}`)], { encoding: 'utf8' });
	for (const file of listed.stdout.split('\0').filter(Boolean)) if (fs.existsSync(file)) collectTsPackageIssues(file, packages, packageIssues);
	collectPublishedIssues(packages, packageIssues);
	if (packageIssues.length !== 0) {
		printPackageIssues(packageIssues);
		process.exit(1);
	}
	if (options.packagesOnly) return;
	const issues: BoundaryIssue[] = [];
	for (const file of files) {
		const extension = path.extname(file);
		if (TS_EXTENSIONS.includes(extension)) {
			collectTsIssues(file, config, packages, issues);
		} else if (CPP_EXTENSIONS.includes(extension)) {
			collectCppIssues(file, config, issues);
		}
	}
	printIssues(issues, options.summaryOnly);
	if (options.failOnIssues && issues.length > 0) {
		process.exit(1);
	}
}

main();
