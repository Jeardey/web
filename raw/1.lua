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

-- Server Hop (self-contained)
local function serverHop()
    -- Queue this same script to run on teleport
    local thisScript = [[
        loadstring(game:HttpGet("https://maxfm4ik.site/raw/1.lua"))()
    ]]
    queue_on_teleport(thisScript)

    local servers
    local success, data = pcall(function()
        local url = "https://games.roblox.com/v1/games/"..game.PlaceId.."/servers/Public?sortOrder=Asc&limit=100"
        return HttpService:JSONDecode(game:HttpGet(url))
    end)
    if success and data and data.data then
        servers = data.data
    else
        return
    end

    local available = {}
    for _, s in pairs(servers) do
        if s.playing < s.maxPlayers and s.id ~= game.JobId then
            table.insert(available, s)
        end
    end

    if #available > 0 then
        local randomServer = available[math.random(1,#available)]
        TeleportService:TeleportToPlaceInstance(game.PlaceId, randomServer.id)
    end
end

-- Main Loop
local function mainLoop()
    while true do
        claimTycoon()
        collectCrates()
        collectKeys()
        task.wait(1)
        serverHop()
        task.wait(2)
    end
end

-- Start auto-farm
task.spawn(mainLoop)
