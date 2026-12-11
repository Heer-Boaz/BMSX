import { nativeConformanceRunner } from '../tests/helpers/native_conformance.mjs';

// Bring the native test runners a Node test area starts up to date, once per suite.
for (const target of process.argv.slice(2)) nativeConformanceRunner(target);
