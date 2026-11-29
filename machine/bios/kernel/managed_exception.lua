local firmware_ids<const> = require('kernel/heap_control_ids')
local globals<const> = require('kernel/global_bank')
local layout<const> = require('kernel/gc_runtime_layout')

return function()
	local bank<const> = layout.ram_base + layout.management_offset + layout.system_global_bank_offset
	local handler<const> = globals.read_name(bank, blua32.payload('exception'))
	handler()
	blua32.svc(firmware_ids.leave_monitor)
end
