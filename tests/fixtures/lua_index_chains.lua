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

    -- The same hot read must follow the current holder, not the one
    -- first seen. The nonempty receiver can acquire and delete a shadow.
    local first, second = {value = 3, flag = false}, {value = 7, flag = true}
    local mt = {__index = first}
    local child = setmetatable({padding = true}, mt)
    local function sum(object)
        local total = 0
        for i = 1, 32 do total = total + object.value end
        return total
    end
    for i = 1, 8 do assert(sum(child) == 96) end
    mt.__index = second
    assert(sum(child) == 224)
    child.value = 9
    assert(sum(child) == 288)
    child.value = nil
    assert(sum(child) == 224)
    local namespace = {methods = second}
    function namespace.methods:check(value, ...) return self == child and value == 7 and ... == 9 end
    assert(child:check(7, 9))
    local id
    function id(x) return x end
    function namespace.methods.id(x) return id(x) end
    assert(second.id(19) == 19)
    mt.__index = first
    local function flags()
        local count = 0
        for i = 1, 32 do if child.flag then count = count + 1 end end
        return count
    end
    for i = 1, 8 do assert(flags() == 0) end
    mt.__index = second
    assert(flags() == 32)
    -- Writes through aliases inside the same loop invalidate any old value.
    local function change(object, meta, a, b)
        local total = 0
        for i = 1, 32 do
            local old = object.value
            meta.__index = b
            total = total + old * 10 + object.value
            meta.__index = a
        end
        return total
    end
    mt.__index = first
    for i = 1, 8 do assert(change(child, mt, first, second) == 1184) end
    local calls = 0
    mt.__index = function(t, key)
        assert(t == child and key == "value")
        calls = calls + 1
        return 5
    end
    assert(sum(child) == 160 and calls == 32)
    mt.__index = child
    assert(not pcall(sum, child))

    -- One read/write site, changing receivers, live hash sizes and a dynamic key.
    -- A nil deletes only its own mapping; false still shadows a parent value.
    local left, right, parent = {}, {}, {field = 17}
    local calls = 0
    local fallback = {__index = parent, __newindex = function(t, k, v)
        calls = calls + 1
        rawset(t, k, v)
    end}
    setmetatable(left, fallback)
    local function exchange(t, k, v)
        local before = t.field
        t[k] = v
        return before, t.field, t[k]
    end
    for i = 1, 96 do
        right["fill" .. i] = i
        local k = i % 2 == 0 and "field" or "other"
        local old, fixed, dynamic = exchange(right, k, i)
        assert(dynamic == i)
        if i % 2 == 0 then assert(fixed == i) else assert(old == fixed) end
        old, fixed, dynamic = exchange(left, "field", false)
        assert(old == 17 and fixed == false and dynamic == false)
        left.field = nil
    end
    assert(calls == 96 and left.field == 17 and right.field == 96 and right.other == 95)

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
