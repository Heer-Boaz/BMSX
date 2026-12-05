-- Inherited Lua conversion on a binary32 build. No particular number of
-- decimal digits, exponent cutoff or shortest spelling is required.
local function check(x)
    local printed = tostring(x)
    local operator = "" .. x
    local element = table.concat({x})
    for _, text in ipairs({printed, operator, element}) do
        local y = tonumber(text)
        assert(y == x)
        if x == 0 then assert(1 / y == 1 / x) end
    end
end

for _, x in ipairs({1234566.5, 1234567.5, 0x1.000002p0, -0.0, 0.0,
                    0x1p-149, 0x1.fffffcp-127, 0x1p-126, -0x1.fffffep127}) do
    check(x)
end
return true
