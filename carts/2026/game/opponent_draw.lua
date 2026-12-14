local progression<const> = require('cartlib/progression')
local controls<const> = require('game/controls')
local cup<const> = require('game/cup')
local random<const> = require('game/random').advance
local clips<const> = require('content/opponent_draw')
local music<const> = require('game/music')
local sound<const> = require('game/sound')
local sample_sequence<const>: *word = require('cartlib/apu').sample_sequence

local advance_flag<const> = function(match)
	local draw<const> = match.result
	draw.cursor=(draw.cursor+1)&15
end

local chime<const> = function()
	sound.play(0x2a)
end

local choose<const> = function(match)
	local draw<const> = match.result
	draw.next_team=draw.deck[draw.cursor]
	music.band.fade(*sample_sequence)
end

local enter<const> = function(match)
	-- 20118..20132: the personal cards have consumed the eliminated
	-- players' statistics. Only the remaining seats can stop the wheel.
	local draw<const> = match.result
	local stop_buttons=0
	for port=0,1 do
		local pad<const> = match.cup.pads[port]
		if pad.side>=0 and not pad.actor then controls.leave(match,pad) end
		if pad.side>=0 then stop_buttons=stop_buttons|(0x30<<pad.shift) end
	end
	draw.stop_buttons=stop_buttons
	draw.next_round=progression.get(match,'round')
	draw.cursor,draw.marker=0,0
end

return {
	initial = 'entrance',
	entering_state = enter,
	states = {
		entrance = {
			listen = { draw_countries = cup.draw_countries },
			timelines = {
				draw_entrance = { def = clips.entrance, on_finished = '/opponent_select/spin' },
			},
			update = function(self)
				self.timelines:advance('draw_entrance')
			end,
		},
		spin = {
			entering_state = function(self)
				self.result.timer, self.result.dwell = 704, 2
			end,
			update = function(self)
				local draw<const> = self.result
				-- 20502: the marker follows the country name by one turn.
				draw.marker = draw.cursor
				draw.timer = draw.timer - 1
				if draw.timer == 0 or draw.pressed & draw.stop_buttons ~= 0 then
					return '/opponent_select/brake'
				end
				draw.dwell = draw.dwell - 1
				if draw.dwell == 0 then
					advance_flag(self)
					draw.dwell = 2
				end
			end,
		},
		brake = {
			listen = { advance_flag = advance_flag },
			timelines = {
				draw_brake = {
					def = clips.brake,
					play_options = function(self) return self.result.dwell == 2 and clips.full_step or nil end,
					on_finished = '/opponent_select/coast',
				},
			},
			entering_state = function(self)
				sound.play(0x5f)
			end,
			update = function(self)
				self.result.marker = self.result.cursor
				self.timelines:advance('draw_brake')
			end,
		},
		coast = {
			entering_state = function(self)
				-- Draw the final distance only after braking, not on button-down.
				self.result.remaining_flags = 1 + (random(self) & 3)
				self.result.dwell = 8
			end,
			update = function(self)
				local draw<const> = self.result
				draw.marker = draw.cursor
				draw.dwell = draw.dwell - 1
				if draw.dwell ~= 0 then return end
				advance_flag(self)
				draw.remaining_flags = draw.remaining_flags - 1
				if draw.remaining_flags == 0 then return '/opponent_select/reveal' end
				draw.dwell = 16
			end,
		},
		reveal = {
			listen = {
				opponent_chime = chime,
				opponent_chosen = choose,
				end_draw_music = music.band.stop,
			},
			timelines = {
				draw_reveal = { def = clips.reveal, on_finished = '/next_game' },
			},
			update = function(self)
				self.result.marker = self.result.cursor
				self.timelines:advance('draw_reveal')
			end,
		},
	},
}
