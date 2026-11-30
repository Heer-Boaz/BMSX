module<const>

-- Source basis: 1599e7a80b6c742d35333aff4c3b7bbde2671c64.
-- T/C: LuaHeap; I/J/H: ThreadRecord; L/N: collector; A/B: allocator
-- bindings; F/G: frame extent; M: RAM; X/Y: CPU; P/S: existing projection;
-- E: faults; V/W: native derived Thread views.
-- This operation owns reservation through publication, not CPU call entry.
-- The Thread being grown is an explicit root until its replacement
-- backing is published. The Thread traces its own entry and arguments.
local layout<const> = require('kernel/gc_runtime_layout') -- T:24,27-30 C:23-25 X:3983-4016
local root_inputs<const> = require('kernel/gc_root_inputs') -- X:3997-4016 S:168-188 P:119-122
local allocator<const> = require('kernel/dlmalloc') -- T:227-229,236 C:234-238,244 A:57-69 B:54-67
local admission<const> = require('kernel/heap_admission') -- T:73-106,223-226 C:81-116,230-233
local operands<const> = require('kernel/gc_operand_roots')
local collector<const> = require('kernel/gc_step') -- L:1109-1124 N:1213-1229

local word_mask<const> = 0x003ffffc -- M:9 I:163,186 J:101,129,132
local value_bytes<const> = 5 -- I:29 H:14 T:212 C:220
local current_or_fresh<const> = 0 -- T:92,225 C:103,232
local out_of_memory<const> = 9 -- E:43 T:86 L:1111 C:98 N:1214

local value_planes<const> = function(address, first) -- I:156-165 J:91-106; borrow the slot planes without resizing them
	local thread<const>: *new_thread_record = layout.ram_base + (address & word_mask) -- I:157-159 J:92-94
	local base<const> = layout.ram_base + (thread.stack_block & word_mask) -- I:163 J:101-102
	return base + 4 * first, base + 4 * thread.stack_capacity + first -- I:164-165 J:103-106
end

local update_charge<const> = function(occupied, previous, requested) -- T:304-306 C:307-310
	if previous ~= requested then -- T:305 C:308
		local charged<const>: *u32 = layout.ram_base + occupied -- T:284-285,305 C:309-310
		*charged = *charged - previous + requested -- T:285,305 C:310
	end
end

