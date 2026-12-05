local apu_active_mask<const>: *word = 0x08000190

return {
	kind = 'integration',
	tests = {
		boot_victim_lands_recovers_and_accepts_restart = function(t)
			t:wait_until('landing issued to the physical APU', function()
				return powergoal ~= nil and powergoal.boundary == 0x16d7e and (*apu_active_mask & 1) ~= 0
			end, 90)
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
		right_start_enters_the_human_action_and_reaches_its_caller = function(t)
			t:wait_until('victim reached player initialization', function()
				return powergoal ~= nil and powergoal.boundary == 0x14ba8
			end, 250)
			t:down('ArrowRight')
			t:press('AltRight', 1)
			t:wait_until('selected possession action', function()
				return powergoal.boundary == 0x15eb4
			end, 30)
			t:up('ArrowRight')
			t:wait_until('two simultaneous entry sound slots', function()
				return (*apu_active_mask & 3) == 3
			end, 12)
			t:wait_until('landing sound overlaps the two entry slots', function()
				return (*apu_active_mask & 7) == 7
			end, 60)
			assert(powergoal.actor.address == 0x4125c8 and powergoal.actor.selection == 0)
			t:wait_until('RTS to the caller of 14c18', function()
				return powergoal.boundary == 0x14c10
			end, 70)
			assert(powergoal.ball.z == 0 and (powergoal.ball.flags & 0x800) == 0)
		end,
	},
}
