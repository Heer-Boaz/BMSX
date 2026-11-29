module<const>

local handler_bit<const> = 1 << 30

local yieldable<const> = function(address)
	local thread<const>: *stopped_thread = address
	return (thread.protected_scope & handler_bit) == 0
end

return yieldable
