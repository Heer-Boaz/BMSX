local retained

local function make_actor(i, group)
    return {
        id = i, group = group,
        position = { x = i * 3, y = i * 5 },
        velocity = { x = i % 3 - 1, y = i % 5 - 2 },
        health = 80 + i, cooldown = i % 7,
        energy = i % 11, hits = 0,
        active = true
    }
end

return function()
    local groups = { { bonus = 3 }, { bonus = 7 } }
    local result = {}
    for i = 1, 128 do
        local group = groups[i % 2 + 1]
        result[i] = make_actor(i, group)
    end
    -- Retain the graph beyond this call: these allocations must escape.
    retained = result

    local total = 0
    for i = 1, 128 do
        local a = result[i]
        a.position.x = a.position.x + a.velocity.x
        a.position.y = a.position.y + a.velocity.y
        if a.active then
            total = total + a.id + a.position.x + a.position.y
                + a.health + a.group.bonus + a.cooldown + a.energy
        end
    end
    return total
end
