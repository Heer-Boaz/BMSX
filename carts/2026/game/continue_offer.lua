local referee<const> = require('content/continue_referee')
local controls<const> = require('game/controls')
local cup<const> = require('game/cup')
local sound<const> = require('game/sound')
local stands<const> = require('game/stands')
local flags<const> = require('game/score').flags

-- The two ports can pay independently up to the end of the acceptance
-- animation. Only paying players can operate the drawn-match menu.
local read_ports<const> = function(match,offer,paid_only)
	local keys=0
	for port=0,1 do
		local pad<const> = match.cup.pads[port]
		if pad.side>=0 then
			local edge<const> = (offer.pressed>>pad.shift)&255
			local seat<const> = 1<<port
			if edge&128~=0 and offer.paid&seat==0 and match.credits~=0 then
				match.credits=match.credits-1
				offer.paid=offer.paid|seat
				match.score.fraction=255
			end
			if not paid_only or offer.paid&seat~=0 then keys=keys|edge end
		end
	end
	return keys
end

local open<const> = function(match)
	local offer<const> = match.result
	offer.age,offer.portrait,offer.paid,offer.choice=0,-1,0,0
	offer.watch,offer.watch_on,offer.sign=200066,false,false
	-- A second offer after a shootout is for a new match, not extra time.
	if match.shootout then offer.versus=false end
end

local countdown<const> = function(match)
	local offer<const> = match.result
	local age<const> = offer.age+1
	offer.age=age
	local was_paid<const> = offer.paid
	local keys<const> = age>34 and read_ports(match,offer,false) or 0
	flags(match.score)
	if age==32 then
		match.timelines:register('continue_referee',referee.wait)
		match.timelines:play('continue_referee')
		offer.watch_on=true
		offer.sign=match.credits==0
	elseif age>32 then match.timelines:advance('continue_referee') end
	if age<34 then return end
	if match.credits~=0 then offer.sign=false end
	if age==34 then return end
	-- e716: 20:00:66 in ten-thousandths. The payment edge still counts
	-- against the watch; acceptance follows on the next turn.
	if was_paid==0 then
		offer.watch=offer.watch-(keys&0xb0~=0 and 10000 or 167)
		if offer.watch>=0 then return end
		offer.watch=0
		if offer.paid==0 then return '/refused' end
	end
	offer.sign=false
	local goals<const> = match.score.goals
	offer.watch_on=goals[0]~=goals[1] or match.shootout~=nil or match.is_final
	if offer.watch_on then return '/accepted' end
	offer.age=0
	return '/choice'
end

-- e860: keep the same referee loop while selecting normal play or PK.
local choose<const> = function(match)
	local offer<const> = match.result
	offer.age=offer.age+1
	local keys<const> = read_ports(match,offer,true)
	flags(match.score)
	match.timelines:advance('continue_referee')
	if offer.confirmed then
		if offer.age==offer.confirmed+16 then return '/accepted' end
	elseif offer.age>16 then
		if offer.age>=616 or keys&0xb0~=0 then offer.confirmed=offer.age
		elseif keys&3~=0 then offer.choice=1-offer.choice end
	end
end

local accept<const> = function(match)
	match.result.age=0
	match.timelines:register('continue_referee',referee.accepted)
	match.timelines:play('continue_referee')
	sound.play(0x08)
end

local resume<const> = function(match)
	local offer<const> = match.result
	offer.age=offer.age+1
	read_ports(match,offer,false)
	flags(match.score)
	if not match.timelines:advance('continue_referee').ended then return end
	local pads<const> = match.cup.pads
	for port=0,1 do
		local pad<const> = pads[port]
		if pad.side>=0 and offer.paid&(1<<port)==0 then controls.leave(match,pad) end
	end
	local first<const> = offer.paid&1~=0 and pads[0] or pads[1]
	cup.represent(match,first.side)
	if offer.confirmed and offer.choice==0 then return '/penalties' end
	if not offer.versus then return '/retry' end

	-- 3d18..3d78: extend this field with its score and ball. Only the
	-- paying ports return; two players buy three minutes rather than 90s.
	local score<const> = match.score
	score.minutes=pads[0].actor and pads[1].actor and 3 or 1
	score.seconds=score.minutes==3 and 0 or 30
	score.fraction=54
	match.phase=offer.field_phase
	match.result=nil
	stands.start(0x3c);stands.start(0x6b)
	return '/idle'
end

local refuse<const> = function(match)
	match.result.age=0
	match.timelines:register('continue_referee',referee.refused)
	match.timelines:play('continue_referee')
end

local fade<const> = function(match)
	match.result.age=match.result.age+1
	flags(match.score)
	if match.timelines:advance('continue_referee').ended then return '/game_over' end
end

return {
	offer={entering_state=open,update=countdown},
	choice={update=choose},
	accepted={entering_state=accept,update=resume},
	refused={entering_state=refuse,update=fade},
}
