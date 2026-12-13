module<const>
local nan<const> = 0.0 / 0.0
local huge<const> = 1.0 / 0.0

return function(value)
	if value < 0 then
		return nan
	end
	if value == 0 or value == huge then
		return value * 1.0
	end
	local normalized = value + 0.0
	local scale = 1.0
	while normalized >= 4.0 do
		normalized = normalized * 0.25
		scale = scale * 2.0
	end
	while normalized < 1.0 do
		normalized = normalized * 4.0
		scale = scale * 0.5
	end
	local estimate = normalized
	for _ = 1, 8 do
		estimate = (estimate + (normalized / estimate)) * 0.5
	end
	return estimate * scale
end
