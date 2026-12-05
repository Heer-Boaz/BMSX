local function replace(x)
    local old = x
    x = not x
    return x, old
end

local object = {}
local by_boolean = {[false] = 3, [true] = 7}
local function check(x, expected)
    local flag, original = replace(x)
    assert(original == x and flag == expected)
    assert(by_boolean[flag] == (expected and 7 or 3))
    assert(not flag == not expected)
end
for i = 1, 96 do
    check(nil, true)
    check(false, true)
    check(true, false)
    check(0, false)
    check("", false)
    check(object, false)
end

local captured = object
local function read() return captured end
local ok, result = pcall(replace, captured)
assert(ok == true and result == false)
captured = result
assert(read() == false)
captured = not captured
local function fail() error(object) end
ok, result = pcall(fail)
assert(ok == false and result == object and read() == true)
return true
