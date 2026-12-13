-- Combat depth is a screen-space presentation effect, not another actor pose.
-- The animation sample supplies its full geometry origin and scale. Momentum's
-- depth weight scales that geometry from its authored origin and offsets it vertically;
-- exactly one affine is committed over the immutable authored attachment.
local combat_parallax_momentum_limit_steps<const> = 5
local combat_parallax_scale_delta<const> = 245 / 65536

local combat_pose<const> = {}

function combat_pose.set_momentum(self, steps)
	local momentum<const> = math.max(-combat_parallax_momentum_limit_steps, math.min(steps, combat_parallax_momentum_limit_steps))
	self.momentum = momentum
	self.camera_y = (11 - momentum) / 10
	self.enemy_weight = -(10 + momentum) / 15
	self.hero_weight = (10 - momentum) / 15
	self.enemy_depth = 1 + combat_parallax_scale_delta * math.abs(self.enemy_weight)
	self.hero_depth = 1 + combat_parallax_scale_delta * math.abs(self.hero_weight)
end

function combat_pose.monster(stage, x, y, sx, sy, camera_y)
	local sprite<const> = stage.monster
	local depth<const> = stage.enemy_depth
	sprite:set_presentation_affine(sx * depth, 0, 0, sy * depth,
		x - sprite.attachment_ox, y - sprite.attachment_oy + camera_y * stage.enemy_weight)
end

function combat_pose.maya(stage, x, y, sx, sy, camera_y)
	local sprite<const> = stage.maya_a
	local depth<const> = stage.hero_depth
	sprite:set_presentation_affine(sx * depth, 0, 0, sy * depth,
		x - sprite.attachment_ox, y - sprite.attachment_oy + camera_y * stage.hero_weight)
end

return combat_pose
