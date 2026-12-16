local world_object<const> = require('cartlib/world/world_object')
local prefab<const> = require('cartlib/world/prefab')
local kit<const> = require('content/footballer_poses')
local throws<const> = require('content/grapples')

local piet<const> = {}
setmetatable(piet, {__index = world_object})

function piet.register()
	prefab.define({def_id='piet', class=piet})
end

-- Run across the victim's mark, one step nearer the camera. The two
-- directions use the same footfall marks and opposite grapple strips.
function piet:approach(player)
	self.player = player
	self.direction = player.side == 1 and 1 or -1
	self.throw = (player.side == 1 and throws.east or throws.west).throw
	self.octant = player.side == 1 and 0 or 4
	self.y = player.y - 16
end

function piet:perform()
	local player<const> = self.player
	self.x = player.x + self.direction * math.round(self.distance)
	player.draw_z = math.round(self.lift)
	if player.held_by and self.tuck==0 then return end
	player.layer2, player.layer3 = 0, 0
	if self.toss ~= 0 then
		player.graphic = self.throw.airborne[self.toss].value.pose
	elseif self.braced then
		player.graphic = kit.knockdown + self.octant
	else
		player:stand(self.octant)
	end
end

return piet
