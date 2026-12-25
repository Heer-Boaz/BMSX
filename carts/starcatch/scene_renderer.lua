local meshes<const> = require('scene_meshes')
local gte<const> = require('cartlib/gx/gte')
local gte_transform<const> = require('cartlib/gx/gte_transform')
local affine3<const> = require('cartlib/math/affine3')
local affine_batch<const> = require('cartlib/gx/affine_batch')
local commands<const> = require('cartlib/gx/command_list')
local data<const>: *word = gte.data
local control<const>: *word = gte.control
local command<const>: *word = gte.command
local cycles<const>: *word = gte.cycles
local projection_command<const> = gte.command_sf_shift_12 | gte.opcode_rtps

local renderer<const> = {}
local projected_sxy<const> = {}
local projected_z<const> = {}
local face_sxy0<const> = {}
local face_sxy1<const> = {}
local face_sxy2<const> = {}
local face_commands<const> = {}
local face_depth<const> = {}
local face_order<const> = {}
local face_count
local model_reflected

-- A retained model-local frame is renderer scratch, not another object pose
-- or World hierarchy node. Compose the complete model once per actor and keep
-- its articulated parts in that frame until the GTE operand boundary.
local model_affine<const> = {
	xx=1,xy=0,xz=0,yx=0,yy=1,yz=0,zx=0,zy=0,zz=1,ox=0,oy=0,oz=0,
}
local object_affine<const> = {
	xx=1,xy=0,xz=0,yx=0,yy=1,yz=0,zx=0,zy=0,zz=1,ox=0,oy=0,oz=0,
}
local place_model<const> = function(object, yaw, roll)
	local object_pose<const> = object_affine
	object_pose.xx, object_pose.xy, object_pose.xz,
	object_pose.yx, object_pose.yy, object_pose.yz,
	object_pose.zx, object_pose.zy, object_pose.zz,
	object_pose.ox, object_pose.oy, object_pose.oz = object:get_global_transform()
	local cy, sy, cr, sr = 1, 0, 1, 0
	if yaw ~= 0 then cy, sy = math.cos(yaw), math.sin(yaw) end
	if roll ~= 0 then cr, sr = math.cos(roll), math.sin(roll) end
	local model<const> = model_affine
	affine3.compose(model, object_pose, cr*cy, sr*cy, -sy, -sr, cr, 0, cr*sy, sr*sy, cy, 0, 0, 0)
	model_reflected = model.xx*(model.yy*model.zz-model.zy*model.yz)
		+ model.yx*(model.zy*model.xz-model.xy*model.zz)
		+ model.zx*(model.xy*model.yz-model.yy*model.xz) < 0
	gte_transform.write_affine(model.xx,model.xy,model.xz,model.yx,model.yy,model.yz,
		model.zx,model.zy,model.zz,model.ox-160,model.oy-120,model.oz)
end

local queue_mesh<const> = function(mesh, palette)
    local vertices<const>: *word = mesh.vertices
    for index = 1, mesh.vertex_count do
        data[gte.data_vxy0] = vertices[index * 2 - 2]
        data[gte.data_vz0] = vertices[index * 2 - 1]
        *command = projection_command
        while (*cycles & 0x80000000) ~= 0 do end
        projected_sxy[index] = data[gte.data_sxy2]
        projected_z[index] = data[gte.data_sz3]
    end
    local faces<const>: *u8 = mesh.faces
    local commands<const>: *word = palette
    for index = 0, mesh.face_count * 4 - 1, 4 do
        local a<const> = faces[index]
        local b<const> = faces[index + 1]
        local c<const> = faces[index + 2]
        local s0<const> = projected_sxy[a]
        local s1<const> = projected_sxy[b]
        local s2<const> = projected_sxy[c]
        data[gte.data_sxy0] = s0
        data[gte.data_sxy1] = s1
        data[gte.data_sxy2] = s2
        *command = gte.opcode_nclip
        while (*cycles & 0x80000000) ~= 0 do end
        local area_word<const> = data[gte.data_mac0]
        -- MAC0 is read as a raw unsigned word; its sign is a bit, not a Lua
        -- comparison with zero. Mirroring the model reverses its front winding.
        if area_word ~= 0 and ((area_word & 0x80000000) ~= 0) == model_reflected then
            face_count = face_count + 1
            face_sxy0[face_count] = s0
            face_sxy1[face_count] = s1
            face_sxy2[face_count] = s2
            face_commands[face_count] = commands[faces[index + 3] - 1]
            face_depth[face_count] = projected_z[a] + projected_z[b] + projected_z[c]
            face_order[face_count] = face_count
        end
    end
end

-- A single retained painter list includes every moving model and hinge.
-- Equal depths retain authored submission order; no sort callback or record
-- allocation is admitted on a frame.
local sort_faces<const> = function()
    for index = 2, face_count do
        local face<const> = face_order[index]
        local depth<const> = face_depth[face]
        local position = index
        while position > 1 and face_depth[face_order[position - 1]] < depth do
            face_order[position] = face_order[position - 1]
            position = position - 1
        end
        face_order[position] = face
    end
end

