-- Source positions from the ROM diagnostics directory a debug build writes.
-- Offsets mirror spec/blua32/diagnostics. Code outside its domain's ROM, such
-- as a chunk that load placed in RAM, has no position.
local lines<const> = {}

local diagnostic_directory_header_index<const> = 13
local diagnostic_range_count_index<const> = 0
local diagnostic_range_table_index<const> = 1
local diagnostic_file_table_index<const> = 3
local diagnostic_line_offset_table_index<const> = 5
local diagnostic_range_record_words<const> = 3
local diagnostic_range_line_file_index<const> = 1
local diagnostic_range_column_index<const> = 2
local diagnostic_file_record_words<const> = 5
local diagnostic_file_path_index<const> = 0
local diagnostic_file_path_bytes_index<const> = 1
local diagnostic_file_source_index<const> = 2
local diagnostic_file_line_offset_start_index<const> = 4
local diagnostic_no_source<const> = 0xffffffff
local system_execution_domain<const> = 0xffffffff
local system_rom_base<const> = 0
local system_rom_end<const> = 0x01000000
local cartridge_rom_base<const> = 0x10000000
local cartridge_rom_end<const> = 0x30000000

-- The ROM of a domain's code, when pc lies in it.
function lines.rom_base(domain, pc)
	local rom_base = cartridge_rom_base
	local rom_end = cartridge_rom_end
	if domain == system_execution_domain then
		rom_base = system_rom_base
		rom_end = system_rom_end
	end
	if pc < rom_base or pc >= rom_end then
		return nil
	end
	return rom_base
end

-- A position record (line/file, column) as find gives it.
local position<const> = function(rom_base, directory_base, line_file, column)
	if line_file == diagnostic_no_source then
		return nil
	end
	local directory<const>: *word = directory_base
	local line<const> = line_file >> 16
	local file_table<const>: *word = directory_base + directory[diagnostic_file_table_index]
	local file_record_index<const> = (line_file & 0xffff) * diagnostic_file_record_words
	local source_address<const> = rom_base + file_table[file_record_index + diagnostic_file_source_index]
	local line_offsets<const>: *word = directory_base + directory[diagnostic_line_offset_table_index]
	local line_offset_index<const> = file_table[file_record_index + diagnostic_file_line_offset_start_index] + line - 1
	local line_start<const> = line_offsets[line_offset_index]
	local line_end = line_offsets[line_offset_index + 1]
	local source<const>: *u8 = source_address
	while line_end > line_start and (source[line_end - 1] == 10 or source[line_end - 1] == 13) do
		line_end = line_end - 1
	end
	return directory_base + file_table[file_record_index + diagnostic_file_path_index],
		file_table[file_record_index + diagnostic_file_path_bytes_index],
		line, column, source_address + line_start, line_end - line_start
end

-- The position a line/file record of rom_base's diagnostics names, as find gives it.
function lines.at(rom_base, line_file, column)
	local rom_header<const>: *word = rom_base
	return position(rom_base, rom_base + rom_header[diagnostic_directory_header_index], line_file, column)
end

-- The position of the instruction at pc: the path's address and byte count,
-- the line and column, and the address and byte count of the line's text
-- without its line break. Nothing when the ROM has no position for it.
function lines.find(domain, pc)
	local rom_base<const> = lines.rom_base(domain, pc)
	if rom_base == nil then
		return nil
	end
	local rom_header<const>: *word = rom_base
	local directory_offset<const> = rom_header[diagnostic_directory_header_index]
	if directory_offset == 0 then
		return nil
	end

	local directory_base<const> = rom_base + directory_offset
	local directory<const>: *word = directory_base
	local range_table<const>: *word = directory_base + directory[diagnostic_range_table_index]
	local first = 0
	local last = directory[diagnostic_range_count_index]
	while first < last do
		local middle<const> = (first + last) >> 1
		if range_table[middle * diagnostic_range_record_words] <= pc then
			first = middle + 1
		else
			last = middle
		end
	end
	if first == 0 then
		return nil
	end
	local range_index<const> = (first - 1) * diagnostic_range_record_words
	return position(rom_base, directory_base, range_table[range_index + diagnostic_range_line_file_index],
		range_table[range_index + diagnostic_range_column_index])
end

return lines
