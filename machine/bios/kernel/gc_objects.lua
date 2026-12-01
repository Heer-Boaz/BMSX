module<const>

-- Source basis: 70791ac4b03d36b191348c5810ca2cf3af2dc6c2.
-- T/C/H refer to the two GcHeap owners and the C++ header. A/B/D are
-- the Table record owners, O/P are GC object constants, V/W are Value tags,
-- I/J are Thread record kinds, U/Z are Upvalue records, and M is RAM decode.
-- L/K/E are the Closure owners.
local control_layout<const> = require('kernel/gc_control') -- T:740,744,762 C:802,806,824
local allocator<const> = require('kernel/dlmalloc_record') -- T:789,792,799-802 C:849,852,859-862 A:167-168,172 B:510-511,516
local closures<const> = require('kernel/canonical_closure_index') -- T:790-792 C:850-852 L:35 K:54; weak membership is retired by its RAM owner
local records<const> = require('kernel/managed_record_layout')
local ram_base<const> = 0x08000000 -- M:6
local ram_word_mask<const> = 0x003ffffc -- M:9
local ram_byte_mask<const> = 0x003fffff -- M:7
local color_offset<const> = 1 -- O:3 P:6
local color_mask<const> = 3 -- O:4 P:7
local object_link_before<const> = 4 -- O:10 P:14
local table_kind<const> = 6 -- V:9-11 W:21-23
local closure_kind<const> = 7 -- V:9-11 W:21-22
local thread_kind<const> = 4 -- I:33 J:18
local dead_thread<const> = 4
local upvalue_kind<const> = 11 -- U:11 Z:13
local upvalue_bytes<const> = 16 -- U:9 Z:11
local table_header_charge<const> = 32 -- A:53 D:43
local array_slot_charge<const> = 5 -- A:167 B:511
local hash_slot_charge<const> = 10 -- A:19,168 B:19,73-75,510
local closure_latched<const> = 8 << 16 -- L:33,36 K:52,55 T:791 C:851
local capture_high_byte<const> = 3 -- L:37 K:56
local capture_gray_word<const> = 4 -- O:8 P:15
local gray_index_bits<const> = 19 -- O:12 P:17
local capture_low_bits<const> = 32 - gray_index_bits -- L:38 K:57
local closure_prefix_bytes<const> = 16 -- L:40 K:59
local closure_latched_bytes<const> = 20 -- L:41 K:60
local thread_bytes<const> = sizeof(new_thread_record)
local value_slot_bytes<const> = sizeof(u32) -- I:29 J:14

local free_table<const> = function(arena, occupied, address, hash_first) -- T:782 C:842 A:165,170 B:508,514
	local table<const>: *table_creation_header = ram_base + (address & ram_word_mask) -- A:120 B:508 D:55-58
	if hash_first ~= 0 then -- A:166-168 B:509-511; preserve the C++ release order
		local hash<const> = table.hash_storage -- B:509 D:55
		if hash ~= 0 then allocator.bmsx_dlmalloc_release_record(arena, hash - ram_base, hash_slot_charge * table.hash_capacity, occupied) end -- B:510,73-75 D:58
		local array<const> = table.array_storage -- B:511 D:56
		if array ~= 0 then allocator.bmsx_dlmalloc_release_record(arena, array - ram_base, array_slot_charge * table.array_capacity, occupied) end -- B:511 D:57
	else -- A:166-168 B:509-511; preserve the TS release order
		local array<const>, hash<const> = table.array_storage, table.hash_storage -- A:136-137,166
		if array ~= 0 then allocator.bmsx_dlmalloc_release_record(arena, array - ram_base, array_slot_charge * table.array_capacity, occupied) end -- A:132,167
		if hash ~= 0 then allocator.bmsx_dlmalloc_release_record(arena, hash - ram_base, hash_slot_charge * table.hash_capacity, occupied) end -- A:133,168
	end
	allocator.bmsx_dlmalloc_release_object(arena, address - ram_base, table_header_charge, occupied) -- A:171-172 B:515-516
end

local free_closure<const> = function(arena, occupied, address, header) -- T:789-792 C:849-852
	if (header & 0xff) == closure_kind and (header & (closures.canonical_flag << 16)) ~= 0 then closures.retire(address) end -- T:787-788 C:846-848 L:35 K:54
	local low_word<const>: *u32 = ram_base + ((address + capture_gray_word) & ram_word_mask) -- L:50-51 E:68-69
	local low<const> = *low_word >> gray_index_bits -- L:51 E:69
	local high_byte<const>: *u8 = ram_base + ((address + capture_high_byte) & ram_byte_mask) -- L:52 E:70
	local high<const> = *high_byte & 0x7f -- L:52 E:70
	local captures<const> = low | (high << capture_low_bits) -- L:53 E:71
	local tail<const> = (header & closure_latched) ~= 0 and closure_latched_bytes or 0 -- T:791 C:851 L:42-43 K:64-65
	local bytes<const> = closure_prefix_bytes + 4 * captures + tail -- L:42-43 K:64-65
	allocator.bmsx_dlmalloc_release_object(arena, address - ram_base, bytes, occupied) -- T:792 C:852
