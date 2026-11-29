# Exportiert alle .pub-Dateien eines Ordners (mit Unterordnern) mit dem installierten Publisher als PDF.
# Die .pub-Dateien werden nur lesend geöffnet und nicht verändert.
param(
  [Parameter(Mandatory=$true)][string]$Ordner,
  [string]$Ziel = (Join-Path $env:USERPROFILE 'Desktop\Publitor-Referenz')
)

New-Item -ItemType Directory -Force -Path $Ziel | Out-Null
$pub = New-Object -ComObject Publisher.Application
$dateien = Get-ChildItem -Path $Ordner -Filter *.pub -Recurse
$ok = 0; $fehler = 0; $i = 0
foreach ($f in $dateien) {
  $i++
  $name = ($f.FullName.Substring($Ordner.Length).TrimStart('\') -replace '[\\/]', ' - ') -replace '\.pub$', '.pdf'
  $pdf = Join-Path $Ziel $name
  Write-Host "[$i/$($dateien.Count)] $($f.Name)"
  try {
    $doc = $pub.Open($f.FullName, $true, $false)   # nur lesen, nicht in "Zuletzt verwendet"
    $doc.ExportAsFixedFormat(2, $pdf)                  # 2 = PDF
    $doc.Close()
    $ok++
  } catch {
    Write-Host "   Fehler: $($_.Exception.Message)" -ForegroundColor Yellow
    $fehler++
  }
}
$pub.Quit()
[System.Runtime.InteropServices.Marshal]::ReleaseComObject($pub) | Out-Null
Write-Host ""
Write-Host "Fertig: $ok PDFs in $Ziel, $fehler Fehler." -ForegroundColor Green
