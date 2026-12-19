import test from 'node:test';
import assert from 'node:assert/strict';
import { cartOutcome, sameOnNativeMachine } from '../helpers/machine_program';
import type { ProgramValue } from '../../toolchain/corpus';

// Contract 4, string and utf8: as Lua 5.5 defines them. A case is a cart program on the
// BIOS library and the values it returns; the wording of an error message is not
// checked. Every case runs at O0 and O3 on the
// TypeScript and on the C++ machine, and must agree.

type Case = readonly [name: string, source: string, values: readonly ProgramValue[]];

const check = (title: string, cases: readonly Case[]) => test(title, async t => {
	for (const [name, source, values] of cases) await t.test(name, () => assert.deepEqual(cartOutcome(name, source), { values }));
});

check('bytes and case', [
	['len, upper, lower and reverse', `return string.len('a\\0b'), string.upper('aBc1é'), string.lower('AbC1'), string.reverse('abc'), string.reverse('')`, [3, 'ABC1é', 'abc1', 'cba', '']],
	['sub counts from 1, and from the end with a negative index', `local s = 'hello'
return string.sub(s, 2, 4), string.sub(s, 2), string.sub(s, -3), string.sub(s, -3, -2), string.sub(s, 0), string.sub(s, 4, 2), string.sub(s, 2, 99), string.sub(s, -99, 2), string.sub(s, 6)`,
		['ell', 'ello', 'llo', 'll', 'hello', '', 'ello', 'he', '']],
	['rep repeats, with a separator', `return string.rep('ab', 3), string.rep('ab', 3, '-'), string.rep('x', 0), string.rep('x', -1), string.rep('', 5)`, ['ababab', 'ab-ab-ab', '', '', '']],
	['byte and char', `local a, b, c = string.byte('ABC', 1, -1)
local bytes = string.char(0, 255, 7)
local first, second, pad = string.byte(bytes, -99, -2)
assert(first == 0 and second == 255 and pad == nil)
assert(select('#', string.byte(bytes, 0)) == 0 and select('#', string.byte(bytes, nil, -1)) == 3)
return string.byte('A'), a, b, c, string.byte('ABC', -1), select('#', string.byte('ABC', 5)), string.char(), string.char(72, 105), #string.char(0, 255), (pcall(string.char, 256)), (pcall(string.char, -1))`,
		[65, 65, 66, 67, 67, 0, '', 'Hi', 2, false, false]],
	['a String has the string functions as methods', `local s = 'abc' return s:upper(), s:len(), ('x'):rep(3), s.sub == string.sub, #s`, ['ABC', 3, 'xxx', true, 3]],
	['a Number argument is read as its text', `return string.rep(5, 2), string.sub(12345, 2, 3), (string.find(123, 2)), string.len(123), string.upper(1.5), string.lower(12), string.reverse(123), string.rep('ab', 2, 0)`,
		['55', '23', 2, 3, '1.5', '12', '321', 'ab0ab']],
	['a missing argument or an argument of the wrong type is an error', `return (pcall(string.len)), (pcall(string.len, {})), (pcall(string.upper, {})), (pcall(string.rep)), (pcall(string.rep, 'x')), (pcall(string.sub))`,
		[false, false, false, false, false, false]],
]);

