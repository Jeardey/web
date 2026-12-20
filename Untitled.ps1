$out = Join-Path $env:TEMP 'mister-koroche.mp3'
$wmp = New-Object -ComObject WMPlayer.OCX
$wmp.URL = $out
$wmp.controls.play()

# Wait until playback actually starts (playState 3 = Playing)
$timeout = 50
while ($wmp.playState -ne 3 -and $timeout -gt 0) {
    Start-Sleep -Milliseconds 100
    $timeout--
}

# Wait until playback finishes (playState 1 = Stopped, 8 = MediaEnded)
while ($wmp.playState -eq 3 -or $wmp.playState -eq 6 -or $wmp.playState -eq 9) {
    Start-Sleep -Milliseconds 200
}

$wmp.close()
