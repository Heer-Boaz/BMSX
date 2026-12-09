require('base')
local velocity_system<const> = require('cartlib/physics/velocity_system')
local clock<const> = require('cartlib/clock')
local h<const> = require('cartlib/world/spatial_hierarchy')
local fixed<const> = require('cartlib/physics/fixed_point_velocity_component')
local ballistic<const> = require('cartlib/physics/ballistic_movement_component')
local work<const> = require('cartlib/world/component_work')
local fixed_view<const> = work.active_view(fixed, clock.gameplay)
local ballistic_view<const> = work.active_view(ballistic, clock.gameplay)
local root<const> = function(ox, oy)
 return h.initialize2({ xx = 1, xy = 0, yx = 0, yy = 1, ox = ox, oy = oy })
end
local cases<const> = {
 { -1, 0, -1, 255 },
 { -128, 127, -1, 255 },
 { -256, 0, -1, 0 },
 { -257, 255, -1, 254 },
 { -513, 1, -2, 0 },
 { -512, 255, -2, 255 },
 { 1, 255, 1, 0 },
 { 128, 127, 0, 255 },
 { 256, 0, 1, 0 },
 { 511, 255, 2, 254 },
 { 0x80000000, 255, -8388608, 255 },
 { 2147483392, 255, 8388607, 255 },
}
bss fixed_motions: fixed_point_motion[12]
bss ballistic_motions: ballistic_motion[1]
fixed.use_storage(fixed_motions, #fixed_motions)
ballistic.use_storage(ballistic_motions, #ballistic_motions)
for index = 1, #cases do
 local row<const> = cases[index]
 local other<const> = cases[#cases + 1 - index]
 local owner<const> = root(11, -17)
 local component<const> = fixed.new(owner, {
  velocity_x = row[1], fraction_x = row[2], velocity_y = other[1], fraction_y = other[2],
 })
 local motion<const>: *fixed_point_motion = component.slot
 fixed_view.components = { component }
 ballistic_view.components = {}
 velocity_system.update_fixed_point()
 h.resolve(owner)
 assert(owner.wox == 11 + row[3] and owner.woy == -17 + other[3], 'signed Q8 displacement')
 assert(motion->fraction_x == row[4] and motion->fraction_y == other[4], 'retained Q8 fraction')
 assert(motion->committed == 1)
end
-- A singular parent rejects the world origin the step would publish.
local singular<const> = h.initialize2({ xx = 1, xy = 0, yx = 0, yy = 0, ox = 0, oy = 0 })
local owner<const> = root(11, -17)
h.reparent(owner, singular, false)
local component<const> = ballistic.new(owner, {
 velocity_x = -128, fraction_x = 0, velocity_y = 128, fraction_y = 255,
 acceleration_x = -1, acceleration_y = 1,
})
local slot<const>: *ballistic_motion = component.slot
h.resolve(owner)
local wox<const>, woy<const> = owner.wox, owner.woy
fixed_view.components = { component }
ballistic_view.components = { component }
velocity_system.update_fixed_point()
assert(slot->motion.committed == 0 and slot->motion.fraction_x == 0 and slot->motion.fraction_y == 255)
assert(h.resolve(owner).wox == wox and owner.woy == woy)
assert(slot->motion.velocity_x == -129 and slot->motion.velocity_y == 129, 'acceleration follows movement')
return true
