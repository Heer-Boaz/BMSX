local aem<const> = require('cartlib/aem')
local cues<const> = require('audio/field_cues')
local sound<const> = require('game/sound')
local retain_winner<const> = require('game/controls').retain_winner
local portrait<const> = require('game/captain_portrait')
local stands<const> = require('game/stands')
local library<const> = require('cartlib/fsm/library')
local rules<const> = require('rules/penalty_kick')
local score<const> = require('game/score')
local series<const> = require('rules/shootout')
local resting_net<const> = 3
local missed<const>,scored<const> = 2,3
local shooter<const> = require('actors/footballer/penalty_kick')
local motion<const> = require('content/penalty_kick')
local clips<const> = require('content/penalty_presentation')
local camera<const> = require('video/camera')

-- 2D3E8 / 2D41E: each row keeps its own next seat across penalties.
-- An empty row does not advance. On a two-seat cabinet the next
-- eligible seat after P2 wraps to P1.
local select_seat<const> = function(team,pads,next_port)
	if team.count==0 then return nil,next_port end
	local pad<const> = team.count==2 and pads[next_port] or team.first
	return pad,1-pad.port
end

local setup<const> = function(match,shootout)
	for port=0,1 do
		local pad<const> = match.cup.pads[port]
		if pad.actor then portrait.update(match.timelines,pad,'idle') end
	end
	local ball<const> = match.ball
	-- 18E4C owns D2-D4 until the field task wakes. Velocity and
	-- heading are shared; a kick never moves the suspended field ball.
	shootout.x,shootout.y,shootout.z=0x200<<16,0x1080<<16,0
	ball.speed,ball.vz,ball.flags,ball.old_speed,ball.vx,ball.vy=0,0,0,-1,0,0
	-- 18E4C leaves the rotation word intact. Both sides start 18F3C at 1.
	shootout.spin=1
	local first<const> = shootout.single_side or shootout.first_side
	local turn<const> = shootout.kicks&1
	shootout.side=first~turn
	shootout.target,shootout.flight_age=-1,-1
	shootout.resolved=0;shootout.net=resting_net
	shootout.pending_step,shootout.net_step=nil,nil
	-- 2D450 exchanges the selected seats, not the row cursors.
	local top,bottom
	top,match.penalty_top_port=select_seat(match.teams[first],match.cup.pads,match.penalty_top_port)
	bottom,match.penalty_bottom_port=select_seat(match.teams[1-first],match.cup.pads,match.penalty_bottom_port)
	if turn~=0 then top,bottom=bottom,top end
	shootout.taker=top
	shootout.goalkeeper=match.teams[1-shootout.side].goalkeeper
	shootout.goalkeeper:prepare_penalty(bottom)
	shooter.prepare(match,shootout)
	camera.cut(match,32,shootout.kicks==0 and 48 or 0)
	match.tracking.height=128
	if shootout.kicks==0 then match.tracking.angle=0;match.tracking.focal=128 end
	camera.latch(match.tracking)
end
local begin<const> = function(match,side)
	-- 2d368: the lowest participating cabinet port owns the first row.
	local first<const> = match.cup.pads[0].actor and match.cup.pads[0] or match.cup.pads[1]
	local top<const>,bottom<const> = match.teams[first.side],match.teams[1-first.side]
	local shootout<const> = {kicks=0,first_goals=0,second_goals=0,marks={},single_side=side,first_side=first.side,
		first_port=first.port,paired=top.count==2,versus=bottom.first~=nil}
	shootout.director=match.state_machines:get_machine('penalty_sequence')
	match.shootout=shootout;setup(match,shootout)
	match.state_machines:dispatch('penalty_awarded')
end

local advance_scene<const> = function(match)
	match.timelines:advance('penalty_scene')
end

local cut<const> = function(match)
	if match.shootout.kicks~=0 then return end
	aem.stop('reactions')
	stands.silence()
	stands.start(stands.ambience)
end

local line_up<const> = function(match)
	local kick<const> = match.shootout
	if kick.kicks==0 then return '/opening' end
	setup(match,kick)
	return '/next_pair'
end

local ready<const> = function(match)
	match.scroll_y=48
	shooter.meter(match,match.shootout)
	return '/aim'
end

local present_pair<const> = function(match)
	-- The first meter sample and last camera turn coincide.
	match.timelines:advance('penalty_scene')
	match.timelines:advance('penalty_motion')
