module<const>

local ids<const> = require('kernel/heap_control_ids')
local layout<const> = require('kernel/gc_runtime_layout')
local tags<const> = require('kernel/value_type')
local frames<const> = require('kernel/thread_frame_storage')
local live_binding<const> = require('kernel/live_image_bind')
local retire<const> = require('kernel/thread_retire')
local previous_user_mode<const> = 1 << 3
local invalid_argument<const> = 10

local receive<const> = function(owner, token, destination, count)
	if destination == nil then return invalid_argument end
	local context<const>: *new_thread_record = owner
	local slot<const> = destination
	if cop0.edomain ~= -1 or (cop0.status & previous_user_mode) ~= 0 then return invalid_argument end
	if count ~= (token == ids.bind_live_image and 6 or 2) then return invalid_argument end
	local arguments<const>: *u32 = frames.internal.value_planes(owner, slot + 1)
	local result
	if token == ids.bind_live_image then
		result = live_binding.bind_live(arguments)
	else
		local management<const> = layout.management_offset
		result = frames.reserve_backing(management, owner, arguments[0], 0, arguments[1])
		if result == 0 then retire.prepare_exec(management, owner) end
	end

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
