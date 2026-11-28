module<const>

local startup<const> = require('bmsx/startup')


local enter<const> = function()
	cop0.exec = startup.managed_entry
end

return { enter = enter }
