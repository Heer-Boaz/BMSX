local cabinet<const> = require('game/cabinet')
local finish<const> = require('game/full_time')

-- A one-credit player. This fixture writes ONLY switch levels. No shortened
-- clock, ball placement, score/RNG fixture, field constructor or direct calls
-- to kicks, AI or selection. Left/right and up/down follow the flipped field.
local play<const> = function(m)
	if m.phase==5 then
		local f<const> = m.result
		if f.scene==finish.opponent_select and f.stage==1 and f.timer==640 then return 16 end
		return 0
	end
	if m.phase==0 or m.phase==2 then return 0 end
	local a<const>,b<const> = m.selected,m.ball
	if m.phase==3 or m.phase==4 then return m.tick%32<16 and 8 or 24 end
	if a.has_ball then
		if a.x< -0xd00 and a.y>=0xb00 and a.y<=0x1100 then return 24 end
		-- Run towards the goal mouth; take the horizontal finish.
		if a.y<0xc80 then return 9 elseif a.y>0xf80 then return 10 end
		return 8
	end
	local dx<const>,dy<const> = b.x//65536-a.x,b.y//65536-a.y
	local x<const>,y<const> = math.abs(dx),math.abs(dy)
	local keys=0
	if x>0x30 and x*2>=y then keys=dx<0 and 8 or 4 end
	if y>0x30 and y*2>=x then keys=keys|(dy<0 and 2 or 1) end
	if m.owner and m.owner.side==1 and x+y>250 and x+y<700 and m.tick%16==0 then keys=keys|16 end
	return keys
end

return {kind='unit',phase_cycles={natural_single_credit=2032128000},tests={
	natural_single_credit=function(tst)
		local m=cabinet.enter(0,0)
		for t=1,17000 do
			local keys=t==2 and 64 or (t==7 and 128 or 0)
			if m.phase>=0 then keys=play(m) end
			if m.phase==5 and m.result.scene==finish.qualified and m.result.age==0 then
				assert(m.score.minutes==0 and m.score.seconds==0 and m.score.goals[0]>m.score.goals[1])
				tst:log('full time: '..m.score.goals[0]..' - '..m.score.goals[1])
			end
			local _,next<const> = cabinet.advance(m,keys)
			if next then
				m=next
				if m.round==2 then assert(m.credits==0);return end
			end
			if m.result and m.result.scene==finish.offer then error('full time: '..m.score.goals[0]..' - '..m.score.goals[1]) end
		end
		error('no second kickoff')
	end,
}}
