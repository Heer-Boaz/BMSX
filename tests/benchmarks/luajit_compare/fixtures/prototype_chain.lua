local root = {answer = 7}
for i = 1, 64 do root = setmetatable({}, {__index = root}) end
return function()
    local sum = 0
    for i = 1, 32 do sum = sum + root.answer end
    return sum
end
