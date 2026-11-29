module<const>

local launch<const> = require('kernel/heap_control_ids')
local startup<const> = require('bmsx/startup')


local enter<const> = function()
	blua32.svc(launch.start_program, startup.managed_entry, -1)
	while true do halt_until_irq end
end

return { enter = enter }
