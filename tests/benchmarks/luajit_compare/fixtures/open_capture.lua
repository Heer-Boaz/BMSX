return function()
    local x, sum = 7, 0
    local dispatch = {function()
        local v = x
        x = v + 1
        return v
    end}
    local take = dispatch[1]
    for i = 1, 512 do sum = sum + take() end
    return sum + x
end
