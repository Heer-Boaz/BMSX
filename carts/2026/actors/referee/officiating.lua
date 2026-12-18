local weight<const> = require('rules/highlights')
local held<const> = require('rules/ball_flags').held
local publish<const> = require('video/camera').publish_official
local library<const> = require('cartlib/fsm/library')
local poses<const> = require('content/referee_poses')
local movement<const> = require('actors/referee/movement')
local info<const> = require('game/player_info')

local face_line<const> = function(self)
	if not self.scene.members.match:has_tag('boundary_restart') then return movement.observe(self) end
	if self.facing==self.aim then return '/point' end
	movement.turn(self,8)
end

local check_restart<const> = function(self)
	if not self.scene.members.match:has_tag('boundary_restart') then return movement.observe(self) end
	self.check_in=8
end

local brake<const> = function(self)
	local drag<const> = self.vx >>> 3
	if drag==0 then publish(self);return self.backward and '/stagger' or '/recover' end
	self.vx=self.vx-drag
	self.x=self.x+(self.vx<<16)
end

-- 21266 / 2147e: even a stationary pose updates the fractional position
-- for the next field turn. On completion the new gait publishes instead.
local hold_pose<const> = function(id)
	return function(self)
		if not self.timelines:advance(id).ended then publish(self) end
	end
end

local line_up<const> = function(self)
	self.x,self.y,self.facing=0,0x1000<<16,192
	self.appearance,self.busy='standing',true
end

local whistle<const> = function(self)
	self.timelines:advance('whistle')
end

-- 209cc: inspect possession and speed on the referee's turn.
local contact<const> = function(self)
	local match<const> = self.scene.members.match
	local ball<const> = match.ball
	if ball.flags&held~=0 or ball.speed<33 then
		if (self.facing-ball.heading+64)&255<128 then return '/evade' end
		self.vx=-13 -- 2117C: direct impact from behind
		return '/stumble'
	end
	self:emit('official_hit')
	if match.owner.captain then
		match.highlight=weight.impact
		return '/fall'
	end
	return '/spin'
end

local sidestep<const> = function(self)
	self.appearance='sidestep'
	self.facing=(self.facing+64)&128
end
local drift<const> = function(self)
	if not self.timelines:advance('balance').ended then self.x=self.x+(self.vx<<16) end
end

