local function exercise(seed, other, hits)
    local x = seed
    local take = function(log)
        log[1] = log[1] + 1
        local v = x
        x = v + 1
        return v
    end
    if not other then return take end
    local sum = 0
    for i = 1, 512 do
        sum = sum + take(hits)
        if i == 500 then take = other end
    end
    return sum, x
end

return function()
    local hits = {0}
    local closed = exercise(1001, nil, hits)
    local sum, live = exercise(7, closed, hits)
    local next_closed = closed(hits)
    if live ~= 507 or next_closed ~= 1013 or hits[1] ~= 513 then return -1 end
    return sum -- 7..506 followed by 1001..1012.
end
