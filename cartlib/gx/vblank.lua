local irq<const> = require('cartlib/irq')
local source<const> = require('cartlib/irq/source')

local vblank<const> = {}
local sequence = 0

irq.register(source.vblank, function()
	sequence = sequence + 1
end)

-- Wait for the next edge, not for frames missed during work.
function vblank.wait()
	local current<const> = sequence
	repeat
		await interrupt
	until sequence ~= current
end

return vblank
