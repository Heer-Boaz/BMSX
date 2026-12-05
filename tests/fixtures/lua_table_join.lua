-- Works unchanged on Lua 5.5. The host can collect, or park its own machine,
-- at a real guest call. Only the return values and thrown object are oracles.
return function(park)
    local join = table.concat
    local prefix = string.rep("a\0", 129)
    local block = string.rep("z", 513)
    local failure = {}
    local nested = setmetatable({"inner"}, {__index = function()
        if park then local stop = park; park = nil; stop() end
        return 17
    end})
    local virtual
    virtual = setmetatable({}, {__index = function(t, k)
        assert(t == virtual)
        if k == 4 then return join(nested, ":", 1, 2) end
        if k == 5 then return block end
        if k == 6 then return "" end
        if k == 7 then error(failure) end
    end})
    local source = setmetatable({[1] = prefix, [2] = 2, [3] = "C"}, {
        __len = function() return 6 end,
        __index = virtual
    })
    local result = join(source, "|")
    assert(result == prefix .. "|2|C|inner:17|" .. block .. "|")
    assert(join(source, "|") == result)
    local forwarded = setmetatable({"a", nil, "c"}, {__index = {"x", "b", "y"}})
    assert(join(forwarded, "", 1, 3) == "abc")
    local ok, err = pcall(join, source, "X", 5, 7)
    assert(not ok and err == failure)
    -- More abandoned prefixes than fit in the machine. The guest observes
    -- its original error every time; no promise about when collection runs.
    local disposable = setmetatable({string.rep("x", 65536)}, {__index = function() error(failure) end})
    for i = 1, 96 do
        ok, err = pcall(join, disposable, "", 1, 2)
        assert(not ok and err == failure)
    end
    assert(join({"a", 3, "b"}, 0) == "a030b")
    assert(join({[2147483647] = "end"}, "", 2147483647, 2147483647) == "end")
    assert(join({[-2147483647-1] = "low"}, "", -2147483647-1, -2147483647-1) == "low")
    assert(select("#", join({}, nil, 1, 0)) == 1)
    assert(not pcall(join, false, nil, 1, 0))
    return true
end