end

local aim<const> = function(match)
	local kick<const> = match.shootout
	if not kick.locked then
		shooter.meter(match,kick)
		match.timelines:advance('penalty_scene')
	elseif kick.timer==0 then
		-- 18578–18596: only the first locked turn, never during the run-up.
		kick.timer=-1
		if kick.power==rules.full_power then match:emit('penalty_full_power') end
	end
	-- The taker finishes the current sway before the run-up.
	if match.timelines:advance('penalty_motion').wrapped and kick.locked then
		return '/attempt'
	end
end

local attempt<const> = function(match)
	local shootout<const>,ball<const> = match.shootout,match.ball
	if shootout.motion.playing then match.timelines:advance('penalty_motion') end
	if shootout.flight_age<0 then return end
	local tick<const> = (match.field_clock+match.tick)&65535
	shootout.goalkeeper:defend_penalty(match,shootout,tick)
	clips.follow_shot(match,shootout)
	if shootout.y >>> 16<=0x300 then
		shootout.resolved=scored
		shootout.net=shootout.target
		sound.play(cues.net_impact) -- 18ec6
	else
		ball:advance_flight(shootout,tick)
		if shootout.z >>> 16==0 then ball.speed=ball.speed>>1 end
		if shootout.goalkeeper:try_save_penalty(shootout) or (ball.speed==0 and shootout.z >>> 16==0) then
			shootout.resolved=missed
		end
	end
	shootout.flight_age=shootout.flight_age+1
	if shootout.resolved==scored then return '/goal' end
	if shootout.resolved==missed then return '/miss' end
end

-- 19552 / 2CD5C: the crowd and shootout board react at impact.
local verdict<const> = function(match)
	local kick<const> = match.shootout
	local goal<const> = kick.resolved==scored
	-- 18788 samples the result after the last drawing of the run.
	if not goal then kick.miss_reaction=61+kick.motion.last_frame-kick.motion.head end
	local keeper_pad<const> = kick.goalkeeper.penalty.controller
	if kick.power<=rules.weak_power then
		if stands.weak_penalty then match:emit('crowd_weak_penalty') end
	elseif (kick.taker and not keeper_pad and not goal) or (keeper_pad and not kick.taker and goal) then
		if stands.setback then match:emit('crowd_setback') end
	else stands.start(stands.applause) end

	if not kick.single_side then series.record(kick,goal) end
end

local follow_through<const> = function(match)
	local kick<const> = match.shootout
	-- Finish the follow-through and keeper landing even after a save.
	if kick.motion.playing then match.timelines:advance('penalty_motion') end
	match.timelines:advance('penalty_scene')
	local tick<const> = (match.field_clock+match.tick)&65535
	local released<const> = kick.resolved==scored and kick.net==resting_net
	local stance<const> = kick.goalkeeper.penalty
	if not released or stance.takeoff~=0 then
		kick.goalkeeper:defend_penalty(match,kick,tick)
	end
	-- 18EA4 / 18EB8: zero ground speed settles the verdict, not the
	-- bounce. Only a catch removes the ball from the flight task.
	local ball<const> = match.ball
	if released or (kick.resolved==missed and not stance.saved and (ball.vz~=0 or kick.z~=0)) then
		ball:advance_flight(kick,tick)
	end
	clips.follow_shot(match,kick)
	kick.flight_age=kick.flight_age+1
end

-- 2ca30 / 19168: a single penalty returns to regulation, not the series.
local fade_field<const> = function(match)
	if match.shootout.single_side then
		aem.stop('cheer')
		aem.fade('music')
	end
end

local after_attempt<const> = function(match)
	local kick<const> = match.shootout
	if kick.single_side then
		aem.stop('music')
		stands.resume()
		kick.finished=true
		return '/idle'
	end
	if series.complete(kick) then return '/verdict' end
	return '/change_ends'
end

local announce<const> = function(match)
	local kick<const> = match.shootout
	if not kick.winning_side then return end
	retain_winner(match,kick.winning_side)
	aem.fade('music')
end

local final_whistle<const> = function(match)
	aem.stop('terrace')
	aem.stop('cheer')
	if not match.shootout.winning_side then
		retain_winner(match,nil)
		return '/leave_series'
	end
end

