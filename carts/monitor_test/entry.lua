module<entry>
-- A running cart for the monitor tests (tests/machine/monitor.test.ts): it prints
-- the global `resumed` once something has set it, so leaving the monitor shows.
local irq_module<const> = require('cartlib/irq')

local irq_mask<const>: *word = 0x08000008
local irq_vblank<const> = 0x0004
local vblanks = 0
resumed = false

irq_module.register(irq_vblank, function()
	vblanks = vblanks + 1
end)
*irq_mask = irq_vblank
print('MONITOR TEST RUNNING')

while true do
	repeat
		halt_until_irq
	until vblanks ~= 0
	vblanks = 0
	if resumed then
		print(resumed)
		resumed = false
	end
end
