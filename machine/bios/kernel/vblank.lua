local interrupts<const> = require('kernel/interrupts')

local vblank<const> = {}

-- The IRQ is the only writer of the posted sequence. A VBlank arriving
-- between a waiter's comparison and consumption remains visible next time.
local posted<const>: *word = interrupts.vblank_count
bss consumed_vblank: word
local consumed<const>: *word = consumed_vblank

function vblank.clear()
	*consumed = *posted
end

function vblank.wait()
	while *consumed == *posted do
		halt_until_irq
	end
	*consumed = *consumed + 1
end

return vblank
