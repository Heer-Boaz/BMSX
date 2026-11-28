local entries<const> = require('bmsx/startup')
local raise_error<const> = __bmsx_error
local console<const> = require('tty/console')
local fault<const> = require('kernel/fault_control')
local raw_store<const> = require('kernel/table_grow').raw_set

local numeric_parse<const> = require('number/parse')
local heap<const> = require('kernel/gc_full')
local collector_step<const> = require('kernel/gc_collect_step')
local types<const> = require('kernel/value_type')

local select_arguments<const> = function(selector, ...)
	local count<const> = blua32.argument_count() - 1
	if selector == '#' then return count end
	local start = selector & -1
	if start < 0 then start = count + start + 1 end
	if start < 1 then start = 1 end
	return blua32.argument_suffix(start - 1)
end

next = require('kernel/table_next')
type = function(value)
	local tag<const> = blua32.tag(value)
	if tag == types.nil_tag then return 'nil' end
	if tag == types.false_tag or tag == types.true_tag then return 'boolean' end
	if tag == types.integer_tag or tag == types.float_tag then return 'number' end
	if tag == types.string_tag then return 'string' end
	if tag == types.table_tag then return 'table' end
	if tag == types.thread_tag then return 'thread' end
	if tag == types.closure_tag or tag == types.builtin_tag or tag == types.code_tag then
		return 'function'
	end
	raise_error('Internal table metadata is not a language value.')
end
setmetatable = require('kernel/set_metatable')
getmetatable = __bmsx_getmetatable
local read_own<const> = require('kernel/table_read').read_own
local canonical_key<const> = require('kernel/table_grow').internal.canonical_key
rawget = function(target, key)
	if blua32.argument_count() < 2 or blua32.tag(target) ~= types.table_tag then
		blua32.svc_value(fault.raised, fault.invalid_argument)
		return nil
	end
	local kw<const>, kt<const>, reason<const> = canonical_key(blua32.payload(key), blua32.tag(key))
	if reason ~= nil then return nil end
	return read_own(blua32.payload(target), kt, kw)
end
rawset = function(target, key, value)
	if blua32.argument_count() < 3 then
		blua32.svc_value(fault.raised, fault.invalid_argument)
		return
	end
	local reason<const> = raw_store(blua32.payload(target), blua32.tag(target), blua32.payload(key), blua32.tag(key),
		blua32.payload(value), blua32.tag(value))
	if reason ~= nil then blua32.svc_value(fault.raised, reason) end
	return target
end
getglobal = require('kernel/get_global_entry')
setglobal = require('kernel/set_global_entry')
select = select_arguments
error = raise_error
pcall = blua32.code_function(entries.protected_call)
xpcall = blua32.code_function(entries.protected_xcall)


assert = function(condition, ...)
	if condition then
		return condition, ...
	end
	if blua32.argument_count() > 1 then
		raise_error((...))
	end
	raise_error('assertion failed!')
end


rawequal = function(left, right)
	return left == right
end


tostring = function(value)
	return '' .. value
end


tonumber = function(value, base)
	local value_type<const> = type(value)
	if base == nil then
		if value_type == 'number' then
			return value
		end
		if value_type ~= 'string' then
			return nil
		end
		return numeric_parse.number(value)
	end
	if value_type ~= 'string' then
		error('bad argument #1 to tonumber (string expected)')
	end
	local integer_base<const> = base // 1
	if integer_base ~= base then
		error('bad argument #2 to tonumber (integer expected)')
	end
	if integer_base < 2 or integer_base > 36 then
		error('bad argument #2 to tonumber (base out of range)')
	end
	return numeric_parse.based_integer(value, integer_base & -1)
end


print = function(...)
	local count<const> = select('#', ...)
	for value_index = 1, count do
		if value_index > 1 then
			console.write('\t')
		end
		local text<const> = tostring(select(value_index, ...))
		console.write(text)
	end
	console.end_line()
	return nil
end



local ipairs_iterator<const> = function(target, index)
	local next_index<const> = index + 1
	local value<const> = target[next_index]
	if value == nil then
		return nil
	end
	return next_index, value
end


ipairs = function(target)
	return ipairs_iterator, target, 0
end


pairs = function(target)
	return next, target, nil
end

collectgarbage = function(option)
	if option == nil or option == 'collect' then
		heap.collect_full()
		return 0
	elseif option == 'count' then
		local bytes<const> = heap.heap_bytes()
		return bytes / 1024
	elseif option == 'capacity' then
		local used<const>, capacity<const> = heap.heap_bytes()
		return capacity / 1024
	elseif option == 'step' then
		return collector_step.collect_step()
	end
	raise_error('invalid collectgarbage option')
end
