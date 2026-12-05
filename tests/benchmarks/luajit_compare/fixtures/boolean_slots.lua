return function()
    local flag, total = true, 0
    for i = 1, 512 do
        flag = not flag
        if flag then total = total + i end
    end
    return total
end
