local start<const> = require('tests/cabinet_start').start
local play<const> = require('tests/field_driver').play
local controls<const> = {'ArrowUp','ArrowDown','ArrowLeft','ArrowRight','KeyX','KeyC'}

-- A keeper can parry a shot. Exercise the field until an actual catch,
-- rather than assuming a host input on a particular vblank must be caught.
-- Only change physical key levels; never seed the ball, clock or keeper.
local attack<const> = function(t,m)
	local prior=0
	while m.phase~=5 do
		if m.phase==4 and m.players[22].has_ball then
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
		prior=keys;t:wait_ticks(1)
	end
	error('no French catch')
end

return {kind='integration',tests={
	us_keeper_returns_a_french_shot=function(t)
		start(t,true)
		local m<const> = tournament.current
		-- The high catch route from capture_match: one second of right
		-- after the kickoff run. The French counter is unassisted.
		t:wait_until('kickoff',function() return m.phase==1 end,600)
		t:wait_until('right run',function() return m.tick>=0xa65-0x94e end,100)
		t:press('ArrowRight',60)
		t:wait_until('US catch',function() return m.phase==4 and m.players[11].has_ball end,2000)
		t:wait_until('keeper receives 1P',function() return m.cup.pads[0].actor==m.players[11] end,8)
		t:down('ArrowUp');t:down('KeyC')
		t:wait_until('directional throw',function()
			local b<const> = m.ball
			return b.flags&0x8000==0 and b.speed==36 and b.z>0
		end,450)
		local x<const> = m.ball.x
		assert(m.ball.heading>64 and m.ball.heading<128,'not upfield towards P1’s chosen side')
		t:up('KeyC');t:up('ArrowUp')
		t:wait_until('field receives control',function() return m.phase==1 and m.cup.pads[0].actor.slot~=10 end,250)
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
		t:wait_until('next open play',function() return m.phase==1 end,300)
		assert(not m.players[22].has_ball,'keeper still owns the delivery')
	end,
}}
