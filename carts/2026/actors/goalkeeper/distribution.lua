local timeline<const> = require('cartlib/timeline/timeline')
local clock<const> = require('cartlib/timeline/clock_source')
local animation<const> = require('actors/goalkeeper/animation')
local ball_flags<const> = require('rules/ball_flags')
local state<const> = require('actors/goalkeeper/states')
local kit<const> = require('content/goalkeeper_poses')
local cues<const> = require('audio/field_cues')
local stands<const> = require('game/stands')
local set_piece<const> = require('game/set_piece')
local whistle<const> = require('game/set_piece_actor').whistle
local sound<const> = require('game/sound')
local geo<const> = require('game/geometry')
local motion<const> = require('actors/goalkeeper/movement')
local rng<const> = require('game/random').advance
local possession<const> = require('services/possession')
local kick<const> = require('game/kick')
local pose<const> = require('actors/goalkeeper/catch_pose')
local show_pair<const> = require('actors/footballer/ball_pose').show
local strips<const> = require('content/goalkeeper_actions')
local layers<const>: *u8 = pose.orders
local directions<const>: *u8 = pose.orders+114

-- 1217e, 123b2, 124de: this task survives the suspension of the regular
-- ball task. A held composite is NOT a second ball following the keeper.

local slide<const> = function(goalkeeper,ball)
	goalkeeper.vx,goalkeeper.vy=geo.vector(ball.heading,ball.speed)
	motion.step(goalkeeper,goalkeeper.vx,goalkeeper.vy)
	if not motion.in_penalty_area(goalkeeper.x,goalkeeper.y) then ball.speed=0;motion.stay_in_penalty_area(goalkeeper) end
	local decay<const> = ball.speed>>3
	ball.speed=decay~=0 and ball.speed-decay or 0
end

-- 12854 and 128dc: A drops then kicks, B throws. The CPU chooses
-- straight or diagonal with one word. Straight up/down is biased away
-- from the goal by exactly one octant for the human goalie's team.
local choose_delivery<const> = function(match,goalkeeper,by_hand)
	local delivery_heading
	if goalkeeper.control then
		delivery_heading=directions[goalkeeper.command&15]
		if delivery_heading==255 then delivery_heading=goalkeeper.side==0 and 128 or 0
		elseif delivery_heading==64 or delivery_heading==192 then delivery_heading=delivery_heading+((delivery_heading==64)==(goalkeeper.side==0) and 32 or -32) end
	else
		local direction_roll<const> = rng(match)&3
		local bias<const> = direction_roll==0 and 32 or (direction_roll==3 and -32 or 0)
		delivery_heading=goalkeeper.side==0 and (128+bias) or (-bias)&255
	end
	local ball<const> = match.ball
	ball.parked=true
	goalkeeper.facing,goalkeeper.gait=delivery_heading,goalkeeper.timeout&65535
	if by_hand then return '/service/throw_windup' end
	ball.flags=(ball.flags|ball_flags.reentering) & ball_flags.clear_end_plane
	goalkeeper.vx,goalkeeper.vy=geo.vector(delivery_heading,goalkeeper.walk)
	return '/service/punt_hold'
end

local deliver<const> = function(match,goalkeeper,delivery)
	local dx<const>,dy<const> = geo.vector(goalkeeper.facing,delivery.range)
	kick.pass_to(match,goalkeeper,goalkeeper.x+(dx >>> 16),math.max(0x400,math.min(0x1600,goalkeeper.y+(dy >>> 16))),delivery.speed)
end

-- Ball contact is posted after the keeper's turn. Sample height and park
-- the ball only on the following keeper turn, not at notification time.
local collect<const> = function(self)
	local match<const> = self.scene.members.match
	local ball<const> = match.ball
	sound.play(cues.keeper_catch)
	local powered<const> = ball.flags&ball_flags.power_mask~=0
	if not powered then motion.stay_in_penalty_area(self) end
	-- 121AC / 122F4: securing the ball is a second touch after pickup.
	possession.claim(match,self)
	ball.parked=true
	ball.speed=ball.speed >>> 1
	local octant<const> = ((self.facing+16)&255)>>5
	if powered or (((ball.z >>> 16)-self.z)&65535)>128 then
		ball.flags=ball.flags & ball_flags.clear_power
		self:emit('keeper_high_catch')
		self.flash=15
		self.base=kit.high_catch+6*octant
		return '/service/high_slide'
	end
	self.base=kit.reaching_catch+15*octant
	return '/service/low_slide'
end

local high_pose<const> = function(self)
	self.graphic,self.plain=self.base,6
	self.layer2=(((self.facing-48)&255)<32) and 0 or self.base+1
end

local high_slide<const> = function(self)
	slide(self,self.scene.members.match.ball)
	high_pose(self)
end

local low_pose<const> = function(self,stage)
	if stage==0 then self.graphic=self.base;return end
	local octant<const> = ((self.facing+16)&255)>>5
	show_pair(self,self.base+stage,self.base+stage+7,layers[octant*7+stage-1])
end