local register<const> = function()
	library.register('penalty_sequence',{
		initial='idle',
		on={penalty_awarded='/change_ends'},
		timelines={penalty_motion={def=motion.stance,autoplay=false}},
		states={
			idle={},
			change_ends={
				timelines={penalty_scene={
					def=clips.change_ends, on_finished=line_up,
					play_options=function(match)
						local kick<const> = match.shootout
						if kick.kicks==0 and not kick.single_side then return clips.paid_entry end
					end,
				}},
				listen={penalty_cut=cut},
				update=advance_scene,
			},
			opening={
				timelines={penalty_scene={def=clips.opening,on_finished=ready}},
				update=present_pair,
			},
			next_pair={
				timelines={penalty_scene={def=clips.next_pair,on_finished=ready}},
				update=present_pair,
			},
			aim={
				timelines={penalty_scene={def=clips.prompts}},
				update=aim,
			},
			attempt={
				-- The follow-through can outlast the ball flight.
				timelines={penalty_motion={def=motion.run,stop_on_exit=false}},
				listen={penalty_contact=shooter.strike},
				update=attempt,
			},
			goal={
				entering_state=verdict,
				timelines={penalty_scene={
					def=clips.goal, on_finished=after_attempt,
					play_options=function(match)
						if not match.shootout.single_side then return clips.series_goal end
					end,
				}},
				listen={
					release_penalty_net=function(match)
						local kick<const> = match.shootout
						-- 2CA42 → 1914A → 19316: only now does a regulation
						-- goal appear on the scoreboard and the taker's record.
						if kick.single_side then score.credit(match.score,kick.single_side,kick.taker) end
						-- 18ee4/85ee: reflect across the goal line. Preserve the
						-- vertical velocity and the fractional contact position.
						local ball<const> = match.ball
						ball:reflect_y()
						ball.speed=ball.speed>>2
						kick.net=resting_net
						-- 1900c: follow a human scorer, otherwise return to
						-- the keeper's actual dive, not the ball's corner.
						if kick.taker then
							kick.pan_x,kick.pan_y=32,224
						else
							local dive<const> = kick.goalkeeper.penalty.dive_direction
							kick.pan_x,kick.pan_y=dive==2 and 96 or (dive==1 and -32 or 32),48
						end
						fade_field(match)
					end,
				},
				update=follow_through,
			},
			miss={
				entering_state=verdict,
				timelines={penalty_scene={
					def=clips.miss, on_finished=after_attempt,
					play_options=function(match)
						if not match.shootout.single_side then return clips.series_miss end
					end,
				}},
				listen={
					penalty_fade=fade_field,
					penalty_miss_pan=function(match)
						-- 19068: a human keeper stays in view after a save.
						local kick<const> = match.shootout
						if not kick.goalkeeper.penalty.controller then kick.pan_x,kick.pan_y=32,224 end
					end,
				},
				update=follow_through,
			},
			verdict={
				entering_state=announce,
				timelines={penalty_scene={def=clips.verdict,on_finished='/leave_series'}},
				listen={penalty_whistle=final_whistle},
				update=advance_scene,
			},
			leave_series={
				entering_state=function() aem.stop('music') end,
				update=function(match)
					match.shootout.finished=true
					return '/idle'
				end,
			},
		},
	})
end

local advance<const> = function(match)
	local kick<const> = match.shootout
	-- 2d186 / 2d236: from the turn after lock, drop the prompt and
	-- blink only a maximum shot. The strike keeps its latched power.
	if kick.locked then
		kick.show_prompts=false
		kick.fill=kick.power==rules.full_power and kick.fill~=0 and 0 or kick.power
	end
	-- 2ce64 submits PF3 before the ball task pans. In the opening
	-- 2d2b6 changes scroll before submitting the net instead.
	if kick.flight_age>=0 then
		clips.project_net(match.tracking,kick)
		camera.advance_scroll(match)
	else
		camera.advance_scroll(match)
		clips.project_net(match.tracking,kick)
	end
	kick.director:update()
	-- 18E98 precedes 18F3C. The penalty ball keeps spinning even while
	-- the net holds its position, until 18EE4 sends it back at quarter speed.
	if kick.flight_age>=0 then kick.spin=(kick.spin+match.ball.speed)&65535 end
	return kick.finished
end

return {register=register,begin=begin,advance=advance,scored=scored}
