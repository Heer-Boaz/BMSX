-- The caller requests collection outside the program; BMSX has no guest GC controls.
return function(collect)
    -- Real object cycles, not cycles forged in collector bookkeeping.
    local seen = setmetatable({}, {__mode="v"})
    local function use_cycle()
        local a, b = {}, {}
        a[1], b[1] = b, a
        seen[1], seen[2] = a, b
        collect()
        assert(a[1][1] == a and seen[1] == a and seen[2] == b)
    end
    use_cycle()
    collect()
    assert(next(seen) == nil)

    -- Changes may settle only on the next cycle. Both owners share the
    -- mode; neither the adoption time nor the visit order is prescribed.
    local shared = {__mode = "v"}
    local left, right = setmetatable({}, shared), setmetatable({}, shared)
    local function fill() left[1], right[1] = {41}, {42} end
    shared.__mode = nil
    collect()
    fill()
    collect()
    assert(left[1][1] == 41 and right[1][1] == 42)
    shared.__mode = "v"
    collect()
    collect()
    assert(next(left) == nil and next(right) == nil)

    local mode = {__mode = "k"}
    local entries, both = setmetatable({}, mode), setmetatable({}, {__mode = "kv"})
    local function install()
        local key, other = {}, {}
        entries[key], entries[other] = {key, other}, {key}
        both["discard key"], both[{}] = {}, "discard value"
    end
    install()
    both["retain key"] = "retain value"
    collect()
    assert(next(entries) == nil) -- neither a self-cycle nor a mutual cycle is a root
    local k, v = next(both)
    assert(k == "retain key" and v == "retain value" and next(both, k) == nil)

    -- Both iteration directions; each value exposes the next key through an
    -- ordinary strong table. Only the first key is an independent root.
    local maps = {}
    local function chain(root, backwards)
        local key = root
        for i = 1, 24 do
            local map = setmetatable({}, mode)
            maps[backwards and 25-i or i] = map
            local successor = {}
            map[key] = {successor}
            key = successor
        end
        key[1] = 73
    end
    local function anchored(backwards)
        local root = {}
        chain(root, backwards)
        collect()
        local key = root
        for i = 1, 24 do key = maps[backwards and 25-i or i][key][1] end
        assert(key[1] == 73)
    end
    for direction = 1, 2 do
        anchored(direction == 2)
        collect()
        for i = 1, 24 do assert(next(maps[i]) == nil) end
    end

    -- Scalar and string keys, including implicit array keys, cannot be weak.
    entries[1], entries[false], entries["str" .. 42] = {11}, {22}, {33}
    collect()
    assert(entries[1][1] == 11 and entries[false][1] == 22 and entries["str42"][1] == 33)
    return true
end
