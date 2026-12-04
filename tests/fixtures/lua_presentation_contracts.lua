-- Execute unchanged in PUC 5.5 or inside a real BLua firmware.
local plain, other = {}, {}
assert(type(tostring(plain)) == 'string' and tostring(plain) == tostring(plain))
assert(tostring(plain) ~= tostring(other))
assert(tostring(false) == 'false' and tostring(nil) == 'nil' and not pcall(tostring))
assert(string.format('%s',nil) == 'nil' and not pcall(string.format,'%s'))
local mt = {__name='pilot', __metatable='private'}
local ship = setmetatable({}, mt)
assert(string.sub(tostring(ship),1,7) == 'pilot: ')
mt.__name = false
assert(string.sub(tostring(ship),1,7) == 'table: ')
local calls = 0
mt.__tostring = function(self)
	assert(rawequal(self,ship))
	calls = calls + 1
	return 'captain', 'extra'
end
local saved = tostring
tostring = function() return 'wrong' end
assert(string.format('%s/%s',ship,12) == 'captain/12' and calls == 1)
assert(saved(ship) == 'captain' and select('#',saved(ship)) == 1)
assert(select('#',print(ship)) == 0 and calls == 4)
mt.__tostring = function() return 12 end
assert(saved(ship) == '12')
mt.__tostring = function() return {} end
assert(not pcall(saved,ship) and not pcall(string.format,'%s',ship))
mt.__tostring = false
assert(not pcall(saved,ship))
tostring = saved
assert(string.format('%.1f/%.1f/%.1f',1.25,1.75,-1.25) == '1.2/1.8/-1.2')
assert(string.format('%s-%d-%.2f',true,'0x10','1.25') == 'true-16-1.25')
assert(string.format('%s','a\0b') == 'a\0b')
assert(not pcall(string.format, '%3s','a\0b'))
assert(not pcall(string.format, '%*d',2,1) and not pcall(string.format,'%.100f',1))
assert(not pcall(string.format,'%d',1.5) and not pcall(string.format,'%c',65.5))
assert(string.format('%q',true) == 'true' and string.format('%q',nil) == 'nil')
local qcalls = 0
assert(not pcall(string.format,'%q',setmetatable({},{__tostring=function() qcalls=qcalls+1 end})) and qcalls==0)
assert(not pcall(string.format,'%5q',1))
assert(tonumber(string.format('%q',0.1)) == 0.1)
assert(1/tonumber(string.format('%q',-0.0)) < 0)
