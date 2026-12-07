module<const>
-- The cabinet's negative title/selection states are separate. A match always
-- begins with the line-up and first kick-off, not with the ball in open play.
return {
	field_entry = 0, open_play = 1, goal_celebration = 2,
	ball_out = 3, keeper_possession = 4, full_time = 5, foul = 6,
	regulation_penalty = 7, super_shot_cutaway = 8, keeper_impact = 9,
}
