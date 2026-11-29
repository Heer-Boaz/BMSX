local launch<const> = require('kernel/heap_control_ids')
local start<const> = require('bmsx/startup')
local heap<const> = require('kernel/heap_bootstrap')
local diagnostics<const> = require('kernel/boot_diagnostics')
local image_bind<const> = require('kernel/system_image_bind')
local thread<const> = require('kernel/thread_create')
local frames<const> = require('kernel/thread_frame_storage')
local layout<const> = require('kernel/gc_runtime_layout')
local bridge<const> = require('kernel/exception_bridge')

local ram_base<const> = 0x08000000
local static_base<const> = 0x08040000
local management<const> = layout.management_offset
local operand_maps<const> = ram_base + management + layout.image_operand_maps_offset
local operand_backings<const> = ram_base + management + layout.image_operand_backings_offset
local system_bank<const> = ram_base + management + layout.system_global_bank_offset
local ordinary_bank<const> = system_bank + sizeof(namespace_bank)
local system_fit<const>: *u32 = 0x080101f4
local cart0_fit<const>: *u32 = 0x080101f8
local boot_image_address<const>: *addr = 32
local sys_control<const>: *u32 = 0x0801034c

struct boot_image
	before_constants: u32[5]
	constants: addr
	constant_count: u32
	before_directory: u32[4]
	buckets: addr
	bucket_count: u32
	before_sections: u32[2]
	data_source: addr
	data_size: u32
	data_target: addr
	bss_target: addr
	bss_size: u32
end

local stop_reset<const> = function()
	*sys_control = 8
	while true do halt_until_irq end
end

local head<const>: *root_head_input = ram_base + management + layout.remark_head_offset
local current_thread<const>: *addr = layout.current_thread_address
*current_thread = 0
head.string_index_tag = 0 -- T:5325 C:3220; retire the old binding before stopped collection
head.string_index_word = 0 -- T:5326 C:3221
local header<const> = *boot_image_address
local image<const>: *boot_image = header
local data_end<const>, bss_end<const> = image.data_target + image.data_size, image.bss_target + image.bss_size
local static_end = data_end > bss_end and data_end or bss_end
if static_end < static_base then static_end = static_base end
local floor<const> = ((static_end - ram_base + 4095) & ~4095)
-- RESET may have interrupted a heap write; never walk the abandoned arena.
heap.initialize_heap(management, floor)
local records<const>: *u32 = operand_maps
for word = 0, ((ordinary_bank + sizeof(namespace_bank) - operand_maps) >> 2) - 1 do records[word] = 0 end
local backings<const>: *u32 = operand_backings
for word = 0, ((3 * sizeof(image_operand_backing)) >> 2) - 1 do backings[word] = 0 end
if diagnostics.initialize_diagnostics(management, image.constants) ~= 0 then stop_reset() end
local thread_offset<const> = thread.create_thread(management, 0)
if thread_offset == 0 then stop_reset() end
local address<const> = ram_base + thread_offset
cop0.ram_end = ram_base + floor
heap.publish_system_directory(management, image.buckets, image.bucket_count)
if image_bind.bind_initial_image(management, header, ordinary_bank, system_bank, *system_fit, *cart0_fit, address) ~= 0 then stop_reset() end
local roots<const>: *root_descriptors = ram_base + management + layout.root_banks_offset
roots.root = address
roots.monitor = 0
local monitor_offset<const> = thread.create_thread(management, 0)
if monitor_offset == 0 then stop_reset() end
roots.monitor = ram_base + monitor_offset
-- The reset bank does not use the managed Thread's register backing.
-- Prepare the startup window before either managed entry can execute.
if frames.prepare_frame_space(management, address, start.managed_entry_slots, 0, 0, cop0.event_cycles) ~= 0 then stop_reset() end
local boot_thread<const>: *stopped_thread = address
boot_thread.status = 1
-- The first managed register window can require new backing, before the monitor
-- or the rest of the System libraries have started.
local monitor_ready<const>: *word = bridge.monitor_ready
*monitor_ready = 0
cop0.system_vector = start.exception_bridge
roots.active = address
blua32.svc(launch.start_program, start.prepared_entry, -1)
stop_reset()
