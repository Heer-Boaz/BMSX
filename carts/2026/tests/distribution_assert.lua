local start<const> = require('tests/cabinet_start').start
local play<const> = require('tests/field_driver').play
local controls<const> = {'ArrowUp','ArrowDown','ArrowLeft','ArrowRight','KeyX','KeyC'}

-- A keeper can parry a shot. Exercise the field until an actual catch,
-- rather than assuming a host input on a particular vblank must be caught.
-- Only change physical key levels; never seed the ball, clock or keeper.
local catch<const> = function(t,side)
	start(t,true)
	local m<const> = tournament.current
	local prior=0
	for i=1,13000 do
		if m.phase==4 and m.players[side*11+11].has_ball then
			for k=1,6 do if prior&(1<<(k-1))~=0 then t:up(controls[k]) end end
			return
		end
		if m.phase==5 then break end
		local keys=play(m)
		if side==0 and m.phase==1 then
			-- Push up the wing until France gets the ball.
			keys=m.owner and m.owner.side==0 and 9 or 0
		end
		for k=1,6 do
			local bit<const> = 1<<(k-1)
			if (keys~prior)&bit~=0 then
				if keys&bit~=0 then t:down(controls[k]) else t:up(controls[k]) end
			end
		end
		prior=keys;t:wait_ticks(1)
	end
	error('no field catch for side '..side)
end

return {kind='integration',tests={
	us_keeper_returns_a_french_shot=function(t)
		catch(t,0)
		t:wait_until('keeper receives 1P',function() return tournament.current.cup.pads[0].actor==tournament.current.players[11] end,8)
		t:down('ArrowUp');t:down('KeyC')
		t:wait_until('directional throw',function()
			local b<const> = tournament.current.ball
			return b.flags&0x8000==0 and b.speed==36 and b.z>0
		end,450)
		local x<const> = tournament.current.ball.x
		assert(tournament.current.ball.heading>64 and tournament.current.ball.heading<128,'not upfield towards P1’s chosen side')
		t:up('KeyC');t:up('ArrowUp')
		t:wait_until('field receives control',function() return tournament.current.phase==1 and tournament.current.cup.pads[0].actor.slot~=10 end,250)
		assert(tournament.current.ball.x<x,'the throw did not travel')
	end,
	french_keeper_distributes_unassisted=function(t)
		catch(t,1)
		assert(tournament.current.cup.pads[0].actor.side==0,'CPU keeper took the human pad')
		t:wait_until('French distribution',function()
			local b<const> = tournament.current.ball
			return b.flags&0x8001==1 and (b.speed==36 or b.speed==40) and b.z>0
		end,750)
		t:wait_until('next open play',function() return tournament.current.phase==1 end,300)
		assert(not tournament.current.players[22].has_ball,'keeper still owns the delivery')
	end,
}}
