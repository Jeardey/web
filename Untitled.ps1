$url = 'https://web-roan-six-28.vercel.app/%D0%BC%D0%B8%D1%81%D1%82%D0%B5%D1%80%20%D0%BA%D0%BE%D1%80%D0%BE%D1%87%D0%B5.mp3'
$out = Join-Path $env:TEMP 'mister-koroche.mp3'

Invoke-WebRequest -Uri $url -OutFile $out

Add-Type -AssemblyName PresentationCore
$player = New-Object System.Windows.Media.MediaPlayer
$player.Open([Uri]$out)
$player.Play()

while ($player.NaturalDuration.HasTimeSpan -eq $false) { Start-Sleep -Milliseconds 100 }
Start-Sleep -Milliseconds ([int]$player.NaturalDuration.TimeSpan.TotalMilliseconds + 500)
$player.Stop()
$player.Close()