local Plants = require(script.Parent.Plants)
local Shop = {}
local PRICES = {Tomato = 5, Sunflower = 8, Pumpkin = 15}

function Shop.Sell(player, plot)
    if not Plants.IsReady(plot) then return 0 end
    local coins = PRICES[plot.Seed] or 0
    player:SetAttribute("Coins", (player:GetAttribute("Coins") or 0) + coins)
    plot.Occupied = false
    return coins
end

return Shop