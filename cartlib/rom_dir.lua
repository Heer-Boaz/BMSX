local bin<const> = require('cartlib/bin')
local string_lib<const> = string

local rom_dir<const> = {}

local toc_header_size<const> = 48
local toc_entry_size<const> = 84
local toc_invalid_u32<const> = 0xffffffff
local rom_header_toc_index<const> = 4
local rom_header_metadata_index<const> = 14
local rom_header_metadata_length_index<const> = 15
local toc_header_entry_count_index<const> = 3
local toc_entry_token_lo_index<const> = 0
local toc_entry_token_hi_index<const> = 1
local toc_entry_kind_index<const> = 2
local toc_entry_op_index<const> = 3
local toc_entry_data_start_index<const> = 10
local toc_entry_data_end_index<const> = 11
local toc_entry_metadata_start_index<const> = 13
local toc_entry_metadata_end_index<const> = 14
local toc_entry_collision_start_index<const> = 17
local toc_entry_collision_end_index<const> = 18
local op_delete<const> = 1
local hash_prime<const> = 0x1b3
local cart_rom_base<const> = 0x10000000

local kind_image<const> = 1
local kind_model<const> = 7
local kind_texture<const> = 11

local read_header<const> = function(rom_base)
	local header<const>: *word = rom_base
	return {
		rom_base = rom_base,
		toc_off = header[rom_header_toc_index],
		metadata_off = header[rom_header_metadata_index],
		metadata_len = header[rom_header_metadata_length_index],
	}
end