function renderer.setup()
	control[gte.control_ofx] = 160 << 16
	control[gte.control_ofy] = 120 << 16
	control[gte.control_h] = 512
	control[gte.control_dqa] = 0
	control[gte.control_dqb] = 0
	-- Two articulated ships submit at most forty faces. All work tables are retained.
	for index = 1, 64 do
		projected_sxy[index] = 0
		projected_z[index] = 0
		face_sxy0[index] = 0
		face_sxy1[index] = 0
		face_sxy2[index] = 0
		face_commands[index] = 0
		face_depth[index] = 0
		face_order[index] = 0
	end
	face_count = 0
end

local draw_hud<const> = function(game, draw)
	if game.phase ~= 'play' then return end
	commands.rect(draw, 0, 0, 320, 24, 0xff17263e)
	for index = 1, 12 do
		local color = 0xff344763
		if index <= game.score then color = 0xffffd866 end
		commands.rect(draw, 10 + (index - 1) * 15, 8, 20 + (index - 1) * 15, 16, color)
	end
	for index = 1, 3 do
		local color = 0xff344763
		if index <= game.lives then color = 0xffed627b end
		commands.triangle(draw, 260 + (index - 1) * 18, 7, 267 + (index - 1) * 18, 18, 253 + (index - 1) * 18, 18, color)
	end
	if game.dash_unlocked then commands.rect(draw, 202, 8, 214, 16, 0xff64dcb0) end
	if game.twin_cannon then commands.rect(draw, 220, 8, 232, 16, 0xffa893e3) end
end

function renderer.draw(component, draw)
	local game<const> = component.owner.game
	commands.rect(draw, 0, 0, 320, 240, 0xff0b1223)
	for index = 1, 36 do
		local y = 28 + (index * 43) % 190
		if game.scene.definition.scrolling then y = 28 + (index * 43 + game.frame) % 190 end
		commands.rect(draw, 10 + (index * 67) % 300, y, 11 + (index * 67) % 300, y + 2, 0xff344d6d)
	end
	commands.line(draw, 10, 25, 10, 222, 0xff28435d)
	commands.line(draw, 310, 25, 310, 222, 0xff28435d)
	face_count = 0
	local ship<const> = game.player
	if ship ~= nil and ship.visible then
		local style = meshes.cyan
		if ship.hit_flash > 0 then style = meshes.red
		elseif ship.dash_shield > 0 then style = meshes.jade end
		place_model(ship, ship.spin, ship.bank)
		queue_mesh(meshes.ship, style)
		local model<const> = model_affine
		local head_y<const> = -3 + ship.bob + ship.recoil
		gte_transform.write_origin(model.ox + model.yx*head_y - model.zx*4 - 160,
			model.oy + model.yy*head_y - model.zy*4 - 120,
			model.oz + model.yz*head_y - model.zz*4)
		queue_mesh(meshes.head, meshes.gold)
	end
	local enemy<const> = game.enemy
	if enemy ~= nil and enemy.visible then
		local style = meshes.violet
		if enemy.charge > 0.65 then style = meshes.red end
		place_model(enemy, 0, 0)
		queue_mesh(meshes.drone, style)
		local model<const> = model_affine
		gte_transform.write_origin(model.ox - model.zx*5 - 160, model.oy - model.zy*5 - 120,
			model.oz - model.zz*5)
		queue_mesh(meshes.head, meshes.red)
	end
	sort_faces()
	for index = 1, face_count do
		local face<const> = face_order[index]
		commands.triangle_words(draw, face_commands[face], face_sxy0[face], face_sxy1[face], face_sxy2[face])
	end
	for index = 1, #game.player_bolts do
		local bolt<const> = game.player_bolts[index]
		if bolt.visible then
			local xx<const>, xy<const>, yx<const>, yy<const>, x<const>, y<const> = bolt:get_global_transform()
			affine_batch.rect(draw, -1,-5,2,4, xx,xy,yx,yy,x,y, 0xffa5f5ef)
			affine_batch.rect(draw, 0,-8,1,-5, xx,xy,yx,yy,x,y, 0xff55c7db)
		end
	end
	for index = 1, #game.enemy_bolts do
		local bolt<const> = game.enemy_bolts[index]
		if bolt.visible then
			local xx<const>, xy<const>, yx<const>, yy<const>, x<const>, y<const> = bolt:get_global_transform()
			affine_batch.rect(draw, -2,-3,3,4, xx,xy,yx,yy,x,y, 0xffed627b)
		end
	end
	local burst<const> = game.burst
	if burst ~= nil and burst.pulse > 0 then
		local r<const> = burst.pulse
		local xx<const>, xy<const>, yx<const>, yy<const>, x<const>, y<const> = burst:get_global_transform()
		local ax<const>, ay<const> = xx*r, xy*r
		local bx<const>, by<const> = yx*r, yy*r
		commands.line(draw, x-bx,y-by, x+ax,y+ay, 0xffffd866)
		commands.line(draw, x+ax,y+ay, x+bx,y+by, 0xffffd866)
		commands.line(draw, x+bx,y+by, x-ax,y-ay, 0xffffd866)
		commands.line(draw, x-ax,y-ay, x-bx,y-by, 0xffffd866)
	end
	draw_hud(game, draw)
end

return renderer
