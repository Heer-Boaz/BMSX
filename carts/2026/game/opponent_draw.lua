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
	match:on({event='draw_countries',handler=cup.draw_countries})
	match:on({event='advance_flag',handler=advance_flag})
	match:on({event='opponent_chime',handler=chime})
	match:on({event='opponent_chosen',handler=choose})
	match:on({event='end_draw_music',handler=music.band.stop})
	local timelines<const> = match.timelines
	timelines:register('draw_entrance',clips.entrance)
	timelines:register('draw_brake',clips.brake)
	timelines:register('draw_reveal',clips.reveal)
	timelines:play('draw_entrance')
end

local entrance<const> = function(match)
	if match.timelines:advance('draw_entrance').ended then
		local draw<const> = match.result
		draw.timer,draw.dwell=704,2
		return '/opponent_select/spin'
	end
end

-- 20502: the marker is published one turn after the country name.
local spin<const> = function(match)
	local draw<const> = match.result
	draw.marker=draw.cursor
	draw.timer=draw.timer-1
	if draw.timer==0 or draw.pressed&draw.stop_buttons~=0 then
		sound.play(0x5f)
		match.timelines:play('draw_brake',draw.dwell==2 and clips.full_step or nil)
		return '/opponent_select/brake'
	end
	draw.dwell=draw.dwell-1
	if draw.dwell==0 then
		advance_flag(match)
		draw.dwell=2
	end
end

local brake<const> = function(match)
	local draw<const> = match.result
	draw.marker=draw.cursor
	if match.timelines:advance('draw_brake').ended then
		-- Draw the final distance only after braking, not on button-down.
		draw.remaining_flags=1+(random(match)&3)
		draw.dwell=8
		return '/opponent_select/coast'
	end
end

local coast<const> = function(match)
	local draw<const> = match.result
	draw.marker=draw.cursor
	draw.dwell=draw.dwell-1
	if draw.dwell~=0 then return end
	advance_flag(match)
	draw.remaining_flags=draw.remaining_flags-1
	if draw.remaining_flags==0 then
		match.timelines:play('draw_reveal')
		return '/opponent_select/reveal'
	end
	draw.dwell=16
end

local reveal<const> = function(match)
	local draw<const> = match.result
	draw.marker=draw.cursor
	if match.timelines:advance('draw_reveal').ended then return '/next_game' end
end

return {
	initial='entrance',entering_state=enter,
	states={
		entrance={update=entrance},
		spin={update=spin},
		brake={update=brake},
		coast={update=coast},
		reveal={update=reveal},
	},
}
