-- Export final (possibly side-trace-patched) LuaJIT machine code.
-- Uses the public inspection APIs shipped with the pinned LuaJIT checkout.
local jit = require("jit")
local util = require("jit.util")
local vmdef = require("jit.vmdef")
local bit = require("bit")

local function unsigned(address)
  if address < 0 then return address + 4294967296 end
  return address
end

local function quoted(value)
  return '"' .. tostring(value):gsub('[%z\1-\31\\"]', function(c)
    local escapes = {['"']='\\"', ['\\']='\\\\', ['\n']='\\n', ['\r']='\\r', ['\t']='\\t'}
    return escapes[c] or string.format('\\u%04x', string.byte(c))
  end) .. '"'
end

local function export(prefix, maximum_trace_id, metadata)
  assert(jit.arch == "arm", "This exporter is scoped to ARM32 LuaJIT")
  local traces, symbols = {}, {}
  local maximum_exit = 0
  for id = 1, (maximum_trace_id or 1000) do
    local info = util.traceinfo(id)
    if info then
      local code, address, loop = util.tracemc(id)
      assert(code and #code % 4 == 0, "ARM32 trace code must be a whole number of 4-byte words")
      address = unsigned(address)
      local trace = {id=id, code=code, address=address, loop=loop, info=info}
      traces[#traces+1] = trace
      symbols[address] = "TRACE_" .. id
      if loop ~= 0 then symbols[address+loop] = "TRACE_" .. id .. "_LOOP" end
      if info.nexit > maximum_exit then maximum_exit = info.nexit end
    end
  end

  for index = 0, #vmdef.ircall do
    local address = util.ircalladdr(index)
    if address and address ~= 0 then
      address = unsigned(bit.band(address, -2))
      symbols[address] = vmdef.ircall[index]
    end
  end
  for index = 0, maximum_exit-1 do
    local address = util.traceexitstub(index)
    if address then symbols[unsigned(address)] = "EXIT_" .. index end
  end

  local assembly = assert(io.open(prefix .. ".final.asm", "w"))
  local manifest = assert(io.open(prefix .. ".manifest.json", "w"))
  manifest:write('{\n  "jit_version": ', quoted(jit.version),
    ',\n  "architecture": "arm",\n  "isa": "ARM A32",\n  "os": ', quoted(jit.os),
    ',\n  "scope": "Final trace bodies only; shared exit stubs, VM, helpers and interpreter excluded",\n')
  if metadata then
    manifest:write('  "metadata": ', quoted(metadata), ',\n')
  end
  manifest:write('  "traces": [\n')
  local disassembler = require("jit.dis_arm")
  for index, trace in ipairs(traces) do
    local filename = string.format("%s.trace-%03d.bin", prefix, trace.id)
    local binary = assert(io.open(filename, "wb"))
    binary:write(trace.code)
    binary:close()
    local info = trace.info
    manifest:write(string.format(
      '    {"id":%d,"address":%d,"address_hex":"0x%08x","bytes":%d,"words":%d,"loop_offset":%d,"ir_count":%d,"constant_count":%d,"exit_count":%d,"link":%d,"link_type":%s,"binary":%s}',
      trace.id, trace.address, trace.address, #trace.code, #trace.code/4, trace.loop,
      info.nins, info.nk, info.nexit, info.link, quoted(info.linktype), quoted(filename)))
    manifest:write(index < #traces and ',\n' or '\n')
    assembly:write(string.format("---- TRACE %d final mcode %d bytes base=0x%08x loop_offset=%d link=%d (%s)\n",
      trace.id, #trace.code, trace.address, trace.loop, info.link, info.linktype))
    local context = disassembler.create(trace.code, trace.address, function(s) assembly:write(s) end)
    context.symtab = symbols
    context.hexdump = 8
    if trace.loop ~= 0 then
      context:disass(0, trace.loop)
      assembly:write("->LOOP:\n")
      context:disass(trace.loop, #trace.code-trace.loop)
    else
      context:disass(0, #trace.code)
    end
    assembly:write("\n")
  end
  manifest:write('  ]\n}\n')
  manifest:close()
  assembly:close()
  return #traces
end

return export
