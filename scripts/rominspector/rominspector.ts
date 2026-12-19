#!/usr/bin/env node
// Usage: npx tsx scripts/rominspector/rominspector.ts <romfile> [--bios <path>] [--ui] [--list] [--manifest] [--blua32-asm] [--blua32-symbols] [--cycle-cost]
import { runRomInspector } from './inspector';

void runRomInspector(process.argv.slice(2), null);
