-- Execute an unchanged shared fixture and export its exact ARM32 traces.
-- Usage: luajit run_fixture.lua fixture.lua output_prefix [warmups=8]
local jit = require("jit")
-- Keep the observation harness interpreted; only fixture functions can trace.
jit.off(true, true)
assert(jit.arch == "arm", "ARM32 reference run required")

local fixture_path = assert(arg[1], "fixture path required")
local prefix = assert(arg[2], "output prefix required")
local warmups = tonumber(arg[3]) or 8
assert(warmups >= 0 and warmups % 1 == 0)
local script_dir = assert(arg[0]:match("^(.*)/[^/]+$"), "invoke with absolute runner path")
local export = assert(loadfile(script_dir .. "/export_traces.lua"))()
local dump = require("jit.dump")
local util = require("jit.util")
local ffi = require("ffi")
ffi.cdef[[long write(int fd, const void *buf, size_t count);]]
local marker_write = ffi.C.write
local begin_marker, end_marker = "BMSX_COMPARE_BEGIN\n", "BMSX_COMPARE_END\n"

local function trace_count()
  local count = 0
  for id = 1, 1000 do
    if util.traceinfo(id) then count = count + 1 end
  end
  return count
end

local fixture = assert(loadfile(fixture_path))()
assert(type(fixture) == "function", "fixture must return a no-argument function")
dump.on("tbimrsT", prefix .. ".warmup.dump")
local warmup_results = {}
for index = 1, warmups do
  warmup_results[index] = fixture()
end
dump.off()
local before_count = trace_count()

-- A small in-memory observer records any compilation during the measured call.
-- Its guest instructions, when an event occurs, are included in total counts.
local events = {start=0, stop=0, abort=0, flush=0}
local function on_measure_trace(what)
  if events[what] ~= nil then events[what] = events[what] + 1 end
end
jit.attach(on_measure_trace, "trace")
local begin_result = marker_write(2, begin_marker, #begin_marker)
local result = fixture()
local end_result = marker_write(2, end_marker, #end_marker)
assert(begin_result == #begin_marker and end_result == #end_marker)
jit.attach(on_measure_trace)
local after_count = trace_count()

-- Disabling compilation after the measured call prevents export-only traces.
jit.off()
local exported_count = export(prefix, 1000, string.format(
  "%d warmups; exact one-call write(2) marker envelope; stock JIT thresholds; dump disabled during measured call", warmups))
assert(type(result) == "number", "fixture checksum must be a number")
for index = 1, warmups do
  assert(warmup_results[index] == result, "fixture did not reset its inputs")
end
local output = assert(io.open(prefix .. ".run.json", "w"))
output:write(string.format(
  '{\n  "fixture":%q,\n  "warmups":%d,\n  "measured_invocations":1,\n  "checksum":%.17g,\n  "trace_count_before":%d,\n  "trace_count_after":%d,\n  "exported_trace_count":%d,\n  "measured_compile_events":{"start":%d,"stop":%d,"abort":%d,"flush":%d},\n  "warmup_results":[',
  fixture_path, warmups, result, before_count, after_count, exported_count,
  events.start, events.stop, events.abort, events.flush))
for index = 1, warmups do
  output:write(index > 1 and ',' or '', string.format('%.17g', warmup_results[index]))
end
output:write(']\n}\n')
output:close()
io.write(string.format("CHECKSUM %.17g\n", result))
