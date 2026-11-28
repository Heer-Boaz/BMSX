local irq_mask_register<const>: *word = 0x08000008

local handlers<const> = {}
local irq_dispatcher<const> = {}

-- FLAGS was acknowledged when the BIOS posted the delivery.
function irq_dispatcher.register(source, handler)
	handlers[source] = handler
	*irq_mask_register = *irq_mask_register | source
end

function irq_dispatcher.unregister(source)
	handlers[source] = nil
	*irq_mask_register = *irq_mask_register & ~source
end

-- Requiring cartlib/irq installs the cartridge IRQ vector before any subsystem
-- can unmask its source. Bare-metal carts remain free to define their own irq()
-- instead of requiring this dispatcher.
function irq(flags)
	local pending = flags
	while pending ~= 0 do
		local source<const> = pending & (0 - pending)
		local handler<const> = handlers[source]
		if handler ~= nil then handler(source) end
		pending = pending - source
	end
end

return irq_dispatcher
