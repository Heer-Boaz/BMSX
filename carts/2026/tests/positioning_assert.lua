require('tests/football_world')
local field<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')

-- Follow a loose ball, then change which side is attacking. Measure the
-- first run and the first pursuit step after the turnover.
local track<const> = function(turnover, support, cover, start, restart)
	local match<const> = field(cup.new(19, 0, 0), 6, 1, 3, 0)
	local player<const>, ball<const> = match.players[cover and 21 or 12], match.ball
	match.flow:transition_to('/open_play')
	match.teams[1].count = support and 1 or 0
	match.ranks[1][1] = cover and match.players[14] or player
	match.ranks[1][2] = match.players[15]
	player.x, player.y, player.screen_x = 0, 0xe80, 0
	player.facing, player.target, player.bearing, player.distance = 0, 0, 0, 0x1000
	ball.x, ball.y, ball.flags, ball.speed = 0x1000 << 16, 0xe80 << 16, 0, 0
	local first, resume = -1, -1
	for tick = 0, 55 do
		if tick == turnover then
			ball.flags = 1
			-- The covering defender is now first to the loose ball.
			match.ranks[1][1] = player
		end
		match.tick = tick
		local x<const>, y<const> = player.x, player.y
		if cover and start<turnover and tick==turnover then
			assert(x<0,'away cover must screen the negative-X goal')
		end
		player:update(match, match.field_clock + tick)
		-- 2E4A2: the nearest runner keeps closing at full pursuit speed
		-- instead of peeling off into his formation lane after the turnover.
		if tick==55 and not cover then assert(player.y==0xe80 and player.x-x>player.walk) end
		if player.x ~= x or player.y ~= y then
			if first < 0 then first = tick end
			if tick >= turnover and resume < 0 then resume = tick end
		end
	end
	assert(first == start and resume == restart)
end

-- Let the first defender close on a stationary ball carrier. Both
-- command choices must dislodge the ball, even inside sliding distance.
local possession<const> = require('services/possession')
local polar<const> = require('game/geometry').polar
local rank<const> = require('game/relations').rank
local close_down<const> = function(random_word)
	local match<const> = field(cup.new(19, 0, 0), 6, 1, 3, 0)
	match.flow:transition_to('/open_play')
	local defender<const>, carrier<const> = match.players[12], match.players[1]
	defender.x, defender.y, defender.facing, defender.target = 0, 0xe80, 0, 0
	carrier.x, carrier.y, carrier.facing = 768, 0xe80, 128
	match.ball.x, match.ball.y, match.ball.speed = carrier.x << 16, carrier.y << 16, 0
	possession.take_contact(carrier, match)
	match.rng = random_word
	for tick=0,80 do
		match.tick = tick
		rank(match, match.ranks, carrier.x, carrier.y, true)
		defender:update(match, match.field_clock + tick)
		carrier:resume_action()
		if not carrier.has_ball then return end
	end
	error('defender ran past the carrier')
end

-- Same ball and defenders. The opposing tally shortens the reaction
-- delay; scoring yourself must not. The board saturates at eight.
local first_step<const> = function(match,defender,against,scored)
	match.score.goals[0],match.score.goals[1]=against,scored
	defender.x,defender.y,defender.screen_x=0,0xe80,0
	match.ranks[1][1]=defender
	match.ball.x,match.ball.y,match.ball.flags=0x800<<16,0xe80<<16,0
	defender.distance,defender.bearing=0x800,0
	for tick=0,30 do
		match.tick=tick
		defender:update(match,match.field_clock+tick)
		if defender.x>0 then return tick end
	end
	error('no pursuit')
end

-- The defender starts between the eventual landing spot and his goal.
-- Early on he cuts the lane; in round six he contests the ball itself.
local receive_pass<const> = function(round,turnover)
	local match<const> = field(cup.new(19,0,0),6,round,3,0)
	match.flow:transition_to('/open_play')
	local player<const>,ball<const> = match.players[12],match.ball
	player.x,player.y,player.screen_x=-384,0xe80,0
	match.ranks[1][1]=player
	ball.x,ball.y,ball.flags=0x1000<<16,0xe80<<16,0x2000
	ball.land_x,ball.land_y,ball.land_ticks=0,0xe80,60
	for tick=0,turnover-1 do
		match.tick=tick
		player:update(match,match.field_clock+tick)
	end
	-- 2FF44 / 2FFBC: a teammate redirects the ball. Even when this
	-- defender is first to the loose ball he must finish recovering.
	local x<const> = player.x
	ball.flags,ball.land_ticks,ball.speed=1,0,26
	player.bearing,player.distance=0,0x1000-x
	for tick=turnover,turnover+12 do
		match.tick=tick
		player:update(match,match.field_clock+tick)
		if tick<turnover+12 then
			assert(player.x==x,'broke forward too soon after the pass changed sides')
		else
			assert(player.x>x,'did not pursue the loose ball after recovery')
		end
	end
	match.scene:dispose()
	return x
