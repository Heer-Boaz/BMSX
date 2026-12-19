#!/usr/bin/env node
// The checkout runs its TypeScript programs through its own tsx; the toolchain release ships them built.
import 'tsx';
await import('../scripts/rominspector/rominspector.ts');
