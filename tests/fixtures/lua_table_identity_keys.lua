-- Same Lua input for the reference engines and both BMSX backend pairs.
return function(collect)
    local compared = 0
    local equality = {__eq = function() compared = compared + 1; return true end}
    local a, b = setmetatable({}, equality), setmetatable({}, equality)
    local function counter(n) return function() return n end end
    local f, g = counter(11), counter(22)
    local co = coroutine.create(f)
    local map, parent = {}, {}
    local function put(k, v) map[k] = v end
    local function get(k) return map[k] end

    for lap = 1, 24 do
        put(a, lap); put(b, false); put(f, a); put(g, b); put(co, f)
        assert(get(a) == lap and get(b) == false and get(co)() == 11)
        assert(get(get(f)) == lap and get(get(g)) == false)
        put(a, nil); put(f, nil)
        assert(get(a) == nil and get(f) == nil)
    end
    assert(compared == 0)  -- raw key identity, not the Lua == operation.

    local mt = {__index = parent}
    setmetatable(map, mt)
    parent[a], parent[-17], parent.label = 81, 82, 83
    assert(get(a) == 81 and get(-17.0) == 82 and get("label") == 83 and get(nil) == nil)
    local writes = 0
    mt.__newindex = function(t,k,v)
        assert(t == map)
        writes = writes + 1
        parent[k] = v
    end
    put(a, false); put(a, nil) -- matching tombstone still invokes __newindex
    put(b, 23); put(b, nil)   -- existing false is an own value, not a miss
    put(b, 97)
    assert(writes == 3 and get(b) == 97 and parent[a] == nil)
    mt.__newindex = nil
    put(a, f)
    mt.__index = function(t,k)
        assert(t == map)
        return parent[k]
    end
    assert(get(a)() == 11 and get(b) == 97)

    -- Store enough different live objects to move nodes and grow the hash;
    -- deletion leaves no mapping but does not invalidate the other keys.
    local keys = {}
    for i = 1, 64 do local k = {}; keys[i] = k; put(k, i) end
    for i = 1, 64, 2 do put(keys[i], nil) end
    for i = 1, 64 do
        local v = get(keys[i])
        if i % 2 == 0 then assert(v == i) else assert(v == nil) end
    end

    local strong, observed = {}, setmetatable({}, {__mode="v"})
    local function publish()
        local key, value = {}, {}
        strong[key] = value; strong[key] = nil; strong[key] = value
        observed[1], observed[2] = key, value
    end
    publish(); collect()
    local function remove()
        local key, value = next(strong)
        assert(key ~= nil and key == observed[1] and value == observed[2])
        strong[key] = nil
        assert(next(strong) == nil)
    end
    remove(); collect()
    assert(next(observed) == nil and compared == 0)
    return true
end