local turn_pose<const> = function(self,tick)
	-- 12422 writes the low byte, 12434 adds to the word. Turning
	-- through north can leave 0100 until the wait for input begins.
	local target<const> = self.side==0 and 128 or 0
	local start<const> = self.turn_origin
	local delta<const> = ((target-start+128)&255)-128
	local steps<const> = math.abs(delta)>>3
	local heading<const> = (start+math.min(tick+1,steps)*(delta>0 and 8 or -8))&65535
	self.facing=tick>=steps and (heading&0xff00)|target or heading
	local octant<const> = (self.facing>>5)&7
	self.graphic,self.plain=kit.turning_with_ball+octant,1
	self.layer2=kit.ready_outer_layer+octant
	self.layer3=(octant>=4 and kit.ready_layers or kit.held_ball_layer)+octant
	self.layer4=(octant>=4 and kit.held_ball_layer or kit.ready_layers)+octant
end

local prepare_delivery<const> = function(self)
	local match<const> = self.scene.members.match
	self.facing=self.side==0 and 128 or 0
	match.tracking.offset_x,match.tracking.offset_y=self.side==0 and -104 or 104,0
	self.timeout=239
	if not self.control then self.timeout=self.timeout-60-(rng(match)&63) end
	if (match.tick+match.field_clock)&1~=0 then
		match.ball.heading=self.facing
		self.base=self.side==0 and kit.bounce_west or kit.bounce_east
		return '/service/bounce_start'
	end
	self.idle_frame,self.idle_left=0,30
	self.base=self.side==0 and kit.wait_west or kit.wait_east
	return '/service/wait_for_input'
end

local poll<const> = function(self)
	local match<const> = self.scene.members.match
	self.timeout=self.timeout-1
	if match:has_tag('await_restart_call') then return end
	-- 12648: the keeper's own clock runs past zero while choosing.
	if match.order_time>0 then return end
	local command<const> = self.control and self.last_command or 63
	if self.timeout<0 then return choose_delivery(match,self,not self.control and ((match.tick+match.field_clock)&1)~=0) end
	if command&16==0 then return choose_delivery(match,self,false) end
	if command&32==0 then return choose_delivery(match,self,true) end
end

local wait_for_input<const> = function(self)
	-- 126F6 precedes 12706 even if this poll releases the ball.
	if self.idle_left==0 then
		self.idle_frame=(self.idle_frame&3)+1
		local roll<const> = rng(self.scene.members.match)&7
		self.idle_left=5+(roll==0 and 14 or roll)
	end
	local choice<const> = poll(self)
	if choice then return choice end
	local body<const> = self.base+self.idle_frame
	show_pair(self,body,body+5,1)
	self.idle_left=self.idle_left-1
end

local bounce_pose<const> = function(self,offset)
	local body<const> = self.base+offset
	show_pair(self,body,body+4,1)
end

local bounce_turn<const> = function(self)
	local choice<const> = poll(self)
	if choice then return choice end
	self.timelines:advance('handling')
end

local drop_bounce<const> = function(self)
	local ball<const> = self.scene.members.match.ball
	ball.x=((self.x+(self.side==0 and -120 or 120))<<16)|(ball.x&65535)
	ball.y=(self.y<<16)|(ball.y&65535)
	ball.z=(256<<16)|(ball.z&65535)
	ball.speed,ball.vz,ball.parked=0,-0x100000,false
	self.graphic=self.base+2
end

local catch_bounce<const> = function(self)
	local choice<const> = poll(self)
	if choice then return choice end
	local ball<const> = self.scene.members.match.ball
	if ball.vz>0 and ball.z >>> 16>=192 then
		-- 12642: catching enters a new wait and polls again this turn.
		ball.parked=true
		return '/service/bounce_repeat'
	end
	if ball.z >>> 16==0 then
		ball.vz=0x200000
		self:emit('keeper_bounce')
	end
	self.graphic=self.base+(ball.z >>> 16<160 and 3 or 2)
end

local winding_up<const> = function(self,stage)
	local octant<const> = self.facing>>5
	local body<const> = kit.throw+octant*8+stage
	local order=layers[90+octant*3+stage]
	if stage~=0 and order==0 then order=1 end
	show_pair(self,body,body+5,order)
end

local throw_ball<const> = function(self)
	local match<const> = self.scene.members.match
	local ball<const> = match.ball
	ball.x=(self.x<<16)|(ball.x&65535)
	ball.y=(self.y<<16)|(ball.y&65535)
	ball.z=((self.z+strips.throw.height)<<16)|(ball.z&65535)
	ball.parked=false
	self:emit('ball_thrown')
	deliver(match,self,strips.throw)
	ball.flags=(ball.flags|ball_flags.reentering) & ball_flags.clear_end_plane
end

local punt_pose<const> = function(self,offset)
	local base<const> = kit.punt+(self.facing>>5)*9
	if offset==0 then show_pair(self,base,base+8,1)
	else self.graphic=base+offset end
end

