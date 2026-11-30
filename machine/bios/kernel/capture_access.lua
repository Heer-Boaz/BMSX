module<const>

local frames<const> = require('kernel/thread_frame_storage').internal
local barrier<const> = require('kernel/gc_barrier')
local requests<const> = require('kernel/heap_control_ids')

bss captured_value: pair

local read<const> = function(address)
	local cell<const>: *capture_cell = address
	if (cell.flags & 1) == 0 then return address + offsetof(closed_capture_cell.payload) end
	local _<const> = blua32.svc_resumable(requests.read_open_capture, address, captured_value)
	return captured_value
end

local write_open<const> = function(address, payload, tag)
	local cell<const>: *capture_cell = address
	local words<const>, tags<const> = frames.value_planes(cell.owner, cell.word)
	local word<const>: *u32 = words
	local kind<const>: *u8 = tags
	*word, *kind = payload, tag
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
