module<const>

local layout<const> = require('kernel/gc_runtime_layout')
local frames<const> = require('kernel/thread_frame_storage')
local captures<const> = require('kernel/frame_upvalue')
local count_mask<const> = (1 << 18) - 1
local window_mask<const> = (1 << 20) - 1
local word_mask<const> = 0x003ffffc
local invalid_argument<const> = 10

local receive<const> = function(owner, destination, count)
	if destination == nil or count ~= 4 then return invalid_argument end

	local context<const>: *stopped_thread = owner
	local depth<const> = context.frame_depth & count_mask
	local frame<const>: *stopped_frame = layout.ram_base + ((context.frame_block + (depth - 1) * sizeof(stopped_frame)) & word_mask)
	local position<const> = (frame.stack_base & window_mask) + destination
	local input_words<const>, input_tags<const> = frames.internal.value_planes(owner, position + 1)
	local arguments<const>: *u32 = input_words
	local kinds<const>: *u8 = input_tags
	return (captures.store_value(arguments[0], kinds[0], arguments[1], kinds[1],
		arguments[2], kinds[2], arguments[3], kinds[3]))
end

return { receive = receive }