check('find and match', [
	['find gives the first and last position, from an init, or nil', `local a, b = string.find('hello world', 'o w')
local c, d = string.find('hello world', 'o', 6)
local e, f = string.find('hello', '')
local g, h = string.find('hello', '', 10)
return a, b, c, d, e, f, g, h, string.find('hello', 'z'), string.find('hello', 'l', -2)`, [5, 7, 8, 8, 1, 0, null, null, null, 4, 4]],
	['find with plain set takes the pattern as text', `local first, last = string.find('a+b', 'a+b', 1, true)
return (string.find('a.b', '.', 1, true)), (string.find('a+b', 'a+b')), first, last`, [2, null, 1, 3]],
	['find returns its captures after the positions', `return string.find('key = value', '(%w+)%s*=%s*(%w+)')`, [1, 11, 'key', 'value']],
	['character classes', `return string.match('ab12 _x', '%a+'), string.match('ab12 _x', '%d+'), string.match('ab12 _x', '%s'), string.match('ab12 _x', '[%a_]+', 5), string.match('a.b', '%.'), string.match('hello', '%u'), string.match('x1F', '%x+', 2), string.match('a!b', '%p'), string.match('ab', '%A')`,
		['ab', '12', ' ', '_x', '.', null, '1F', '!', null]],
	['sets, ranges and complements', `return string.match('hello', '[aeiou]+'), string.match('hello', '[^aeiou]+'), string.match('x-9', '[a-z%-]+'), string.match('abc]', '[]]'), string.match('a^b', '[b^]')`, ['e', 'h', 'x-', ']', '^']],
	['repetitions are greedy, - takes the fewest', `return string.match('aaa', 'a*'), string.match('aaa', 'a-'), string.match('<a><b>', '<.*>'), string.match('<a><b>', '<.->'), string.match('color colour', 'colou?r', 7), string.match('aaa', 'a+a')`,
		['aaa', '', '<a><b>', '<a>', 'colour', 'aaa']],
	['anchors', `return string.match('hello', '^he'), string.match('hello', '^el'), string.match('hello', 'lo$'), string.match('hello', 'l$'), string.match('a$b', 'a$b'), string.find('hello', '^l', 3)`, ['he', null, 'lo', null, 'a$b', 3, 3]],
	['captures, position captures and back references', `local year, month = string.match('2026-12', '(%d+)-(%d+)')
local from, to = string.match('hello', '()ll()')
local quote, quoted = string.match('say "hi" now', '(["\\'])(.-)%1')
return year, month, from, to, quote, quoted, string.match('abc', '((a)(b))')`, ['2026', '12', 3, 5, '"', 'hi', 'ab', 'a', 'b']],
	['%b matches a balanced pair and %f a frontier', `return string.match('f(a(b)c) d', '%b()'), string.match('THE (quick) fox', '%f[%a]%a+', 4), (string.gsub('hello world', '%f[%w]%w+', string.upper))`, ['(a(b)c)', 'quick', 'HELLO WORLD']],
	['a pattern that is not well formed is an error', `return (pcall(string.find, 'a', '[a')), (pcall(string.find, 'a', '(a')), (pcall(string.find, 'a', '%')), (pcall(string.match, 'a', '%1')), (pcall(string.match, 'a', 'a)')), string.find('a)', 'a)')`, [false, false, false, false, false, 1, 2]],
]);

check('gmatch and gsub', [
	['gmatch iterates over every match, with captures', `local words = {}
for word in string.gmatch('one two  three', '%a+') do words[#words + 1] = word end
local pairs_seen = ''
for key, value in string.gmatch('a=1, b=2', '(%w+)=(%w+)') do pairs_seen = pairs_seen .. key .. value end
local empty = 0 for _ in string.gmatch('abc', 'x*') do empty = empty + 1 end
return #words, words[3], pairs_seen, empty`, [3, 'three', 'a1b2', 4]],
	['gsub replaces every match, or the first n, and returns the count', `local all, all_count = string.gsub('hello', 'l', 'L')
local one, one_count = string.gsub('hello', 'l', 'L', 1)
local none, none_count = string.gsub('hello', 'x', 'y')
local between, between_count = string.gsub('abc', '', '-')
return all, all_count, one, one_count, none, none_count, between, between_count, string.gsub('hello', 'l', 'L', 0)`,
		['heLLo', 2, 'heLlo', 1, 'hello', 0, '-a-b-c-', 4, 'hello', 0]],
	['a replacement String may refer to captures', `return (string.gsub('hello world', '(%w+) (%w+)', '%2 %1')), (string.gsub('abc', '%w', '%0%0')), (string.gsub('abc', 'b', '%%')), (pcall(string.gsub, 'abc', 'b', '%2'))`,
		['world hello', 'aabbcc', 'a%c', false]],
	['a replacement table or function is asked for each match; false or nil keeps the match', `local t = { a = 1, b = true }
return (string.gsub('a b c', '%w', { a = 'x', b = false })), (string.gsub('abc', '%w', function(c) if c ~= 'b' then return c:upper() end end)), (string.gsub('k=v', '(%w)=(%w)', function(k, v) return v .. '=' .. k end)), (pcall(string.gsub, 'a', 'a', function() return {} end))`,
		['x b c', 'AbC', 'v=k', false]],
	['an anchored gsub replaces at the start only', `return (string.gsub('aaa', '^a', 'b')), (string.gsub('  x  ', '^%s+', ''))`, ['baa', 'x  ']],
]);

