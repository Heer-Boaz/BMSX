module<entry>
-- A running cart for the monitor tests (tests/machine/monitor.test.ts): it prints
-- the global `resumed` once something has set it, so leaving the monitor shows.
local irq_ack<const>: *word = 0x08000004
local irq_mask<const>: *word = 0x08000008
local irq_vblank<const> = 0x0004
local vblanks = 0
resumed = false

function irq(flags)
	*irq_ack = flags
	vblanks = vblanks + 1
end
*irq_mask = irq_vblank
print('MONITOR TEST RUNNING')

while true do
	repeat
		await interrupt
	until vblanks ~= 0
	vblanks = 0
	if resumed then
		print(resumed)
		resumed = false
	end
end
