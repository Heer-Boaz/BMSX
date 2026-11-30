module<const>

local live_binding<const> = require('kernel/live_image_bind')
local floor<const> = require('kernel/heap_floor')
local boot_binding<const> = require('kernel/system_image_bind')
local previous_user_mode<const> = 1 << 3
local invalid_argument<const> = 10

local receive<const> = function(owner, destination, count)
	local context<const>: *new_thread_record = owner
	if cop0.edomain ~= -1 or (cop0.status & previous_user_mode) ~= 0 then return invalid_argument end
	if count ~= 6 then return invalid_argument end
	local arguments<const>: *u32 = cop0.ebacking + (destination + 1) * sizeof(u32)
	local result<const> = live_binding.bind_live(arguments)

	-- Publish relocated storage before the issuing instruction stream resumes.
	local backing<const> = context.stack_block
	cop0.ebacking = backing
	cop0.ecapacity = context.stack_capacity
	local output<const>: *u32 = backing + destination * sizeof(u32)
	*output = result
	return nil
end

local admit_cartridge<const> = function(arguments)
	local words<const>: *u32 = arguments
	local end_address<const> = floor.admit_static_end(words[0])
	if end_address == 0 then return 0 end
	cop0.ram_end = end_address
	return boot_binding.bind_cartridge(words[1], words[2], words[3], words[4], words[5]) == 0 and 1 or 0
end

return { receive = receive, admit_cartridge = admit_cartridge }