check('format', [
	['integers', `return string.format('%d', 42), string.format('%5d|%-5d|%05d', 42, 42, 42), string.format('%+d % d', 5, 5), string.format('%i', -7), string.format('%d', 3.0), (pcall(string.format, '%d', 3.5))`,
		['42', '   42|42   |00042', '+5  5', '-7', '3', false]],
	['hexadecimal, octal and characters', `return string.format('%x %X %#x %o', 255, 255, 255, 8), string.format('%08x', 0xbeef), string.format('%x', -1), string.format('%c%c', 72, 105)`, ['ff FF 0xff 10', '0000beef', 'ffffffff', 'Hi']],
	['floats', `return string.format('%.2f', 3.14159), string.format('%5.1f|%-6.1f|', 2.25, 2.5), string.format('%e', 1500), string.format('%g %g %g', 0.5, 100000, 1e20), string.format('%.3g', 2 / 3), string.format('%f', 1), string.format('%.0f', 0.5)`,
		['3.14', '  2.2|2.5   |', '1.500000e+03', '0.5 100000 1e+20', '0.667', '1.000000', '0']],
	['strings', `return string.format('%s %s %s', 'a', 1, true), string.format('%5s|%-5s|%.2s', 'ab', 'ab', 'abcdef'), string.format('%s', nil), string.format('%s', setmetatable({}, { __tostring = function() return 'T' end })), string.format('100%%')`,
		['a 1 true', '   ab|ab   |ab', 'nil', 'T', '100%']],
	['%q writes a String that reads back as the same value', `return string.format('%q', 'a "b"\\n\\\\'), string.format('%q', 7)`, ['"a \\"b\\"\\\n\\\\"', '7']],
	['too few arguments or an unknown conversion is an error', `return (pcall(string.format, '%d')), (pcall(string.format, '%y', 1)), (pcall(string.format, '%d', 'x')), string.format('%d', '10')`, [false, false, false, '10']],
]);

check('pack and unpack', [
	['integers of every size, little and big endian', `local packed = string.pack('<i4', 0x01020304)
local big = string.pack('>I2', 0x0102)
local value, after = string.unpack('<i4', packed)
return #packed, string.byte(packed, 1), string.byte(packed, 4), string.byte(big, 1), value, after, (string.unpack('>I2', big)), (string.unpack('<i1', string.char(255))), (string.unpack('<B', string.char(255)))`,
		[4, 4, 1, 1, 0x01020304, 5, 0x0102, -1, 255]],
	['strings with a length prefix, zero-terminated and fixed', `local packed = string.pack('<s1zc3', 'ab', 'cd', 'efg')
return #packed, string.unpack('<s1zc3', packed)`, [9, 'ab', 'cd', 'efg', 10]],
	['floats', `local packed = string.pack('<f', 1.5) return #packed, (string.unpack('<f', packed)), string.unpack('<d', string.pack('<d', 0.25))`, [4, { float: 1.5 }, { float: 0.25 }, 9]],
	['packsize, and unpack from a position', `local second, after = string.unpack('<I2', string.pack('<I2I2', 1, 2), 3)
return string.packsize('<i4i2b'), second, after, (pcall(string.unpack, '<i4', 'ab')), (pcall(string.packsize, 's'))`, [7, 2, 5, false, false]],
]);

check('utf8', [
	['char writes code points as UTF-8', `local s = utf8.char(72, 0xe9, 0x20ac, 0x1f600) return #s, s == 'H\\195\\169\\226\\130\\172\\240\\159\\152\\128', utf8.char()`, [10, true, '']],
	['char goes up to 0x7FFFFFFF, surrogates included', `return #utf8.char(0x7fffffff), utf8.char(0xd800) == '\\237\\160\\128', (pcall(utf8.char, -1)), utf8.codepoint(utf8.char(0x7fffffff), 1, 1, true)`,
		[6, true, false, 0x7fffffff]],
	['len counts characters in a range, or gives nil and the position of a bad byte', `local s = 'h\\195\\169!'
local bad, at = utf8.len('a\\255')
return utf8.len(s), utf8.len(s, 2), utf8.len(s, -1), bad, at, utf8.len('\\237\\160\\128'), utf8.len('\\237\\160\\128', 1, -1, true), (pcall(utf8.len, s, 6))`,
		[3, 2, 1, null, 2, null, 1, false]],
	['codepoint gives the code points that start in a range', `local s = 'h\\195\\169!'
return utf8.codepoint(s), utf8.codepoint(s, 2), (pcall(utf8.codepoint, s, 3)), (pcall(utf8.codepoint, '\\255')), select('#', utf8.codepoint(s, 4, 3)), utf8.codepoint(s, 1, -1)`,
		[104, 0xe9, false, false, 0, 104, 0xe9, 33]],
	['offset gives the first and last byte of the n-th character', `local s = 'h\\195\\169!'
local first, last = utf8.offset(s, 2)
return first, last, utf8.offset(s, -1), utf8.offset(s, 0, 3), utf8.offset(s, 5), utf8.offset(s, 4), (pcall(utf8.offset, s, 1, 3))`,
		[2, 3, 4, 2, null, 5, false]],
	['codes walks the characters and faults on a bad byte', `local seen = '' for position, code in utf8.codes('h\\195\\169!') do seen = seen .. position .. ':' .. code .. ' ' end
return seen, (pcall(function() for _ in utf8.codes('a\\255') do end end))`, ['1:104 2:233 4:33 ', false]],
	['charpattern matches one character', `local n = 0 for _ in string.gmatch('h\\195\\169!', utf8.charpattern) do n = n + 1 end return n, #utf8.charpattern`, [3, 14]],
]);

sameOnNativeMachine();
