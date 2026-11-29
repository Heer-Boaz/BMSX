module<const>

-- Source basis: 1a77f86de7ee9943612a729dc32f2534fda7b6a3.
-- T/C are the ThreadRecord implementations, H is its C++ layout. F/G
-- own frame layouts, L/N logical accounting, A/B the arena adapter,
-- and M the memory decode. This is only the shrink path; the live views
-- are rebound by the caller after the physical work retires.
local allocator<const> = require('kernel/dlmalloc') -- T:171,206 C:112,152 A:70-72 B:68-70
local ram_base<const> = 0x08000000 -- A:71 B:69 M:6
local ram_word_mask<const> = 0x003ffffc -- T:121,129,163,203 H:37,41 C:101,149 M:9
local value_slot_bytes<const> = 5 -- T:29,160,173,221 H:14,38 C:95,114,171
local resize_record_charge<const> = function(occupied, old_bytes, new_bytes) -- L:293-294 N:304-308
	local charged<const>: *u32 = ram_base + occupied -- L:272-274 N:306
	*charged = *charged - old_bytes + new_bytes -- L:272-274,294 N:305-308; only strictly shrinking extents reach this path
end

local shrink_stack_backing<const> = function(state, occupied, address, capacity) -- T:156,222 C:91,172; shrink-only branch
	local thread<const>: *new_thread_record = ram_base + (address & ram_word_mask) -- T:157-159 C:92-94
	-- Only the shrink outcome reaches this path (T:161-162,166-169 C:97-100,107-110).
	-- The live Thread already owns its backing.
	local block<const>, previous<const> = thread.stack_block, thread.stack_capacity -- T:158-161 C:93-96
	local bytes<const> = capacity * value_slot_bytes -- T:160 C:95
	local offset<const> = block & ram_word_mask -- T:163 C:101-102
	local tags<const>, old_tags<const> = offset + capacity * 4, offset + previous * 4 -- T:164 C:103,106; kept=min(previous,capacity)=capacity
	-- Halving makes the retained source and destination disjoint and
	-- word-aligned. The ordered stores are the private RAM write frontier.
	local aligned<const> = capacity & ~3 -- T:165,170 C:106,111
	for index = 0, aligned - 4, 4 do -- T:165,170 C:106,111
		local source<const>: *u32 = ram_base + old_tags + index -- T:165 C:106
		local destination<const>: *u32 = ram_base + tags + index -- T:165,170 C:106,111
		*destination = *source -- T:165,170 C:106,111; ordinary firmware store tracks the changed word
	end
	for index = aligned, capacity - 1 do -- T:165,170 C:106,111
		local source<const>: *u8 = ram_base + old_tags + index -- T:165 C:106
		local destination<const>: *u8 = ram_base + tags + index -- T:165,170 C:106,111
		*destination = *source -- T:165,170 C:106,111; preserve the final partial word
	end
	allocator.bmsx_dlmalloc_shrink(state, block - ram_base, bytes) -- T:171 C:112 A:70-72 B:68-70
	thread.stack_block = block -- T:172 C:113
	thread.stack_capacity = capacity -- T:172 C:113
	resize_record_charge(occupied, previous * value_slot_bytes, bytes) -- T:173-174 C:114-115 L:293-294 N:304-308; the caller ignores the always-successful resize result
end

-- A suspended window has no architectural top. Its full backing is live.
-- Only a finished thread with closed captures has released all its slots.
local shrink_stack<const> = function(state, occupied, address)
	local thread<const>: *new_thread_record = address
	if thread.status ~= 4 or thread.open_head ~= 0 or thread.stack_capacity <= 8 then return 0 end
	shrink_stack_backing(state, occupied, address, 8)
	return 8 * value_slot_bytes
end

return { shrink_stack = shrink_stack, internal = { shrink_stack_backing = shrink_stack_backing, resize_record_charge = resize_record_charge } }
