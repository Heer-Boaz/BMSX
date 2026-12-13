-- Immutable image geometry bindings are shared by their actual ROM address.
-- A collider admits the complete image set before normal animation samples.
local collision_shape<const> = require('cartlib/collision/collision_shape')
local sprite_shape<const> = {}

function sprite_shape.image(image_id)
	if image_id == nil then
		error('sprite-derived collider requires an admitted image geometry source')
	end
	local source<const>: *gx_image = image_id
	return collision_shape.bind(source.collision)
end

function sprite_shape.select(collider, sprite)
	local image_id<const> = sprite.imgid
	local flip_h<const>, flip_v<const> = sprite.flip_h, sprite.flip_v
	if collider._sprite_image_id == image_id
	and collider._sprite_flip_h == flip_h and collider._sprite_flip_v == flip_v then
		return collider._sprite_shape_ref
	end
	local source<const>: *gx_image = image_id
	local binding<const> = collision_shape.bind(source.collision)
	local shape_ref
	if flip_h then
		shape_ref = flip_v and binding.fliphv or binding.fliph
	else
		shape_ref = flip_v and binding.flipv or binding.original
	end
	collider._sprite_image_id = image_id
	collider._sprite_flip_h = flip_h
	collider._sprite_flip_v = flip_v
	collider._sprite_shape_ref = shape_ref
	return shape_ref
end

local sequence_capacity<const> = function(animation, maximum)
	local frames<const>: *word = animation.frames
	for index = 0, animation.frame_count - 1 do
		local bytes<const> = sprite_shape.image(frames[index]).bytes
		if bytes > maximum then maximum = bytes end
	end
	return maximum
end

function sprite_shape.admit(sprite)
	if sprite.animations ~= nil then
		local maximum = 0
		for _, animation in pairs(sprite.animations) do
			maximum = sequence_capacity(animation, maximum)
		end
		return maximum
	elseif sprite.frames ~= nil then
		return sequence_capacity(sprite, 0)
	end
	return sprite_shape.image(sprite.imgid).bytes
end

return sprite_shape
