-- Pass the actual string library; Lua installs it as the string type's __index.
return function(n, strings)
    local leaf, root = {}, nil
    local reads, writes = 0, 0
    local methods = {
        __index = function(t, k)
            assert(t == leaf)
            reads = reads + 1
            return k == "answer" and 73
        end,
        __newindex = function(t, k, v)
            assert(t == leaf and k == 17 and v == false)
            writes = writes + 1
        end,
    }
    setmetatable(leaf, methods)
    root = leaf
    for i = 1, n do
        root = setmetatable({}, {__index = root, __newindex = root})
    end
    for i = 1, 8 do
        assert(root.answer == 73 and root.missing == false)
        root[17] = false
    end
    assert(reads == 16 and writes == 8)
    methods.__newindex = nil
    root[17] = 81
    assert(leaf[17] == 81 and root[17] == 81)
    local shadow = {answer = false}
    setmetatable(root, {__index = shadow})
    assert(root.answer == false)
    shadow.answer = nil
    setmetatable(shadow, {__index = leaf})
    assert(root.answer == 73)

    local proxy = setmetatable({}, {__index = "a string"})
    setmetatable(strings, {__index = function(t, k)
        assert(t == strings)
        return k == "missing" and 99
    end})
    assert(("x").missing == 99 and proxy.missing == 99)
    setmetatable(strings, nil)

    local a, b = {}, {}
    setmetatable(a, {__index = b, __newindex = b})
    setmetatable(b, {__index = a, __newindex = a})
    assert(not pcall(function() return a.missing end))
    assert(not pcall(function() b.missing = false end))
    assert(not pcall(function() return setmetatable({}, {__index = 42}).x end))
    return true
end
