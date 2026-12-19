import * as path from 'node:path';

import { HEADLESS_OPTIONS_HELP, parseHeadlessOptions, requiredOptionValue, type HeadlessOptions } from '../../../hosts/node/headless/options';

/** What Studio's tooling host adds to the headless host: a Lua test suite on the cart, Studio on
 * real workspace files under host control, and the fantasy-CPU profiler. */
export type NodeToolingMode =
	| { kind: 'test'; path: string; caseName: string | undefined }
	| { kind: 'studio'; workspaceRoot: string; port: number; stepped: boolean }
	| { kind: 'profile' };

export type NodeToolingCommand =
	| { kind: 'help' }
	| { kind: 'run'; options: HeadlessOptions; tooling: NodeToolingMode };

export const NODE_TOOLING_HELP = `Run BMSX validation tooling in a headless Node host.

Usage: node <bundle>.js [options] [romFolder]

Options:
${HEADLESS_OPTIONS_HELP}
  --test <file>              Run a packaged Lua test suite.
  --case <name>              Select one named case from --test.
  --studio-workspace <dir>   Run Studio with real workspace files; requires --control.
  --cpu-profile              Profile fantasy-CPU instructions, plain or with --input-timeline.`;

export function parseNodeToolingOptions(
	argv: readonly string[],
	artifactDebug: boolean,
	defaultFrameIntervalMs: number,
): NodeToolingCommand {
	let test: string | undefined;
	let caseName: string | undefined;
	let workspaceRoot: string | undefined;
	let cpuProfile = false;
	const options = parseHeadlessOptions(argv, artifactDebug, defaultFrameIntervalMs, (args, index) => {
		switch (args[index]) {
			case '--test':
				test = path.resolve(requiredOptionValue(args, index, '--test'));
				return 2;
			case '--case':
				caseName = requiredOptionValue(args, index, '--case');
				return 2;
			case '--studio-workspace':
				workspaceRoot = path.resolve(requiredOptionValue(args, index, '--studio-workspace'));
				return 2;
			case '--cpu-profile':
				cpuProfile = true;
				return 1;
		}
		return 0;
	});
	if (options === 'help') return { kind: 'help' };
	if (caseName !== undefined && test === undefined) throw new Error('--case requires --test.');
	if (test !== undefined) {
		if (options.mode.kind !== 'plain' || workspaceRoot !== undefined || cpuProfile) throw new Error('--test runs alone.');
		return { kind: 'run', options, tooling: { kind: 'test', path: test, caseName } };
	}
	if (workspaceRoot !== undefined) {
		if (options.mode.kind !== 'control' || cpuProfile) throw new Error('--studio-workspace requires --control.');
		return { kind: 'run', options, tooling: { kind: 'studio', workspaceRoot, port: options.mode.port, stepped: options.mode.stepped } };
	}
	if (!cpuProfile || options.mode.kind === 'control') {
		throw new Error('Studio tooling runs --test, --studio-workspace with --control, or --cpu-profile; the headless host plays, replays timelines and serves control.');
	}
	return { kind: 'run', options, tooling: { kind: 'profile' } };
}
