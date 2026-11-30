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
| Tabellen: Zellränder und Zellfüllungen | Publisher speichert die Linien und Füllungen einer Tabelle nicht im Tabellen- oder Zellen-Chunk, sondern als eigene OfficeArt-Formen ohne Client-Daten (meist in einer eigenen Zeichnung). Ihr Client-Anker (0xF010) enthält statt Koordinaten: 0x01 Art (0 Zelle, 1 waagerechte Linie, 2 senkrechte Linie), 0x02 Folgenummer der Tabelle (Blocktyp 0x68), 0x03 Zellnummer (Reihenfolge im Zellen-Chunk), 0x04/0x06 erste/letzte Zeilengrenze, 0x05/0x07 erste/letzte Spaltengrenze (fehlend = 0). Jede Linie ist ein Abschnitt auf einer Gitterlinie; fehlt er, hat die Zelle dort keinen Rand. Breite = lineWidth (0x01CB, EMU), Farbe = Füllfarbe (0x0181; die Linie wird als gefüllter Streifen gemalt, eine Linienfarbe ist nicht gesetzt), Zellfüllung = Füllfarbe der Zellform (nur wenn fFilled). Ausgabe je Zelle als `fo:border-left/-top/-right/-bottom` („0.50pt solid #000000“) und `fo:background-color`; der Importer macht daraus `borders.h/v` und `fill` der Tabelle. Geprüft mit dem PDF des Bestellformulars (0,5 pt schwarz, volles Gitter) und dem Kreuzworträtsel der Schatzsuche (nur Teilränder). |
| Schatten von Textrahmen ohne Füllung | Ein Schatten wurde nur an gefüllte Formen (`draw:shadow` im Stil) übergeben. Textrahmen ohne Füllung tragen ihn jetzt als `pub:shadow` (Farbe), `pub:shadow-dx/-dy`, `pub:shadow-opacity` am Textrahmen. |

## Offene Punkte

- Zeilenabstand: gelöst. Gemessen an Publisher-PDFs: Zeilenabstand von N sp = N × (Zeilenhöhe der Schrift) × Schriftgröße, Calibri 1,2207 em, Impact 1,2197 em; dazu 6 pt Abstand nach aus der Vorlage „Normal“. Punktwerte (Bit 0 gesetzt, Wert in 1/8 EMU) gelten exakt.
- Tabstopps zentriert/dezimal (Werte 2/3) sind aus echten Dateien abgeleitet, aber nicht mit einer Referenzdatei geprüft.
- WordArt-Effekte: Kontur und Schatten werden dargestellt, Formen (Bogen, Welle, …) und Verläufe nur als Daten am Objekt (`wordart.shape`, `wordart.fill2`).
- Tabellen: Linienart (gestrichelt), Zelleninnenränder und Tabellenformate werden nicht gelesen. Die Farbe der Ränder kommt aus der Füllfarbe der Linienform; das ist nur an schwarzen Rändern geprüft. Die Referenzdatei 70-tabelle-2x3 (per COM angelegt) enthält keine Linienformen, wird also ohne Rand importiert.
- Verkettete Textrahmen: In keiner Test- oder Vorlagendatei vorhanden (kein `hspNext` 0x008A, keine geteilten Text-IDs); libmspub liefert keine Verkettung.
- Schatten anderer Art als „versetzt“ (z. B. WordArt-Schatten Typ 2) werden an Formen weiterhin nicht als `draw:shadow` ausgegeben; WordArt hat dafür `pub:wordart-shadow`.
