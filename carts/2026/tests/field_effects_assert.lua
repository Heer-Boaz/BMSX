require('tests/football_world')
local field<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')
local flags<const> = require('rules/ball_flags')

-- Baseline: 1633ca57a. Replay real shake keys alongside ground contacts and a powered trail.
-- Compare published drawings in allocation order, including their last
-- visible turn after a later emission can already reuse the same slot.
local run<const> = function(side, expected)
	local match<const> = field(cup.new(0x13,0,0),6,1,3,0)
	local keeper<const> = match.teams[side].goalkeeper
	local ball<const> = match.ball
	match.rng = 0x4321
	keeper.x, keeper.y, keeper.z = side == 0 and 7200 or -7200, 3600, 96
	local pool<const> = match.field_effects
	pool:shake_net(keeper)
	local signature, peak = 0, 0
	for tick=1,240 do
		pool:advance()
		if pool.shake.playing then match.timelines:advance('net_shake') end
		if tick < 120 then
			ball.x, ball.y, ball.z = 0, tick << 16, 0
			ball.flags = tick % 5 == 0 and 0 or flags.powered
			ball.vz, ball.speed, ball.heading = -0x200000, 64, tick & 255
			ball:advance(tick)
			ball:animate(match,tick)
		end
		peak = math.max(peak, pool.used)
		signature = (signature * 31 + match.rng) * 31 + pool.visible
		for i=1,pool.visible do
			local p<const> = pool.draws[i]
			signature = (signature * 31 + p.graphic) * 31 + p.draw_x
			signature = (signature * 31 + p.draw_y) * 31 + p.draw_z
		end
	end
	assert(peak == 11 and pool.visible == 0)
	assert(signature == expected, 'effects '..signature)
end

return {kind='unit',tests={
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
	right = function() run(0,1000813535) end,
	left = function() run(1,-119703166) end,
}}
