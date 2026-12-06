local field_entry<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')
local match<const> = require('game/match')
local penalties<const> = require('game/penalties')
local finish<const> = require('game/full_time')
-- Entry at 3ee6. These two observations have the same regulation score
-- and random word. Only physical player switches differ from here onward.
local route<const> = function(played)
	local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
	m.score.goals[0],m.score.goals[1]=1,1
	m.rng=0x0d4a;m.phase=5;m.result={scene=finish.penalties,age=0,portrait=-1}
	m.tick=0x2dba+1-m.field_clock;penalties.begin(m)
	local p<const> = m.shootout
	local expected<const> = played and {0x100,0x100,0x200,0x200,0x200,0x200,0x200,0x200} or {0,1,1,2,2,3}
	local powers<const> = played and {112,111,111,111,111,76,111,58} or {32,58,32,58,32,70}
	local targets<const> = played and {4,1,4,5,4,0,4,2} or {0,1,0,6,0,5}
	local impacts<const> = played and {0x2ecd,0x30c0,0x3236,0x3429,0x359f,0x3774,0x38e9,0x3a8e} or {0x2fbd,0x318d,0x3471,0x3641,0x3925,0x3ac5}
	local results<const> = played and {0x2eef,0x30dd,0x3258,0x3446,0x35bb,0x3790,0x3905,0x3aab} or {0x3004,0x31b0,0x34b8,0x3664,0x396c,0x3ae8}
	local wanted<const> = played and finish.qualified or finish.offer
	for tick=0x2dbb,0x4000 do
		local keys=0
		if played then
			if p.kicks&1==0 then
				keys=1
				if p.wind<0 and p.power==108 then keys=17 end
			elseif m.ball.vx~=0 then keys=m.ball.vx>0 and 4 or 8 end
		end
		local before<const>,prior<const> = p.kicks,p.resolved
		match.advance(m,keys)
		if p.flight_age==1 and p.resolved==0 then
			local i<const> = p.kicks+1
			assert(p.power==powers[i] and p.target==targets[i],'strike '..i..' '..tick..' '..p.power..' '..p.target)
			assert(tick==impacts[i],'impact '..i..' '..tick..' expected '..impacts[i])
		end
		if prior==0 and p.resolved~=0 then
			assert(tick==results[p.kicks+1],'result '..p.kicks..' '..tick..' expected '..results[p.kicks+1])
		end
		if p.kicks>before then assert((p.us<<8|p.fr)==expected[p.kicks],'kick '..p.kicks..' '..p.us..':'..p.fr) end
		if m.result.scene==wanted then
			assert(p.kicks==#expected and m.score.goals[0]==1 and m.score.goals[1]==1 and m.credits==0)
			return
		end
	end
	error('shootout never returned')
end
return {kind='unit',tests={
	cpu_wins_after_six=function() route(false) end,
	shoot_and_save_to_qualify=function() route(true) end,
	tied_pairs_and_early_decisions=function()
		assert(penalties.verdict(5,3,0)==0 and penalties.verdict(6,3,0)==2 and penalties.verdict(6,0,3)==1)
		assert(penalties.verdict(9,4,4)==0 and penalties.verdict(10,4,4)==255)
		assert(penalties.verdict(11,1,0)==0 and penalties.verdict(12,1,1)==255)
		assert(penalties.verdict(13,0,0)==0 and penalties.verdict(14,0,1)==1)
	end,
}}
