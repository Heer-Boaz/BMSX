-- The BLua library: every global a program finds when it starts. It needs the
-- CPU and the console device only, so it is the same with or without a screen.
require('base')
global<const> table = require('table')
global<const> string = require('string')
global<const> utf8 = require('utf8')
global<const> coroutine = require('coroutine')
global<const> lua_compiler = require('compiler/api')
global<const> load = lua_compiler.load
global<const> os = require('os')
global<const> math = require('math')
-- lmathlib.c luaopen_math seeds the generator when the library opens.
math.randomseed()
