local motion<const> = require('game/celebration_motion')
local geo<const> = require('game/geometry')
local rng<const> = require('game/random').advance
local project<const> = require('video/camera').project
local clips<const> = require('content/ending_cast')
local rows<const>: *i16 = clips.rows

local stand<const> = function(player)
	player.film_model = 1
	if player.is_goalkeeper then player:stand(true) else player:stand(((player.facing + 16) & 255) >> 5) end
end

local advance_pose<const> = function(player)
	player.timelines:advance('celebration')
end

local pose<const> = function(def, finished, enter)
	return {
		entering_state = enter,
		timelines = { celebration = { def = def, on_finished = finished } },
		update = advance_pose,
	}
end

local hide<const> = function(player)
	player.film_model = 0
	return '/idle'
end

-- 2680a/26954: submit the standing composite before turning, including
-- the last partial step. Both ceremonies wait for eleven arrivals.
local face_crowd<const> = function(player)
	stand(player)
	motion.turn(player, 192)
	if player.facing ~= 192 then return end
	local match<const> = player.scene.members.match
	local film<const> = match.result
	film.waiting = film.waiting - 1
	if film.ending == 2 and film.waiting == 0 then match.state_machines:dispatch('present_medals') end
	return film.ending == 1 and '/finale/assembled' or '/finale/await_medal'
end

-- 2674e: choose the jitter on reaching each mark, in field slot order.
local lap_leg<const> = function(player)
	local match<const> = player.scene.members.match
	local route<const> = player.route
	local mark<const> = route.mark
	if mark < 5 then
		local rand<const> = rng(match)
		local x<const> = rows[88 + mark * 2] + 2 * (((rand >> 8) ~ 128) - 128)
		local y<const> = rows[89 + mark * 2] + 2 * (((rand & 255) ~ 128) - 128)
		motion.travel(player, x, y, 20, mark ~= 0 and 0x304)
	else
		motion.travel(player, 0x500 - 256 * player.slot, 0x1900, 20, route.heading)
	end
	route.mark = mark + 1
	motion.advance(player, match)
end

local victory_lap<const> = {
	entering_state = function(player)
		player.film_model, player.route.mark = 2, 0
		lap_leg(player)
	end,
	update = function(player)
		if motion.advance(player, player.scene.members.match) then return end
		if player.route.mark == 6 then return '/finale/turn' end
		lap_leg(player)
	end,
}

-- 26d92: invisible partners move after yielding. No facing, gait or
-- offscreen acceleration is applied to their positions.
local partner_leg<const> = function(player)
	local route<const> = player.route
	local mark<const> = route.mark
	if mark < 2 then
		local rand<const> = rng(player.scene.members.match)
		local x<const> = rows[98 + mark * 2] + (((rand & 255) ~ 128) - 128)
		local y<const> = rows[99 + mark * 2] + (((rand >> 8) ~ 128) - 128)
		motion.travel(player, player.side == 0 and x or -x, y, 27)
	else
		motion.travel(player, 0x500 - 256 * player.slot, 0x1900, 24)
	end
	route.mark = mark + 1
end

local partner<const> = {
	entering_state = function(player)
		player.route.mark = 0
		partner_leg(player)
	end,
	update = function(player)
		local route<const> = player.route
		route.fx, route.fy = route.fx + route.vx, route.fy + route.vy
		player.x, player.y = route.fx // 65536, route.fy // 65536
		route.remaining = route.remaining - 1
		if route.remaining > 0 then return end
		if route.mark == 3 then
			player.film_ready = true
			return '/idle'
		end
		partner_leg(player)
	end,
}

local pursue<const> = function(player)
	local match<const> = player.scene.members.match
	local other<const> = match.players[(1 - player.side) * 11 + player.slot + 1]
	motion.chase(player, geo.polar(other.x - player.x, other.y - player.y), 0x308, 22, false)
	motion.advance(player, match)
end

local chase<const> = {
	entering_state = function(player)
		player.film_model = 2
		pursue(player)
	end,
	update = function(player)
		local match<const> = player.scene.members.match
		if motion.advance(player, match) then return end
		local other<const> = match.players[(1 - player.side) * 11 + player.slot + 1]
		if not other.film_ready then return pursue(player) end
		motion.travel(player, other.x, other.y, 24, 0x308)
		return '/finale/lineup'
	end,
}

