$url = 'https://web-roan-six-28.vercel.app/%D0%BC%D0%B8%D1%81%D1%82%D0%B5%D1%80%20%D0%BA%D0%BE%D1%80%D0%BE%D1%87%D0%B5.mp3'
$out = Join-Path $env:TEMP 'mister-koroche.mp3'

Write-Host "Downloading MP3..."
Invoke-WebRequest -Uri $url -OutFile $out -UseBasicParsing

$file = Get-Item $out -ErrorAction Stop
Write-Host "Downloaded $($file.Length) bytes to $out"

Add-Type -AssemblyName PresentationCore
$player = New-Object System.Windows.Media.MediaPlayer
$player.Open([Uri]$out)
$player.Play()

$timeout = 100 # 10 seconds (100 * 100ms)
$count = 0
while (-not $player.NaturalDuration.HasTimeSpan -and $count -lt $timeout) {
    Start-Sleep -Milliseconds 100
    $count++
}

if (-not $player.NaturalDuration.HasTimeSpan) {
    Write-Warning "Timed out waiting for MediaPlayer to load the file."
    $player.Close()
    return
}

$ms = [int]$player.NaturalDuration.TimeSpan.TotalMilliseconds + 500
Write-Host "Playing for $ms ms..."
Start-Sleep -Milliseconds $ms

$player.Stop()
$player.Close()
Write-Host "Done."
