-- Byte strings and integer fields from a fixed-width status display.
local rows = {}
for i=1,64 do rows[i] = i%4 == 0 and i or "status" end
return function()
 local n = 0
 for i=1,32 do
   rows[4] = i
   local text = table.concat(rows,"|")
   n = n + #text + string.byte(text,-1)
 end
 return n
end
