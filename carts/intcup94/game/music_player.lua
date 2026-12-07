local apu<const> = require('cartlib/apu')
local output<const> = apu.output_sample_rate_hz

-- Independent EN conductors keep their own cursor and slot range. Only
-- fixed scratch is allocated at boot; the active score and keys stay in ROM.
local new<const> = function(capacity)
	local levels<const> = {}
	local slots,next_slots={},{}
	for i=0,capacity-1 do levels[i]=0;slots[i]=i;next_slots[i]=i end
	local active,bank,first
	local period,fraction,den,voices,notes,fade_count,prefix,rate,ahead
	local gains: *u16
	local ends: *u32
	local perm: *u8
	local attacks: *u32
	local fader: *u32
	local base,carry,pos,due,fade_at,fade_pos,master

	-- The F3 cue owns the start/stop, the EN conductor owns repetition.
	-- Keep only the active score's pointers; notes and seek offsets stay in ROM.
	local start<const> = function(s,at)
		local h<const>: *u32 = s.addr
		period,fraction,den=h[0],h[1],h[2]
		local keys<const> = h[3]
		notes,prefix,rate,voices,fade_count=h[4],h[5],h[6],s.voices,h[8]
		gains=s.addr+36
		local offsets<const> = s.addr+36+2*((keys+1)&~1)
		ends=offsets
		local map<const> = offsets+4*(keys+1)
		perm=map
		local sequence<const> = period==0 and map or map+((voices+3)&~3)
		attacks=sequence;fader=sequence+4*notes
		bank,first=s.bank,s.first;ahead=prefix*output//rate
		base=at;carry=0;pos=0;due=base+(attacks[0]&0x3ffff)
		for i=0,voices-1 do slots[i]=i;levels[i]=0 end
		master=4096;fade_pos=-1;active=true
	end
	local fade<const> = function(now) -- EN 89 changes the master gain without ending the score
		fade_at=now;fade_pos=0
	end
	local stop<const> = function()
		for slot=0,voices-1 do apu.stop_slot(first+slot,0) end
		active=false
	end
	local update<const> = function(now)
		if not active then return end
		if fade_pos>=0 then
			local gain=master
			while fade_pos<fade_count and now-fade_at>=0 do
				gain=fader[fade_pos]>>19;fade_pos=fade_pos+1
				if fade_pos<fade_count then fade_at=fade_at+(fader[fade_pos]&0x7ffff) end
			end
			if gain~=master then
				master=gain
				for i=0,voices-1 do apu.set_slot_gain(first+i,(levels[i]*master)>>12) end
			end
		end
		-- Submit individual keys inside their silent prefix; preserve both the
		-- transient and the score clock independently of the presentation rate.
		while pos<notes and now-due>=-ahead do
			local event<const> = attacks[pos]
			local id<const>,slot<const> = (event>>18)&1023,slots[event>>28]
			levels[slot]=gains[id]
			bank.frame_count=ends[id+1]
			apu.play(bank,first+slot,0x10000,(levels[slot]*master)>>12,
				ends[id]+prefix+(now-due)*rate//output,0,apu.filter_coefficient_one,0,0)
			pos=pos+1
			if pos==notes then
				if period==0 then
					-- The APU owns the releases. A one-shot with no master
					-- automation has no further conductor work (also in attract).
					if fade_count==0 then active=false end
					return
				end
				for i=0,voices-1 do next_slots[i]=slots[perm[i]] end
				slots,next_slots=next_slots,slots
				pos=0;base=base+period;carry=carry+fraction
				if carry>=den then carry=carry-den;base=base+1 end
				due=base
			end
			due=due+(attacks[pos]&0x3ffff)
		end
	end
	return {start=start,fade=fade,stop=stop,update=update}
end
return {new=new}
