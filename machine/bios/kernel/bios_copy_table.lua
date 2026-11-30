local raise<const> = require('kernel/raise')
-- Source basis: 8cf6e61b2b8207a31ae7be9c7acb095910ff2793.
-- C/T: native invocation; L/A: LuaHeap.
-- C:1228 T:4435; the old byte/slot charge is replaced by paid BLua instructions.
local layout<const> = require('kernel/gc_runtime_layout')
local records<const> = require('kernel/allocate_record') -- C:1227 T:4434
local tags<const> = require('kernel/value_type')

bss result_cell: pair

local copy<const> = function(source) -- C:1224-1225 T:4429-4430; ordinary Value argument
	if blua32.tag(source) ~= tags.table_tag then raise('Invalid argument.') end -- C:1226 T:4431-4433
	-- Keep the allocator and the result cell private to the mutator until
	-- the result is in its ordinary register window.
	local offset<const> = records.allocate_record(layout.management_offset, records.table_copy_kind, blua32.payload(source), 0, records.direct_mode, cop0.event_cycles, 0) -- C:1227 T:4434
	if offset == 0 then -- L:152-154 A:153-155; no partial result
		raise('Out of memory.')
	end
	local payload<const>: *u32 = result_cell
	local tag<const>: *u32 = result_cell + layout.value_cell_tag_offset
	*payload, *tag = layout.ram_base + offset, tags.table_tag
	local value<const>: *value = result_cell
	local result<const> = *value -- C:1229 T:4436
	return result
end

return copy
