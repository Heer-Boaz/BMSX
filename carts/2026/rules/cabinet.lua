-- Operator settings, World 2.2O factory values. WITH enables the
-- points board at restarts; WITHOUT uses button C for stamina bursts.
-- 1acca: pitch invasion points per stoppage (0, 1 or 2).
-- 1F514: 60, 90 or 120 seconds for each paid seat.
-- 3B14 / 6022: service start round (1 through 7); the cup still ends at 7.
-- 3CD2: with bit 2 clear the winner of a versus game keeps playing.
return {
	special_menu=false,difficulty=1,invader_rate=0,
	seconds_per_credit=90,winner_stays=false,first_round=1,
}
