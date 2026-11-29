module<const>

local cells<const> = require('kernel/gc_capture_trace').internal
local frames<const> = require('kernel/thread_frame_storage').internal
local barrier<const> = require('kernel/gc_barrier')
local layout<const> = require('kernel/gc_runtime_layout')

bss captured_value: value

local read<const> = function(closure, index)
	local address<const> = cells.capture_address(blua32.payload(closure), index)
	local tag<const>, word<const> = cells.load_upvalue(address)
	local payload<const>: *u32 = captured_value
	local kind<const>: *u8 = captured_value + layout.value_cell_tag_offset
	*payload, *kind = word, tag
	local result<const>: *value = captured_value
	return *result
end

local write<const> = function(closure, index, value)
	local address<const> = cells.capture_address(blua32.payload(closure), index)
	local cell<const>: *capture_cell = address
	if (cell.flags & 1) == 0 then
		barrier.store_closed_upvalue(address, value)
	else
		local words<const>, tags<const> = frames.value_planes(cell.owner, cell.word)
		local word<const>: *u32 = words
		local kind<const>: *u8 = tags
		*word, *kind = blua32.payload(value), blua32.tag(value)
	end
end

return { read = read, write = write }