end

local opening_run<const> = function()
	local match<const> = field(cup.new(19,0,0),6,1,3,0)
	match.flow:transition_to('/open_play')
	local defender<const>,carrier<const> = match.players[12],match.players[1]
	defender.x,defender.y,defender.screen_x=0,0xe80,0
	carrier.x,carrier.y=0x900,0xe80
	local ball<const> = match.ball
	ball.x,ball.y,ball.speed=carrier.x<<16,carrier.y<<16,0
	possession.take_contact(carrier,match)
	match.ranks[1][1]=defender
	local speed
	for tick=0,45 do
		match.tick=tick
		defender.bearing,defender.distance=polar(carrier.x-defender.x,0)
		local x<const> = defender.x
		defender:update(match,match.field_clock+tick)
		speed=defender.x-x
	end
	return match,defender,carrier,speed
end

-- At the end of the opening run the carrier cuts behind the defender.
-- A nearby runner brakes before turning; a distant runner turns at once.
local cut_back<const> = function(distance)
	local match<const>,defender<const>,carrier<const>,speed<const> = opening_run()
	carrier.x=defender.x-distance
	match.ball.x=carrier.x<<16
	for tick=46,52 do
		match.tick=tick
		defender.bearing,defender.distance=polar(carrier.x-defender.x,0)
		local x<const> = defender.x
		defender:update(match,match.field_clock+tick)
		if distance>1024 or tick==52 then
			assert(defender.x<x,'defender must chase in the new direction')
			match.scene:dispose()
			return
		end
		local step<const> = tick==51 and 0 or speed-2*(tick-45)
		assert(defender.x-x==step,'braking at turn '..tick..' step '..(defender.x-x)..' expected '..step)
	end
end

-- 2FD46: at the end of his first run the defender is still closest,
-- but the dribble can draw him too far from his formation mark.
local pursuit_limit<const> = function(from_mark,gap)
	local match<const>,defender<const>,carrier<const> = opening_run()
	local ball<const> = match.ball
	local x<const>,y<const> = defender.x,defender.y
	carrier.x=x+gap
	ball.x,ball.speed=carrier.x<<16,26
	defender.aim_x,defender.aim_y=carrier.x-from_mark,carrier.y
	defender.bearing,defender.distance=0,gap
	for tick=46,58 do
		match.tick=tick
		defender:update(match,match.field_clock+tick)
		if defender.x~=x or defender.y~=y then match.scene:dispose();return tick-46 end
	end
	error('defender never returned to formation')
end

-- World, France: the first dribble step crosses a steering threshold.
-- The next must run parallel to the line without a new passing decision.
local carry_to_line<const> = function(round,x,y,facing,rng,finish_x,finish_y)
	local match<const> = field(cup.new(19,0,0),6,round,3,0)
	match.flow:transition_to('/open_play')
	local carrier<const>,ball<const> = match.players[12],match.ball
	carrier.x,carrier.y,carrier.facing,carrier.target=x,y,facing,facing
	match.players[1].x,match.players[1].y=x+0x230,y
	-- A second marker in the same lane forces a retreat.
	if x<0 then match.players[2].x,match.players[2].y=x+0x240,y end
	ball.x,ball.y,ball.z=x<<16,y<<16,0
	possession.claim(match,carrier)
	rank(match,match.ranks,x,y,true)
	match.rng=rng
	carrier:update(match,2701)
	carrier:update(match,2702)
	assert(carrier.x==finish_x and carrier.y==finish_y,'dribble from '..x..','..y..' ended at '..carrier.x..','..carrier.y)
	match.scene:dispose()
end

