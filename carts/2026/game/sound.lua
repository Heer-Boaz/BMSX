local rom<const> = require('bmsx/assets')
local apu<const> = require('cartlib/apu')
-- 18be/18c8: CHEERS WITHOUT suppresses only bits set in the World
-- dispatch mask; referee, speech, music and even cue 3D remain enabled.
local mask<const>: *u8 = rom.bin_ic_sound_mask_addr
local enabled<const> = function(cue)
	return mask[cue>>3]&(128>>(cue&7))==0
end
local words<const>: *u16 = rom.bin_ic_voices_addr
rodata notes: word[] = {
	rom.audio_ic_note_00_addr, rom.audio_ic_note_00_len,
	rom.audio_ic_note_01_addr, rom.audio_ic_note_01_len,
	rom.audio_ic_note_02_addr, rom.audio_ic_note_02_len,
	rom.audio_ic_note_03_addr, rom.audio_ic_note_03_len,
	rom.audio_ic_note_04_addr, rom.audio_ic_note_04_len,
	rom.audio_ic_note_05_addr, rom.audio_ic_note_05_len,
	rom.audio_ic_note_06_addr, rom.audio_ic_note_06_len,
	rom.audio_ic_note_07_addr, rom.audio_ic_note_07_len,
	rom.audio_ic_note_08_addr, rom.audio_ic_note_08_len,
	rom.audio_ic_note_09_addr, rom.audio_ic_note_09_len,
	rom.audio_ic_note_0a_addr, rom.audio_ic_note_0a_len,
	rom.audio_ic_note_0b_addr, rom.audio_ic_note_0b_len,
	rom.audio_ic_note_0c_addr, rom.audio_ic_note_0c_len,
	rom.audio_ic_note_0d_addr, rom.audio_ic_note_0d_len,
	rom.audio_ic_note_0e_addr, rom.audio_ic_note_0e_len,
	rom.audio_ic_note_0f_addr, rom.audio_ic_note_0f_len,
	rom.audio_ic_note_10_addr, rom.audio_ic_note_10_len,
	rom.audio_ic_note_11_addr, rom.audio_ic_note_11_len,
	rom.audio_ic_note_12_addr, rom.audio_ic_note_12_len,
	rom.audio_ic_note_13_addr, rom.audio_ic_note_13_len,
	rom.audio_ic_note_14_addr, rom.audio_ic_note_14_len,
	rom.audio_ic_note_15_addr, rom.audio_ic_note_15_len,
	rom.audio_ic_note_16_addr, rom.audio_ic_note_16_len,
	rom.audio_ic_note_17_addr, rom.audio_ic_note_17_len,
	rom.audio_ic_note_18_addr, rom.audio_ic_note_18_len,
	rom.audio_ic_note_19_addr, rom.audio_ic_note_19_len,
	rom.audio_ic_note_1a_addr, rom.audio_ic_note_1a_len,
	rom.audio_ic_note_1b_addr, rom.audio_ic_note_1b_len,
	rom.audio_ic_note_1c_addr, rom.audio_ic_note_1c_len,
	rom.audio_ic_note_1d_addr, rom.audio_ic_note_1d_len,
	rom.audio_ic_note_1e_addr, rom.audio_ic_note_1e_len,
	rom.audio_ic_note_1f_addr, rom.audio_ic_note_1f_len,
	rom.audio_ic_note_20_addr, rom.audio_ic_note_20_len,
	rom.audio_ic_note_21_addr, rom.audio_ic_note_21_len,
	rom.audio_ic_note_22_addr, rom.audio_ic_note_22_len,
	rom.audio_ic_note_23_addr, rom.audio_ic_note_23_len,
	rom.audio_ic_note_24_addr, rom.audio_ic_note_24_len,
	rom.audio_ic_note_25_addr, rom.audio_ic_note_25_len,
	rom.audio_ic_note_26_addr, rom.audio_ic_note_26_len,
	rom.audio_ic_note_27_addr, rom.audio_ic_note_27_len,
	rom.audio_ic_note_28_addr, rom.audio_ic_note_28_len,
	rom.audio_ic_note_29_addr, rom.audio_ic_note_29_len,
	rom.audio_ic_note_2a_addr, rom.audio_ic_note_2a_len,
	rom.audio_ic_note_2b_addr, rom.audio_ic_note_2b_len,
	rom.audio_ic_note_2c_addr, rom.audio_ic_note_2c_len,
	rom.audio_ic_note_2d_addr, rom.audio_ic_note_2d_len,
	rom.audio_ic_note_2e_addr, rom.audio_ic_note_2e_len,
	rom.audio_ic_note_2f_addr, rom.audio_ic_note_2f_len,
	rom.audio_ic_note_30_addr, rom.audio_ic_note_30_len,
	rom.audio_ic_note_31_addr, rom.audio_ic_note_31_len,
	rom.audio_ic_note_32_addr, rom.audio_ic_note_32_len,
	rom.audio_ic_note_33_addr, rom.audio_ic_note_33_len,
	rom.audio_ic_note_34_addr, rom.audio_ic_note_34_len,
	rom.audio_ic_note_35_addr, rom.audio_ic_note_35_len,
	rom.audio_ic_note_36_addr, rom.audio_ic_note_36_len,
}
local scores<const> = {}
local index=1
while index<rom.bin_ic_voices_len//2 do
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
		local note<const> = words[i]*2
		apu.play_badp(notes[note],notes[note+1],slot,0x10000,words[i+1],words[i+2],0,apu.filter_coefficient_one,0,0)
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
