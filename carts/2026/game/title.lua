local stars<const> = require('video/title_stars')
local timeline<const> = require('cartlib/timeline/timeline')
local clock<const> = require('cartlib/timeline/clock_source')

-- 895e, 8a9e, 8aae: two complete turns of the first stick starting up.
-- Only changes count, including the final release. The cart accepts the
-- codes during the unpaid title instead of requiring a demo match.
rodata circle: u8[] = {1,5,4,6,2,10,8,9}
local secret<const> = function(cabinet,keys)
	if keys==cabinet.previous_stick then return end
	cabinet.previous_stick=keys
	local step<const> = cabinet.circle_step
	if step==0 then
		if keys==1 then cabinet.circle_step=1 end
	elseif step==16 then
		return cabinet.circle_direction==1 and '/secret' or '/visitor'
	else
		if step==1 then cabinet.circle_direction=keys==5 and 1 or -1 end
		if keys==circle[(step*cabinet.circle_direction)&7] then cabinet.circle_step=step+1
		else cabinet.circle_step=0 end
	end
end

local advance<const> = function(self)
	self:sample_menu()
	if self.credits~=0 then return '/start' end
	-- 3a2d0, 39e8a: after the rebound, hold for 121 + 250 turns.
	if self.tick>=293+121+250 then return '/lobby' end
	if self.tick==211 then stars.launch(self);self:emit('title_stars') end
end

local advance_board<const> = function(self)
	self:sample_menu()
	if self.credits~=0 then return '/start' end
	self.timelines:advance('selection_board')
end

-- 490a: fifteen increments, four turns apart, then the 120-turn hold.
local fade<const> = 14*4+1
return {
	publisher={
		tags={'publisher_intro'},
		timelines={selection_board={
			def={phase='physical',clock_source=clock.manual,frames=timeline.range(fade*2+120+2),
				apply=function(self,frame)
					local level<const> = math.min(15,1+(frame-1)//4,math.max(0,15-(frame+3-fade-120)//4))
					self.publisher_tint=(17*level)*0x010101
				end},
			on_finished='/title',
		}},
		update=advance_board,
	},
	title={
		tags={'unpaid_title'},
		entering_state=function(self)
			self.tick=0
			self.previous_stick,self.circle_step=0,0
		end,
		update=function(self)
			local next_state<const> = advance(self)
			if next_state then return next_state end
			return secret(self,self.keys&0x3f)
		end,
	},
	visitor={
		tags={'title_visitor'},
		entering_state=function(self) self.visitor_start=self.tick end,
		update=advance,
	},
	secret={
		tags={'secret_picture'},
		timelines={selection_board={
			def={phase='physical',clock_source=clock.manual,frames=timeline.range(300)},
			on_finished='/lobby',
		}},
		update=advance_board,
	},
}
