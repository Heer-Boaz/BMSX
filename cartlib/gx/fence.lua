local irq<const> = require('cartlib/irq')
local irq_source<const> = require('cartlib/irq/source')
local gx_gpu<const> = require('cartlib/gx/gpu')

-- A fence is a GP0 IRQ request in the ordered command stream: the GPU raises
-- its interrupt when it gets there, after every command before it.
local fence<const> = {}

bss gx_fences_passed: word

irq.register(irq_source.gpu, function()
	*gx_fences_passed = *gx_fences_passed + 1
	gx_gpu.ack_irq()
end)

function fence.passed()
	return *gx_fences_passed
end

-- Returns once the GPU has passed a fence since `passed` was read.
function fence.wait(passed)
	while *gx_fences_passed == passed do
		await interrupt
	end
end

return fence
