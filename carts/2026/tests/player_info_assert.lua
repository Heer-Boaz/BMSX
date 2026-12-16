local field_entry<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')
local playing<const> = require('tests/cabinet_start').playing
local score<const> = require('game/score')
local controls<const> = require('game/controls')
local info<const> = require('game/player_info')
local match<const> = require('game/match')

return {kind='integration',phase_cycles={kickoff_role_after_dismissal=406425600},tests={
	japanese_captain=function(t)
		-- The same controlled entry as the World captain fixture. Actual
		-- goal controller, FIX renderer and unsigned personal counters.
		t:wait_until('world started',function() return tournament~=nil end,100)
		local m<const> = field_entry(cup.new(20,4,0),6,1,3,0,t)
		playing(m,t)
		t:wait_until('live field',function() return m:has_tag('live_play') end,460)
		local pad<const>,a<const> = m.cup.pads[0],m.players[1]
		controls.assign(pad,m.players[2])
		a.goals=254;a.fouls=100
		m.owner=a;m.ball.x=-0x1a10<<16;score.award(m,0x13b8)
		t:wait_until('captain as scorer, not the current joystick',function() return m.score.info.name~=nil end,400)
		local p<const> = m.score.info
		assert(string.from_bytes(p.country,3)=='JPN' and string.from_bytes(p.name,13)=='  E.KUNIDERA ')
		assert(p.goals==255 and p.fouls==100 and p.shirt==11 and pad.goals==0)
		-- The FIX RAM is written once; later changes do not revise it.
		a.goals=0;a.fouls=0
		t:capture('World Japan member four, SCORE 255 and FOUL 100')
		assert(p.goals==255 and p.fouls==100)
	end,
	kickoff_role_after_dismissal=function(t)
		t:wait_until('world started',function() return tournament~=nil end,100)
		local m<const> = field_entry(cup.new(19,4,0),6,1,3,0,t)
		local a<const>,sub<const>,v<const>,r<const> = m.players[1],m.players[3],m.players[21],m.referee
		local pad<const> = m.cup.pads[0]
		for i=1,250 do match.advance(m,0) end
		r.busy=false;r.x,r.y,r.facing=0,0x1000<<16,0
		pad.fouls=2;a.goals=2;a.fouls=1;sub.goals=5;sub.fouls=4
		a.x,a.y,a.screen_x,a.screen_y=0x200,0x1000,0,100;v.x,v.y=0x220,0x1000
		m.referee:judge_contact(a,v);assert(m.set_piece.offender==a and m.set_piece.side==v.side)
		local p<const> = m.score.info
		local saw=false
		for i=1,2200 do
			if i%50==0 then t:wait_ticks(1) end
			match.advance(m,0)
			if p.name and not saw then
				assert(string.from_bytes(p.name,13)=='  R.HESMAN   ' and p.shirt==11)
				assert(p.goals==2 and p.fouls==2 and pad.fouls==3)
				saw=true
			end
			if sub.sent_off then break end
		end
		assert(saw and p.name==nil and sub.sent_off and not a.sent_off and not a.captain)
		assert(a.role==sub.role and a.lanes==sub.lanes and a.receivers==sub.receivers)
		info.publish(m,a)
		assert(string.from_bytes(p.name,13)=='   F.ATKINS  ' and p.shirt==9)
		assert(p.goals==2 and p.fouls==2 and sub.goals==5 and sub.fouls==4)
	end,
}}
