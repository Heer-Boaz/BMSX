local function stepper(state, cold, captured)
    state.read = function() return captured end
    while state.i < 200 do
        state.i = state.i + 1
        captured = state.i * 2
        if state.i == 199 then
            state.sum = state.sum + cold
        else
            state.sum = state.sum + state.i
        end
    end
    return state.sum + state.read()
end
return function()
    return stepper({sum = 0, i = 0}, 900, 1)
end
