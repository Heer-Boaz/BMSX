local modes = {{__mode="k"}, {__mode="v"}, {__mode="kv"}}
local lists, key, live = {}, {}, {7}
for i=1,96 do
    local entry = setmetatable({}, modes[(i-1)%3+1])
    entry[key] = live
    lists[i] = entry
end
return function()
    local survivors = {}
    for i=1,32768 do survivors[(i-1)%16+1] = {i} end
    local sum = survivors[16][1]
    for i=1,96 do sum = sum + lists[i][key][1] end
    return sum
end
