local actors = {}
for i = 1, 32 do
    actors[i] = {
        x = i * 3, y = i * 5,
        vx = i % 3 - 1, vy = i % 5 - 2,
        health = 80 + i, cooldown = i % 7,
        energy = i % 11, hits = 0
    }
end

return function()
    for i = 1, 32 do
        local a = actors[i]
        a.x, a.y = i * 3, i * 5
        a.vx, a.vy = i % 3 - 1, i % 5 - 2
        a.health, a.cooldown = 80 + i, i % 7
        a.energy, a.hits = i % 11, 0
    end

    local total = 0
    for step = 1, 128 do
        for i = 1, 32 do
            local a = actors[i]
            a.x = a.x + a.vx
            a.y = a.y + a.vy
            if a.x < 0 or a.x > 128 then
                a.vx = -a.vx
                a.hits = a.hits + 1
            end
            if a.y < 0 or a.y > 192 then
                a.vy = -a.vy
                a.hits = a.hits + 1
            end
            if a.cooldown > 0 then
                a.cooldown = a.cooldown - 1
            else
                a.energy = a.energy + 3
                a.cooldown = 6
                if a.energy >= 20 then
                    a.energy = a.energy - 20
                    a.health = a.health - 1
                end
            end
            total = total + a.x + a.y + a.health + a.hits
        end
    end
    return total
end
