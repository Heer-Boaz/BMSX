-- These exact fractions have identical text on all three engines, including
-- before the fix. The separate language probe covers formerly lossy numbers.
return function()
    local sum = 0
    for i = 1, 128 do
        local x = i * 0.125 + 0.0625
        local text = "[" .. x .. "]"
        sum = sum + #text + string.byte(text, 2)
    end
    return sum
end
