return {
	kind = 'integration',
	tests = {
		kickoff_and_human_possession = function(t)
			t:wait_until('live kick off',function() return powergoal ~= nil and powergoal.phase == 'kickoff' end,160)
			assert(powergoal.ball.x == 0 and powergoal.ball.y == 0x1000 and powergoal.ball.owner.slot == 0)
			t:wait_until('kick reaches a teammate',function() return powergoal.phase == 'play' and (powergoal.ball.flags & 0x8000) ~= 0 end,100)
			local a<const> = powergoal.ball.owner
			assert(a.side == 0 and a.slot == 1)
			local before<const> = (a.x ~ 32768)-32768
			t:down('ArrowRight')
			t:wait_until('actual owner dribbles right',function()
				return powergoal.selected == a and (powergoal.ball.flags & 0x8000) ~= 0 and powergoal.ball.owner == a and (a.x ~ 32768)-32768 < before-280
			end,75)
			t:down('KeyC')
			t:wait_ticks(2)
			t:up('KeyC')
			t:wait_until('pass has left the player',function() return (powergoal.ball.flags & 0x8000) == 0 and powergoal.ball.owner == a and powergoal.ball.flight >= 0 end,24)
			assert(powergoal.ball.vz ~= 0 and powergoal.ball.speed == 30)
			t:up('ArrowRight')
		end,
		reception_and_a_cpu_tackle_in_an_unedited_match = function(t)
			t:wait_until('first teammate controls the pass',function()
				return powergoal ~= nil and powergoal.phase == 'play' and powergoal.ball.owner.action == 0x16a74
			end,180)
			local a<const> = powergoal.ball.owner
			assert(a.side == 0 and a.slot == 1 and (powergoal.ball.flags & 0x8800) == 0x8800)
			t:wait_until('defender wins the ball and tackles this receiver',function()
				return a.action == 0x16b34 and a.attacker.side == 1 and powergoal.ball.owner == a.attacker
			end,240)
			t:wait_until('knocked into the air',function() return a.height > 32 end,25)
			t:wait_until('on the ground',function() return a.action == 0x16c42 and a.height == 0 end,80)
			t:wait_until('gets up',function() return a.action == 0x1734e end,80)
			t:wait_until('back in the match',function() return a.action == 0 and a.pending == 0 end,80)
		end,
		goal_from_the_opening_with_physical_controls = function(t)
			t:wait_until('players ready for kick off',function() return powergoal ~= nil and powergoal.phase == 'kickoff' end,180)
			t:down('ArrowRight')
			t:wait_until('dribbling from the centre',function() return powergoal.tick >= 33 end,160)
			t:down('ArrowDown')
			t:wait_until('running into space',function() return powergoal.tick >= 94 end,90)
			t:up('ArrowDown')
			t:wait_until('past the defender',function() return powergoal.tick >= 176 end,110)
			t:down('ArrowUp')
			t:wait_until('back inside shooting angle',function() return powergoal.tick >= 224 end,60)
			t:up('ArrowUp')
			t:down('KeyX')
			t:wait_until('charged shot left the boot',function() return (powergoal.ball.flags & 0x1000) ~= 0 and (powergoal.ball.flags & 0x8000) == 0 end,40)
			t:up('KeyX')
			t:up('ArrowRight')
			t:wait_until('ball crossed the goal plane',function() return powergoal.phase == 'goal' end,90)
			assert(powergoal.ball.x > 0x8000 and powergoal.score[0] == 1 and powergoal.score[1] == 0)
			t:wait_until('conceding team takes the kick off',function() return powergoal.phase == 'kickoff' end,110)
			assert((powergoal.ball.flags & 0x8000) ~= 0 and powergoal.ball.owner.side == 1 and powergoal.ball.x == 0 and powergoal.ball.y == 0x1000)
			t:wait_until('second kick off back in play',function() return powergoal.phase == 'play' end,30)
			assert(powergoal.score[0] == 1)
		end,
	},
}
