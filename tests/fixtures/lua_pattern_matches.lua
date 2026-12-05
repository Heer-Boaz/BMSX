-- Lua 5.5 string search uses byte positions. Empty matches must advance
-- past the previous end without dropping the intervening source bytes.
local find, match, gmatch, gsub = string.find, string.match, string.gmatch, string.gsub
local function gather(iterator)
	local out = {}
	for value in iterator do out[#out + 1] = value end
	return table.concat(out, ',')
end
assert(gather(gmatch('aba', '()a', -1)) == '3')
assert(gather(gmatch('aba', '()a', '2')) == '3')
assert(gather(gmatch('aba', '()a', -20)) == '1,3')
assert(gather(gmatch('ab', '()', 3)) == '3')
assert(gather(gmatch('ab', '()', 4)) == '')
assert(gather(gmatch('a^a^a', '^a')) == '^a,^a')
assert(not pcall(gmatch, 'abc', '.', 1.5))
assert(not pcall(gmatch, {}, '.'))
assert(not pcall(gmatch, 'abc', {}))
assert(gather(gmatch(121, 1)) == '1,1')
local positions = gmatch('abc', '()a*()')
local function pair(a, b, x, y) assert(a == x and b == y) end
local function next_pair(x, y) local a, b = positions(); pair(a,b,x,y) end
next_pair(1,2); next_pair(3,3); next_pair(4,4)
assert(select('#', positions()) == 0)
assert(select('#', positions()) == 0)
local again = gmatch('x', '()')
assert(again() == 1 and again() == 2 and again() == nil)
assert(match('ab', '.', -20) == 'a' and match('ab', '()', 3) == 3)
local a,b = find('ab', '', 3, true)
pair(a,b,3,2)
assert(find('ab', '()', 3) == 3 and find('ab','',4) == nil)
assert(not pcall(find, 'abc','a',1.25) and not pcall(match,'abc','a',false))
assert(match('a_b', '%w+') == 'a' and match('_', '%W') == '_')
assert(match(']', '[]]') == ']' and match('-', '[a-]') == '-')
assert(find(')', ')') == 1) -- no special items: literal search
assert(match('xx(a(b)c)!', '%b()') == '(a(b)c)')
assert(match('ab21', '%f[%d]%d+') == '21')
assert(match('a\0b', '%z') == '\0' and match('a\0b','\0b') == '\0b')
local function captures(...)
	assert(select('#', ...) == 7)
	local a,b,c,d,e,f,g = ...
	assert(a == 1 and b == 'a' and c == 'b' and d == 3 and e == 3 and f == 'c' and g == 4)
end
captures(match('abc', '()(.)(.)()()(.)()'))
local c,d = match('xyz', '((x)()y)')
assert(c == 'xy' and d == 'x')
assert(match('abaaba', '(%a+)%1') == 'aba' and match('a', '()%1') == nil)
assert(not pcall(match,'a','(%0)') and not pcall(match,'a','('))
assert(not pcall(match, '', '%') and not pcall(match, '(', '%b('))
local function replacement(s, p, r, n, expected, total)
	local result, count = gsub(s,p,r,n)
	assert(result == expected and count == total)
end
replacement('abc','a*','-',nil,'-b-c-',3)
replacement('ab','','!',nil,'!a!b!',3)
replacement('abc','',':',2,':a:bc',2)
replacement('aaa','^a','!',nil,'!aa',1)
replacement('aba','.',{a=false,b=3},nil,'a3a',3)
replacement('ab','(.)',function() return nil end,nil,'ab',2)
replacement('aaa','(a)', 'pre%1:%0:%%',1,'prea:a:%aa',1)
replacement('ab','.', '%1',nil,'ab',2)
local calls = 0
replacement('a b', '()(%a)',function(pos, letter)
	calls = calls + 1
	local nested, count = gsub(letter, '.', '%0%0')
	assert(count == 1)
	if pos == 1 then return nested end
	return false
end,nil,'aa b',2)
assert(calls == 2)
assert(not pcall(gsub,'','.',false,0))
assert(not pcall(gsub,'aa','a','-',1.5))
assert(not pcall(gsub,'a','.','%') and not pcall(gsub,'a','.', '%q'))
assert(not pcall(gsub,'a','.','%2') and not pcall(gsub,'a','.', {a=true}))
assert(not pcall(gsub,'a','.',function() return {} end))
return true
