import { readFileSync } from 'node:fs';
import { GX_DISPLAY_PRESET_MODULE_SOURCE } from '../../toolchain/ts/rompack/gx_display_preset_module';
import { GX_REGISTER_MODULE_SOURCE } from '../../toolchain/ts/rompack/gx_register_module';

// Production World and its dependencies. This CPU fixture exercises structural
// ownership through the cart configuration path without a host lifecycle model.
export const WORLD_CPU_MODULES = [
	'cartlib/dma', 'cartlib/irq', 'cartlib/irq/source',
	'cartlib/gx/command_list', 'cartlib/gx/display', 'cartlib/gx/gpu', 'cartlib/gx/gp0', 'cartlib/gx/vram',
	'cartlib/world/prefab', 'cartlib/world/scene', 'cartlib/world/scene_library',
	'cartlib/util/program_batch_set', 'cartlib/world/space', 'cartlib/world/component_work', 'cartlib/world/system_manager',
	'cartlib/world/scene_plan', 'cartlib/world/world', 'cartlib/world/world_object',
	'cartlib/world/spatial_hierarchy', 'cartlib/math/affine2', 'cartlib/math/affine3',
	'cartlib/world/object_2d', 'cartlib/world/object_3d',
].map(path => ({ path, source: readFileSync(`${path}.lua`, 'utf8') }));
WORLD_CPU_MODULES.push(
	...['gpu/system_vram_region', 'tty/layout'].map(path => ({ path, source: readFileSync(`machine/bios/${path}.lua`, 'utf8') })),
	{ path: 'bmsx/gx_display_presets', source: GX_DISPLAY_PRESET_MODULE_SOURCE },
	{ path: 'bmsx/gx_registers', source: GX_REGISTER_MODULE_SOURCE },
	{ path: 'bmsx/system_assets', source: `module<const>
rodata texture: word[3] = { 0xa0000000, 0x02d002c0, 0x00fc0140 }
return { bin_gx_system_texture_addr = texture }` },
);

export const WORLD_CPU_SETUP = `
local world<const> = require('cartlib/world/world')
local world_object<const> = require('cartlib/world/world_object')
local prefab<const> = require('cartlib/world/prefab')
local scenes<const> = require('cartlib/world/scene_library')
local registry<const> = require('cartlib/registry')
local base_component<const> = require('cartlib/component/base_component')
local object_2d<const> = require('cartlib/world/object_2d')
local object_3d<const> = require('cartlib/world/object_3d')
local hierarchy<const> = require('cartlib/world/spatial_hierarchy')
local clock<const> = require('cartlib/clock')
require('cartlib/gx/display').reset_320x240()
local configure_world<const> = function(ticks, gameplay_interval_vblanks, gameplay_clock_rate, spaces)
	world.configure({ framebuffer_count = 1, gameplay_interval_vblanks = gameplay_interval_vblanks or 1,
		frame_interval_vblanks = 1, gameplay_clock_rate = gameplay_clock_rate,
		ticks = ticks, spaces = spaces or { 'main', 'other' } })
end
-- A started World opens its mutation barrier only inside a scheduled tick group.
local barrier_work
local barrier_tick<const> = { group = 10, clock_source = clock.frame, update = function()
	local work<const> = barrier_work
	if work ~= nil then
		barrier_work = nil
		work()
	end
end }
local in_barrier<const> = function(work)
	barrier_work = work
	world.update()
end
-- With the barrier closed, a spawn commits and publishes before it returns.
prefab.define({ def_id = 'barrier.probe', class = world_object })
local barrier_closed<const> = function()
	local probe<const> = world.spawn('barrier.probe', {})
	local closed<const> = registry:get(probe.id) == probe
	probe:mark_for_disposal()
	return closed
end
configure_world({ barrier_tick })
`;
