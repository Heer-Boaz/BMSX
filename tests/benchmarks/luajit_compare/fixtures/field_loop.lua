local p = { x = 7, y = 11, vx = 3, vy = 5 }

return function()
    p.x, p.y = 7, 11
    local total = 0
    for step = 1, 512 do
        p.x = p.x + p.vx
        p.y = p.y + p.vy
        total = total + p.x + p.y
    end
    return total
end