local resize_value_stack<const> = function(arena, occupied, address, capacity) -- I:156-174 J:91-115
	local thread<const>: *new_thread_record = layout.ram_base + (address & word_mask) -- I:157-159 J:92-94
	local old<const>, previous<const> = thread.stack_block, thread.stack_capacity -- I:158-159 J:93-94
	local bytes<const> = capacity * value_bytes -- I:160 J:95
	local block = old -- I:161 J:96
	if capacity > previous then -- I:161 J:97
		local offset<const> = allocator.bmsx_dlmalloc_resize_backing(arena, old - layout.ram_base, bytes) -- I:161 A:67-69 J:98 B:64-66
		if offset == 0 then return false end -- I:162 J:99
		block = layout.ram_base + offset -- A:69 B:66
	end
	local base<const> = layout.ram_base + (block & word_mask) -- I:163 J:101-102
	local old_tags<const>, tags<const> = base + previous * 4, base + capacity * 4 -- I:164 J:103,106
	local kept<const> = capacity < previous and capacity or previous -- I:164 J:103
	local aligned<const> = kept & ~3 -- I:165 J:106; two aligned tag-plane bases
	if tags > old_tags and tags < old_tags + kept then -- I:165 J:106; copyWithin/memmove overlap direction
		local from<const>: *u8 = old_tags -- I:165 J:106
		local to<const>: *u8 = tags -- I:165 J:106
		for index = kept - 1, aligned, -1 do to[index] = from[index] end -- I:165,170 J:106,111
		local words<const>: *u32 = old_tags -- I:165 J:106
		local target<const>: *u32 = tags -- I:165 J:106
		for index = (aligned >> 2) - 1, 0, -1 do target[index] = words[index] end -- I:165,170 J:106,111
	else -- I:165 J:106; disjoint, same, or left-moving tag plane
		local words<const>: *u32 = old_tags -- I:165 J:106
		local target<const>: *u32 = tags -- I:165 J:106
		for index = 0, (aligned >> 2) - 1 do target[index] = words[index] end -- I:165,170 J:106,111
		local from<const>: *u8 = old_tags -- I:165 J:106
		local to<const>: *u8 = tags -- I:165 J:106
		for index = aligned, kept - 1 do to[index] = from[index] end -- I:165,170 J:106,111
	end
	if capacity > previous then -- I:166 J:107
		local start<const>: *u32 = old_tags -- I:167 J:108
		local added<const> = capacity - previous -- I:167-168 J:108-109
		for index = 0, added - 1 do start[index] = 0 end -- I:167,170 J:108,111
		local low<const>, high<const> = tags + previous, base + bytes -- I:168 J:109
		local middle<const> = (low + 3) & ~3 -- I:168 J:109; split the same byte extent at word boundaries
		local lane = low -- I:168 J:109
		while lane < middle and lane < high do -- I:168 J:109
			local tag<const>: *u8 = lane -- I:168 J:109
			*tag = 0 -- I:168,170 J:109,111
			lane = lane + 1 -- I:168 J:109
		end
		for position = lane, high - 4, 4 do -- I:168 J:109
			local tag_word<const>: *u32 = position -- I:168 J:109
			*tag_word = 0 -- I:168,170 J:109,111
			lane = position + 4 -- I:168 J:109
		end
		for position = lane, high - 1 do -- I:168 J:109
			local tag<const>: *u8 = position -- I:168 J:109
			*tag = 0 -- I:168,170 J:109,111
		end
	end
	if capacity < previous then allocator.bmsx_dlmalloc_shrink(arena, old - layout.ram_base, bytes) end -- I:171 J:112 A:71-72 B:68-70
	thread.stack_block = block -- I:172 J:113
	thread.stack_capacity = capacity -- I:172 J:113
	update_charge(occupied, previous * value_bytes, bytes) -- I:173 T:304-306 J:114 C:307-310
	return true -- I:174 J:115
end

