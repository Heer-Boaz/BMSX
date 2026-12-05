return {
	kind = 'integration',
	tests = {
		boot_victim_lands_recovers_and_accepts_restart = function(t)
			t:wait_until('lying after the fall', function()
				return powergoal ~= nil and powergoal.boundary == 0x16c42
			end, 140)
			local old<const> = powergoal
			assert(old.actor.height == 0 and old.actor.speed == 0)
			t:wait_until('return to player initialization', function()
				return old.boundary == 0x14ba8
			end, 230)
			assert(old.actor.x == 0x1c18 and old.actor.y == 0xb53)
			assert(old.actor.flags == 1 and old.actor.pending == 0 and old.actor.rise_pose == 24)
			t:press('AltRight', 1)
			t:wait_until('newly entered victim slot', function()
				return powergoal ~= old and powergoal.boundary == 0x16d7e
			end, 40)
			assert(powergoal.actor.pending == 8)
		end,
	},
}
