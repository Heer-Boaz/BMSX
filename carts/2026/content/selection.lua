local rom<const> = require('bmsx/assets')
local flags<const> = {
	[0]=rom.image_flag_0_addr, rom.image_flag_1_addr, rom.image_flag_2_addr,
	rom.image_flag_3_addr, rom.image_flag_4_addr, rom.image_flag_5_addr,
	rom.image_flag_6_addr, rom.image_flag_7_addr, rom.image_flag_8_addr,
	rom.image_flag_9_addr, rom.image_flag_10_addr, rom.image_flag_11_addr,
	rom.image_flag_12_addr, rom.image_flag_13_addr, rom.image_flag_14_addr,
	rom.image_flag_15_addr, rom.image_flag_16_addr, rom.image_flag_17_addr,
	rom.image_flag_18_addr, rom.image_flag_19_addr, rom.image_flag_20_addr,
	rom.image_flag_21_addr, rom.image_flag_22_addr, rom.image_flag_23_addr,
	rom.image_flag_24_addr, rom.image_flag_25_addr, rom.image_flag_26_addr,
	rom.image_flag_27_addr, rom.image_flag_28_addr, rom.image_flag_29_addr,
	rom.image_flag_30_addr, rom.image_flag_31_addr, rom.image_flag_32_addr,
	rom.image_flag_33_addr, rom.image_flag_34_addr, rom.image_flag_35_addr,
	rom.image_flag_36_addr, rom.image_flag_37_addr, rom.image_flag_38_addr,
	rom.image_flag_39_addr,
}
local names<const> = {
	[0]=rom.image_country_0_addr, rom.image_country_1_addr, rom.image_country_2_addr,
	rom.image_country_3_addr, rom.image_country_4_addr, rom.image_country_5_addr,
	rom.image_country_6_addr, rom.image_country_7_addr, rom.image_country_8_addr,
	rom.image_country_9_addr, rom.image_country_10_addr, rom.image_country_11_addr,
	rom.image_country_12_addr, rom.image_country_13_addr, rom.image_country_14_addr,
	rom.image_country_15_addr, rom.image_country_16_addr, rom.image_country_17_addr,
	rom.image_country_18_addr, rom.image_country_19_addr, rom.image_country_20_addr,
	rom.image_country_21_addr, rom.image_country_22_addr, rom.image_country_23_addr,
	rom.image_country_24_addr, rom.image_country_25_addr, rom.image_country_26_addr,
	rom.image_country_27_addr, rom.image_country_28_addr, rom.image_country_29_addr,
	rom.image_country_30_addr, rom.image_country_31_addr, rom.image_country_32_addr,
	rom.image_country_33_addr, rom.image_country_34_addr, rom.image_country_35_addr,
	rom.image_country_36_addr, rom.image_country_37_addr, rom.image_country_38_addr,
	rom.image_country_39_addr,
}
local countdown<const> = {
	[0]=rom.image_countdown_0_addr, rom.image_countdown_1_addr, rom.image_countdown_2_addr,
	rom.image_countdown_3_addr, rom.image_countdown_4_addr, rom.image_countdown_5_addr,
	rom.image_countdown_6_addr, rom.image_countdown_7_addr, rom.image_countdown_8_addr,
	rom.image_countdown_9_addr,
}
local credits<const> = {
	[0]=rom.image_prompt_digit_0_addr, rom.image_prompt_digit_1_addr, rom.image_prompt_digit_2_addr,
	rom.image_prompt_digit_3_addr, rom.image_prompt_digit_4_addr, rom.image_prompt_digit_5_addr,
	rom.image_prompt_digit_6_addr, rom.image_prompt_digit_7_addr, rom.image_prompt_digit_8_addr,
	rom.image_prompt_digit_9_addr,
}
local sparks<const> = {
	[0]=rom.image_spark_0_addr, rom.image_spark_1_addr, rom.image_spark_2_addr,
	rom.image_spark_3_addr, rom.image_spark_4_addr, rom.image_spark_5_addr,
	rom.image_spark_6_addr, rom.image_spark_7_addr,
}
local rounds<const> = {
	rom.image_round_1_addr, rom.image_round_2_addr, rom.image_round_3_addr,
	rom.image_round_4_addr, rom.image_round_5_addr, rom.image_round_6_addr,
	rom.image_round_7_addr,
}
return {
	flags=flags,names=names,countdown=countdown,credits=credits,sparks=sparks,rounds=rounds,
	seats={[0]=rom.image_seat_1_addr,rom.image_seat_2_addr},
	members={[0]=rom.image_member_cursor_1_addr,rom.image_member_cursor_2_addr},
	cursors={[0]=rom.image_team_cursor_1_addr,rom.image_team_cursor_2_addr},
	paired={[0]=rom.image_team_cursor_2_addr,rom.image_team_cursor_pair_addr},
}
