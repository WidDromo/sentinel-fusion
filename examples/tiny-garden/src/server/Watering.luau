local Plants = require(script.Parent.Plants)
local Watering = {}
local WATER_BONUS = 10

function Watering.Water(plot, elapsed)
    return Plants.Grow(plot, elapsed + WATER_BONUS)
end

return Watering