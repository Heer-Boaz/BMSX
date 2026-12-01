import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { parseSystemRomImage, parseCartridgePackage } from '../../../machine/ts/rompack/image';
import { SYSTEM_ROM_BASE, CART_ROM_BASE } from '../../../machine/ts/spec/bmsx/memory_map';
import { romSizes } from './rom_sizes';
const [system, cart, output] = process.argv.slice(2);
assert.ok(system && cart && output, 'roms.ts BIOS CART OUTPUT.json');
writeFileSync(output, JSON.stringify({
  system:{file:basename(system),...romSizes(parseSystemRomImage(readFileSync(system)),SYSTEM_ROM_BASE)},
  cart:{file:basename(cart),...romSizes(parseCartridgePackage(readFileSync(cart)),CART_ROM_BASE)},
},null,2)+'\n');
