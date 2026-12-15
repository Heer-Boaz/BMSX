require('tests/football_world')
local field<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')

-- Live CPU decisions, without injecting an action or a destination.
-- Cart reference e28c066d9. Digests cover every turn through the last follow-through pose.
local delivery<const> = function(shot, heading, held, duration, release, expected)
	local match<const> = field(cup.new(19, 0, 0), 6, 1, 3, 0)
	local player<const>, receiver<const> = match.players[12], match.players[15]
	local ball<const>, keeper<const> = match.ball, match.players[11]
	match.flow:transition_to('/open_play')
	match.owner, match.rng = player, 256
	player.x, player.y = shot and 0x1500 or 0x900, 0x1004
	player.facing, player.target = heading, heading
	player.has_ball, player.held_ticks, player.new_turn = true, held, false
	player.receiver, player.last_receiver = receiver, -1
	receiver.bearing, receiver.distance = 112, 0x300
	match.ranks[0][1] = match.players[1]
	match.players[1].distance = 0
	keeper.x, keeper.y = 0x1600, 0xb00
	ball.x, ball.y, ball.flags = player.x << 16, player.y << 16, 0xc001
	local digest, contact = 0x811c9dc5, -1
	for turn = 0, duration - 1 do
		local busy<const> = player:update(match, 63 + turn)
		if not busy then player:animate(match) end
		player:publish_pose()
		if ball.flags & 0x8800 == 0x8000 then ball:follow_boot(player) end
		if not player.has_ball and contact < 0 then contact = turn end
		digest = ((digest ~ player.x) * 16777619 ~ player.y) * 16777619
		digest = ((digest ~ player.graphic) * 16777619 ~ player.facing) * 16777619
		digest = ((digest ~ ball.x) * 16777619 ~ ball.y) * 16777619
		digest = ((digest ~ ball.flags) * 16777619 ~ ball.heading) * 16777619
		digest = ((digest ~ ball.speed) * 16777619 ~ ball.vz) * 16777619
	end
	assert(ball.kicks == 1 and contact == release and digest == expected, 'delivery '..contact..' '..digest)
end

return { kind = 'unit', tests = {
	aimed_pass = function() delivery(false, 0, 4, 42, 5, 1759785342) end,
	pivot_pass = function() delivery(false, 64, 4, 47, 10, -456158640) end,
	backheel = function() delivery(false, 128, 4, 28, 12, 1246493429) end,
	pivot_shot = function() delivery(true, 64, 4, 35, 10, -1331358346) end,
	standing_shot = function() delivery(true, 0, 4, 25, 0, 474534654) end,
	running_shot = function() delivery(true, 0, 20, 33, 0, 942286865) end,
} }
