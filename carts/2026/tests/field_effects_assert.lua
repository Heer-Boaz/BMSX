require('tests/football_world')
local field<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')
local flags<const> = require('rules/ball_flags')

-- Isolate the first burst. Seed 3 launches floating gear at speed 37.
local run<const> = function(side)
	local match<const> = field(cup.new(0x13,0,0),6,1,3,0)
	local keeper<const> = match.teams[side].goalkeeper
	local pool<const> = match.field_effects
	match.rng = 3
	keeper.x = side == 0 and 7200 or -7200
	pool:shake_net(keeper)
	match.timelines:advance('net_shake')
	local drift<const> = side == 0 and 36 or 37
	for tick=1,drift do
		pool:advance()
		assert(pool.visible==1 and pool.draws[1].draw_z==380+4*tick)
	end
	local x<const> = pool.draws[1].draw_x
	assert(math.abs(x)==0x1f00-666 and (x<0)==(side==1))
	for blink=1,30 do
		pool:advance()
		if blink%2==1 or blink==30 then assert(pool.visible==0)
		else
			assert(pool.visible==1 and pool.draws[1].draw_x==x)
			assert(pool.draws[1].draw_z==380+4*(drift+1+blink))
		end
	end
	match.scene:dispose()
end

return {kind='unit',tests={
	gear_after_net = function()
		local match<const> = field(cup.new(0x13,0,0),6,1,3,0)
		local ball<const>, pool<const> = match.ball, match.field_effects
		ball.x, ball.y, ball.flags, ball.speed = -0x1b00<<16, 0xe00<<16, flags.powered, 64
		match.net:enter_goal()
		match.net:advance(ball)
		for turn=1,36 do pool:advance() end
		-- The powered strip leaves the next floating piece one pose
		-- ahead of a fresh one, even when both use the same launch seed.
		match.rng = 3
		pool:shake_net(match.teams[1].goalkeeper)
		match.timelines:advance('net_shake')
		pool:advance()
		assert(pool.visible==1 and pool.draws[1].graphic==0x16bc)
		match.scene:dispose()
	end,
	vertical_bounce = function()
		local match<const> = field(cup.new(0x13,0,0),6,1,3,0)
		local ball<const> = match.ball
		ball.flags,ball.speed=0,0
		for y=-1,0 do
			ball.y,ball.z,ball.vz=y<<16,0,-0x400000
			ball:advance(1)
			match.field_effects:advance()
			assert(match.field_effects.visible==y+1)
		end
		match.scene:dispose()
	end,
	reuse = function()
		local match<const> = field(cup.new(0x13,0,0),6,1,3,0)
		local pool<const> = match.field_effects
		pool:spray(31,40,32)
		pool:advance()
		for i=2,12 do
			pool:spray(i,40,0)
		end
		-- The twelfth request must not replace any of the eleven.
		for tick=2,16 do pool:advance() end
		assert(pool.visible == 11)
		for i=2,11 do assert(pool.draws[i].draw_x == i) end
		local first<const> = pool.draws[1]
		pool:spray(100,500)
		assert(first.draw_x == 31 and first.draw_y == 41 and first.draw_z == 0)
		assert(first.graphic == 0x1376, 'last ground spray pose')
		pool:advance()
		assert(pool.draws[1] == first and first.draw_x == 100 and first.draw_y == 501)
		assert(first.graphic == 0x137f, 'power trail uses the retained base word')
		pool:advance()
		assert(pool.visible == 1 and pool.draws[1] == first)
	end,
	right = function() run(0) end,
	left = function() run(1) end,
}}
