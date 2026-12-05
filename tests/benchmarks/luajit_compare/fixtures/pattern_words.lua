local subject = 'port2=12; pad4=7; tone8=31;'
local entries = '(%a+%d)=(%d+)'
return function()
	local total = 0
	for name, digits in string.gmatch(subject, entries) do
		total = total + #name + tonumber(digits)
	end
	return total
end
