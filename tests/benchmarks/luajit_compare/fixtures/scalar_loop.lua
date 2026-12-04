return function()
    local x, y = 7, 11
    local total = 0
    for step = 1, 512 do
        x = x + 3
        y = y + 5
        total = total + x + y
    end
    return total
end
