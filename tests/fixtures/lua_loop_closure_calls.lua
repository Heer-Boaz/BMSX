local function counter(seed)
    local state = {seed}
    return function()
        local n = state[1] + 1
        state[1] = n
        return n
    end
end

return function()
    local calls = {counter(0), counter(1000)}
    local a, b = calls[1], calls[2]
    local sum = 0
    for i = 1, 128 do
        sum = sum + a() + b()
        local selected = calls[i % 2 + 1]
        sum = sum + selected()
    end
    if a() ~= 193 or b() ~= 1193 then return -1 end
    return sum
end
