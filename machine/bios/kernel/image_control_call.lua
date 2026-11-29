module<const>

local tags<const> = require('kernel/value_type')
local frames<const> = require('kernel/thread_frame_storage')
local live_binding<const> = require('kernel/live_image_bind')
local previous_user_mode<const> = 1 << 3
local invalid_argument<const> = 10

local receive<const> = function(owner, destination, count)
	if destination == nil then return invalid_argument end
	local context<const>: *new_thread_record = owner
	local slot<const> = destination
	if cop0.edomain ~= -1 or (cop0.status & previous_user_mode) ~= 0 then return invalid_argument end
	if count ~= 6 then return invalid_argument end
	local arguments<const>: *u32 = frames.internal.value_planes(owner, slot + 1)
	local result<const> = live_binding.bind_live(arguments)

	-- Publish relocated storage before the issuing instruction stream resumes.
	cop0.ebacking = context.stack_block
	cop0.ecapacity = context.stack_capacity
	local words<const>, kinds<const> = frames.internal.value_planes(owner, slot)
	local output<const>: *u32 = words
	local kind<const>: *u8 = kinds
	*output, *kind = result, tags.integer_tag
	return nil
end

return { receive = receive }
