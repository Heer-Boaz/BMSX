module<const>

local isa<const> = require('bmsx/blua32')
local mark<const> = require('kernel/gc_mark')
local resident<const> = require('kernel/runtime_code')
local tags<const> = require('kernel/value_type')
local trace_head<const> = 4

-- The linker places one function address per ROM function immediately
-- before text, sorted by entry PC rather than the stable export slot.
-- The continuation belongs to the issuing instruction even if it equals
-- the entry address of the following function.
local rom_function<const> = function(continuation, domain)
	local base, aperture = 0, 0
	if blua32.word_le(isa.cart_rom_base, continuation - isa.instruction_bytes) then
		base = isa.cart_rom_base
		aperture = isa.cart_read_qualifier | (domain << 31)
	end
	local image_offset<const>: *addr = (base | aperture) + isa.rom_image_offset
	local header<const>: *u32 = (base | aperture) + *image_offset
	local function_count<const> = header[isa.image_function_count_word]
	local index<const>: *u32 = (header[isa.image_text_word] | aperture) - 4 * function_count
	local first, last = 0, function_count
	while blua32.word_lt(first, last) do
		local mid<const> = (first + last) >> 1
		local fn<const>: *u32 = index[mid] + aperture
		if blua32.word_lt(fn[isa.function_code_address_word_index], continuation) then first = mid + 1 else last = mid end
	end
	return index[first - 1]
end

-- An interrupted PC can fall between safe points. It must never select the
-- root list of its successor, even when the two PCs are one word apart.
local locate<const> = function(maps, pc_offset)
	local count<const>: *u32 = maps
	local entries<const>: *stack_map_entry = &count[1]
	local first, last = 0, *count
	while blua32.word_lt(first, last) do
		local mid<const> = (first + last) >> 1
		if blua32.word_lt(entries[mid].pc_offset, pc_offset) then first = mid + 1 else last = mid end
	end
	if blua32.word_eq(first, *count) or not blua32.word_eq(entries[first].pc_offset, pc_offset) then return 0 end
	return &entries[first]
end

local trace_frame<const> = function(control, arena, metadata, frame, list, replace_color_byte)
	local slots<const>: *u32 = frame
	local roots<const>: *u16 = list
	local header<const> = roots[0]
	local fixed<const> = header & isa.stack_map_root_count_mask
	local kinds: *u8 = &roots[fixed + 1]
	local work = 1
	for index = 1, fixed do
		local root<const> = roots[index]
		local lane<const> = root & ~isa.stack_map_pair_bit
		local tag
		if (root & isa.stack_map_pair_bit) ~= 0 then
			tag = slots[lane + 1]
			work = work + 1
		else
			tag = *kinds
			kinds = kinds + sizeof(u8)
		end
		local payload = slots[lane]
		if tag == 16 then
			if (payload & 1) ~= 0 then payload = 0 else tag = tags.closure_tag end
		end
		local _<const>, strings<const> = mark.mark_value(control, arena, metadata, tag, payload, trace_head, replace_color_byte)
		work = work + 1 + strings
	end
	if (header & isa.stack_map_has_tuples) ~= 0 then
		local ranges<const>: *u16 = (kinds + 1) & ~1
		for index = 1, ranges[0] do
			local lane = slots[ranges[2 * index - 1]]
			local stop<const> = lane + 2 * slots[ranges[2 * index]]
			while blua32.word_lt(lane, stop) do
				local _<const>, strings<const> = mark.mark_value(control, arena, metadata, slots[lane + 1], slots[lane], trace_head, replace_color_byte)
				work = work + 2 + strings
				lane = lane + 2
			end
		end
	end
	return work
end

-- The stopped continuation supplies the first function and PC. Subsequent
-- PCs are the actual return links, not the PCs of the call instructions.
local trace_stack<const> = function(control, arena, metadata, backing, basis, pc, domain, replace_color_byte)
	local frame: *u32 = backing + 4 * basis
	local fn
	if blua32.word_lt(isa.system_rom_size, pc) and blua32.word_le(pc, isa.cart_rom_base) then
		-- Resident Lua entries always have a managed header.
		fn = frame[isa.call_closure]
		if blua32.word_eq(frame[isa.call_closure_tag], tags.closure_tag) then
			local closure<const>: *closure_record = fn
			fn = closure.prototype
		end
	else fn = rom_function(pc, domain) end
	local work, lent = 0, false
	while true do
		local aperture = 0
		if blua32.word_le(isa.cart_rom_base, fn) then aperture = isa.cart_read_qualifier | (domain << 31) end
		local record<const>: *u32 = fn | aperture
		local maps<const> = record[isa.function_stack_map_address_word_index] | aperture
		local site<const>: *stack_map_entry = locate(maps, pc - record[isa.function_code_address_word_index])
		if lent then
			local delta<const> = site.lent_delta
			if blua32.word_eq(delta, 0x8000) then frame = backing + 4 * frame[-1]
			else frame = &frame[-((delta ~ 0x8000) - 0x8000)] end
		end
		work = work + trace_frame(control, arena, metadata, frame, maps + site.roots_offset, replace_color_byte)
		local link<const> = site.link_plus_one
		if blua32.word_eq(link, isa.stack_map_terminal_link) then return work end
		lent = not blua32.word_eq(link, 0)
		if lent then
			pc = frame[link - 1]
			if blua32.word_eq(pc, 0) then return work end
			if blua32.word_lt(isa.system_rom_size, pc) and blua32.word_le(pc, isa.cart_rom_base) then
				fn = resident.function_at(pc)
			else fn = rom_function(pc, domain) end
		else
			pc = frame[isa.word_call_link]
			if blua32.word_eq(pc, 0) then return work end
			fn = frame[isa.call_caller_function]
			frame = &frame[-frame[isa.call_frame_delta]]
		end
	end
end

return { rom_function = rom_function, locate = locate, trace_frame = trace_frame, trace_stack = trace_stack }
