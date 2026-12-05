local protected, raise = xpcall, error
local marker = {}
local function step(i)
	if i % 2 == 0 then return i end
	raise(marker, 0)
end
local function handle(err) return err ~= marker end
return function()
	local sum = 0
	for i = 1, 32 do
		local ok, value = protected(step, handle, i)
		if ok then sum = sum + value elseif value == false then sum = sum + 1 end
	end
	return sum
end
