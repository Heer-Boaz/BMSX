module<const>
local select<const> = __bmsx_select
local table<const> = {}
table.copy = __bmsx_table_copy

table.pack = __bmsx_table_pack

table.create = __bmsx_table_create

local check_integer<const> = require('number/parse').checkinteger
local fail<const> = __bmsx_error

table.insert = function(target, ...)
	local last<const> = check_integer(#target) + 1
	local argc<const> = select('#', ...)
	if argc == 1 then
		target[last] = ...
	elseif argc == 2 then
		local position_arg<const>, value<const> = ...
		local position<const> = check_integer(position_arg)
		if position < 1 or position > last then fail('position out of bounds') end
		local index = last
		while index > position do
			target[index] = target[index - 1]
			index = index - 1
		end
		target[position] = value
	else
		fail('wrong number of arguments to insert')
	end
end

table.remove = function(target, position_arg)
	local length<const> = check_integer(#target)
	local position = position_arg == nil and length or check_integer(position_arg)
	if position ~= length and (position < 1 or position - 1 > length) then
		fail('position out of bounds')
	end
	local removed<const> = target[position]
	while position < length do
		target[position] = target[position + 1]
		position = position + 1
	end
	target[position] = nil
	return removed
end


-- ltablib.c tmove: the element reads and writes respect __index and __newindex.
local max_integer<const> = 0x7fffffff
table.move = function(source, first_arg, last_arg, target_arg, destination_arg)
	local first<const> = check_integer(first_arg)
	local last<const> = check_integer(last_arg)
	local target<const> = check_integer(target_arg)
	local destination<const> = destination_arg == nil and source or destination_arg
	if last >= first then
		if first <= 0 and last >= max_integer + first then fail('too many elements to move') end
		local count<const> = last - first + 1
		if target > max_integer - count + 1 then fail('destination wrap around') end
		if target > last or target <= first or destination_arg ~= nil and source ~= destination then
			for offset = 0, count - 1 do
				destination[target + offset] = source[first + offset]
			end
		else
			for offset = count - 1, 0, -1 do
				destination[target + offset] = source[first + offset]
			end
		end
	end
	return destination
end


-- Only a real __index function leaves the byte builder. Run that function
-- in an ordinary Lua frame, so nested calls need no resumable CPU opcode.
local put_table<const> = __bmsx_table_join
table.concat = function(target, separator, first, last)
	if last == nil then last = #target end
	local result, method, receiver, index = put_table(target, separator, first, last)
	while method do
		result, method, receiver, index = put_table(target, separator, index, last, result, (method(receiver, index)))
	end
	return result
end


local unpack_range
unpack_range = function(target, index, last)
	if index == last then return target[index] end
	local a<const> = target[index]
	index = index + 1
	if index == last then return a, target[index] end
	local b<const> = target[index]
	index = index + 1
	if index == last then return a, b, target[index] end
	local c<const> = target[index]
	index = index + 1
	if index == last then return a, b, c, target[index] end
	local d<const> = target[index]
	index = index + 1
	if index == last then return a, b, c, d, target[index] end
	local e<const> = target[index]
	index = index + 1
	if index == last then return a, b, c, d, e, target[index] end
	local f<const> = target[index]
	index = index + 1
	if index == last then return a, b, c, d, e, f, target[index] end
	local g<const> = target[index]
	return a, b, c, d, e, f, g, unpack_range(target, index + 1, last)
end


table.unpack = function(target, start_arg, end_arg)
	local length<const> = check_integer(#target)
	local start_index<const> = start_arg == nil and 1 or check_integer(start_arg)
	local end_index<const> = end_arg == nil and length or check_integer(end_arg)
	if end_index < start_index then
		return
	end
	return unpack_range(target, start_index, end_index)
end


local quicksort<const> = function(target, first, last, compare)
	while first < last do
		local pivot<const> = target[(first + last) // 2]
		local left = first
		local right = last
		while left <= right do
			if compare == nil then
				while target[left] < pivot do
					left = left + 1
				end
				while pivot < target[right] do
					right = right - 1
				end
			else
				while compare(target[left], pivot) do
					left = left + 1
				end
				while compare(pivot, target[right]) do
					right = right - 1
				end
			end
			if left <= right then
				local value<const> = target[left]
				target[left] = target[right]
				target[right] = value
				left = left + 1
				right = right - 1
			end
		end
		if right - first < last - left then
			if first < right then
				quicksort(target, first, right, compare)
			end
			first = left
		else
			if left < last then
				quicksort(target, left, last, compare)
			end
			last = right
		end
	end
end


table.sort = function(target, compare)
	local length<const> = #target
	if length < 2 then
		return
	end
	local index = 2
	if compare == nil then
		while index <= length and not (target[index] < target[index - 1]) do
			index = index + 1
		end
	else
		while index <= length and not compare(target[index], target[index - 1]) do
			index = index + 1
		end
	end
	if index <= length then
		quicksort(target, 1, length, compare)
	end
end

return table
