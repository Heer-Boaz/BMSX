local rom<const> = require('cartlib/rom_dir')
local apu<const> = require('cartlib/apu')
local resource<const> = rom.resource('ic_voices')
-- 18be/18c8: CHEERS WITHOUT suppresses only bits set in the World
-- dispatch mask; referee, speech, music and even cue 3D remain enabled.
local mask<const>: *u8 = rom.resource('ic_sound_mask').addr
local enabled<const> = function(cue)
	return mask[cue>>3]&(128>>(cue&7))==0
end
local words<const>: *u16 = resource.addr
local waves<const>,scores<const> = {},{}
for i=0,words[0]-1 do
	waves[i]=apu.source(rom.audio(string.format('ic_note_%02x',i)))
end
local index=1
while index<resource.len//2 do
	scores[words[index]]=index+1
	index=index+2+3*words[index+1]
end

-- Sound programs and attack/rest offsets stay mapped in cart ROM.
-- The APU mixes each note separately, including overlapping attacks.
-- Effect notes rotate only inside the slots assigned by the current scene.
-- A colour card can therefore mix whistle and speech with ten music voices
-- and all four stands without stealing a word from the referee.
local lo,hi,slot=0,11,11
local cue_at<const> = {}
for i=0,15 do cue_at[i]=-1 end
local use_slots<const> = function(first,last)
	for i=lo,first-1 do cue_at[i]=-1 end -- ownership passes to the score
	lo,hi,slot=first,last,last
end
local play<const> = function(cue)
	if not enabled(cue) then return end
	local p<const> = scores[cue]
	for i=p+1,p+3*words[p],3 do
		apu.play(waves[words[i]],slot,0x10000,words[i+1],words[i+2],0,apu.filter_coefficient_one,0,0)
		cue_at[slot]=cue;slot=slot==lo and hi or slot-1
	end
end
-- 2d00e -> 1ac4: retire only the field reactions, not a simultaneous
-- whistle or kick. The allocation above owns their physical voices.
local stop_reactions<const> = function()
	for i=lo,hi do
		if cue_at[i]>=0x37 and cue_at[i]<=0x3b then apu.stop_slot(i,0);cue_at[i]=-1 end
	end
end
return {play=play,use_slots=use_slots,enabled=enabled,stop_reactions=stop_reactions}
