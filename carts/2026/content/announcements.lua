local cues<const> = require('audio/field_cues')
local rom<const> = require('bmsx/assets')
-- 23ab0/23ad2. The same sign motion serves goals, set pieces and time up.
local slide<const> = function(frame)
	if frame<40 then return 320-8*frame end
	if frame<=80 then return 0 end
	return (80-frame)*8
end

local rounds<const> = {
	rom.image_announce_round_1_addr, rom.image_announce_round_2_addr, rom.image_announce_round_3_addr,
	rom.image_announce_round_4_addr, rom.image_announce_round_5_addr, rom.image_announce_round_6_addr,
}
local digits<const> = {
	[0]=rom.image_score_0_addr, rom.image_score_1_addr, rom.image_score_2_addr,
	rom.image_score_3_addr, rom.image_score_4_addr, rom.image_score_5_addr,
	rom.image_score_6_addr, rom.image_score_7_addr, rom.image_score_8_addr,
	rom.image_score_9_addr,
}
return {
	slide=slide,rounds=rounds,final=rom.image_announce_round_7_addr,digits=digits,
	-- Personal goals in this fixture, not the team or career total.
	milestones={
		[3]={image=rom.image_announce_hat_trick_addr,x=32,y=96,w=272,h=48,voice=cues.hat_trick},
		[6]={image=rom.image_announce_double_hat_trick_addr,x=32,y=48,w=256,h=144,voice=cues.double_hat_trick},
	},
	captions={
		[2]={image=rom.image_announce_kick_off_addr,x=48,y=96,w=224,h=48},
		[3]={image=rom.image_announce_goal_kick_addr,x=32,y=96,w=256,h=48},
		[4]={image=rom.image_announce_corner_kick_addr,x=0,y=96,w=320,h=48},
		[5]={image=rom.image_announce_throw_in_addr,x=48,y=96,w=224,h=48},
		[6]={image=rom.image_announce_time_up_addr,x=48,y=96,w=208,h=48},
		[7]={image=rom.image_announce_game_over_addr,x=16,y=96,w=288,h=48},
		[10]={image=rom.image_announce_foul_addr,x=96,y=96,w=128,h=48},
		[11]={image=rom.image_announce_yellow_card_addr,x=32,y=64,w=256,h=96},
		[12]={image=rom.image_announce_red_card_addr,x=32,y=96,w=256,h=48},
		[13]={image=rom.image_announce_exit_addr,x=96,y=96,w=112,h=48},
		[14]={image=rom.image_announce_free_kick_addr,x=32,y=96,w=256,h=48},
	},
}
