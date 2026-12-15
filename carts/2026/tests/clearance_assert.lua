require('tests/football_world')
local field<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')
local controls<const> = require('game/controls')
local possession<const> = require('services/possession')

local cross<const> = function(round, height, distance)
	local match<const> = field(cup.new(19,0,0),6,round,3,0)
	match.flow:transition_to('/open_play')
	local player<const>, ball<const> = match.players[12],match.ball
	match.ranks[1][1]=player
	player.x,player.y,player.screen_x=0,0xe80,0
	player.facing,player.target,player.bearing,player.distance=0,0,0,distance
	ball.x,ball.y,ball.z,ball.flags,ball.speed=distance<<16,player.y<<16,height<<16,0,20
	player:update(match,0)
	return match,player,ball
end

return {kind='unit', tests={
	human_header = function()
		local match<const> = field(cup.new(19,0,0),6,1,3,0)
		match.flow:transition_to('/open_play')
		local player<const>,ball<const> = match.players[1],match.ball
		controls.assign(match.cup.pads[0],player)
		player.x,player.y,player.distance=0,0xe80,128
		player.command,player.last_command=63~16,63
		ball.x,ball.y,ball.z,ball.flags=128<<16,player.y<<16,0x200<<16,1
		player:update(match,0)
		assert(player.x==0 and player.z>0)
		player.command=63~4
		player:update(match,1)
		local x<const> = player.x
		player.command=63
		player:update(match,2)
		assert(player.x~=x and x~=0 and not player.has_ball)
	end,
	head_away = function()
		local match<const>,player<const>,ball<const> = cross(2,0x300,0xa0)
		assert(player.z>0 and not player.has_ball)
		for tick=1,5 do player:update(match,tick) end
		ball.x,ball.y,ball.z=player.x<<16,player.y<<16,(player.z+320)<<16
		possession.resolve_contacts(match)
		player:update(match,6)
		assert(match.owner==player and not player.has_ball and ball.speed==36 and ball.vz==0 and ball.z>0)
	end,
	missed_jump = function()
		local match<const>,player<const>,ball<const> = cross(2,0x100,0xa0)
		assert(player.z>0)
		ball.z=0
		for tick=1,37 do player:update(match,tick) end
		assert(player.z==0 and not player.has_ball and ball.speed==20)
	end,
	first_round = function()
		local match<const>,player<const> = cross(1,0x200,0x80)
		assert(player.z==0)
	end,
	out_of_reach = function()
		local match<const>,player<const> = cross(2,0x301,0x80)
		assert(player.z==0)
	end,
} }