-- 2E56A: the recipient can have the ball before the stick changes hands.
-- At bearing 18, leading a moving carrier rounds the run to a diagonal.
local first_stride<const> = function(command)
	local match<const> = field(cup.new(19,0,0),6,1,3,0)
	match.flow:transition_to('/open_play')
	local defender<const>,carrier<const> = match.players[12],match.players[2]
	defender.x,defender.y,defender.screen_x=0,0xe80,0
	carrier.x,carrier.y,carrier.command=2048,0xe80+960,command
	match.ball.x,match.ball.y,match.ball.speed=carrier.x<<16,carrier.y<<16,0
	possession.take_contact(carrier,match)
	match.ranks[1][1]=defender
	defender.bearing,defender.distance=polar(carrier.x,carrier.y-defender.y)
	for tick=0,30 do
		match.tick=tick
		defender:update(match,match.field_clock+tick)
		if defender.x>0 then
			local dx<const>,dy<const> = defender.x,defender.y-0xe80
			match.scene:dispose()
			return dx,dy
		end
	end
	error('defender did not close on the receiver')
end

return { kind = 'unit', tests = {
	receiver_before_switch = function()
		local x<const>,y<const> = first_stride(63)
		assert(x>y and y>0,'close directly on the stationary receiver')
		local dx<const>,dy<const> = first_stride(59)
		assert(dx==dy,'lead the moving receiver diagonally')
	end,
	pursuit_radius = function()
		assert(pursuit_limit(2560,513)==0,'on the formation radius the chase continues')
		assert(pursuit_limit(2561,512)==0,'a close defender keeps pressing')
		assert(pursuit_limit(2561,513)==12,'outside both ranges the defender must pause before regrouping')
	end,
	carry_touchlines = function()
		carry_to_line(1,0x63,0x1750,24,0x100,0x7c,0x1769)
		carry_to_line(1,0x63,0x2b0,216,0,0x7c,0x296)
		carry_to_line(2,0x63,0x1750,24,0x100,0x7e,0x176b)
	end,
	carry_own_goal_line = function()
		carry_to_line(2,-0x1850,0xe00,144,0,-0x186c,0xde4)
	end,
	near_cut_back = function() cut_back(768) end,
	distant_cut_back = function() cut_back(1152) end,
	score_pressure = function()
		local match<const> = field(cup.new(19,0,0),6,1,3,0)
		match.flow:transition_to('/open_play')
		local team<const> = match.players
		local start<const> = first_step(match,team[12],0,0)
		assert(first_step(match,team[13],0,3)==start and first_step(match,team[14],3,3)==start-3)
		assert(first_step(match,team[15],8,3)==start-8 and first_step(match,team[16],9,3)==start-8)
	end,
	-- Leave one runner closer but on the wrong side of the passing lane.
	-- The next defender is goal-side and must join the chase, even at rank 3.
	backup_defender = function()
		local match<const> = field(cup.new(19,0,0),6,2,3,0)
		match.flow:transition_to('/open_play')
		-- World 2.2O with round=2, level=3 and 9-3: both defenders
		-- wait at A40 and start running together at A4B.
		match.score.goals[0],match.score.goals[1]=9,3
		local first<const>,cover<const> = match.players[12],match.players[14]
		for i=12,21 do
			local player<const> = match.players[i]
			player.x,player.y,player.screen_x=-0x1500,0xe80,0
		end
		first.x,match.players[13].x,cover.x=400,500,-600
		match.ball.x,match.ball.y,match.ball.flags=0,0xe80<<16,0
		rank(match,match.ranks,0,0xe80,true)
		for tick=0,11 do
			match.tick=tick
			first:update(match,match.field_clock+tick)
			cover:update(match,match.field_clock+tick)
			if tick<11 then assert(first.x==400 and cover.x== -600) end
		end
		assert(first.x<400 and cover.x> -600,'two defenders close from opposite sides')
	end,
	cut_passing_lane = function() assert(receive_pass(3,19)< -384 and receive_pass(3,23)< -384) end,
	contest_pass = function() assert(receive_pass(6,19)> -384 and receive_pass(6,23)> -384) end,
	close_challenge = function() close_down(31) end,
	close_grapple = function() close_down(0) end,
	wait_turnover = function() track(3, false, false, 35, 35) end,
	press_turnover = function() track(28, false, false, 23, 40) end,
	support_turnover = function() track(3, true, false, 0, 15) end,
	cover_wait_turnover = function() track(3, true, true, 28, 28) end,
	cover_turnover = function() track(21, true, true, 16, 33) end,
} }
