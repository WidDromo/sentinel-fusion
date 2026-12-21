-- Fictional demo project. Not connected to Roblox Studio.
local Plants = {}
local GROW_TIME = 45
local MAX_STAGE = 4

function Plants.Plant(plot, seed)
    if plot.Occupied then return false end
    plot.Occupied = true
    plot.Seed = seed
    plot.Stage = 1
    return true
end

function Plants.Grow(plot, elapsed)
    if not plot.Occupied then return nil end
    plot.Stage = math.min(MAX_STAGE, 1 + math.floor(elapsed / GROW_TIME))
    return plot.Stage
end

function Plants.IsReady(plot)
    return plot.Stage == MAX_STAGE
end

return Plants