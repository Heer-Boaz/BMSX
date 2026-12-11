-- The BLua library: every global a program finds when it starts. It needs the
-- CPU and the console device only, so it is the same with or without a screen.
require('base')
table = require('table')
string = require('string')
utf8 = require('utf8')
coroutine = require('coroutine')
lua_compiler = require('compiler/api')
load = lua_compiler.load
os = require('os')
math = require('math')
