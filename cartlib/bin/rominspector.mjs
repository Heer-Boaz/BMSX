#!/usr/bin/env node
// cartlib's checkout runs its TypeScript tools through its own tsx; its release ships them built.
import 'tsx';
await import('../tools/rominspector/rominspector.ts');
