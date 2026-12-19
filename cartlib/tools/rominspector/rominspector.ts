#!/usr/bin/env node
// BMSX's ROM inspector with cartlib's resources: their names, types, source paths and previews.
// Usage: npx tsx cartlib/tools/rominspector/rominspector.ts <romfile> [--bios <path>] [--ui] [--list] [--manifest] [--blua32-asm] [--blua32-symbols] [--cycle-cost]
import { runRomInspector } from '../../../scripts/rominspector/inspector';
import { loadAssetLayer } from './asset_view';

void runRomInspector(process.argv.slice(2), loadAssetLayer);
