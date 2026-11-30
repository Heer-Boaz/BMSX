module<const>

-- Source basis: 91ce105cf4d9649c20b9e04205dede1df9f8b297.
-- T/C: CPU; I/J: Thread view; R/S: Thread record; F/G: Frame words;
-- U/V/W: Upvalue; H/K: GC handle admission; P: object words; M: RAM.
-- A/B: arena and GC lane offsets.
-- Keep each frame's guest storage live until its open cells are closed.
-- Retirement does not alter the CPU latches or any derived host frame view.
local layout<const> = require('kernel/gc_runtime_layout') -- A:8,11 B:13 K:21
local captures<const> = require('kernel/gc_capture_trace') -- T:4303,4307 C:2982,2986 H:154-156 K:292-294 U:39-60 V:42-62
local barrier<const> = require('kernel/gc_barrier') -- U:50 V:53
local frames<const> = require('kernel/thread_frame_storage')
local requests<const> = require('kernel/heap_control_ids')
local gc_control<const> = require('kernel/gc_control').internal
local ram_base<const> = layout.ram_base -- M:6
local record_mask<const> = 0x003ffff8 -- P:5-7
local chain_limit<const> = 0x00400000 // 16 -- W:11,20 U:9,18 M:7
local open<const> = 1 -- U:13 W:15
local change_link<const> = offsetof(closed_capture_cell.gray)
local sign_bit<const> = 0x80000000 -- C:2984; raw unsigned slot comparison

local retire_open_cells<const> = function(control, arena, owner, first_slot) -- T:4298 C:2977
	local thread<const>: *new_thread_record = owner -- T:4299 C:2978
	local head<const> = thread.open_head -- T:4299 C:2978
	if head == 0 then return 0 end
	local address = head -- T:4300 C:2979
	local frontier<const>: *thread_frontier = ram_base + control + gc_control.trace_record_offset
	-- A parked trace may name a cell in the suffix being retired.
	-- Advance that iterator before closing repurposes its next word.
	local tracing<const> = blua32.word_eq(frontier.record, owner)
	local closed = 0 -- T:4301 C:2980
	while address ~= 0 and closed < chain_limit do -- T:4302 C:2981
		local cell_address<const> = captures.internal.cell_record_address(arena, address) -- T:4303 H:140-144,148-149,154-155 C:2982 K:253-256,288-293
		if cell_address == 0 then break end -- T:4303-4304 H:156 C:2982-2983 K:294
		local cell<const>: *capture_cell = cell_address -- T:4303 H:155-156 C:2982 K:293-294
		if (cell.flags & open) == 0 then break end -- T:4303-4304 H:156 U:25-26 C:2982-2983 K:294 V:27-28
		if first_slot ~= 0 and (cell.word ~ sign_bit) < (first_slot ~ sign_bit) then break end -- T:4305 C:2984
		if tracing and blua32.word_eq(frontier.open, address) then frontier.open = cell.next end
		address = cell.next -- T:4306 C:2985
		local tag<const>, word<const> = captures.internal.load_open_upvalue(cell_address) -- T:4307 U:39-43,53-60 C:2986 V:42-46,56-62
		local value<const>: *closed_capture_cell = cell_address
		value.gray, value.payload, value.tag = 0, word, tag
		cell.flags = cell.flags & ~open
		if barrier.internal.has_edge(tag) then barrier.write_barrier(control, cell_address & record_mask, change_link, 1) end -- T:4307 U:50 C:2986 V:53; canonical C++ color store
		closed = closed + 1 -- T:4308 C:2987
	end
	local remaining<const> = first_slot == 0 and 0 or address -- T:4310 C:2989
	if head ~= remaining then thread.open_head = remaining end -- T:4311 C:2990
	return closed -- T:4312 C:2991
end

local close_scope<const> = function(first)
	local current_thread<const>: *addr = layout.current_thread_address
	local thread<const>: *new_thread_record = *current_thread
	if thread.open_head == 0 then return end
	local _<const> = blua32.svc_resumable(requests.close_capture_scope, first)
end

-- The launcher runs on the exception backing. No outgoing slot is live
-- once its open cells are closed and the new program is admitted.
local retire_program<const> = function(management, address)
	local control<const> = management + layout.control_offset -- U:50 V:53
	local arena<const> = management + layout.arena_offset -- H:140-143 K:253-256
	local thread<const>: *new_thread_record = address -- T:871 I:42-43 C:3206 J:31
	retire_open_cells(control, arena, address, 0)
	frames.reset_backing(address)
	thread.protected_scope = 0
	thread.entry = 0 -- T:873 I:53 C:3208
	thread.error_word = 0 -- T:874 I:60-61 C:3209 J:48-49
	thread.error_kind = 0 -- T:874 I:60-61 C:3209 J:48-49
end

return {
	retire_open_cells = retire_open_cells,
	close_scope = close_scope,
	retire_program = retire_program,
}
