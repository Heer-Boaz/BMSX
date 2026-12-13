local fsm_component<const> = require('cartlib/fsm/fsm_component')
local fsm<const> = require('cartlib/fsm/fsm')

local fsm_library<const> = {}

-- Publish for future components. Existing actors own their execution layout
-- and subscriptions until disposal, even if the same name is published again.
function fsm_library.register(machine_name, blueprint)
	fsm_component.set_definition(machine_name, fsm.state_definition.new(machine_name, blueprint))
end

return fsm_library
