module<entry>

local state<const> = require('results')
local system_vram_region<const> = require('gpu/system_vram_region')
local result<const>: *language_manual_result = state.result

-- Device payloads are byte storage, not string references.
rodata utf8_bytes: u8[8] = { 0x41, 0xc3, 0xa9, 0, 0xf0, 0x9f, 0x99, 0x82 }

-- Passing this address selects existing storage; it allocates no pointee bytes.
local write_pair<const> = function(address, first, second)
	local destination<const>: *word = address
	destination[0] = first
	destination[1] = second
	return first + second, 2
end

local next_and_value<const> = function(first, value)
	return first + 1, value
end
local tail<const> = function(head, ...)
	return head, select('#', ...), ...
end
local empty<const> = function()
	return
end
local pair<const> = function()
	return 11, 22
end
local make_counter<const> = function(value)
	return function(delta)
		value = value + delta
		return value
	end
end

result.sum, result.written_count = write_pair(&result.written[0], 17, 25)
local missing
result.argument_next[0], missing = next_and_value(4)
result.missing_is_nil = missing == nil and 1 or 0
result.argument_next[1], result.second_with_extra = next_and_value(4, 2, 3)
result.head, result.extra_count, result.extra[0], result.extra[1] = tail(7, 8, 9)
result.bare_return_count = select('#', empty())
result.bare_return_is_nil = empty() == nil and 1 or 0
-- Parentheses request one result; the second destination receives nil.
result.parenthesized[0], missing = (pair())
result.parenthesized[1] = missing == nil and 1 or 0

local values<const> = { 11, 22 }
local alias<const> = values
alias[1] = 33
result.table_alias_value = values[1]
result.table_zero_is_nil = values[0] == nil and 1 or 0
local advance<const> = make_counter(10)
result.counter_values[0] = advance(2)
result.counter_values[1] = advance(3)

-- Read a complete mapped byte span with the installed string library.
local text<const> = string.from_bytes(utf8_bytes, #utf8_bytes)
result.utf8_byte_count = #utf8_bytes
result.text_length = #text
for index = 0, 3 do
	result.codepoints[index] = string.byte(text, index + 1)
end
result.constructed_matches = utf8.char(0x41, 0xe9, 0, 0x1f642) == text and 1 or 0
local escaped<const> = '\xc3\xa9'
result.escape_length = #escaped
result.escape_codepoints[0] = string.byte(escaped, 1)
result.escape_codepoints[1] = string.byte(escaped, 2)
result.past_end_is_nil = string.byte(text, 9) == nil and 1 or 0
result.zero_index_is_nil = string.byte(text, 0) == nil and 1 or 0

-- A linked BIOS call returns values; it is not a raw function-pointer cast.
result.system_origin, result.system_size = system_vram_region()
-- Both handlers must run across the BIOS call boundary with the original
-- key. The inherited table, not the first receiver, owns the assignment hook.
local inherited<const> = setmetatable({}, {
	__index = function(target, key)
		return rawget(target, key .. '_stored'), 99
	end,
	__newindex = function(target, key, value)
		rawset(target, key .. '_stored', value)
	end,
})
local proxy<const> = setmetatable({}, { __index = inherited, __newindex = inherited })
proxy.answer = 42
assert(rawget(proxy, 'answer') == nil)
assert(rawget(inherited, 'answer_stored') == 42)
assert(proxy.answer == 42)
assert(assert(load('proxy.answer = 43 return proxy.answer', 'language.table_metamethods', 't', { proxy = proxy }))() == 43)
assert(rawget(inherited, 'answer_stored') == 43)

-- The forwarded result vector can outgrow the caller's entire static
-- frame. Its fixed prefix and dynamic suffix must not consume the
-- caller's still-live varargs, including references and trailing nil.
local forward<const> = function(produce, consume, ...)
	local n<const>, last<const> = consume(71, produce())
	return n, last, ...
end
local vector<const> = {}
for i = 1, 96 do vector[i] = i end
local produce<const> = function() return table.unpack(vector, 1, 96) end
local consume<const> = function(prefix, ...)
	assert(prefix == 71)
	return select('#', ...), select(96, ...)
end
local check<const> = function(f)
	local actual<const> = table.pack(f(produce, consume, alias, nil, 'retained', nil))
	assert(actual.n == 6 and actual[1] == 96 and actual[2] == 96)
	assert(actual[3] == alias and actual[4] == nil and actual[5] == 'retained' and actual[6] == nil)
end
check(forward)
check(assert(load([[
	return function(produce, consume, ...)
		local n, last = consume(71, produce())
		return n, last, ...
	end
]], 'language.open_forward'))())
local forwarded<const> = table.pack(assert(load([[
	return function(produce) return 71, nil, produce() end
]], 'language.prefix_return'))()(produce))
assert(forwarded.n == 98 and forwarded[1] == 71 and forwarded[2] == nil)
for i = 1, 96 do assert(forwarded[i + 2] == i) end
local packed<const> = table.pack(assert(load([[
	return function(consume, ...) return consume(71, ...) end
]], 'language.tail_forward'))()(table.pack, alias, nil, 'retained', nil))
assert(packed.n == 1)
local args<const> = packed[1]
assert(args.n == 5 and args[1] == 71 and args[2] == alias)
assert(args[3] == nil and args[4] == 'retained' and args[5] == nil)
-- The grandchild inherits the chunk owner and constant cells through
-- the middle closure, but captures the middle call's parameter by lane.
local check_reader<const> = function(reader)
	collectgarbage('collect')
	local saved<const>, literal<const> = reader()
	assert(saved == alias and literal == 'grandchild-only')
	assert(reader() == alias)
end
check_reader(assert(load([[
	return function()
		return function(item)
			return function() return item, 'grandchild-only' end
		end
	end
]], 'language.inherited_cells'))()()(alias))
result.completed = 1

while true do
	halt_until_irq
end
