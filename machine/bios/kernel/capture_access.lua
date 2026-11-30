module<const>

local barrier<const> = require('kernel/gc_barrier')
local requests<const> = require('kernel/heap_control_ids')

local read<const> = function(address)
	local cell<const>: *capture_cell = address
	if (cell.flags & 1) == 0 then
		local closed<const>: *closed_capture_cell = address
		return closed.payload, closed.tag
	end
	local payload<const>, tag<const> = blua32.svc_resumable(requests.read_open_capture, address)
	return payload, tag
end

local write_open<const> = function(address, payload, tag)
	local cell<const>: *capture_cell = address
	local owner<const>: *new_thread_record = cell.owner
	local pair<const>: *value_pair_words = owner.stack_block + 4 * cell.word
	pair.payload, pair.tag = payload, tag
end

local write<const> = function(address, payload, tag)
	local cell<const>: *capture_cell = address
	if (cell.flags & 1) == 0 then
		barrier.store_closed_upvalue(address, payload, tag)
	else
		local _<const> = blua32.svc_resumable(requests.write_open_capture, address, payload, tag)
	end
end

return { read = read, write = write, write_open = write_open }
