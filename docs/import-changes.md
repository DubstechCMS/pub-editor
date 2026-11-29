# Änderungen am Importer (libmspub)

Basis: libmspub `master` (Commit `33709dc`). Getestet mit echten Publisher-Dateien (Formulare, Briefe, Serienbriefe, Urkunden, Eintrittskarten, Katalog).

| Änderung | Wirkung |
|---|---|
| WordArt (`gtextUNICODE` 0xC0C0, `gtextFont` 0xC0C5) einlesen | WordArt-Überschriften fehlten bisher komplett. Sie werden jetzt als zentrierter Text in Schriftart und Farbe des Originals ausgegeben. Bei heller Füllung mit dunkler Kontur wird die Konturfarbe verwendet. |
| Komplexe OfficeArt-Eigenschaften, die keine Arrays sind, als rohe Bytes lesen | Vorher wurden Zeichenketten fälschlich als Array gelesen. Dadurch verschoben sich auch alle folgenden Eigenschaften derselben Form. |
| 32-Bit-Textoffsets für Zeichen- und Absatzformate | Bei Dokumenten mit mehr als 64 KB Text gingen alle Formatierungen (Schriftgröße, fett, Farbe) verloren, weil die Offsets in 16 Bit abgeschnitten wurden. |
| Zeilenumbrüche (`\r`, `\v`) innerhalb eines Absatzes erhalten | Mehrzeilige Absätze liefen vorher in eine Zeile zusammen. |
| Tabstopps ausgeben | Tabstopps wurden gelesen, aber nie an das Ausgabeformat übergeben. Alle Einträge eines Tabstopps werden jetzt gelesen. |
| Hoch- und Tiefstellung: nur das untere Byte auswerten | Fußnotenzeichen wie „39,90 €¹“ waren nicht hochgestellt. |

## Offene Punkte

- Zeilenabstand (Publisher-Einheit „sp“) wirkt teils zu eng. Messung an der Publisher-Druckvorschau des Mitgliedsantrags (Calibri 12 pt):
  - Absatz mit gelesenem Wert 0,8 sp: Zeilenabstand in Publisher ca. 15,3 pt (unsere Ausgabe: 80 % ≈ 11,7 pt)
  - Absatz mit gelesenem Wert 0,5 sp: Zeilenabstand in Publisher ca. 13,0 pt (unsere Ausgabe: 50 % ≈ 7,3 pt)
  - Das passt weder zu einem festen Faktor noch zur bisherigen Umrechnung. Vermutung: Publisher setzt eine Mindesthöhe pro Zeile, oder die Absatzformate werden noch dem falschen Absatz zugeordnet (siehe FIXME zu STSH in `parseDefaultStyle`). Weitere Referenzen nötig.
  - 80 % ist mit Abstand der häufigste Wert in allen 57 Testdateien (1961 Absätze), also vermutlich der Publisher-Standard.
- Art der Tabstopps (links, rechts, Dezimal) und Füllzeichen sind noch unbekannt.
- WordArt-Effekte (Verlauf, Schatten, Formen) werden vereinfacht dargestellt.
