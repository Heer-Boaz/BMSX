module<const>

-- Source basis: 0c6a56e249865e6c71ed92d7c3b4b51186578f0c.
-- T/C = gc_heap.ts/.cpp, H = gc_heap.h, A/B = table.ts/.cpp,
-- V/W = value.ts/.h, S/R = string_pool.ts/.cpp, M = memory_map.ts.
-- Scoped CoroutineCreate basis: 08c4a76d41e49d689c13a47fed3de37cece84072.
-- L/N = LuaHeap, E/F = canonical reference decode (GcHeap).
local control_layout<const> = require('kernel/gc_control') -- T:27 H:24
local layout<const> = require('kernel/gc_runtime_layout') -- M:6
local mark<const> = require('kernel/gc_mark') -- T:324-325,345-352 C:77-92,297-298

-- The resolved receiver already has Table type. The other two roots arrive
-- as Value lanes, not as a second lookup through the mutating table.
struct table_operand_roots
	receiver: addr -- A:761,788,793 B:255 V:31 W:42
	key_word: u32 -- A:758,788,793 B:249,255 V:24 W:30
	key_tag: u32 -- A:758,788,793 B:249,255 V:10-11,23 W:29
	value_word: u32 -- A:758,788,793 B:249,255 V:24 W:30
	value_tag: u32 -- A:758,788,793 B:249,255 V:10-11,23 W:29
end

local table_kind<const> = 6 -- V:10-11 W:21-22
local closure_kind<const> = 7 -- V:10-11 W:21-22 E:173-175 F:253-256 L:174 N:186
local thread_kind<const> = 4
local thread_scope_bit<const> = 1 -- Free low bit of an aligned absolute object address.
local trace_head<const> = control_layout.internal.trace_head_offset -- T:27 H:24

-- Borrowed String basis: e3774a03a44e94be4d9d8be73c7ce2de80a336c2.
-- InternSource: TS 365–368, C++ 355–359; LuaHeap passes that tagged root0.
-- An operation borrowing one Value publishes its raw tag and payload,
-- independent of whether that Value is a String, Table or another type.
struct single_value_roots
	payload: u32 -- V:24 W:30
	tag: u32 -- V:23 W:29
end

local single_value_scope_tag<const> = 2 -- Z:365-368; separate from the existing Table and argument descriptors

local single_value_scope<const> = function(management, tag, payload) -- Z:365-368
	-- No table planner can run while this activation borrows its roots.
	local offset<const> = management + layout.table_plan_offset -- Z:366-368; lifetime of the old root0 argument
	local root<const>: *single_value_roots = layout.ram_base + offset -- V:23-24 W:29-30
	root.tag = tag -- V:23 W:29 Z:368
	root.payload = payload -- V:24 W:30 Z:368
	return offset | single_value_scope_tag -- Z:368; encode the software scope, not a console register
end

-- This is the explicit operand suffix, not the ordinary root head or the
-- scope of an unrelated synchronous builtin. Mark invokes it after initial
-- banks, major remark on reaching Roots before its banks, and scoped Atomic
-- after the visits and before the final tail. The caller drains incoming
-- String work at the original phase boundary.
local mark_operand_roots<const> = function(control, arena, metadata, scope, atomic) -- T:656-657,710-711,1060-1061 C:677-678,734-735,1136-1137
	-- An absolute object address is either a Closure or an explicitly
	-- rooted Thread whose backing is being resized. Offset scopes borrow
	-- separate operand records; backing growth must not overwrite them.
	if scope >= layout.ram_base then -- M:6 E:164-168,173-175 F:253-256 L:174 N:186
		local kind<const> = (scope & thread_scope_bit) ~= 0 and thread_kind or closure_kind
		mark.mark_record(control, arena, scope & ~thread_scope_bit, kind, trace_head, 1) -- T:324-325,348,656,710,1060 C:81-82,100,677,734,1136
		return 0 -- L:174 N:186; Closure root and two nil roots produce no String work
	end
	if (scope & single_value_scope_tag) ~= 0 then -- T:656,710,1060 C:677,734,1136
		local root<const>: *single_value_roots = layout.ram_base + (scope & ~single_value_scope_tag) -- T:656,710,1060 C:677,734,1136
		local _<const>, work<const> = mark.mark_value(control, arena, metadata, root.tag, root.payload, trace_head, 1) -- T:345-352,656,710,1060 C:77-92,677,734,1136
		return work -- T:657,711,1061 C:678,735,1137
	end
	local roots<const>: *table_operand_roots = layout.ram_base + scope -- A:761,788,793 B:255 M:6; published operand lanes
	if roots.receiver ~= 0 then -- A:761 B:255; named namespace writes have no Table receiver
		mark.mark_record(control, arena, roots.receiver, table_kind, trace_head, 1) -- T:324-325,347,656,710,1060 C:81-82,100,297-298,677,734,1136
	end
	local _<const>, key_work<const> = mark.mark_value(control, arena, metadata, roots.key_tag, roots.key_word, trace_head, 1) -- T:345-352,656,710,1060 C:77-92,100,677,734,1136
	local _<const>, value_work<const> = mark.mark_value(control, arena, metadata, roots.value_tag, roots.value_word, trace_head, 1) -- T:345-352,656,710,1060 C:77-92,100,677,734,1136
	return key_work + value_work -- T:657,711,1061 C:678,735,1137 S:445,447-450 R:438,440
end

-- Table copy basis: 8cf6e61b2b8207a31ae7be9c7acb095910ff2793.
-- P/Q: Table copy calls admission. No rehash runs in this activation;
-- borrow the existing planner workspace for its admitted raw root tuple.
local table_copy_scope<const> = function(management, source) -- P:35-36 Q:71-72
	local offset<const> = management + layout.table_plan_offset + sizeof(u32) -- align the key and value pairs
	local scope<const>: *table_operand_roots = layout.ram_base + offset -- P:35-36 Q:71-72
	scope.receiver = source -- P:36 Q:72
	scope.key_tag = 0 -- P:36 Q:72
	scope.key_word = 0 -- P:36 Q:72
	scope.value_tag = 0 -- P:36 Q:72
	scope.value_word = 0 -- P:36 Q:72
	return offset -- P:35-36 Q:71-72
end

-- GlobalBank inserts a name with these two explicit admission roots.
local global_write_scope<const> = function(management, key, tag, payload)
	local offset<const> = management + layout.table_plan_offset + sizeof(u32)
	local scope<const>: *table_operand_roots = layout.ram_base + offset
	scope.receiver = 0
	scope.key_tag = 5
	scope.key_word = key
	scope.value_tag = tag
	scope.value_word = payload
	return offset
end

return {
	thread_scope_bit = thread_scope_bit,
	mark_operand_roots = mark_operand_roots, -- T:656-657 C:677-678
	single_value_scope = single_value_scope, -- Z:368
	global_write_scope = global_write_scope,
	table_copy_scope = table_copy_scope, -- P:35-36 Q:71-72
} -- I:15-20 P:35-36
