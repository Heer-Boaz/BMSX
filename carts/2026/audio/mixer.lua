-- Shared EN voice pool. A role owns its outstanding notes, not a range
-- of slots. Keep delayed echoes in the pool until their scheduling window.
local apu<const> = require('cartlib/apu')
local rom<const> = require('bmsx/assets')
local clock<const>: *word = apu.sample_sequence
local active<const>: *word = 0x08000154
local patches<const>: *word = rom.bin_ic_patches_addr
local pool<const> = {}
local next_edge=*clock
local cursor=31
local horizon<const> = 900
local release_samples<const> = 2205
local dry_gain<const> = 6 -- dry stereo mix without the EN board returns
for i=0,31 do pool[i]={slot=i,mask=1<<i} end

-- One FIFO producer, monotonically scheduled groups. Each group fits a
-- MUSIC edge. Keep ON clear of a preceding KILL even on the same field tick.
local schedule<const> = function(at)
	local edge<const> = *clock+64
	if at-edge<0 then at=edge end
	if at-next_edge<0 then at=next_edge end
	next_edge=at+1
	return at
end

local strike<const> = function(v)
	local at<const> = schedule(v.at)
	local dest<const> = v.slot<<5
	local p<const> = v.patch*9
	local port<const>: *apu_command_port = apu.music(at,15)
	apu.source(dest,rom.bin_ic_waves_addr+patches[p],patches[p+1],32)
	port->dest=dest+1;port->data=patches[p+2]
	port->dest=dest+2;port->data=patches[p+3]
	port->dest=dest+3;port->data=patches[p+4]
	port->dest=dest+4;port->data=patches[p+5]
	port->dest=dest+6;port->data=patches[p+6]
	port->dest=dest+9;port->data=v.gain*dry_gain
	port->dest=dest+10;port->data=v.levels
	port->dest=dest+13;port->data=0x8000
	port->dest=dest+19;port->data=29761
	port->dest=dest+20;port->data=release_samples
	port->dest=dest+21;port->data=patches[p+7]
	port->dest=dest+22;port->data=patches[p+8]
	port->dest=0x8000;port->data=v.mask
	v.at=at
	v.pending=false
end

-- Free first, then releasing voices before held ones. Within a class
-- choose the oldest note. The four stands stay live across zone changes.
local take<const> = function(priority)
	local candidate
	local best=priority+1
	for n=0,31 do
		local i<const> = (cursor-n)&31
		local v<const> = pool[i]
		if not v.owner then cursor=(i-1)&31;return v end
		local rank<const> = v.releasing and 0 or v.priority
		if rank<best or (rank==best and candidate and v.at-candidate.at<0) then
			best=rank;candidate=v
		end
	end
	return candidate
end

local kill<const> = function(mask)
	local port<const>: *apu_command_port = apu.music(schedule(*clock),1)
	port->dest=0x8003;port->data=mask
end

local note<const> = function(owner,priority,at,patch,gate,gain,levels,limit)
	local v<const> = take(priority)
	if not v then return end
	if v.owner then
		v.owner.mask=v.owner.mask&~v.mask
		if at-limit>0 and not v.pending then kill(v.mask) end
	end
	owner.mask=owner.mask|v.mask
	v.owner,v.priority,v.at,v.patch=owner,priority,at,patch
	v.gate,v.gain,v.levels=gate,gain,levels
	v.releasing=false
	v.pending=at-limit>0
	if not v.pending then strike(v) end
end

local update<const> = function(now,limit)
	local playing<const> = *active
	local fade=0
	for i=0,31 do
		local v<const> = pool[i]
		if v.owner then
			if v.pending then
				if limit-v.at>=0 then strike(v) end
			elseif now-v.at>0 and playing&v.mask==0 then
				v.owner.mask=v.owner.mask&~v.mask
				v.owner=nil
			elseif v.gate>0 and not v.releasing and now-v.at>=v.gate then
				v.releasing=true
				fade=fade|v.mask
			end
		end
	end
	if fade~=0 then
		local port<const>: *apu_command_port = apu.music(schedule(now),1)
		port->dest=0x8007;port->data=fade
	end
end

local stop<const> = function(owner)
	local mask=owner.mask
	if mask==0 then return end
	for i=0,31 do
		local v<const> = pool[i]
		if v.owner==owner then
			if v.pending then mask=mask&~v.mask end
			v.owner=nil
		end
	end
	owner.mask=0
	if mask~=0 then kill(mask) end
end

local gain<const> = function(owner,level,at)
	local port: *apu_command_port
	for i=0,31 do
		local v<const> = pool[i]
		if v.owner==owner then
			v.gain=level
			if not v.pending then
				if not port then port=apu.music(schedule(at),32) end
				port->dest=(i<<5)+9;port->data=level*dry_gain
			end
		end
	end
end

return {note=note,update=update,stop=stop,gain=gain,horizon=horizon,
	band=1,effect=2,voice=3,crowd=4}