-- 26b42 / 26dd2: both players use the same meeting point but have
-- individual call times and different roles after the handover.
local exchange<const> = {
	entering_state = function(player)
		local side<const> = player.scene.members.match.cup.side
		local mark<const> = player.slot * 8
		local winner<const> = player.side == side
		local sign<const> = side == 0 and 1 or -1
		player.x, player.y = (rows[mark] + (winner and 8192 or -8192)) * sign, 0xe80
		player.facing, player.film_model = player.side == 0 and 128 or 0, 2
		motion.travel(player, (rows[mark] + (winner and 160 or -160)) * sign, rows[mark + 1], rows[mark + 2])
		motion.advance(player, player.scene.members.match)
	end,
	update = function(player)
		local match<const> = player.scene.members.match
		if motion.advance(player, match) then return end
		stand(player)
		local winner<const> = player.side == match.cup.side
		player.shirt_base = 0x16e9 + (player.side == 0 and 14 or 0) + (player.is_goalkeeper and 28 or 0)
		player.cue = match.result.cast_turn + rows[player.slot * 8 + (winner and 4 or 5)]
		return '/finale/meeting'
	end,
}

local handover<const> = function(player)
	local match<const> = player.scene.members.match
	local winner<const> = player.side == match.cup.side
	if winner then match.result.traded[player.slot] = true end
	player.cue = match.result.age + rows[player.slot * 8 + (winner and 6 or 7)] - 1
	return '/finale/trading'
end

local places<const> = function(player)
	local match<const> = player.scene.members.match
	local sign<const> = player.side == 0 and 1 or -1
	if match.result.ending == 1 then
		player.x, player.y, player.facing = (256 + 192 * player.slot) * sign, 0xe80, 64
		stand(player)
	elseif match.result.ending == 2 and player.side == match.cup.side then
		local rand<const> = rng(match)
		player.x = sign * (0x2000 + (((rand & 255) ~ 128) - 128))
		player.y = 0x1380 + (((rand >> 8) ~ 128) - 128)
		player.facing = player.side == 0 and 128 or 0
	end
end

local start<const> = function(player)
	local match<const> = player.scene.members.match
	local film<const> = match.result
	if film.ending == 1 then
		if player.side ~= match.cup.side then return '/finale/spectator' end
		player.cue = film.age + 8 * player.slot + 2
	elseif film.ending == 2 then
		if player.side == match.cup.side then
			player.cue = film.age + 40 + 16 * player.slot + (rng(match) & 31)
		else
			player.x, player.y = player.side == 0 and 0x2000 or -0x2000, 0x1380
			player.cue = film.age + 16 * player.slot + 1
		end
	else
		player.cue = film.age + rows[player.slot * 8 + 3]
		if player.cue == film.age then return '/finale/exchange' end
	end
	return '/finale/stagger'
end

return {
	initial = 'places',
	on = { end_film = '/idle' },
	states = {
		places = { entering_state = places, on = { begin_ceremony = start } },
		stagger = { update = function(player)
			local match<const> = player.scene.members.match
			if match.result.age < player.cue then return end
			if match.result.ending == 1 then return '/finale/lap' end
			if match.result.ending == 3 then return '/finale/exchange' end
			return player.side == match.cup.side and '/finale/chase' or '/finale/partner'
		end },
		spectator = { update = function(player)
			local _<const>, x<const>, y<const> = project(player.scene.members.match, player.x, player.y, 0)
			if ((x + 208) & 65535) >= 416 or ((y + 80) & 65535) >= 336 then return hide(player) end
		end },
		lap = victory_lap,
		turn = { entering_state = stand, update = face_crowd },
		assembled = { update = function(player)
			local film<const> = player.scene.members.match.result
			if film.waiting == 0 then
				player.cue = film.age + 112 + 6 * player.slot
				return '/finale/salute_cue'
			end
		end },
		salute_cue = { update = function(player)
			if player.scene.members.match.result.age == player.cue then return '/finale/salute' end
		end },
		salute = pose(clips.salute, function(player)
			local film<const> = player.scene.members.match.result
			film.posing = film.posing - 1
			return '/idle'
		end, function(player) player.film_model = 3 end),
		partner = partner,
		chase = chase,
		lineup = {
			entering_state = function(player) motion.advance(player, player.scene.members.match) end,
			update = function(player)
				if not motion.advance(player, player.scene.members.match) then return '/finale/turn' end
			end,
		},
		await_medal = { update = function(player) if player.film_ready then return '/finale/medal' end end },
		medal = pose(clips.medal, '/idle', function(player) player.film_model = 3 end),
		exchange = exchange,
		meeting = { update = function(player)
			local match<const> = player.scene.members.match
			if match.result.age < player.cue then return end
			player.film_model = 3
			return player.side == match.cup.side and '/finale/offer' or '/finale/receive'
		end },
		offer = pose(clips.offer, handover),
		receive = pose(clips.receive, handover),
		trading = { update = function(player)
			local match<const> = player.scene.members.match
			if match.result.age == player.cue then
				return player.side == match.cup.side and '/finale/accept' or '/finale/change'
			end
		end },
		accept = pose(clips.accept, hide),
		change = pose(clips.change, '/finale/display'),
		display = pose(clips.display, hide, function(player) player.film_shirt = player.shirt_base + 13 end),
	},
}
