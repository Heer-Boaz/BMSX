local rom<const> = require('bmsx/assets')
local music<const> = require('game/music')
local apu<const> = require('cartlib/apu')
local sample_sequence<const>: *word = apu.sample_sequence
local random<const> = require('game/random').advance
local cup<const> = require('game/cup')
local sound<const> = require('game/sound')
local cells<const>: *u8 = rom.bin_ic_select_addr
local offsets<const>: *u8 = cells+30
local flares<const>: *u8 = cells+38
local opening<const>,members<const>,scroll<const>,countries<const>,outro<const>,exit_zoom<const> = -1,0,1,2,3,4

local begin<const> = function(cabinet,start)
	cabinet.stage=opening;cabinet.age=0;cabinet.timer=-1;cabinet.scroll=0;cabinet.velocity=0
	cabinet.ports={};cabinet.sparks={[0]={due=0},{due=0}}
	for port=0,1 do
		local paid<const> = cabinet.credits>0 and start&(128<<(8*port))~=0
		if paid then cabinet.credits=cabinet.credits-1 end
		cabinet.ports[port]={paid=paid,member=-1,country=-1,cursor=port*7,wait=0,dx=0,dy=0,dye=0,
			sequence=-1,remain=0,flash=0,blink=127,next_burst=0,bursts={[0]={until_tick=0},{until_tick=0}}}
	end
end

-- 1d46e and 1d450 run in this order on the cabinet scheduler. Their
-- random waits matter even between draws: 1f8d4 uses the very same word.
local sparks<const> = function(cabinet)
	for i=0,1 do
		local s<const> = cabinet.sparks[i]
		if cabinet.tick==s.due then
			if cabinet.stage==exit_zoom then s.due=-1
			else
				local n<const> = random(cabinet)
				s.x=320-(80+n%176);s.y=240-(192+(n>>12));s.born=cabinet.tick
				local wait<const> = i==0 and (random(cabinet)&63) or (n>>4)&31
				s.due=cabinet.tick+32+wait
			end
		end
	end
end

-- 1c1e6..1c21e. Each burst has its own sound, position and DBRA delay.
local animate_member<const> = function(cabinet,p,port)
	local k<const> = p.sequence
	-- 1c98c: no member has three live bursts (39 ticks per burst).
	local b<const> = p.bursts[p.next_burst];p.next_burst=p.next_burst~1
	b.x=port==0 and 64-flares[k] or 256+flares[k]
	b.y=224-flares[k+1];b.until_tick=cabinet.tick+39
	p.wait=flares[k+2]+1;p.remain=p.remain-1;p.sequence=k+3
	sound.play(0x2a)
end