local grow_backing<const> = function(management, address, values, root, source_cycles) -- T:200-238 C:209-246
	local arena<const> = management + layout.arena_offset -- T:227 A:25 C:234 B:20
	local thread<const>: *new_thread_record = layout.ram_base + (address & word_mask) -- T:215-217 C:223-224
	local requested<const>, previous<const> = values * value_bytes, thread.stack_capacity * value_bytes
	local charged<const> = requested - previous -- T:202,223-225 C:211,230-232
	local projected = false -- X:3997-4016 S:168-188; projection is lazy, never repeated on retry
	local recovery = current_or_fresh -- T:92,225 C:103,232
	if requested > previous then -- T:202,218-225 C:211,225-232
		local debt<const> = admission.allocation_debt(arena, charged) -- T:75 C:85
		if debt < 0 then -- T:76,93 C:86,104
			if charged > admission.heap_capacity(arena) then return out_of_memory + 1 end -- T:86 C:98 E:43; an impossible request does not collect
			repeat -- T:94-96 C:105-107
				recovery = admission.begin_allocation_recovery(arena, recovery) -- T:95 L:1110-1117 C:106 N:1213-1220
				if recovery < 0 then -- L:1111 N:1214
					root_inputs.release_string_work(management) -- X:4009-4013 S:180-184; only reachable after a projected epoch
					return out_of_memory + 1 -- L:1111 N:1214 E:43
				end
				if not projected then -- X:3997-4007 S:169-178
					root_inputs.publish(management) -- T:95,202,224 C:106,211,231 X:3997-4007 S:169-178
					projected = true -- X:3997-4007 S:169-178
				end
				local work<const> = collector.finish_epoch(management, collector.step_words, address, 0, root) -- L:1123 N:1226; retain the Thread and pin its backing
				source_cycles = admission.spend_assist_allowance(source_cycles, work) -- X:5197-5199 Y:2805-2807; shadow source allowance, not charged twice
			until admission.logical_fits(arena, charged) ~= 0 -- T:96 C:107
		elseif debt > 0 and source_cycles >= admission.internal.work_word_cycles then -- T:77-79 C:87-90 X:5201-5207 Y:2809-2815
			local pressure<const> = admission.logical_assist_pressure(arena, charged) -- T:78 C:88
			local words<const> = admission.limit_assist_allowance(admission.logical_assist_allowance(debt, pressure), source_cycles) -- T:79 C:89-90 X:5203-5206 Y:2811-2814
			root_inputs.publish(management) -- X:3997-4007 S:169-178 T:79 C:90
			projected = true -- X:3997-4007 S:169-178
			local work<const> = collector.assist(management, words, address, root) -- T:79 C:90 X:5207 Y:2815
			source_cycles = admission.spend_assist_allowance(source_cycles, work) -- X:5208 Y:2816
			admission.credit_logical_assist(arena, charged, debt, pressure, work) -- T:80 C:91
		end
	end
	local words<const> = admission.reservation_assist_allowance(arena, requested, source_cycles) -- T:101-106,203,226 C:112-116,212,233 L:934-953 N:985-1003
	if words >= 0 then -- L:952-953 N:1001-1002; zero is a present source allowance
		if not projected then -- X:3997-4007 S:169-178
			root_inputs.publish(management) -- X:3997-4007 S:169-178
			projected = true -- X:3997-4007 S:169-178
		end
		collector.assist(management, words, address, root) -- T:105,203,226 C:116,212,233 X:5207 Y:2815
	end
	while true do -- T:204,228 C:213,235
		if resize_value_stack(arena, management + layout.occupied_offset, address, values) then -- T:205-206,229-235 C:214,238-243
			if projected then collector.finish_operation(management, root) end -- X:4009-4013 S:180-184
			return 0
		end
		recovery = admission.begin_allocation_recovery(arena, recovery) -- T:207,238 C:215,246 L:1110-1117 N:1213-1220
		if recovery < 0 then break end -- L:1111 N:1214
		if not projected then -- X:3997-4007 S:169-178
			root_inputs.publish(management) -- T:207,238 C:215,246 X:3997-4007 S:169-178
			projected = true -- X:3997-4007 S:169-178
		end
		collector.finish_epoch(management, collector.step_words, address, 0, root) -- L:1123 N:1226; retry starts at the original physical reservation
	end
	if projected then collector.finish_operation(management, root) end -- X:4009-4013 S:180-184
	return out_of_memory + 1 -- L:1111 N:1214 E:43
end

-- Only the stopped launcher reuses a backing in place. Reset its complete
-- allocation before publishing the next program's initial window.
local reset_backing<const> = function(address)
	local thread<const>: *new_thread_record = address
	local base<const> = thread.stack_block
	local bytes<const> = thread.stack_capacity * value_bytes
	local count<const> = bytes >> 2
	local words<const>: *u32 = base
	for index = 0, count - 1 do words[index] = 0 end
	local tail<const>: *u8 = base
	for index = count * 4, bytes - 1 do tail[index] = 0 end
end

local reserve_backing<const> = function(management, address, value_end, source_cycles, at_safe_point)
	local thread<const>: *new_thread_record = address
	if value_end <= thread.stack_capacity then return 0 end
	local capacity<const> = 1 << (allocator.internal.highest_bit(value_end - 1) + 1)
	-- A window fault can interrupt any instruction. It may grow the backing,
	-- but only a safe-point admission may run collection to recover space.
	if not at_safe_point then
		local arena<const> = management + layout.arena_offset
		local charge<const> = (capacity - thread.stack_capacity) * value_bytes
		if admission.logical_fits(arena, charge) ~= 0
			and resize_value_stack(arena, management + layout.occupied_offset, address, capacity) then return 0 end
		return out_of_memory + 1
	end
	return grow_backing(management, address, capacity, address | operands.thread_scope_bit, source_cycles)
end

return {
	internal = { value_planes = value_planes, grow_backing = grow_backing, resize_value_stack = resize_value_stack, update_charge = update_charge },
	reserve_backing = reserve_backing, reset_backing = reset_backing,
}