-- One turn per field slot. Requests made by a later task change the
-- assignment now but do not move the official until his next turn.
local register<const> = function()
	library.register('officiating',{
		initial='lineup',
		-- 17F90 wakes the official even if an invasion took him away from the card.
		on={
			line_up='/lineup',keeper_restart='/keeper_restart',pursue_invader='/pursuit',invader_surprise='/startled',
			ball_contact='/contact',goal='/called_to_centre',ball_out='/called_to_line',
			protest_started='/called_to_protest',
			foul_seen='/await_decision',free_kick_ready='/called_to_kick',restart_ready='/return_to_play',
		},
		timelines={whistle={def=poses.whistle,autoplay=false}},
		states={
			called_to_centre={update=function() return '/run_to_centre' end},
			run_to_centre=movement.run_to_centre,
			lineup={
				entering_state=line_up,
				on={opening_signal='/kickoff'},
			},
			-- 191F2 / 20BC8: task 28 starts two turns after the field cut.
			-- The keeper is already free to distribute during the signal.
			keeper_restart={
				entering_state=line_up,
				timelines={whistle={def=poses.service_wait,on_finished='/kickoff'}},
				update=whistle,
			},
			kickoff={
				entering_state=function(self) self.appearance='whistle' end,
				timelines={whistle={play_options={snap_to_start=false},on_finished=movement.observe}},
				update=whistle,
			},
			watch=movement.watch, turn_to_ball=movement.turn_to_ball, follow=movement.follow,
			gesture={
				entering_state=function(self)
					self.appearance='gesture'
					self.facing=self.facing<128 and 64 or 192
					publish(self)
				end,
				timelines={gesture={def=poses.gesture,on_finished=movement.observe}},
				update=hold_pose('gesture'),
			},
			contact={entering_state=function(self) self.busy=true end,update=contact},
			spin={
				entering_state=function(self)
					self.appearance='spin'
					self.spin_start=((self.facing+16)>>5)&7
					self.spin_step=(self.facing+64)&128==0 and 1 or -1
				end,
				timelines={balance={def=poses.spin,on_finished='/dizzy'}},
				update=hold_pose('balance'),
			},
			dizzy={
				entering_state=function(self)
					self.pose,self.turn_in=0,4
					self.vx=0 -- 2134A enters 21180 without sideways momentum
					self.facing=self.spin_step==1 and 128 or 0
				end,
				update=function(self)
					self.turn_in=self.turn_in-1
					if self.turn_in==0 then
						self.pose=self.pose+1
						if (self.spin_start+self.pose*self.spin_step)&7==self.facing>>5 then return '/stumble' end
						self.turn_in=5
					end
					publish(self)
				end,
			},
			fall={
				entering_state=function(self) sidestep(self);self.appearance='fall' end,
				timelines={balance={def=poses.fall,on_finished='/stand'}},
				update=hold_pose('balance'),
			},
			stand={
				entering_state=sidestep,
				timelines={balance={def=poses.stand,on_finished=movement.observe}},
				update=hold_pose('balance'),
			},
			evade={
				entering_state=function(self)
					sidestep(self)
					self.backward=false
					self.vx=self.facing==0 and 13 or -13
					self.x=self.x+(self.vx<<16)
				end,
				timelines={balance={def=poses.evade,on_finished='/brake'}},
				update=drift,
			},
			stumble={
				entering_state=function(self)
					sidestep(self)
					self.backward=true
					if self.facing==128 then self.vx=-self.vx end
					self.x=self.x+(self.vx<<16)
				end,
				timelines={balance={def=poses.stumble,on_finished='/brake'}},
				update=drift,
			},
			brake={entering_state=brake,update=brake},
			stagger={
				timelines={balance={def=poses.stagger,on_finished=movement.observe}},
				update=hold_pose('balance'),
			},
			recover={
				timelines={balance={def=poses.regain_balance,on_finished=movement.observe}},
				update=hold_pose('balance'),
			},
			pursuit={
				entering_state=function(self) self.busy,self.appearance,self.cycle,self.stride,self.steps_left=true,'running',0,0,-1 end,
				update=movement.chase,
			},
			wait_for_invader={entering_state=movement.wait_for_invader,update=movement.wait_for_invader},
			escort={
				entering_state=function(self)
					self.scene.members.match.state_machines:dispatch('invader_reached')
					-- 20FB0 and 20FDE both advance the phase on this turn.
					self.appearance,self.check_in='running',1
					return movement.escort(self)
				end,
				update=movement.escort,
			},
			watch_invader={entering_state=function(self) self.appearance='standing';publish(self) end},
			startled={update=function() return '/surprise' end},
			surprise={
				entering_state=function(self)
					self.appearance,self.backward='surprise',true
					-- 211E6 adds the integer part of the pursuit velocity.
					self.vx=self.vx >>> 16
				end,
				timelines={balance={def=poses.surprise,on_finished=movement.observe}},
				update=hold_pose('balance'),
			},
			called_to_line={
				update=function(self)
					-- 20A9C / 20AE4: signal the throw or corner before running.
					self:emit('blow_whistle')
					return '/run_to_line'
				end,
			},
			run_to_line=movement.run_to_line,
			face_line={
				entering_state=function(self)
					self.appearance='standing'
					self.aim=self.y >>> 16>=0xe80 and 192 or 64
					return face_line(self)
				end,
				update=face_line,
			},
			point={
				entering_state=function(self) self.appearance='point' end,
				timelines={point={def=poses.point,on_finished='/hold_signal'}},
				update=function(self) self.timelines:advance('point') end,
			},
			hold_signal={
				entering_state=check_restart,
				update=function(self)
					self.check_in=self.check_in-1
					if self.check_in==0 then return check_restart(self) end
				end,
			},
			await_decision={on={card_decided='/called_to_card'}},
			called_to_card={update=function() return '/foul_whistle' end},
			foul_whistle={
				entering_state=function(self)
					self.facing=self.scene.members.match.set_piece.heading
					self.appearance='whistle'
				end,
				timelines={whistle={on_finished='/run_to_offender'}},
				update=whistle,
			},
			run_to_offender=movement.run_to_offender,
			raise_card={
				entering_state=function(self)
					local match<const> = self.scene.members.match
					local restart<const> = match.set_piece
					self.facing=restart.offender.y>=self.y >>> 16 and 64 or 192
					self.appearance='card'
					restart.raised=true
					info.publish(match,restart.offender) -- 20986: not at the foul decision
				end,
				timelines={card={def=poses.card,on_finished='/await_restart'}},
				update=function(self) self.timelines:advance('card') end,
			},
			await_restart={
				entering_state=function(self) self.appearance='standing' end,
			},
			called_to_protest={update=function() return '/answer_protest' end},
			answer_protest={
				entering_state=function(self) self.appearance='protest' end,
				timelines={balance={def=poses.protest}},
				update=hold_pose('balance'),
			},
			called_to_kick={update=function() return '/run_to_free_kick' end},
			run_to_free_kick=movement.run_to_free_kick,
			observe={entering_state=movement.observe},
			return_to_play={update=movement.observe},
		},
	})
end

return {register=register}
