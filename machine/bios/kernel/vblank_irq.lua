module<const>

local requests<const> = require('kernel/heap_control_ids')
local events<const> = require('kernel/interrupts')

struct irq_deliveries
	posted: u32[11]
	delivered: u32[11]
end

bss deliveries: irq_deliveries

-- Only the physical IRQ vector advances posted. The ordinary dispatcher
-- advances delivered before invoking software; neither overwrites the
-- other's state if another IRQ arrives between its load and store.
local user_irq<const> = function()
	local wake<const>: *word = events.callback_pending
	local pending<const>: *word = 0x08000000
	local mask<const>: *word = 0x08000008
	local ack<const>: *word = 0x08000004
	local flags = *pending & *mask & 0x7ff
	*ack = flags
	local queue<const>: *irq_deliveries = deliveries
	local index = 0
	while flags ~= 0 do
		if (flags & 1) ~= 0 then queue.posted[index] = queue.posted[index] + 1 end
		flags = flags >> 1
		index = index + 1
	end
	*wake = 1
	blua32.rfe()
end

local dispatch<const> = function(waiting)
	local wake<const>: *word = events.callback_pending
	if *wake == 0 then return nil end
	-- Clear before reading the producers, never afterwards: an interrupt
	-- that arrives during this pass leaves another poll outstanding.
	*wake = 0
	local pending<const>: *word = events.monitor_pending
	if *pending ~= 0 then blua32.svc_resumable(events.monitor_request) end
	local queue<const>: *irq_deliveries = deliveries
	local flags = 0
	for index = 0, 10 do
		local delivered<const> = queue.delivered[index]
		local posted<const> = queue.posted[index]
		if delivered ~= posted then
			local next_delivery<const> = delivered + 1
			queue.delivered[index] = next_delivery
			if next_delivery ~= posted then *wake = 1 end
			flags = flags | (1 << index)
		end
	end
	if (flags & events.vblank) ~= 0 then
		-- Unlike the physical IRQ, the callback poll is a compiler safe point.
		blua32.svc_resumable(waiting ~= 0 and requests.collect_vblank_idle or requests.collect_vblank)
	end
	if flags ~= 0 then return flags end
	return nil
end

return { user_irq = user_irq, dispatch = dispatch }
