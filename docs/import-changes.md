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
| Leere Seiten ausgeben | Seiten ohne eigene Objekte fehlten (leeres Dokument, A5-Seite, erste Seite eines zweiseitigen Dokuments). Seitenzahl und Seitengröße bleiben jetzt erhalten. |
| Masterseiten als eigene Masterseite ausgeben | Objekte der Masterseite wurden nur in Seiten mit eigenen Objekten kopiert. Jetzt einmal als `startMasterPage`, die Seiten verweisen per `librevenge:master-page-name` darauf. |
| Seitenzahlfeld (Quill-Chunk `TOKN`) | Das „#“ im Text ist ein Feld, wenn `TOKN` an dieser Zeichenposition den Typ 1 (Eigenschaft 0x2201) meldet. Wird als `insertField` (`text:page-number`) ausgegeben. |
| WordArt: Größe, Stil, Effekt | Publisher speichert keine Schriftgröße (gtextSize fehlt), der Text füllt die Form: Größe = Höhe / 1,4 (36 pt bei der Standardform). Fett/kursiv aus den gtext-Bool-Eigenschaften (0x00FF) statt immer fett. Formeffekt, Füllung, zweite Verlaufsfarbe, Kontur und Schatten als `pub:wordart*`-Eigenschaften am Textrahmen. |
| Absatzformat „Normal“ (erste Absatzvorlage) als Vorgabe | Absätze ohne eigene Vorlage erben jetzt Zeilenabstand 1,19 sp und 6 pt Abstand nach, wie in Publisher. Zeilenabstand wird immer ausgegeben, auch 1 sp. |
| Tabstopp-Ausrichtung und Füllzeichen | Eintrag 0x01 (unteres Byte: 0 links, 1 rechts, 2 zentriert, 3 dezimal) und 0x02 (Füllzeichen, z. B. `.`) jedes Tabstopps. |
| Aufzählungen und Nummerierung | Block 0x57 wurde mit falschen Daten gelesen. Typ 0x17 = Aufzählungszeichen (Zeichen in 0x01, Symbol-Code), sonst Zahlenformat; Trennzeichen aus 0x58 (oberes Wort, 2 = „1.“). Ausgabe als Absatzeigenschaften `librevenge:list-type`, `text:bullet-char`, `style:num-format/-prefix/-suffix`. |

## Offene Punkte

- Zeilenabstand: gelöst. Gemessen an Publisher-PDFs: Zeilenabstand von N sp = N × (Zeilenhöhe der Schrift) × Schriftgröße, Calibri 1,2207 em, Impact 1,2197 em; dazu 6 pt Abstand nach aus der Vorlage „Normal“. Punktwerte (Bit 0 gesetzt, Wert in 1/8 EMU) gelten exakt.
- Tabstopps zentriert/dezimal (Werte 2/3) sind aus echten Dateien abgeleitet, aber nicht mit einer Referenzdatei geprüft.
- WordArt-Effekte: Kontur und Schatten werden dargestellt, Formen (Bogen, Welle, …) und Verläufe nur als Daten am Objekt (`wordart.shape`, `wordart.fill2`).
- Tabellen: Zellränder und Zellfüllungen werden noch nicht gelesen; Zellen werden als einzelne Textrahmen importiert.
