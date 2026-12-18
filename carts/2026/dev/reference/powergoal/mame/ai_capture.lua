-- Reuse the retained ordinary input scenario only for human selection captures.
-- No writes to game RAM or CPU state are performed by this capture wrapper.
local source = debug.getinfo(1, "S").source:sub(2)
local directory = assert(source:match("^(.*)/[^/]+$"))
local kind = os.getenv("PWRGOAL_AI_CAPTURE_KIND")
if kind == "selector" or kind == "order" then
    dofile(directory .. "/scenario.lua")
end
dofile(directory .. "/trace_window.lua")
