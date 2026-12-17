local timeline<const> = require('cartlib/timeline/timeline')
local clock<const> = require('cartlib/timeline/clock_source')
local kit<const> = require('content/footballer_poses')
local data<const> = require('bmsx/assets').bin_ic_special_addr
local poses<const>: *u16 = data
local costumes<const>: *u8 = data + 136

local pose<const> = function(match, graphic)
	local shot<const> = match.special
	shot.graphic = graphic + shot.costume
end

-- 10bfa: three consecutive strips per move. Include the initial DBRA
-- turn in each hold. Decode once, not when a captain receives a pass.
local strip<const> = function(index)
	local frames<const> = {}
	while poses[index] ~= 65535 do
		local graphic<const> = poses[index + 1]
		for turn = 0, poses[index] do frames[#frames + 1] = graphic end
		index = index + 2
	end
	return { phase = 'physical', clock_source = clock.manual, frames = frames, apply = pose }, index + 1
end

local move<const> = function(index)
	local windup<const>, contact_start<const> = strip(index)
	local contact<const>, follow_start<const> = strip(contact_start)
	local follow<const> = strip(follow_start)
	return { windup = windup, contact = contact, follow = follow }
end

local aura<const> = function(match, tick)
	local shot<const> = match.special
	shot.aura = tick
	shot.graphic = 0x1654 + (((tick * 0x24) % 0x318) >> 8)
	match.chroma = (match.chroma + 1) % 31
end

-- cb0c: two three-turn jump poses. The changed takeoff position also
-- determines the launch heading, so this is not a drawing offset.
local jump<const> = function(match, tick)
	local shot<const> = match.special
	local player<const> = shot.actor
	player.z = player.z + 18 - 3 * tick
	player.x = player.x + shot.step_x
	player.y = player.y + shot.step_y
	player.draw_z = player.z
	player.graphic = (tick < 3 and kit.falling_windup or kit.falling_follow) + (((player.facing + 16) & 255) >> 5)
end

local spin<const> = function(match, tick)
	match.special.graphic = 0x1642 + (((tick * 0x24) % 0x318) >> 8)
end

local contact_turns<const> = 31
local follow<const> = function(match, tick)
	local shot<const> = match.special
	if tick > 0 then shot.actor.x = shot.actor.x + shot.step_x end
	spin(match, contact_turns + tick)
end

local caption<const> = function(match, tick)
	match.special.caption = tick + 1
end

local timed<const> = function(turns, apply)
	return { phase = 'physical', clock_source = clock.manual, frames = timeline.range(turns), apply = apply }
end

return {
	costume = function(variant, member)
		return costumes[(variant == 1 and 8 or 0) + member]
	end,
	bicycle = move(0),
	overhead = move(35),
	aura = timed(41, aura),
	jump = timed(6, jump),
	hyper_contact = timed(contact_turns, spin),
	hyper_follow = timed(21, follow),
	freeze = timed(42),
	-- 2399e: 18 in, 10 wait, 18 second row, 52 hold, 12 out.
	caption = timed(110, caption),
	clear = timed(3),
}
