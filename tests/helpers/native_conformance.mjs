import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

// A suite can select a completed build and run conformance without letting
// each runner reconfigure or write that CMake tree.
export function buildNativeTestTargets(targets, {
	buildDirectory = 'build-cpp-tests',
	configure = [],
	parallel = '4',
} = {}) {
	const prebuilt = process.env.BMSX_TEST_NATIVE_BUILD_DIR;
	if (prebuilt !== undefined) return resolve(prebuilt);
	execFileSync('cmake', ['-S', 'machine/cpp', '-B', buildDirectory, '-G', 'Ninja', '-DBMSX_BUILD_TESTS=ON', ...configure], { stdio: 'inherit' });
	execFileSync('cmake', ['--build', buildDirectory, '--target', ...targets, '--parallel', parallel], { stdio: 'inherit' });
	return resolve(buildDirectory);
}

export function nativeConformanceRunner(target, options) {
	return resolve(buildNativeTestTargets([target], options), target);
}
