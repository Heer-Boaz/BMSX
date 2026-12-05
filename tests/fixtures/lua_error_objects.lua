-- Lua 5.5: the message handler sees the original argument. Only the
-- resulting error object must be non-nil; false remains an error object.
local function failure(...)
	assert(select('#', ...) == 2)
	local ok, err = ...
	assert(ok == false)
	return err
end

local function identity(...) return ... end
local function nested(...)
	assert(select('#', ...) == 5)
	local outer, inner, first, middle, last = ...
	assert(outer == true and inner == true and first == 3 and middle == nil and last == 4)
end
nested(pcall(pcall, identity, 3, nil, 4))
local ran = false
assert(type(failure(pcall(xpcall, function() ran = true end, nil))) == 'string' and not ran)

assert(type(failure(pcall(error))) == 'string')
assert(type(failure(pcall(error, nil))) == 'string')
assert(failure(pcall(error, false)) == false)
assert(type(failure(pcall(assert, false, nil))) == 'string')
assert(failure(pcall(assert, false, false)) == false)
local object = {}
assert(failure(pcall(error, object)) == object)
local count, raw
local function handle(...)
	count = select('#', ...)
	raw = ...
	return object, 'discarded'
end
assert(failure(xpcall(error, handle, nil)) == object and count == 1 and raw == nil)
assert(type(failure(xpcall(error, function() end, false))) == 'string')
assert(type(failure(xpcall(error, function() return nil, object end, object))) == 'string')
assert(failure(xpcall(error, function() return false end, nil)) == false)
-- A bare library handler can also return no results; no slot is readable.
assert(type(failure(xpcall(error, string.byte, '', 0))) == 'string')

local calls = 0
local function retry(err)
	calls = calls + 1
	if err == object then error(false) end
	return err
end
assert(failure(xpcall(error, retry, object)) == false and calls == 2)
assert(type(failure(xpcall(error, error, false))) == 'string')

-- A failed coroutine retains its error for close. The closing method
-- receives the propagated value, not the original nil or a success marker.
local function once() return 1 end
local function check_close(why)
	local seen, argc
	local slot = setmetatable({}, {__close = function(self, ...)
		argc, seen = select('#', ...), ...
	end})
	local co = coroutine.create(function()
		for i in once, nil, nil, slot do error(why) end
	end)
	local reported = failure(coroutine.resume(co))
	if why == nil then assert(type(reported) == 'string') else assert(reported == why) end
	assert(seen == nil and argc == nil)
	assert(failure(coroutine.close(co)) == reported and seen == reported and argc == 1)
	assert(select('#', coroutine.close(co)) == 1)
end
check_close(nil)
check_close(false)
check_close(object)
return true
