local library<const> = require('cartlib/fsm/library')
local lens<const> = require('content/ending_lens')
local cast<const>: *i16 = require('content/ending_cast').rows

-- 261c0: visit each runner for 120 turns, then wait for the full team
-- before framing their salute. The lens holds while the players catch up.
local lap<const> = {
	initial = 'opening',
	states = {
		opening = lens.travel(0, '/lap/lineup'),
		lineup = {
			entering_state = function(match)
				local camera<const> = match.tracking
				camera.angle, camera.height, camera.focal = 128, 120, 344
			end,
			update = function(match) if match.result.age >= match.result.cast_turn then return '/lap/leader' end end,
		},
		leader = lens.travel(1, '/lap/runners', function(match)
			local camera<const> = match.tracking
			camera.lock, camera.locked, camera.pan_limit = match.players[1 + 11 * match.cup.side], true, 32
		end),
		runners = lens.shot(1200, '/lap/wide', nil, function(match, tick)
			if tick % 120 == 0 then match.tracking.lock = match.players[2 + 11 * match.cup.side + tick // 120] end
		end),
		wide = lens.travel(2, '/lap/assemble'),
		assemble = {
			entering_state = function(match) match.tracking.lock = match.players[6 + 11 * match.cup.side] end,
			update = function(match) if match.result.waiting == 0 then return '/lap/team' end end,
		},
		team = lens.travel(3, '/lap/salute', function(match) match.tracking.locked = true end),
		salute = { update = function(match) if match.result.posing == 0 then return '/lap/hold' end end },
		hold = lens.shot(65, '/lap/exit'),
		exit = lens.travel(4, '/idle', nil, function(match)
			match.state_machines:dispatch('leave_field')
			local player<const> = match.tracking.lock
			match.ball.x, match.ball.y = player.x << 16, player.y << 16
			return player.x, -256
		end),
	},
}

-- 262d0: track player six, then player three. Sample entry every four
-- turns, beginning three turns after the opening key.
local check_entry<const> = function(match)
	if match.result.age ~= match.tracking.entry_check then return end
	local sixth<const> = match.players[6 + 11 * match.cup.side]
	if match.result.age >= match.result.cast_turn and ((sixth.x + 0x1800) & 65535) < 0x3000 then return '/medals/approach' end
	match.tracking.entry_check = match.result.age + 4
end
local medals<const> = {
	initial = 'opening',
	states = {
		opening = lens.travel(5, '/medals/settle', function(match)
			match.tracking.lock, match.tracking.locked = match.players[6 + 11 * match.cup.side], true
		end),
		settle = {
			entering_state = function(match) match.tracking.entry_check = match.result.age + 3 end,
			update = check_entry,
		},
		approach = lens.travel(6, '/medals/hold'),
		hold = lens.shot(60, '/medals/lineup'),
		lineup = lens.travel(7, '/medals/third'),
		third = { update = function(match)
			if match.players[3 + 11 * match.cup.side].film_ready then return '/medals/pan' end
		end },
		pan = lens.travel(8, '/medals/presentation', nil, function(match)
			local base<const> = 11 * match.cup.side
			local sixth<const>, third<const> = match.players[base + 6], match.players[base + 3]
			match.ball.x, match.ball.y = sixth.x << 16, sixth.y << 16
			return third.x, third.y
		end),
		presentation = {
			entering_state = function(match) match.tracking.pan_limit, match.result.follow_medals = 16, true end,
			update = function(match)
				if match.players[6 + 11 * match.cup.side].film_ready then return '/medals/portrait' end
			end,
			exiting_state = function(match) match.result.follow_medals = false end,
		},
		portrait = lens.shot(180, '/medals/rise'),
		rise = lens.travel(9, '/medals/pause', nil, function(match)
			local sixth<const> = match.players[6 + 11 * match.cup.side]
			match.tracking.mark_x, match.tracking.mark_y = sixth.x, sixth.y
			match.ball.x, match.ball.y = sixth.x << 16, sixth.y << 16
			return sixth.x, 0
		end),
		pause = lens.shot(200, '/medals/return_pan'),
		return_pan = lens.travel(10, '/idle', nil, function(match)
			match.state_machines:dispatch('medals_presented')
			match.ball.x, match.ball.y = match.tracking.mark_x << 16, -2048 << 16
			return match.tracking.mark_x, match.tracking.mark_y
		end),
	},
}

-- 26446: paired shirt exchange with a moving camera target.
local exchange<const> = {
	initial = 'opening',
	states = {
		opening = lens.travel(11, '/exchange/lineup', function(match)
			match.tracking.lock, match.tracking.locked = match.ball, true
			match.tracking.direction = match.cup.side == 0 and 1 or -1
		end),
		lineup = { update = function(match) if match.result.age >= match.result.cast_turn then return '/exchange/hold' end end },
		hold = lens.shot(180, '/exchange/first'),
		first = lens.travel(12, '/exchange/pair', function(match)
			match.ball.x, match.ball.y = (cast[0] * match.tracking.direction) << 16, cast[1] << 16
			match.tracking.pan_limit = 8
		end),
		pair = lens.shot(600, '/exchange/cross'),
		cross = lens.travel(13, '/exchange/wide', nil, function(match)
			match.tracking.pan_limit = 32
			return cast[8] * match.tracking.direction, cast[9]
		end),
		wide = lens.travel(14, '/exchange/group'),
		group = lens.shot(403, '/exchange/cut'),
		cut = lens.travel(15, '/exchange/trade', function(match)
			match.tracking.locked = false
			match.ball.x, match.ball.y = (cast[24] * match.tracking.direction) << 16, cast[25] << 16
		end),
		trade = lens.shot(300, '/exchange/down'),
		down = lens.travel(16, '/exchange/last', nil, function(match) return match.ball.x // 65536, cast[81] end),
		last = lens.shot(500, '/exchange/pullback', function(match)
			match.ball.x = (cast[80] * match.tracking.direction) << 16
		end),
		pullback = lens.travel(17, '/exchange/exit'),
		exit = lens.travel(18, '/idle', nil, function(match)
			match.state_machines:dispatch('leave_field')
			return match.ball.x // 65536, 8192
		end),
	},
}

local register<const> = function()
	library.register('ending_camera', {
		initial = 'idle',
		on = { end_film = '/idle' },
		states = {
			idle = { on = { film_lap = '/lap', film_medals = '/medals', film_exchange = '/exchange' } },
			lap = lap, medals = medals, exchange = exchange,
		},
	})
end
return { register = register }
