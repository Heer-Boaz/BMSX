local isa<const> = require('bmsx/blua32')

-- A suspended caller retains initialized homes below the lent window.
-- The child owns its own arguments; reserved but unwritten staging words
-- do not become roots merely because the allocator has passed them.
local record<const> = function(state, continuation, first_lent)
	local active<const>, temporaries<const> = state.active_roots, state.temporary_roots
	local roots<const> = {}
	for i = 1, #active do roots[i] = active[i] end
	for lane = state.temporary_register_base, first_lent - 1 do
		local root<const> = temporaries[lane]
		if root ~= nil then roots[#roots + 1] = root end
	end
	local maps<const> = state.stack_maps
	maps[#maps + 1] = { pc_offset = continuation * isa.instruction_bytes, roots = roots, tuples = state.root_tuples }
end

local byte_count<const> = function(sites)
	if #sites == 0 then return 0 end
	local bytes = sizeof(u32) + #sites * sizeof(stack_map_entry)
	for index = 1, #sites do
		local site<const> = sites[index]
		local roots<const> = site.roots
		local kinds = 0
		for root_index = 1, #roots do
			if (roots[root_index] & isa.stack_map_pair_bit) == 0 then kinds = kinds + 1 end
		end
		bytes = bytes + (1 + #roots) * sizeof(u16) + ((kinds + 1) & ~1)
		local count<const> = #site.tuples
		if count ~= 0 then bytes = bytes + (1 + 2 * count) * sizeof(u16) end
	end
	return (bytes + sizeof(u32) - 1) & -sizeof(u32)
end

-- The emitter supplies sorted offsets in final, WIDE-inclusive code bytes.
local write<const> = function(sites, address)
	local count<const>: *u32 = address
	local entries<const>: *stack_map_entry = address + sizeof(u32)
	*count = #sites
	local cursor = address + sizeof(u32) + #sites * sizeof(stack_map_entry)
	for index = 1, #sites do
		local site<const> = sites[index]
		entries[index - 1].pc_offset = site.pc_offset
		entries[index - 1].link_plus_one = 0
		entries[index - 1].lent_delta = site.lent_delta or 0
		entries[index - 1].roots_offset = cursor - address
		local slots<const>: *u16 = cursor
		local roots<const> = site.roots
		local tuples<const> = site.tuples
		slots[0] = #roots | (#tuples == 0 and 0 or isa.stack_map_has_tuples)
		local kinds: *u8 = cursor + (#roots + 1) * sizeof(u16)
		for root_index = 1, #roots do
			local root<const> = roots[root_index]
			slots[root_index] = root & 0xffff
			if (root & isa.stack_map_pair_bit) == 0 then
				*kinds = root >> isa.stack_map_root_tag_shift
				kinds = kinds + sizeof(u8)
			end
		end
		cursor = (kinds + 1) & ~1
		if #tuples ~= 0 then
			local ranges<const>: *u16 = cursor
			ranges[0] = #tuples
			for tuple_index = 1, #tuples do
				local tuple<const> = tuples[tuple_index]
				ranges[2 * tuple_index - 1] = tuple.first
				ranges[2 * tuple_index] = tuple.count
			end
			cursor = cursor + (1 + 2 * #tuples) * sizeof(u16)
		end
	end
	return (cursor + sizeof(u32) - 1) & -sizeof(u32)
end

return { record = record, byte_count = byte_count, write = write }