local drop_punt<const> = function(self)
	local match<const> = self.scene.members.match
	local ball<const> = match.ball
	local dx<const>,dy<const> = geo.vector(self.facing,128)
	ball.x=((self.x+(dx >>> 17))<<16)|(ball.x&65535)
	ball.y=((self.y+(dy >>> 17))<<16)|(ball.y&65535)
	ball.z=(strips.punt.height<<16)|(ball.z&65535)
	ball.parked=false
	ball:release(match.owner,self,self.facing,self.walk+6,0) -- 127B6 enters at 852A, without a kick.
	motion.step(self,self.vx,self.vy)
end

local strike_punt<const> = function(self)
	local match<const> = self.scene.members.match
	local ball<const> = match.ball
	ball.flags=ball.flags&0xf7ff
	if (ball.heading~self.facing)&255==0 then -- 127EE: compare the direction byte
		self:emit('keeper_punt')
		sound.play(cues.pass) -- 12920 enters at 8460, unlike a goal kick.
		deliver(match,self,strips.punt)
	end
	motion.step(self,self.vx,self.vy)
end

local punt_turn<const> = function(self)
	local playback<const> = self.timelines:advance('handling')
	if not playback.ended then motion.step(self,self.vx,self.vy) end
end

local resume_play<const> = function(self)
	local match<const> = self.scene.members.match
	self.seen_kick,self.walking,self.tracking_flight=match.ball.kicks,false,false
	-- 12A34: release the camera and ball before checking the first
	-- crossing. No player receives a turn between the two decisions.
	whistle(match)
	if match.ball.exit_x then set_piece.resolve_exit(match) end
	return '/tracking'
end

local retreat<const> = function(self)
	if motion.in_penalty_area(self.x,self.y) then return resume_play(self) end
	local heading<const> = geo.polar((self.side==0 and 0x1700 or -0x1700)-self.x,0xd80-self.y)
	self.facing=geo.turn_toward(self.facing,heading)
	self.vx,self.vy=geo.vector(heading,self.walk)
	motion.step(self,self.vx,self.vy)
	self.gait=(self.gait+8)&65535
	self.movement=state.movement.running
end

local states<const> = function()
	return {
		receipt={update=function() return '/service/collect' end},
		collect={entering_state=collect},
		restart_in_hand={update=function() return '/service/turn' end},
		high_slide={
			tags={'high_catch'},entering_state=high_slide,
			update=function(self)
				-- 121E0: the last slide pose lasts a turn before the crowd responds.
				if self.scene.members.match.ball.speed<=8 then return '/service/high_hold' end
				high_slide(self)
			end,
		},
		high_hold={
			entering_state=function() stands.start(stands.reaction) end,
			update=animation.advance,
			tags={'high_catch'},
			timelines=animation.strip(strips.high_hold,high_pose,function(self)
				self.scene.members.match.ball.heading=self.facing
				return '/service/turn'
			end),
		},
		low_slide={
			entering_state=function(self) slide(self,self.scene.members.match.ball) end,
			update=function(self)
				local playback<const> = self.timelines:advance('handling')
				if not playback.ended then slide(self,self.scene.members.match.ball) end
			end,
			timelines=animation.strip(strips.low_slide,low_pose,'/service/low_hold'),
		},
		low_hold={update=animation.advance,timelines=animation.strip(strips.low_hold,low_pose,'/service/turn')},
		turn={
			update=animation.advance,
			entering_state=function(self)
				stands.interruption()
				-- 123E2: claim live play, but never override another restart.
				local match<const> = self.scene.members.match
				if match:has_tag('live_play') then match.flow:transition_to('/keeper_possession')
				elseif not match:has_tag('keeper_service') then return '/tracking' end
				self.turn_origin=self.facing
			end,
			timelines = { handling = {
				def = {
					phase = 'physical', clock_source = clock.manual,
					frames = timeline.range(strips.turn_ticks), apply = turn_pose,
				},
				on_finished = prepare_delivery,
			} },
		},
		wait_for_input={entering_state=wait_for_input,update=wait_for_input},
		bounce_start={
			entering_state=poll,update=bounce_turn,
			timelines=animation.strip(strips.bounce_start,bounce_pose,'/service/bouncing'),
		},
		bouncing={entering_state=drop_bounce,update=catch_bounce},
		bounce_repeat={
			entering_state=poll,update=bounce_turn,
			timelines=animation.strip(strips.bounce_repeat,bounce_pose,'/service/bouncing'),
		},
		throw_windup={update=animation.advance,timelines=animation.strip(strips.throw_windup,winding_up,'/service/throw_follow')},
		throw_follow={
			update=animation.advance,
			entering_state=throw_ball,
			timelines=animation.strip(strips.throw_follow,function(self,offset)
				self.graphic=kit.throw+(self.facing>>5)*8+offset
			end,resume_play),
		},
		punt_hold={update=animation.advance,timelines=animation.strip(strips.punt_hold,punt_pose,'/service/punt_drop')},
		punt_drop={
			entering_state=drop_punt,update=punt_turn,
			timelines=animation.strip(strips.punt_drop,punt_pose,'/service/punt_follow'),
		},
		punt_follow={
			entering_state=strike_punt,update=punt_turn,
			timelines=animation.strip(strips.punt_follow,punt_pose,'/service/retreat'),
		},
		retreat={entering_state=retreat,update=retreat},
	}
end

return {states=states}