-- The directory indexes raw TOC addresses rather than materializing one Lua
-- graph per ROM entry. The high token word and kind remain in ROM and are
-- verified on lookup; only an actual low-word collision allocates a side list.
local register_entry_base<const> = function(rom, token_lo, entry_base)
	local primary_entry_base<const> = rom.entry_base_by_token_lo[token_lo]
	if primary_entry_base == nil then
		rom.entry_base_by_token_lo[token_lo] = entry_base
		return
	end
	local collision_entries_by_token_lo = rom.collision_entries_by_token_lo
	if collision_entries_by_token_lo == nil then
		collision_entries_by_token_lo = {}
		rom.collision_entries_by_token_lo = collision_entries_by_token_lo
	end
	local collision_entries = collision_entries_by_token_lo[token_lo]
	if collision_entries == nil then
		collision_entries = {}
		collision_entries_by_token_lo[token_lo] = collision_entries
	end
	collision_entries[#collision_entries + 1] = entry_base
end

local entry_span<const> = function(rom_base, start, finish)
	if start == toc_invalid_u32 then
		return 0, 0, 0, 0
	end
	return rom_base + start, finish - start, start, finish
end

local parse_metadata_header<const> = function(header)
	if header.metadata_len == 0 then
		return
	end
	local names<const>, payload_off<const> = bin.read_metadata_prop_names(header.rom_base + header.metadata_off)
	header.metadata_prop_names = names
	header.metadata_payload_off = header.metadata_off + payload_off
end

local parse_rom<const> = function(header)
	parse_metadata_header(header)
	local toc_base<const> = header.rom_base + header.toc_off
	local toc<const>: *word = toc_base
	local entry_count<const> = toc[toc_header_entry_count_index]

	local rom<const> = {
		header = header,
		toc_base = toc_base,
		entry_base_by_token_lo = {},
		record_by_entry_base = {},
	}
	for index = 0, entry_count - 1 do
		local entry_base<const> = toc_base + toc_header_size + index * toc_entry_size
		local packed_entry<const>: *word = entry_base
		local kind<const> = packed_entry[toc_entry_kind_index]
		if kind == kind_image or kind == kind_texture or kind == kind_model then
			register_entry_base(rom, packed_entry[toc_entry_token_lo_index], entry_base)
		end
	end
	return rom
end

-- 64-bit FNV-1a over the id, as two 32-bit words. string.byte returns four
-- bytes per builtin call; the per-byte step is spelled out four times so the
-- loop body has no call besides that one.
-- Base-2^16 partial products retain the carry without a wider Number; the
-- two stored words wrap naturally under multiplication and addition.
local hash_id<const> = function(id)
	local lo = 0x84222325
	local hi = 0xcbf29ce4
	local length<const> = #id
	local index = 1
	while index + 3 <= length do
		local b1<const>, b2<const>, b3<const>, b4<const> = string_lib.byte(id, index, index + 3)
		local x = lo ~ b1
		local low = (x & 0xffff) * hash_prime
		hi = hi * hash_prime + (((x >> 16) * hash_prime + (low >> 16)) >> 16) + (x << 8)
		lo = x * hash_prime
		x = lo ~ b2
		low = (x & 0xffff) * hash_prime
		hi = hi * hash_prime + (((x >> 16) * hash_prime + (low >> 16)) >> 16) + (x << 8)
		lo = x * hash_prime
		x = lo ~ b3
		low = (x & 0xffff) * hash_prime
		hi = hi * hash_prime + (((x >> 16) * hash_prime + (low >> 16)) >> 16) + (x << 8)
		lo = x * hash_prime
		x = lo ~ b4
		low = (x & 0xffff) * hash_prime
		hi = hi * hash_prime + (((x >> 16) * hash_prime + (low >> 16)) >> 16) + (x << 8)
		lo = x * hash_prime
		index = index + 4
	end
	while index <= length do
		local x<const> = lo ~ string_lib.byte(id, index)
		local low<const> = (x & 0xffff) * hash_prime
		hi = hi * hash_prime + (((x >> 16) * hash_prime + (low >> 16)) >> 16) + (x << 8)
		lo = x * hash_prime
		index = index + 1
	end
	return lo, hi
end

local entry_matches<const> = function(entry_base, token_hi, kind)
	local entry<const>: *word = entry_base
	return entry[toc_entry_token_hi_index] == token_hi
		and entry[toc_entry_kind_index] == kind
end

local find_by_token<const> = function(rom, token_lo, token_hi, kind)
	local entry_base<const> = rom.entry_base_by_token_lo[token_lo]
	local found
	if entry_base ~= nil and entry_matches(entry_base, token_hi, kind) then
		found = entry_base
	end
	local collision_entries_by_token_lo<const> = rom.collision_entries_by_token_lo
	if collision_entries_by_token_lo ~= nil then
		local collision_entries<const> = collision_entries_by_token_lo[token_lo]
		if collision_entries ~= nil then
			for index = 1, #collision_entries do
				local collision_entry_base<const> = collision_entries[index]
				if entry_matches(collision_entry_base, token_hi, kind) then
					found = collision_entry_base
				end
			end
		end
	end
	return found
end

local find_in_roms<const> = function(roms, id, kind)
	local token_lo<const>, token_hi<const> = hash_id(id)
	for index = 1, #roms do
		local rom<const> = roms[index]
		local entry_base<const> = find_by_token(rom, token_lo, token_hi, kind)
		if entry_base ~= nil then
			local entry<const>: *word = entry_base
			if entry[toc_entry_op_index] == op_delete then
				return nil
			end
			return rom, entry_base
		end
	end
	return nil
end

local decode_meta<const> = function(rom, id, meta_addr, meta_len, meta_start, meta_finish)
	if meta_len == 0 then
		return nil
	end
	local header<const> = rom.header
	if header.metadata_prop_names ~= nil
	and meta_start >= header.metadata_payload_off
	and meta_finish <= header.metadata_off + header.metadata_len then
		return bin.decode_with_props(
			meta_addr,
			header.metadata_prop_names,
			id .. ' metadata'
		)
	end
	return bin.decode(meta_addr, id .. ' metadata')
end

local record_for_entry<const> = function(rom, entry_base, id)
	local cached<const> = rom.record_by_entry_base[entry_base]
	if cached ~= nil then
		return cached
	end
	local entry<const>: *word = entry_base
	local addr<const>, len<const> = entry_span(
		rom.header.rom_base,
		entry[toc_entry_data_start_index],
		entry[toc_entry_data_end_index]
	)
	local meta_addr<const>, meta_len<const>, meta_start<const>, meta_finish<const> = entry_span(
		rom.header.rom_base,
		entry[toc_entry_metadata_start_index],
		entry[toc_entry_metadata_end_index]
	)
	local kind<const> = entry[toc_entry_kind_index]
	local record<const> = {
		addr = addr,
		len = len,
	}
	rom.record_by_entry_base[entry_base] = record
	local meta<const> = decode_meta(rom, id, meta_addr, meta_len, meta_start, meta_finish)
	if kind == kind_image then
		record.imgmeta = meta
		record.collision_addr = entry_span(
			rom.header.rom_base,
			entry[toc_entry_collision_start_index],
			entry[toc_entry_collision_end_index]
		)
	elseif kind == kind_texture then
		record.texturemeta = meta
	end
	return record
end

local system_rom<const> = parse_rom(read_header(0x00000000))
local system_roms<const> = { system_rom }
local active_plus_system_roms<const> = { parse_rom(read_header(cart_rom_base)), system_rom }

function rom_dir.image(id)
	local rom<const>, entry_base<const> = find_in_roms(active_plus_system_roms, id, kind_image)
	if rom == nil then
		return nil
	end
	return record_for_entry(rom, entry_base, id)
end

function rom_dir.texture(id)
	local rom<const>, entry_base<const> = find_in_roms(active_plus_system_roms, id, kind_texture)
	if rom == nil then
		return nil
	end
	return record_for_entry(rom, entry_base, id)
end

function rom_dir.model(id)
	local rom<const>, entry_base<const> = find_in_roms(active_plus_system_roms, id, kind_model)
	if rom == nil then
		return nil
	end
	return record_for_entry(rom, entry_base, id)
end

function rom_dir.system_image(id)
	local rom<const>, entry_base<const> = find_in_roms(system_roms, id, kind_image)
	if rom == nil then
		return nil
	end
	return record_for_entry(rom, entry_base, id)
end

return rom_dir
