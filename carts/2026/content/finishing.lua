module<const>
-- CPU shot selection. Positions are field units; angles use 256 per turn.
return {
	goal_depth=0x1ac0, upper_target=0xbfc, lower_target=0x1004,
	keeper_top=0xd00, keeper_bottom=0xf00, centre_line=0xe80,
	central_top=0x800, central_bottom=0x1200,
	cover_angle=16, close_range=0x400,
	first_time_depth=0x1380, shoot_from=112, -- in each 128-turn cycle
	-- Directional bonuses to the first-touch window on a rebound.
	-- The two ends of the pitch deliberately play differently.
	westward=16, northward=8, steep=4,
}
