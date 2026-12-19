// Behavioral/runtime fixtures admit their actors through ordinary World
// construction, rather than publishing synthetic inspector memberships.
export const WORLD_ACTOR_FIXTURE = `
local fixture_world<const> = require('cartlib/world/world')
local fixture_prefab<const> = require('cartlib/world/prefab')
require('cartlib/gx/display').reset_320x240()
fixture_world.configure({ framebuffer_count = 1, gameplay_interval_vblanks = 1, frame_interval_vblanks = 1,
	ticks = {}, spaces = { 'fixture' } })
local fixture_spawn<const> = function(definition_id, options, factories)
	fixture_prefab.define({ def_id = definition_id, components = factories })
	return fixture_world.spawn(definition_id, options)
end
`;
