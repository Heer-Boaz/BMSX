local byte<const> = require('string/byte')
local char<const> = require('string/char')
local to_integer<const> = require('number/tointeger')
local slices<const> = require('kernel/allocate_string_slice')
local layout<const> = require('kernel/gc_runtime_layout')
local tags<const> = require('kernel/value_type')
local raise_error<const> = require('kernel/raise')
local table<const> = require('table')
local concat<const> = table.concat
local string<const> = {}

bss substring_result: pair

string.from_bytes = require('string/from_bytes')

local ascii_upper_a<const> = 65
local ascii_upper_z<const> = 90
local ascii_lower_a<const> = 97
local ascii_lower_z<const> = 122
local ascii_case_delta<const> = ascii_lower_a - ascii_upper_a

local map_ascii_case<const> = function(value, first, last, delta)
	local mapped<const> = {}
	for index = 1, #value do
		local code = byte(value, index)
		if code >= first and code <= last then
			code = code + delta
		end
		mapped[index] = char(code)
	end
	return concat(mapped)
end

local normalize_index<const> = function(value, length, zero)
	local index<const> = value // 1
	if index > 0 then
		return index
	end
	if index < 0 then
		return length + index + 1
	end
	return zero
end


string.byte = byte
string.char = char


string.len = function(value)
	return #value
end


string.upper = function(value)
	return map_ascii_case(value, ascii_lower_a, ascii_lower_z, -ascii_case_delta)
end


string.lower = function(value)
	return map_ascii_case(value, ascii_upper_a, ascii_upper_z, ascii_case_delta)
end

-- In [string/base.lua:22-32](machine/bios/string/base.lua#L22-L32) maakt `map_ascii_case` (voor `upper`/`lower`) per teken een string van één teken, zet die in een tabel en doet daarna `concat`. Onder je principe is dat toegestaan: de gast betaalt het in cycli. Maar het laat zien dat de BIOS nu een **prestatierelevante bibliotheek** is. Elke inefficiëntie daarin kost elke cart gastcycli, net zoals een trage `memcpy` in libc elk programma vertraagt. Dat is een reden om BIOS-routines voortaan te behandelen zoals een libc-auteur dat doet: hete paden zonder tussentijdse allocaties.
string.sub = function(value, start_arg, end_arg)
	local length<const> = #value
	local start_index = start_arg == nil and 1 or normalize_index(start_arg, length, 1)
	local end_index = end_arg == nil and length or normalize_index(end_arg, length, 0)
	if start_index < 1 then
		start_index = 1
	end
	if end_index > length then
		end_index = length
	end
	if end_index < start_index then
		return ''
	end
	if start_index == 1 and end_index == length then
		return value
	end
	local first<const>, last<const> = to_integer(start_index), to_integer(end_index)
	if blua32.tag(value) ~= tags.string_tag or first == nil or last == nil then
		raise_error('Invalid argument.')
	end

	local system<const>: *word = 0x080101f4
	local cart0<const>: *word = 0x080101f8
	local cart1<const>: *word = 0x080101fc
	local id<const>, fault<const> = slices.intern_slice(layout.management_offset, blua32.payload(value),
		first - 1, last - first + 1, cop0.event_cycles, *system, *cart0, *cart1)
	if fault ~= 0 or id == 0 then
		raise_error(fault ~= 0 and 'Invalid argument.' or 'Out of memory.')
	end
	local payload<const>: *u32 = substring_result
	local tag<const>: *u32 = substring_result + layout.value_cell_tag_offset
	*payload, *tag = id, tags.string_tag
	local slot<const>: *value = substring_result
	local result<const> = *slot
	return result
end


string.reverse = function(value)
	local length<const> = #value
	if length <= 1 then
		return value
	end
	local output<const> = {}
	for index = length, 1, -1 do
		output[#output + 1] = char(byte(value, index))
	end
	return concat(output)
end

string.rep = function(value, count_arg, separator)
	local count<const> = count_arg == nil and 1 or count_arg // 1
	if count <= 0 then
		return ''
	end
	local output = ''
	local chunk = value
	local remaining = count
	if separator ~= nil then
		output = value
		chunk = separator .. value
		remaining = count - 1
	end
	while remaining > 0 do
		if remaining % 2 == 1 then
			output = output .. chunk
		end
		remaining = remaining // 2
		if remaining > 0 then
			chunk = chunk .. chunk
		end
	end
	return output
end


return string
