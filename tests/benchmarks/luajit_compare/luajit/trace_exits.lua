-- Separate diagnostic invocation: texit callbacks must not perturb the timed run.
local jit, util = require("jit"), require("jit.util")
jit.off(true, true)
local fixture = assert(loadfile(arg[1]))()
local dump = require("jit.dump")
local prefix, warmups = assert(arg[2]), assert(tonumber(arg[3]))
dump.on("tbis", prefix .. ".exits.dump")
local expected
for i = 1, warmups do expected = fixture() end
local exits = {}
local function on_exit(trace, snapshot)
  local counts = exits[trace]
  if not counts then counts = {}; exits[trace] = counts end
  counts[snapshot] = (counts[snapshot] or 0) + 1
end
jit.attach(on_exit, "texit")
local checksum = fixture()
jit.attach(on_exit)
dump.off()
assert(checksum == expected)
local out = assert(io.open(prefix .. ".exits.tsv", "w"))
out:write("trace\tsnapshot\tcount\tlink_type\tlink\n")
local function sorted(t)
  local keys = {}
  for k in pairs(t) do keys[#keys+1] = k end
  table.sort(keys)
  return keys
end
for _, trace in ipairs(sorted(exits)) do
  local info = util.traceinfo(trace)
  for _, snap in ipairs(sorted(exits[trace])) do
    out:write(trace, "\t", snap, "\t", exits[trace][snap], "\t", info.linktype, "\t", info.link, "\n")
  end
end
out:close()
print("EXIT CAPTURE CHECKSUM", checksum)