local advance<const> = function(cabinet,pressed)
	cabinet.age=cabinet.age+1
	if cabinet.stage==opening then
		-- 1d8ce continues to latch paid starts during the entry zoom.
		for i=0,1 do
			local p<const> = cabinet.ports[i]
			if not p.paid and cabinet.credits>0 and pressed&(128<<(8*i))~=0 then
				p.paid=true;cabinet.credits=cabinet.credits-1
			end
		end
		if cabinet.age<66 then return end
		cabinet.stage=members;cabinet.age=0;cabinet.timer=703
		for i=0,1 do cabinet.sparks[i].due=cabinet.tick;cabinet.ports[i].wait=15 end
	end
	sparks(cabinet)
	if cabinet.stage==scroll then
		-- 1bc68 / 1bce0 / 1bd06: the two playfields are 512 pixels apart.
		if cabinet.age>=15 then
			cabinet.velocity=cabinet.velocity+(cabinet.age<65 and 0x3465 or -0x3465)
			cabinet.scroll=cabinet.scroll+cabinet.velocity
		end
		if cabinet.age==112 then
			cabinet.stage=countries;cabinet.age=0;cabinet.timer=703;cabinet.scroll=512<<16
			for i=0,1 do local p<const> = cabinet.ports[i];p.cursor=i*5;p.wait=16;p.dx=0;p.dy=0 end
		end
		return
	elseif cabinet.stage==outro then
		if cabinet.age==29 then cabinet.stage=exit_zoom;cabinet.age=0;music.band.fade(*sample_sequence) end
		return
	elseif cabinet.stage==exit_zoom then
		return cabinet.age==95
	end
	local member<const> = cabinet.stage==members
	local done,active=0,0
	for port=0,1 do
		local p<const> = cabinet.ports[port]
		local edge<const> = (pressed>>(8*port))&255
		if not p.paid then
			p.blink=(p.blink-1)&127
			if member and cabinet.timer>=0 and cabinet.credits>0 and edge&128~=0 then
				p.paid=true;cabinet.credits=cabinet.credits-1;cabinet.timer=703;p.wait=15
			end
		end
		if not p.paid then goto next_pad end
		active=active+1
		if p.wait>0 then p.wait=p.wait-1;goto next_pad end
		if member and p.member>=0 then
			if p.remain>0 then animate_member(cabinet,p,port)
			else
				done=done+1
				if edge&48~=0 and cabinet.timer>=0 then cabinet.timer=cabinet.timer&~63 end
			end
		elseif not member and p.country>=0 then
			done=done+1
		else
			local old<const> = p.cursor
			local x,y=0,0
			if cabinet.timer>=0 then
				if edge&8~=0 then x=1 elseif edge&4~=0 then x=-1
				elseif not member then if edge&1~=0 then y=-1 elseif edge&2~=0 then y=1 end end
			end
			if x~=0 or y~=0 then
				if member then p.cursor=(old+x)&7
				elseif old%6+x>=0 and old%6+x<6 and old//6+y>=0 and old//6+y<5 then p.cursor=old+x+6*y end
				if old~=p.cursor then p.dx=x;p.dy=y;p.wait=member and 6 or 9 end
			elseif edge&48~=0 or cabinet.timer<0 then
				if member then
					p.member=old
					local other<const> = cabinet.ports[1-port]
					if other.member==old then p.dye=1-other.dye end
					local k<const> = offsets[old];p.sequence=k+1;p.remain=flares[k]+1
				else p.country=cells[old];p.flash=22;sound.play(0x2a) end
			end
		end
		::next_pad::
	end
	if cabinet.timer>=0 and (member or done~=active) then cabinet.timer=cabinet.timer-1 end
	if member then
		if done==active and (active==2 or cabinet.timer<0) then cabinet.stage=scroll;cabinet.age=0 end
	elseif done==active then
		local flashing=false
		for i=0,1 do
			local p<const> = cabinet.ports[i]
			if p.flash>0 then p.flash=p.flash-1;flashing=true end
		end
		if not flashing or cabinet.timer<0 then cabinet.stage=outro;cabinet.age=0 end
	else
		for i=0,1 do local p<const> = cabinet.ports[i];if p.flash>0 then p.flash=p.flash-1 end end
	end
end

local draw_field<const> = function(cabinet)
	local a<const>,b<const> = cabinet.ports[0],cabinet.ports[1]
	local port<const> = a.paid and 0 or 1
	local lead<const> = cabinet.ports[port]
	local season<const> = cup.new(lead.country,lead.member,port)
	local away
	if a.paid and b.paid then
		local second<const> = season.pads[1]
		second.member=b.member;second.side=b.country==a.country and 0 or 1
		if second.side==1 then away=b.country end
	end
	for i=0,1 do season.pads[i].dye=cabinet.ports[i].dye end
	if not away then away=cup.first_opponent(cabinet,lead.country) end
	return season,away
end

return {begin=begin,advance=advance,draw_field=draw_field,world=cells,opening=opening,members=members,scroll=scroll,
	countries=countries,outro=outro,exit_zoom=exit_zoom}
