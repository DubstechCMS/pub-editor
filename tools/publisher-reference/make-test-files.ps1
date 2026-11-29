# Legt mit dem installierten Publisher kleine Testdateien an, die sich jeweils nur in EINEM Merkmal unterscheiden.
# Jede Datei wird als .pub und als .pdf gespeichert. Daraus wird das Dateiformat verglichen (nur Interoperabilität).
param([string]$Ziel = (Join-Path $env:USERPROFILE 'Desktop\Publitor-Referenz\Tests'))

New-Item -ItemType Directory -Force -Path $Ziel | Out-Null
# Use the Publisher window that is already open (a new hidden instance can hang on a start dialog).
try { $pub = [System.Runtime.InteropServices.Marshal]::GetActiveObject('Publisher.Application') }
catch { Write-Host 'Bitte zuerst Publisher normal starten (leere Publikation), dann dieses Skript erneut ausfuehren.' -ForegroundColor Yellow; exit 1 }
$log = Join-Path $Ziel 'protokoll.txt'
"Publisher-Version: $($pub.Version) $($pub.Build)" | Out-File $log -Encoding utf8

function Test($name, [scriptblock]$machen) {
  Write-Host "Test: $name"
  try {
    $doc = $pub.NewDocument()
    $seite = $doc.Pages.Item(1)
    & $machen $doc $seite
    $doc.SaveAs((Join-Path $Ziel "$name.pub"))
    $doc.ExportAsFixedFormat(2, (Join-Path $Ziel "$name.pdf"))
    $doc.Close()
    "OK     $name" | Out-File $log -Append -Encoding utf8
  } catch {
    Write-Host "   Fehler: $($_.Exception.Message)" -ForegroundColor Yellow
    "FEHLER $name : $($_.Exception.Message)" | Out-File $log -Append -Encoding utf8
    try { $doc.Close() } catch {}
  }
}

function Box($seite, $text, $l = 72, $t = 72, $w = 300, $h = 100) {
  $s = $seite.Shapes.AddTextbox(1, $l, $t, $w, $h)
  $s.TextFrame.TextRange.Text = $text
  return $s
}

# Grundlage
Test '00-leer' { param($d, $p) }
Test '01-text-einfach' { param($d, $p) Box $p 'Hallo Welt' | Out-Null }
Test '02-text-zwei-absaetze' { param($d, $p) Box $p "Erster Absatz`rZweiter Absatz" | Out-Null }

# Schrift
Test '10-schrift-arial-12' { param($d, $p) $s = Box $p 'Schrifttest'; $s.TextFrame.TextRange.Font.Name = 'Arial'; $s.TextFrame.TextRange.Font.Size = 12 }
Test '11-schrift-arial-24' { param($d, $p) $s = Box $p 'Schrifttest'; $s.TextFrame.TextRange.Font.Name = 'Arial'; $s.TextFrame.TextRange.Font.Size = 24 }
Test '12-schrift-fett' { param($d, $p) $s = Box $p 'Schrifttest'; $s.TextFrame.TextRange.Font.Bold = -1 }
Test '13-schrift-kursiv' { param($d, $p) $s = Box $p 'Schrifttest'; $s.TextFrame.TextRange.Font.Italic = -1 }
Test '14-schrift-rot' { param($d, $p) $s = Box $p 'Schrifttest'; $s.TextFrame.TextRange.Font.Color.RGB = 0x0000FF }
Test '15-schrift-hochgestellt' { param($d, $p) $s = Box $p 'x2'; $s.TextFrame.TextRange.Characters(2, 1).Font.Superscript = -1 }
Test '16-schrift-sperrung' { param($d, $p) $s = Box $p 'Gesperrt'; $s.TextFrame.TextRange.Font.Tracking = 2 }

