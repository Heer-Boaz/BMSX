local rom<const> = require('bmsx/assets')
local flags<const> = {
	[0]=rom.image_flag_0, rom.image_flag_1, rom.image_flag_2,
	rom.image_flag_3, rom.image_flag_4, rom.image_flag_5,
	rom.image_flag_6, rom.image_flag_7, rom.image_flag_8,
	rom.image_flag_9, rom.image_flag_10, rom.image_flag_11,
	rom.image_flag_12, rom.image_flag_13, rom.image_flag_14,
	rom.image_flag_15, rom.image_flag_16, rom.image_flag_17,
	rom.image_flag_18, rom.image_flag_19, rom.image_flag_20,
	rom.image_flag_21, rom.image_flag_22, rom.image_flag_23,
	rom.image_flag_24, rom.image_flag_25, rom.image_flag_26,
	rom.image_flag_27, rom.image_flag_28, rom.image_flag_29,
	rom.image_flag_30, rom.image_flag_31, rom.image_flag_32,
	rom.image_flag_33, rom.image_flag_34, rom.image_flag_35,
	rom.image_flag_36, rom.image_flag_37, rom.image_flag_38,
	rom.image_flag_39,
}
local names<const> = {
	[0]=rom.image_country_0, rom.image_country_1, rom.image_country_2,
	rom.image_country_3, rom.image_country_4, rom.image_country_5,
	rom.image_country_6, rom.image_country_7, rom.image_country_8,
	rom.image_country_9, rom.image_country_10, rom.image_country_11,
	rom.image_country_12, rom.image_country_13, rom.image_country_14,
	rom.image_country_15, rom.image_country_16, rom.image_country_17,
	rom.image_country_18, rom.image_country_19, rom.image_country_20,
	rom.image_country_21, rom.image_country_22, rom.image_country_23,
	rom.image_country_24, rom.image_country_25, rom.image_country_26,
	rom.image_country_27, rom.image_country_28, rom.image_country_29,
	rom.image_country_30, rom.image_country_31, rom.image_country_32,
	rom.image_country_33, rom.image_country_34, rom.image_country_35,
	rom.image_country_36, rom.image_country_37, rom.image_country_38,
	rom.image_country_39,
}
local countdown<const> = {
	[0]=rom.image_countdown_0, rom.image_countdown_1, rom.image_countdown_2,
	rom.image_countdown_3, rom.image_countdown_4, rom.image_countdown_5,
	rom.image_countdown_6, rom.image_countdown_7, rom.image_countdown_8,
	rom.image_countdown_9,
}
local credits<const> = {
	[0]=rom.image_prompt_digit_0, rom.image_prompt_digit_1, rom.image_prompt_digit_2,
	rom.image_prompt_digit_3, rom.image_prompt_digit_4, rom.image_prompt_digit_5,
	rom.image_prompt_digit_6, rom.image_prompt_digit_7, rom.image_prompt_digit_8,
	rom.image_prompt_digit_9,
}
local sparks<const> = {
	[0]=rom.image_spark_0, rom.image_spark_1, rom.image_spark_2,
	rom.image_spark_3, rom.image_spark_4, rom.image_spark_5,
	rom.image_spark_6, rom.image_spark_7,
}
local rounds<const> = {
	rom.image_round_1, rom.image_round_2, rom.image_round_3,
	rom.image_round_4, rom.image_round_5, rom.image_round_6,
	rom.image_round_7,
}
return {
	flags=flags,names=names,countdown=countdown,credits=credits,sparks=sparks,rounds=rounds,
	seats={[0]=rom.image_seat_1,rom.image_seat_2},
	members={[0]=rom.image_member_cursor_1,rom.image_member_cursor_2},
	cursors={[0]=rom.image_team_cursor_1,rom.image_team_cursor_2},
	paired={[0]=rom.image_team_cursor_2,rom.image_team_cursor_pair},
}
