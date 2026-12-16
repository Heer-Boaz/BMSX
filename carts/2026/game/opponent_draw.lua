local progression<const> = require('cartlib/progression')
local controls<const> = require('game/controls')
local cup<const> = require('game/cup')
local random<const> = require('game/random').advance
local switches<const> = require('game/switches')
local clips<const> = require('content/opponent_draw')

local advance_flag<const> = function(match)
	local draw<const> = match.result
	draw.cursor=(draw.cursor+1)&15
end

-- 20502: the marker follows the country name by one turn.
local animate_draw<const> = function(match)
	match.result.marker = match.result.cursor
	match.timelines:advance('post_match')
end

local enter<const> = function(match)
	-- 20118..20132: the personal cards have consumed the eliminated
	-- players' statistics. Only the remaining seats can stop the wheel.
	local draw<const> = match.result
	local stop_buttons=0
	for port=0,1 do
		local pad<const> = match.cup.pads[port]
		if pad.side>=0 and not pad.actor then controls.leave(match,pad) end
		if pad.side>=0 then
			stop_buttons=stop_buttons|switches.actions[port]
			-- 204CA: P1 alone uses border 6, P2 and co-op use 9.
			draw.marker_port=port
		end
	end
	draw.stop_buttons=stop_buttons
	draw.next_round=progression.get(match,'round')
	draw.cursor,draw.marker=0,0
end

return {
	initial = 'entrance',
	entering_state = enter,
	listen = { advance_flag = advance_flag },
	states = {
		entrance = {
			listen = { draw_countries = cup.draw_countries },
			timelines = {
				post_match = { def = clips.entrance, on_finished = '/opponent_select/spin' },
			},
			update = animate_draw,
		},
		spin = {
			entering_state = function(self)
				local draw<const> = self.result
				draw.timer = 704
				draw.held = switches.shared_actions(self.keys & draw.stop_buttons)
			end,
			update = function(self)
				local draw<const> = self.result
				draw.marker = draw.cursor
				draw.timer = draw.timer - 1
				-- 20236: combine participating seats before detecting edges.
				local held<const> = switches.shared_actions(self.keys & draw.stop_buttons)
				if draw.timer == 0 or held & ~draw.held ~= 0 then
					return '/opponent_select/brake'
				end
				draw.held = held
				if draw.timer & 1 == 0 then advance_flag(self) end
			end,
		},
		brake = {
			entering_state = function(self) self:emit('draw_stopped') end,
			timelines = {
				post_match = {
					def = clips.brake,
					-- The stop tick already consumed one count but did not move the flag.
					play_options = function(self) return self.result.timer & 1 ~= 0 and clips.full_step or nil end,
					on_finished = '/opponent_select/coast',
				},
			},
			update = animate_draw,
		},
		coast = {
			timelines = {
				post_match = {
					def = clips.coast,
					-- Draw the final distance only after braking, not on button-down.
					play_options = function(self) return clips.landings[random(self) & 3] end,
					on_finished = '/opponent_select/reveal',
				},
			},
			update = animate_draw,
		},
		reveal = {
			listen = {
				opponent_chosen = function(self)
					local draw<const> = self.result
					draw.next_team = draw.deck[draw.cursor]
				end,
			},
			timelines = {
				post_match = { def = clips.reveal, on_finished = '/next_game' },
			},
			update = animate_draw,
		},
	},
}
