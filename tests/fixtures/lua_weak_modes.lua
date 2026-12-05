-- Only the three modes specified by Lua 5.5. Collection is supplied by the host.
return function(collect)
    local key, live = {}, {}
    local keys = setmetatable({}, {__mode = "k"})
    local values = setmetatable({}, {__mode = "v"})
    local both = setmetatable({}, {__mode = "kv"})
    local strong = setmetatable({}, {})
    local function fill()
        local gone = {}
        keys[gone], keys[key] = live, {23}
        values[1], values[2] = gone, live
        both[gone], both[key] = live, {}
        strong[1] = {27}
        values[3] = "value-like:" .. 42
    end
    fill()
    collect()
    assert(keys[key][1] == 23 and next(keys) == key and next(keys, key) == nil)
    assert(values[1] == nil and values[2] == live and values[3] == "value-like:42")
    assert(next(both) == nil and strong[1][1] == 27)
    return true
end
