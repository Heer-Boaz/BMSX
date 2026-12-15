local irq<const> = require('cartlib/irq')
local irq_source<const> = require('cartlib/irq/source')

local vblank<const> = {}

local sequence = 0

local on_vblank_irq<const> = function()
	sequence = sequence + 1
end

local init_vblank_irq<const> = function()
	irq.register(irq_source.vblank, on_vblank_irq)
end
init_vblank_irq()

-- No argument waits for the next edge. Pass the previous return value to
-- include edges that occurred during work (for instance a GPU fence).
function vblank.wait(after)
	if after == nil then after = sequence end
	while sequence == after do
		halt_until_irq
	end
	return sequence
end

return vblank