end

local release_thread_backing<const> = function(arena, occupied, address)
	local thread<const>: *new_thread_record = address
	local block<const> = thread.stack_block
	if block ~= 0 then
		allocator.bmsx_dlmalloc_release_record(arena, block - ram_base, thread.stack_capacity * value_slot_bytes, occupied)
		thread.stack_block, thread.stack_capacity = 0, 0
	end
end

local free_thread<const> = function(arena, occupied, address) -- T:796-797,799-800,802 C:857,859-860,862
	release_thread_backing(arena, occupied, address)
	allocator.bmsx_dlmalloc_release_object(arena, address - ram_base, thread_bytes, occupied) -- T:802 C:862
end

-- RAM instruction state carries the loop across yields. The kind-byte clear
-- in release_object invalidates host observations; no host action participates
-- in reclaiming a record or publishing the quantum's count and cursor.
local sweep_objects<const> = function(control, arena, occupied, growing_thread, compact_threads, hash_first, allowance) -- T:738 C:801
	local cursor<const>: *u32 = ram_base + control + control_layout.internal.sweep_link_offset -- T:739-740 C:802
	local link = *cursor -- T:741 C:803
	if link == 0 then return 0 end -- T:742 C:804
	local link_word: *u32 = ram_base + (link & ram_word_mask) -- T:743 C:805
	local address = *link_word -- T:743 C:805
	local white_byte<const>: *u8 = ram_base + control + control_layout.internal.white_offset -- T:89,744 C:806 H:92
	local white<const> = *white_byte & 1 -- T:89,744 C:806 H:92
	local work, removed = 0, 0 -- T:745-746 C:807-808
	while address ~= 0 and work < allowance do -- T:747 C:809
		local next_link<const> = address - object_link_before -- T:750 C:812
		local next_word<const>: *u32 = ram_base + (next_link & ram_word_mask) -- T:751 C:813
		local next_record<const> = *next_word -- T:751 C:813
		local header_word<const>: *u32 = ram_base + (address & ram_word_mask) -- T:752 C:814
		local header<const> = *header_word -- T:752 C:814
		local garbage<const> = ((header >> 8) & color_mask) == (white ~ 1) -- T:753 C:815
		local kind<const> = header & 0xff -- T:769-770 C:831-832
		if garbage then -- T:754,771 C:816,833
			*link_word = next_record -- T:755 C:817
			removed = removed + 1 -- T:756 C:818
			if kind == table_kind then -- T:781 C:841
				free_table(arena, occupied, address, hash_first) -- T:782 C:842
			elseif kind == thread_kind then -- T:786,796 C:845,857
				free_thread(arena, occupied, address) -- T:796-797,799-800,802 C:857,859-860,862
			elseif kind == upvalue_kind then -- T:789 C:849
				allocator.bmsx_dlmalloc_release_object(arena, address - ram_base, upvalue_bytes, occupied) -- T:789,792 C:849,852
			elseif kind == records.record_kind or kind == records.array_kind then
				local object<const>: *managed_record_header = address
				local descriptor<const>: *managed_type_descriptor = object.type_id
				local bytes<const> = kind == records.array_kind and ((records.header_bytes + object.length * descriptor.stride + 7) & ~7) or descriptor.body_bytes
				allocator.bmsx_dlmalloc_release_object(arena, address - ram_base, bytes, occupied)
			else -- T:786,789 C:845,849
				free_closure(arena, occupied, address, header) -- T:790-792 C:850-852
			end
		else -- T:757 C:819
			link = next_link -- T:757 C:819
			link_word = next_word -- T:755,757 C:817,819
			local color<const>: *u8 = ram_base + ((address + color_offset) & ram_byte_mask) -- T:772 C:834
			*color = white -- T:772 C:834
			if kind == thread_kind and compact_threads ~= 0 and address ~= growing_thread then
				local thread<const>: *new_thread_record = address
				-- Dead threads retain their identity, but have no live register window.
				if thread.status == dead_thread then release_thread_backing(arena, occupied, address) end
			end
		end
		work = work + 1 -- T:758,773,779,784,794,804 C:820,835,839,843,853,863
		address = next_record -- T:759 C:821
	end
	if removed ~= 0 then -- T:761 C:823
		local count<const>: *u32 = ram_base + control + control_layout.internal.object_count_offset -- T:762 C:824
		*count = *count - removed -- T:763 C:825
	end
	if address ~= 0 then *cursor = link else *cursor = 0 end -- T:765 C:827
	return work -- T:766 C:828
end

return {
	internal = { release_thread_backing = release_thread_backing, free_table = free_table, free_closure = free_closure, free_thread = free_thread },
	sweep_objects = sweep_objects,
}
