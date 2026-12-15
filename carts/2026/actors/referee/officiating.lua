local library<const> = require('cartlib/fsm/library')
local phase<const> = require('rules/match_phase')
local poses<const> = require('content/referee_poses')
local movement<const> = require('actors/referee/movement')
local info<const> = require('game/player_info')

local face_line<const> = function(self)
	if self.scene.members.match.phase~=phase.ball_out then return movement.observe(self) end
	if self.facing==self.aim then return '/point' end
	movement.turn(self,8)
end

local check_restart<const> = function(self)
	if self.scene.members.match.phase~=phase.ball_out then return movement.observe(self) end
	self.check_in=8
end

local brake<const> = function(self)
	local drag<const> = self.vx//8
	if drag==0 then return '/recover' end
	self.vx=self.vx-drag
	self.x=self.x+(self.vx<<16)
end

local whistle<const> = function(self)
	self.timelines:advance('whistle')
end

-- One turn per field slot. Requests made by a later task change the
-- assignment now but do not move the official until his next turn.
local register<const> = function()
	library.register('officiating',{
		initial='lineup',
		on={ball_out='/called_to_line',foul_seen='/await_decision'},
		timelines={whistle={def=poses.whistle,autoplay=false}},
		states={
			lineup={on={opening_signal='/kickoff'}},
			kickoff={
				entering_state=function(self) self.appearance='whistle' end,
				-- The signal arrives before this turn's referee slot.
				timelines={whistle={play_options={snap_to_start=false},on_finished=movement.observe}},
				update=whistle,
			},
			watch=movement.watch, turn_to_ball=movement.turn_to_ball, follow=movement.follow,
			gesture={
				entering_state=function(self)
					self.appearance='gesture'
					self.facing=self.facing<128 and 64 or 192
				end,
				timelines={gesture={def=poses.gesture,on_finished=movement.observe}},
				update=function(self) self.timelines:advance('gesture') end,
			},
			evade={
				entering_state=function(self)
					self.appearance='sidestep'
					self.facing=(self.facing+64)&128
					self.vx=self.facing==0 and 13 or -13
					self.x=self.x+(self.vx<<16)
				end,
				timelines={evade={def=poses.evade,on_finished='/brake'}},
				update=function(self)
					if not self.timelines:advance('evade').ended then self.x=self.x+(self.vx<<16) end
				end,
			},
			brake={entering_state=brake,update=brake},
			recover={
				timelines={recover={def=poses.regain_balance,on_finished=movement.observe}},
				update=function(self) self.timelines:advance('recover') end,
			},
			called_to_line={update=function() return '/run_to_line' end},
			run_to_line=movement.run_to_line,
			face_line={
				entering_state=function(self)
					self.appearance='standing'
					self.aim=self.y//65536>=0xe80 and 192 or 64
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
					self.facing=restart.offender.y>=self.y//65536 and 64 or 192
					self.appearance='card'
					restart.raised=true
					info.publish(match,restart.offender) -- 20986: not at the foul decision
				end,
				timelines={card={def=poses.card,on_finished='/await_restart'}},
				update=function(self) self.timelines:advance('card') end,
			},
			await_restart={
				entering_state=function(self) self.appearance='standing' end,
				on={restart_ready='/return_to_play'},
			},
			return_to_play={update=movement.observe},
		},
	})
end

return {register=register}