# Zeilenabstand und Absatz
foreach ($z in 0.75, 1, 1.5, 2) {
  $n = ('{0:0.00}' -f $z) -replace '[.,]', '_'
  Test "20-zeilenabstand-$n" ([scriptblock]::Create("param(`$d, `$p) `$s = Box `$p `"Zeile eins`rZeile zwei`rZeile drei`"; `$s.TextFrame.TextRange.ParagraphFormat.LineSpacing = $z * 12"))
}
Test '24-abstand-vor-nach' { param($d, $p) $s = Box $p "Absatz A`rAbsatz B"; $s.TextFrame.TextRange.ParagraphFormat.SpaceBefore = 6; $s.TextFrame.TextRange.ParagraphFormat.SpaceAfter = 12 }
Test '25-ausrichtung-mitte' { param($d, $p) $s = Box $p 'Zentriert'; $s.TextFrame.TextRange.ParagraphFormat.Alignment = 1 }
Test '26-einzug' { param($d, $p) $s = Box $p 'Eingerueckt'; $s.TextFrame.TextRange.ParagraphFormat.LeftIndent = 36; $s.TextFrame.TextRange.ParagraphFormat.FirstLineIndent = 18 }
Test '27-aufzaehlung' { param($d, $p) $s = Box $p "Eins`rZwei`rDrei"; $s.TextFrame.TextRange.ParagraphFormat.ListType = 1 }

# Tabulatoren
Test '30-tab-standard' { param($d, $p) Box $p "Name`tWert" | Out-Null }
Test '31-tab-links-100' { param($d, $p) $s = Box $p "Name`tWert"; $s.TextFrame.TextRange.ParagraphFormat.Tabs.Add(100, 0, 0) | Out-Null }
Test '32-tab-rechts-200' { param($d, $p) $s = Box $p "Name`tWert"; $s.TextFrame.TextRange.ParagraphFormat.Tabs.Add(200, 2, 0) | Out-Null }
Test '33-tab-punkte' { param($d, $p) $s = Box $p "Name`tWert"; $s.TextFrame.TextRange.ParagraphFormat.Tabs.Add(200, 2, 1) | Out-Null }

# Textfeld
Test '40-textfeld-spalten' { param($d, $p) $s = Box $p ('Spaltentext ' * 40) 72 72 400 200; $s.TextFrame.Columns = 2 }
Test '41-textfeld-raender' { param($d, $p) $s = Box $p 'Raender'; $s.TextFrame.MarginLeft = 20; $s.TextFrame.MarginTop = 10 }
Test '42-textfeld-unten' { param($d, $p) $s = Box $p 'Unten'; $s.TextFrame.VerticalTextAlignment = 3 }
Test '43-textfeld-gedreht' { param($d, $p) $s = Box $p 'Gedreht'; $s.Rotation = 30 }
Test '44-textfeld-fuellung' { param($d, $p) $s = Box $p 'Gefuellt'; $s.Fill.ForeColor.RGB = 0xCCFFCC; $s.Line.Visible = -1; $s.Line.Weight = 2 }

# WordArt
foreach ($e in 0, 1, 5, 10, 20) { Test "50-wordart-$e" ([scriptblock]::Create("param(`$d, `$p) `$p.Shapes.AddTextEffect($e, 'WordArt', 'Arial Black', 36, 0, 0, 72, 72) | Out-Null")) }

# Formen und Linien
Test '60-rechteck' { param($d, $p) $p.Shapes.AddShape(1, 72, 72, 100, 50) | Out-Null }
Test '61-ellipse' { param($d, $p) $p.Shapes.AddShape(9, 72, 72, 100, 50) | Out-Null }
Test '62-linie-gestrichelt' { param($d, $p) $l = $p.Shapes.AddLine(72, 72, 300, 72); $l.Line.DashStyle = 4; $l.Line.Weight = 3 }
Test '63-stern' { param($d, $p) $p.Shapes.AddShape(92, 72, 72, 100, 100) | Out-Null }

# Tabelle
Test '70-tabelle-2x3' { param($d, $p) $t = $p.Shapes.AddTable(2, 3, 72, 72, 300, 60); $t.Table.Cells.Item(1, 1).TextRange.Text = 'A1' }

# Masterseite und Seitenzahl
Test '80-masterseite-text' { param($d, $p) $d.MasterPages.Item(1).Shapes.AddTextbox(1, 72, 20, 200, 30).TextFrame.TextRange.Text = 'Kopfzeile' }
Test '81-seitenzahl' { param($d, $p) $s = Box $p 'Seite '; $s.TextFrame.TextRange.InsertPageNumber() | Out-Null }
Test '82-zwei-seiten' { param($d, $p) $d.Pages.Add(1, 1) | Out-Null; Box $d.Pages.Item(2) 'Seite zwei' | Out-Null }

# Seitengroesse
Test '90-seite-a5' { param($d, $p) $d.PageSetup.PageWidth = 419.5; $d.PageSetup.PageHeight = 595.3 }

$pub.Quit()
[System.Runtime.InteropServices.Marshal]::ReleaseComObject($pub) | Out-Null
Write-Host ""
Write-Host "Fertig. Dateien in $Ziel (Details in protokoll.txt)." -ForegroundColor Green
