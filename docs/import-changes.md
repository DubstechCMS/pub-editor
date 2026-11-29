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

- Zeilenabstand (Publisher-Einheit „sp“) wirkt teils zu eng. Dazu braucht es Vergleichsdrucke aus Publisher.
- Art der Tabstopps (links, rechts, Dezimal) und Füllzeichen sind noch unbekannt.
- WordArt-Effekte (Verlauf, Schatten, Formen) werden vereinfacht dargestellt.
