local apu<const> = require('cartlib/apu')
local rom<const> = require('cartlib/rom_dir')
local addr<const> = rom.resource('ic_selection_music').addr
local header<const>: *u32 = addr
local period<const>,fraction<const>,den<const> = header[0],header[1],header[2]
local keys<const>,notes<const> = header[3],header[4]
local prefix<const>,rate<const> = header[5],header[6]
local voices<const>,fade_count<const> = header[7],header[8]
local gains<const>: *u16 = addr+36
local offsets<const> = addr+36+2*((keys+1)&~1)
local ends<const>: *u32 = offsets
local permutation<const> = offsets+4*(keys+1)
local perm<const>: *u8 = permutation
local sequence<const> = permutation+((voices+3)&~3)
local attacks<const>: *u32 = sequence
local fader<const>: *u32 = sequence+4*notes
local output<const> = apu.output_sample_rate_hz
local ahead<const> = prefix*output//rate
local credit_lead<const> = 9*28296*(output//25)//(1667875//25)
local bank<const> = apu.source(rom.audio('ic_selection_keys'))
local levels<const> = {}
local slots,next_slots={},{}
for i=0,voices-1 do levels[i]=0;slots[i]=i;next_slots[i]=i end
local active
local base,carry,pos,due,fade_at,fade_pos,master

-- World 1b4aa -> 53. Coin acceptance to the sequence command takes eight
-- completed cabinet intervals plus the next dispatch; Start does not rewind it.
local start<const> = function(now)
	base=now+credit_lead;carry=0;pos=0;due=base+(attacks[0]&0xfffff)
	for i=0,voices-1 do slots[i]=i end
	master=4096;fade_pos=-1;active=true
end
local fade<const> = function(now) -- 1b8c2 -> 97 (EN 89, not a stop)
	fade_at=now;fade_pos=0
end
local stop<const> = function() -- 1b96a -> stop 53 before the stadium takes the slots
	for slot=0,voices-1 do apu.stop_slot(slot,0);levels[slot]=0 end
	active=false
end
local update<const> = function(now)
	if not active then return end
	if fade_pos>=0 then
		local gain=master
		while fade_pos<fade_count and now-fade_at>=(fader[fade_pos]&0x7ffff) do
			gain=fader[fade_pos]>>19;fade_pos=fade_pos+1
		end
		if gain~=master then
			master=gain
			for i=0,voices-1 do apu.set_slot_gain(i,(levels[i]*master)>>12) end
		end
	end
	-- Submit upcoming onsets inside the authored keys' silent prefix. We
	-- never discard the leading transient just because VBlank fell late.
	while now-due>=-ahead do
		local event<const> = attacks[pos]
		local id<const>,slot<const> = (event>>20)&255,slots[event>>28]
		levels[slot]=gains[id]
		bank.frame_count=ends[id+1]
		apu.play(bank,slot,0x10000,(levels[slot]*master)>>12,
			ends[id]+prefix+(now-due)*rate//output,0,apu.filter_coefficient_one,0,0)
		pos=pos+1
		if pos==notes then
			for i=0,voices-1 do next_slots[i]=slots[perm[i]] end
			slots,next_slots=next_slots,slots
			pos=0;base=base+period;carry=carry+fraction
			if carry>=den then carry=carry-den;base=base+1 end
		end
		due=base+(attacks[pos]&0xfffff)
	end
end
return {start=start,fade=fade,stop=stop,update=update}
