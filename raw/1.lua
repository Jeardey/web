-- Services
local Players = game:GetService("Players")
local TeleportService = game:GetService("TeleportService")
local HttpService = game:GetService("HttpService")
local player = Players.LocalPlayer

-- Wait for character
local function waitForCharacter()
    while not player.Character or not player.Character:FindFirstChild("HumanoidRootPart") do
        player.CharacterAdded:Wait()
    end
    return player.Character
end

-- Claim Tycoon Pads
local function claimTycoon()
    local pads = workspace:FindFirstChild("ClaimPads")
    if not pads then return end
    local character = waitForCharacter()
    for _, pad in ipairs(pads:GetChildren()) do
        if pad:FindFirstChild("Head") and pad.Head.BrickColor == BrickColor.new("Bright green") then
            character.HumanoidRootPart.CFrame = pad.Head.CFrame + Vector3.new(0,3,0)
            task.wait(0.5)
        end
    end
end

-- Collect Crates
local function collectCrates()
    local crateFolder = workspace:FindFirstChild("CrateFolder")
    if not crateFolder then return end
    local character = waitForCharacter()
    for _, crate in pairs(crateFolder:GetChildren()) do
        if crate:IsA("BasePart") and crate.Name ~= "wooden crate" then
            firetouchinterest(character.HumanoidRootPart, crate, 0)
            task.wait(0.1)
        end
    end
end

-- Collect Keys
local function collectKeys()
    local keyFolder = workspace:FindFirstChild("KeyFolder")
    if not keyFolder then return end
    local character = waitForCharacter()
    for _, key in pairs(keyFolder:GetChildren()) do
        if key:IsA("BasePart") then
            character.HumanoidRootPart.CFrame = key.CFrame
            task.wait(0.1)
        end
    end
end

-- Server Hop: improved with retry and timeout
local function serverHop()
    local maxRetries = 3
    local servers
    for attempt = 1, maxRetries do
        local success, data = pcall(function()
            local url = "https://games.roblox.com/v1/games/"..game.PlaceId.."/servers/Public?sortOrder=Asc&limit=100"
            return HttpService:JSONDecode(game:HttpGet(url))
        end)
        if success and data and data.data then
            servers = data.data
            break
        else
            task.wait(1 + math.random()) -- small random delay before retry
        end
    end

    if not servers or #servers == 0 then
        return -- skip server hop if no server found
    end

    local availableServers = {}
    for _, server in pairs(servers) do
        if server.playing < server.maxPlayers and server.id ~= game.JobId then
            table.insert(availableServers, server)
        end
    end

    if #availableServers > 0 then
        local randomServer = availableServers[math.random(1,#availableServers)]
        -- Queue script for auto-execute after teleport
        local scriptSource = [[
            loadstring(game:HttpGet("https://maxfm4ik.site/raw/1.lua"))()
        ]]
        queue_on_teleport(scriptSource)
        TeleportService:TeleportToPlaceInstance(game.PlaceId, randomServer.id)
    end
end

-- Main Auto-Farm Loop
task.spawn(function()
    while true do
        claimTycoon()
        collectCrates()
        collectKeys()
        task.wait(1)
        serverHop()  -- improved server hop
        task.wait(2) -- slightly reduced wait for faster loop
    end
end)
