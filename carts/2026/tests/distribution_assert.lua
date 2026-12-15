local start<const> = require('tests/cabinet_start').start
local world<const> = require('cartlib/world/world')
local play<const> = require('tests/field_driver').play
local controls<const> = {'ArrowUp','ArrowDown','ArrowLeft','ArrowRight','KeyX','KeyC'}

-- A keeper can parry a shot. Exercise the field until an actual catch,
-- rather than assuming a host input on a particular vblank must be caught.
-- Only change physical key levels; never seed the ball, clock or keeper.
local attack<const> = function(t,m)
	-- Run straight at the keeper from kickoff. Read the next input only
	-- after the whole field has had its turn, not halfway through a draw.
	t:down('ArrowRight')
	t:wait_until('live kickoff',function() return m:has_tag('live_play') end,600)
	local prior=8
	while not m.result do
		if m.players[22].has_ball then
			for k=1,6 do if prior&(1<<(k-1))~=0 then t:up(controls[k]) end end
			return
		end
		local keys<const> = play(m)
		for k=1,6 do
			local bit<const> = 1<<(k-1)
			if (keys~prior)&bit~=0 then
				if keys&bit~=0 then t:down(controls[k]) else t:up(controls[k]) end
			end
		end
		prior=keys
		t:at_boundary(world.request_mutation_boundary(),30)
	end
	error('no French catch')
end

return {kind='integration',tests={
	us_keeper_returns_a_french_shot=function(t)
		start(t,true)
		local m<const> = tournament.current
		-- Run right from kickoff, play the free kick to the wing,
		-- then leave the French counter unassisted.
		t:wait_until('kickoff',function() return m:has_tag('live_play') end,600)
		t:wait_until('right run',function() return m.tick>=0xa65-0x94e end,100)
		t:press('ArrowRight',60)
		t:wait_until('free kick',function() return m.set_piece and m.set_piece.offender end,150)
		t:down('ArrowUp');t:down('KeyC')
		t:wait_until('restart',function() return m:has_tag('live_play') and not m.set_piece end,950)
		t:up('KeyC');t:up('ArrowUp')
		local from_france=false
		t:wait_until('US catch',function()
			if m.players[11].has_ball then return true end
			from_france=m.ball.flags&0x8001==1
			return false
		end,2000)
		assert(from_france,'keeper did not receive a French delivery')
		t:wait_until('keeper receives 1P',function() return m.cup.pads[0].actor==m.players[11] end,8)
		t:down('ArrowUp');t:down('KeyC')
		t:wait_until('directional throw',function()
			local b<const> = m.ball
			return b.flags&0x8000==0 and b.speed==36 and b.z>0
		end,450)
		local x<const> = m.ball.x
		assert(m.ball.heading>64 and m.ball.heading<128,'not upfield towards P1’s chosen side')
		t:up('KeyC');t:up('ArrowUp')
		t:wait_until('field receives control',function() return m.cup.pads[0].actor.slot~=10 end,250)
		assert(m.ball.x<x,'the throw did not travel')
	end,
	french_keeper_distributes_unassisted=function(t)
		start(t,true)
		local m<const> = tournament.current
		attack(t,m)
		assert(m.cup.pads[0].actor.side==0,'CPU keeper took the human pad')
		t:wait_until('French distribution',function()
			local b<const> = m.ball
			return b.flags&0x8001==1 and (b.speed==36 or b.speed==40) and b.z>0
		end,750)
		t:wait_until('next open play',function() return m:has_tag('live_play') end,300)
		assert(not m.players[22].has_ball,'keeper still owns the delivery')
	end,
}}
