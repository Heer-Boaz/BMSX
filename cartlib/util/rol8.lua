module<const>
return function(value: i32): i32 effects()
	local rotated = value + value
	if rotated >= 256 then
		rotated = rotated - 255
	end
	return rotated
end
