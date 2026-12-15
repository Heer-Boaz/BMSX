require('tests/football_world')
local field<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')
local possession<const> = require('services/possession')
local rank<const> = require('game/relations').rank
local controls<const> = require('game/controls')

-- A deflection runs east after the programmed flight ends. The closest
-- teammate is behind it. The next is also behind, the third ahead of it.
local loose<const> = function()
	local m<const> = field(cup.new(19,0,0),6,1,3,0)
	m.flow:transition_to('/open_play')
	for i=12,21 do
		local player<const> = m.players[i]
		player.x,player.y,player.screen_x=-0x1600,0xe80,0
		player.target,player.facing=0,0
	end
	m.players[12].x,m.players[13].x,m.players[14].x=-400,-600,800
	local ball<const> = m.ball
	ball.x,ball.y,ball.heading,ball.speed=0,0xe80<<16,0,12
	ball.flags,ball.land_ticks=0x2001,0
	rank(m,m.ranks,0,0xe80,true)
	return m
end

return {kind='unit',tests={
	run_on = function()
		local m<const> = loose()
		local first<const>,cover<const> = m.players[12],m.players[14]
		first:update(m,0)
		cover:update(m,0)
		assert(first.x> -400 and cover.x<800,'both teammates must close on the loose ball')
		local x<const> = first.x
		m.ball.x= -1000<<16
		rank(m,m.ranks,-1000,0xe80,true)
		first:update(m,1)
		assert(first.x<x,'the run must follow a reversal')
	end,
	finish_run_before_switch = function()
		local m<const> = loose()
		local pad<const>,runner<const>,current<const> = m.cup.pads[1],m.players[12],m.players[16]
		controls.attach(m,pad,1)
		controls.assign(pad,current)
		runner:update(m,0)
		controls.steer(m,0,true)
		assert(pad.actor==current,'do not take over a teammate during his receiving run')
		m.ball.x=runner.x<<16
		possession.resolve_contacts(m)
		controls.steer(m,0,true)
		assert(pad.actor==runner and runner.has_ball,'control passes to the receiver on contact')
	end,
	leave_to_human = function()
		local m<const> = loose()
		controls.attach(m,m.cup.pads[1],1)
		m.ball.speed=0
		local cover<const> = m.players[14]
		cover:update(m,0)
		assert(cover.x>=800,'do not contest a stationary ball within reach of the human player')
	end,
}}
