module<const>

-- Source basis: c36fafd44eea29507af392041fda24f433709f18.
-- T/C/H: Table; V/W: Value; M: RAM. Operands are already canonical and
-- the mapping and allocation charge have been published before this tail.
local layout<const> = require('kernel/gc_runtime_layout') -- M:6
local barrier<const> = require('kernel/gc_barrier') -- T:566 C:742
local slots<const> = require('kernel/table_reinsert')
local ram_base<const> = layout.ram_base -- M:6
local integer_tag<const> = 3 -- V:9-11 W:21-23
local string_tag<const> = 5 -- V:9-11 W:21-23
local method_absent<const> = 2 -- T:33,564 H:31

local finish_table_insertion<const> = function(management, record, key_tag, key_word, value_tag, value_word, cpp_mirror) -- T:524,564-566 C:740-742,816,857
	if key_tag == string_tag then -- T:564 C:741; disjoint tag/word lanes of String equality
		local new_index<const>: *addr = ram_base + management + layout.remark_head_offset + layout.remark_new_index_offset -- T:564 C:741; fixed BIOS metamethod identifier
		if key_word == *new_index then -- T:564 C:741
			local absent<const>: *u8 = record + method_absent -- T:564 C:741 H:31
			*absent = 0 -- T:564 C:741
		end
	end
	barrier.write_table_assignment(management + layout.control_offset, management + layout.arena_offset,
		management + layout.metadata_offset, record, value_tag, value_word, 1, key_tag, key_word, cpp_mirror)
	if key_tag == integer_tag and key_word > 0 then -- T:187-190,524 C:83-85,816 H:200-202
		local table<const>: *table_creation_header = record -- T:1104 H:212
		if key_word - 1 == table.length then table.length = key_word end -- T:190,1105 H:200,213-214; insertion updates the contiguous frontier
	end
end

-- Existing entries carry only the value edge; publish it before slot RAM.
local overwrite_table_value<const> = function(management, record, words, tags, slot, tag, word)
	barrier.write_table_assignment(management + layout.control_offset, management + layout.arena_offset,
		management + layout.metadata_offset, record, tag, word, 0, 0, 0, 1)
	slots.internal.write_slot(words, tags, slot, tag, word)
end

return { finish_table_insertion = finish_table_insertion, overwrite_table_value = overwrite_table_value }
