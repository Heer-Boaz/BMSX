local clock<const> = require('cartlib/clock')
local world<const> = require('cartlib/world/world')
-- Deliver a recorded switch bank to one director, without advancing any
-- other match, the physical inputs, or the renderer.
local step<const> = function(director,buttons)
	director.buttons = buttons
	director.state_machines:update_clock(clock.gameplay)
end

-- The one-credit USA/France reference input (World 1f868 exit RNG 908e).
-- Press both confirmations on the same arcade countdowns, not host deadlines.
local start<const> = function(t,step_idle,start_clock)
	-- Wait for the coin to clear the contact before starting.
	t:press('Digit5',2)
	t:wait_until('credit accepted',function()
		return tournament and tournament.credits==1 and not tournament.selection
	end,100)
	if step_idle then
		-- World USA/France: field $092B has the same low ten bits as
		-- the $052B recording used by the attack and keeper routes.
		local press_at<const> = start_clock or 1027
		t:at_boundary(world.request_mutation_boundary(),30)
		while tournament.clock<press_at do step(tournament,0) end
	else
		t:wait_until('start enabled',function() return tournament:has_tag('await_start') end,40)
	end
	t:press('Digit1',4)
	-- These scenarios test the field. Step idle cabinet ticks without
	-- requiring an intermediate display publication for each; both boards
	-- are exercised at display speed by selection_screen and native replays.
	if step_idle then
		t:at_boundary(world.request_mutation_boundary(),30)
		while tournament.director.current_id~='members' or tournament.current.timer>270 do step(tournament,0) end
	else
		t:wait_until('member confirmation',function() return tournament.director.current_id=='members' and tournament.current.timer<=270 end,570)
	end
	t:press('KeyX',4)
	if step_idle then
		t:at_boundary(world.request_mutation_boundary(),30)
		while tournament.director.current_id~='countries' or tournament.current.timer>484 do step(tournament,0) end
	else
		t:wait_until('team confirmation',function() return tournament.director.current_id=='countries' and tournament.current.timer<=484 end,780)
	end
	t:press('KeyC',4)
	t:wait_until('first field actors',function() return tournament.current~=tournament and tournament.current.tick>=0 end,260)
	assert(tournament.current.cup.country==19 and tournament.current.teams[1].id==6)
end
-- Admit a captured field at the cabinet's playing state without running
-- the selection screens or constructing a throwaway opening fixture.
local playing<const> = function(field, t)
	local session
	if t then
		-- The integration cart already owns the session and its display.
		t:at_boundary(world.request_mutation_boundary(),30)
		session = tournament
	else
		session = world.spawn('session')
	end
	session.current = field
	session.director:transition_to('/playing')
	return session
end

return {start=start, step=step, playing=playing}
