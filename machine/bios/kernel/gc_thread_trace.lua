module<const>

-- Source basis: 9b002adf22c0a496d45fac0bca5cab2030cda3b9.
-- T/C/H GcHeap; I/J Thread records; F/G controls; U/V Upvalues;
-- S/N Value storage; M RAM decode; O/P object layout;
-- A/B word arithmetic.
-- The caller admits and pops a Thread gray head, or resumes its saved
-- frontier. The former native CONCATN and protected-call roots now live
-- in ordinary argument windows, described by the stopped continuation.
local control_layout<const> = require('kernel/gc_control') -- T:416 C:413
local stack_maps<const> = require('kernel/gc_stack_map')
local captures<const> = require('kernel/gc_capture_trace') -- T:436,442 C:435,442
local mark<const> = require('kernel/gc_mark') -- T:413,417-419,431,453,474 C:414-416,430,456,482
local layout<const> = require('kernel/gc_runtime_layout') -- M:6 R:30
local ram_base<const> = layout.ram_base -- M:6
local ram_size<const> = 0x00400000 -- M:7
local word_mask<const> = ram_size - 4 -- M:9
local trace_head<const> = 4 -- T:25 H:23
local thread_visits<const> = 12 -- T:28 H:27
local trace_record_offset<const> = control_layout.internal.trace_record_offset -- T:33 H:32
local thread_kind<const> = 4 -- I:33 J:18
local new_thread<const>, dead_thread<const>, failed_thread<const> = 0, 4, 5
local closure_kind<const> = 7 -- T:328-329 C:280-281
local thread_bytes<const> = sizeof(new_thread_record)


local trace_thread<const> = function(control, arena, metadata, address, atomic, limit, resumed, pending_string_work, replace_color_byte) -- T:410-411 C:410
	local thread<const>: *new_thread_record = ram_base + (address & word_mask) -- T:412,417-422 C:414-419 I:118-120 J:51-52
	local work = 0 -- T:414 C:411
	if resumed == 0 then -- T:415 C:412
		if atomic == 0 then control_layout.append_visit(control, thread_visits, address) end -- T:416 C:413
		mark.mark_record(control, arena, thread.resumer, thread_kind, trace_head, replace_color_byte) -- T:306-318,417 C:259-265,272-273,414
		local entry<const> = thread.entry -- T:418 C:415
		if (entry & layout.thread_entry_code_bit) == 0 then -- R:30; only heap Closure entries are collectible
			mark.mark_record(control, arena, entry, closure_kind, trace_head, replace_color_byte) -- T:312-318,328-329,418 C:259-265,280-281,415
		end
		local _<const>, strings<const> = mark.mark_value(control, arena, metadata, thread.error_kind, thread.error_word, trace_head, replace_color_byte) -- T:419 C:416 J:67-69
		work = (thread_bytes >> 2) + pending_string_work + strings -- T:420 C:417
		pending_string_work = 0 -- T:420 C:417; native String latch drain
	end
	local frontier<const>: *thread_frontier = ram_base + control + trace_record_offset -- T:518,522-524 C:529,537-540
	local open = thread.open_head
	if resumed ~= 0 then open = frontier.open end
	local backing<const> = thread.stack_block
	while open ~= 0 and work < limit do
		local cell<const>: *capture_cell = open
		local cell_work<const>, strings<const> = captures.trace_open_slot(control, arena, metadata, backing, open, replace_color_byte)
		open = cell.next
		work = work + cell_work + pending_string_work + strings
		pending_string_work = 0
	end
	-- A stack map and its frame chain belong to a single suspension.
	-- Do not retain an index into that chain across mutator execution.
	if open == 0 then
		local status<const> = thread.status
		if status ~= new_thread and status ~= dead_thread and status ~= failed_thread then
			work = work + stack_maps.trace_stack(control, arena, metadata,
				backing, thread.saved_basis, thread.saved_pc, thread.saved_domain, replace_color_byte)
		end
		if resumed ~= 0 then -- T:495 C:505
			frontier.record = 0 -- T:496 C:506
			frontier.cursor = 0 -- T:496 C:506
			frontier.open = 0 -- T:497 C:507
		end
		return work, pending_string_work -- T:499,535 C:509,553
	end
	frontier.record = address -- T:501 C:511
	frontier.cursor = 0 -- T:501 C:511
	frontier.open = open -- T:502 C:512
	return work, pending_string_work -- T:503,535 C:513,553
end

return { trace_thread = trace_thread }
