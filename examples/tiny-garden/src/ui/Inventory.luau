local Inventory = {}

function Inventory.Render(label, player)
    label.Text = string.format("Coins: %d", player:GetAttribute("Coins") or 0)
end

return Inventory