local base<const> = require('cartlib/component/base_component')
local terrace<const> = require('content/terrace')
local camera<const> = require('video/camera')

local crowd<const> = {}
crowd.__index = crowd
setmetatable(crowd, { __index = base })

function crowd.new(owner)
	local self<const> = setmetatable(base.new(owner), crowd)
	self.visible_ticks = 0
	return self
end

function crowd:on_attach()
	self.owner.crowd = self
end

function crowd:on_detach()
	self.owner.crowd = nil
end

function crowd:on_bind()
	local timelines<const> = self.owner.timelines
	self.cheer = timelines:register('crowd_cheer', terrace.cheering)
	timelines:register('crowd_watch', terrace.watching)
	timelines:play('crowd_watch')
end

-- 2C5DE sets pose zero and seven waiting turns. The eighth publishes
-- the first cheer even if the camera has panned away.
local deferred<const> = {snap_to_start = false}
function crowd:set_celebrating(active)
	if active then
		self.cheer_in = terrace.hold
		self.owner.timelines:play('crowd_cheer', deferred)
	else
		self.owner.timelines:stop('crowd_cheer')
	end
end

-- 72be counts only visible turns; 2c5ce runs independently. Stopping
-- the cheer leaves its last pose until the next visible watch sample.
function crowd:advance()
	local match<const> = self.owner
	if not (match.special and match.special.still) and camera.field_edge(match.tracking, match.scroll_y, 432) < 208 then
		self.visible_ticks = self.visible_ticks + 1
		if self.visible_ticks == terrace.hold then
			self.visible_ticks = 0
			match.timelines:advance('crowd_watch')
		end
	end
	if self.cheer.playing then
		self.cheer_in = self.cheer_in - 1
		if self.cheer_in == 0 then
			self.cheer_in = terrace.hold
			match.timelines:advance('crowd_cheer')
		end
	end
end

return crowd
