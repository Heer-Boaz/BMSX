local progression<const> = require('cartlib/progression')
local tournament_rules<const> = require('rules/tournament')
local apu<const> = require('cartlib/apu')
local sample_sequence<const>: *word = apu.sample_sequence
local music<const> = require('game/music')
local rolls<const> = require('game/random')
local random<const> = rolls.advance
local sound<const> = require('game/sound')
local world<const>: *u8 = require('bmsx/assets').bin_ic_cup_addr

local controls<const> = require('game/controls')
local new<const> = function(country,member,port,format)
	local competition<const> = format or tournament_rules.standard
	local pads<const> = {[0]=controls.pad(0),controls.pad(1)}
	pads[port].side=port;pads[port].member=member
	return {
		country=country,side=port,pads=pads,excluded={[country]=true},
		format=competition,
		progression=progression.new_state(competition.program),
	}
end

-- A paid continue or a shootout can transfer the cup to the other side.
local represent<const> = function(match,side)
	local season<const> = match.cup
	season.side=side
	season.country=match.teams[side].id
	season.excluded[season.country]=true
end

-- 8730/8774: the attract controller draws its two distinct countries
-- and round before the first paid screen. Do not prescribe its exit seed.
local attract_draw<const> = function(state)
	local a,b
	repeat
		local pair<const> = rolls.longword(state)
		a=((pair>>16)*40)>>16;b=((pair&65535)*40)>>16
	until a~=b and world[a]~=255 and world[b]~=255
	rolls.longword(state)
end

-- 1f868..1f8ee. Both paid sides are already known in versus. With
-- one human side the CPU rejects missing World entries and the chosen team.
local first_opponent<const> = function(state,home)
	local away
	repeat away=world[random(state)%40] until away~=255 and away~=home
	return away
end

-- 20536 takes ONE random word; it walks the cabinet's country list, it
-- does not shuffle sixteen countries or manufacture a fixed bracket.
local enter<const> = function(state)
	local f<const> = state.result
	-- 20118..20132: only now release eliminated members; their result
	-- panels consumed the saved personal statistics and portrait first.
	for port=0,1 do
		local p<const> = state.cup.pads[port]
		if p.side>=0 and not p.actor then controls.leave(state,p) end
	end
	f.next_round=progression.get(state,'round')
	f.age=0;f.deck={};f.cursor=0;f.marker=0;f.scroll_x=0x1720000;f.velocity=0x100000;f.stage=0
end

rodata brake: u16[] = {4,8,8}
local advance<const> = function(state,f,pressed)
	f.marker=f.cursor -- 20502 sprite list is presented one publication after FIX
	if f.stage==0 then
		if f.age==2 then
			local i=random(state)%40
			local n=0
			while n<16 do
				local id<const> = world[i]
				if id~=255 and not state.cup.excluded[id] then f.deck[n]=id;n=n+1 end
				i=(i+1)%40
			end
		elseif f.age>=4 and f.age<=34 then
			f.scroll_x=f.scroll_x-f.velocity;f.velocity=f.velocity-0x6000
		elseif f.age==36 then
			f.stage=1;f.dwell=2;f.timer=704
		end
	elseif f.stage==1 then
		f.timer=f.timer-1
		if f.timer==0 or pressed&0x30~=0 then
			sound.play(0x5f);f.stage=2;f.step=0
		else
			f.dwell=f.dwell-1
			if f.dwell==0 then f.cursor=(f.cursor+1)&15;f.dwell=2 end
		end
	elseif f.stage==2 then
		f.dwell=f.dwell-1
		if f.dwell==0 then
			if f.step==3 then f.stage=3;f.dwell=8;f.left=1+(random(state)&3)
			else f.cursor=(f.cursor+1)&15;f.dwell=brake[f.step];f.step=f.step+1 end
		end
	elseif f.stage==3 then
		f.dwell=f.dwell-1
		if f.dwell==0 then
			f.cursor=(f.cursor+1)&15;f.dwell=16;f.left=f.left-1
			if f.left==0 then f.stage=4;f.hold=76 end
		end
	elseif f.stage==4 then
		f.hold=f.hold-1
		if f.hold==60 then sound.play(0x2a) end -- 2031a
		if f.hold==0 then
			f.next_team=f.deck[f.cursor];f.stage=5;f.hold=81
			music.band.fade(*sample_sequence) -- 2036c: the wheel has settled
		end
	else
		f.hold=f.hold-1
		if f.hold==18 then music.band.stop() end -- 203b8, before the next field
		if f.hold==0 then return true end -- 203e8 -> 3dd4
	end
	return false
end

return {attract_draw=attract_draw,first_opponent=first_opponent,new=new,represent=represent,enter=enter,advance=advance}
