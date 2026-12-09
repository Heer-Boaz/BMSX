-- Fixed-size RAM slots in a BSS span the cart supplies (its working-set bound).
-- Live owners keep stable slot addresses; a retired slot's first word is the
-- free link. Slot memory holds scalars only: the collector never scans it.
local slot_pool<const> = {}

function slot_pool.new(base, slot_bytes, slot_count)
	return { base = base, slot_bytes = slot_bytes, slot_count = slot_count,
		_next_slot = 0, _free = 0 }
end

function slot_pool.acquire(pool)
	local address<const> = pool._free
	if address ~= 0 then
		local link<const>: *word = address
		pool._free = *link
		return address
	end
	local index<const> = pool._next_slot
	if index == pool.slot_count then
		error('slot pool capacity exceeded')
	end
	pool._next_slot = index + 1
	return pool.base + index * pool.slot_bytes
end

function slot_pool.release(pool, address)
	local link<const>: *word = address
	*link = pool._free
	pool._free = address
end

return slot_pool
