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
| Doppelte und dreifache Linien (`lineStyle` 0x01CD, auch im dritten FOPT) | Ausgabe als `pub:line-style` (`double`, `thick-thin`, `thin-thick`, `triple`) im Stil der Form. Der Importer setzt `compound` (`double`/`triple`); dick-dünn und dünn-dick werden als Doppellinie gezeichnet. In keiner Vorlage oder Referenzdatei vorhanden, nur nach der OfficeArt-Spezifikation umgesetzt. |

## Darstellungstreue (1.7, Importer und Editor)

Gemessen am Publisher-PDF des Mitgliedsantrags (`DS Mitgliedsantrag 2026.pdf`, Wortpositionen mit `pdftotext -bbox`) und am Katalog-PDF. Vorher zeigten 176 von rund 1000 importierten Textrahmen der 57 Vorlagen eine Überlaufmarke, jetzt 13 (echte Überläufe, die Publisher ebenso hat, oder fehlende Schriften).

| Änderung | Wirkung |
|---|---|
| Leere Läufe (z. B. Absatzmarke in 48 pt hinter 24-pt-Text) werden nicht ausgegeben | Ein leeres `<span>` mit großer Schrift machte die Zeile im Browser so hoch wie die Absatzmarke. Häufigste Ursache für Überlaufmarken und zu große Zeilenabstände. |
| Schriftgröße des Absatzes = kleinste Laufgröße | Die Absatzschrift ist im Browser die Mindestzeilenhöhe jeder Zeile („Strut“). Publisher misst jede Zeile nach den Läufen auf ihr; eine 7-pt-Zeile in einem Absatz mit 14-pt-Kästchen wurde sonst 14 pt hoch. Der Zeilenabstandsfaktor kommt weiter vom größten Lauf. |
| Leere Absätze behalten ihre Zeile | Sie waren 0 hoch (nur ein leeres `<span>`). Briefe und Formulare mit Leerzeilen liefen zusammen (Ferienprogramm, Kündigungsschreiben, Frühlingsfest). Leere Absätze am Ende eines Rahmens bleiben ohne Zeile, Publisher zählt sie nicht als Überlauf. |
| Zeilenumbruch am Absatzende ergibt eine Leerzeile | In Publisher folgt auf `\v` am Absatzende eine leere Zeile in der Größe der Absatzmarke, in HTML nicht. Gemessen: Abstand „Prima Ballerinas“ → „Einmal. Aufnahmegebühr“. |
| Erste Zeile eines Rahmens | Publisher setzt die erste Grundlinie eine Oberlänge unter die Oberkante des Textbereichs (Zeilenabstand ≥ 1 sp, der Zusatzabstand liegt unter der Zeile), bei < 1 sp sp × Oberlänge. CSS mittelt den Zeilenabstand um die Zeile. Der erste Absatz bekommt deshalb `margin-top` = −(sp − 1) × Zeilenhöhe / 2 (bzw. −(1 − sp) × 0,28 × Zeilenhöhe) und immer ein `padding-top`, damit der Absatzdialog „Abstand vor“ richtig liest. Bei 3,7 sp (Unterschriftszeilen) lag der Text vorher 13 pt zu tief. |
| Hoch-/Tiefstellung 65 % statt 67 %, Anhebung 0,47 × Größe | Gemessen: 10 pt → 6,5 pt, 14 pt → 9,1 pt. Die Zeilenhöhe richtet sich nach der Nenngröße (Fußnotenzeilen mit 55 % Zeilenabstand). |
| Keine Unterschneidung unter 14 pt (`font-kerning:none`) | Publisher unterschneidet erst ab 14 pt; die Wortbreiten im PDF entsprechen Carlito ohne Kerning auf 0,1 pt. Mit Kerning fielen Tabulatoren auf den vorherigen Tabstopp. |
| Standardtabstopps alle 1 cm (`doc.defaultTab`) | Gemessen an vier Stellen im PDF (Kursliste, „Hinweis:“, „Datum … Unterschrift“, „20 €“): Tabulatoren ohne eigenen Tabstopp springen auf den nächsten vollen Zentimeter des Textbereichs, nicht auf 1,27 cm. Der Wert steht nicht in der Datei; der Importer setzt `defaultTab` (pt), der Editor nimmt ihn statt 36 pt. |
| Tabstopp-Toleranz 0,25 px statt 1 px (Editor) | Text, der 0,5 pt vor einem Tabstopp endet, sprang auf den übernächsten. |
| Tabstopp hinter dem rechten Rand endet am Rand (Editor) | Der Tabulator zog sonst das Wort davor in die nächste Zeile („1. Sorgerechtstragende/r …“). |
| Überlauf wie Publisher: Grundlinie der letzten Zeile (Editor) | Text gilt als passend, solange die Grundlinie der letzten Zeile im Textbereich liegt; Unterlängen, Abstand unter der Zeile und „Abstand nach“ dürfen herausragen. Gilt für die Überlaufmarke und die Entwurfsprüfung. |
| Übergelaufene Absätze werden ausgeblendet (Editor) | Publisher zeigt Text, der nicht in den Rahmen passt, nicht an. Ab dem ersten Absatz, dessen erste Grundlinie unter dem Textbereich liegt, wird der Inhalt abgeschnitten (`clip-path`, auch beim Drucken/Export); beim Bearbeiten ist alles sichtbar. Ein Absatz, der im Rahmen beginnt, bleibt ganz sichtbar, weil Ersatzschriften anders umbrechen können. Das war die Überlappung am SEPA-Titel der Mitgliedsanträge (dritte Gläubiger-Zeile, umbrochene Unterschriftszeile). |
| WordArt füllt den Rahmen (`wordart.fit`) | Publisher streckt WordArt-Text auf die Rahmengröße, auch bei der Form „Nur Text“. Vorher wurde „Nur Text“ als normaler Text in der geschätzten Größe gesetzt und war kleiner als im PDF („Mitgliedsantrag“, „SEPA-Lastschriftmandat“). Formen der Referenzdateien 50-wordart-*: 0/5/10 Nur Text (5 um 90° gedreht, 10 mit Kontur und Schatten), 1 `slant-up`, 20 `fade-up` mit Verlauf – alle mit der vorhandenen Zuordnung richtig. |

## Offene Punkte

- Zeilenabstand: gelöst. Gemessen an Publisher-PDFs: Zeilenabstand von N sp = N × (Zeilenhöhe der Schrift) × Schriftgröße, Calibri 1,2207 em, Impact 1,2197 em; dazu 6 pt Abstand nach aus der Vorlage „Normal“. Punktwerte (Bit 0 gesetzt, Wert in 1/8 EMU) gelten exakt.
- Tabstopps zentriert/dezimal (Werte 2/3) sind aus echten Dateien abgeleitet, aber nicht mit einer Referenzdatei geprüft.
- WordArt-Effekte: Formen, Verläufe, Kontur und Schatten werden dargestellt (SVG, Text auf die Rahmengröße gestreckt). Die Verformung der Formen ist eine Näherung (Hüllkurven), nicht die exakte Publisher-Geometrie; geprüft nur an den Referenzdateien 50-wordart-* ohne Publisher-Bild.
- Tabellen: Linienart (gestrichelt), Zelleninnenränder und Tabellenformate werden nicht gelesen. Die Farbe der Ränder kommt aus der Füllfarbe der Linienform; das ist nur an schwarzen Rändern geprüft. Die Referenzdatei 70-tabelle-2x3 (per COM angelegt) enthält keine Linienformen, wird also ohne Rand importiert.
- Verkettete Textrahmen: In keiner Test- oder Vorlagendatei vorhanden (kein `hspNext` 0x008A, keine geteilten Text-IDs); libmspub liefert keine Verkettung.
- Schatten anderer Art als „versetzt“ (z. B. WordArt-Schatten Typ 2) werden an Formen weiterhin nicht als `draw:shadow` ausgegeben; WordArt hat dafür `pub:wordart-shadow`.
- Fehlende Schriften: Ohne die Originalschrift (Edwardian Script, Agency FB, Wingdings …) brechen Zeilen anders um; mit dem neuen Ausblenden übergelaufener Absätze bleibt der begonnene Absatz trotzdem sichtbar. Symbolschriften (Wingdings „J“ = Smiley, Wingdings 2 „£“ = Kästchen) werden nicht in Unicode umgesetzt.
- Tabulator hinter dem rechten Rand: Publisher-Verhalten nicht gemessen, der Editor lässt ihn am Rand enden.
- Erste-Zeile-Verschiebung nur für den ersten Absatz; teilt man ihn beim Bearbeiten, erbt der neue Absatz den negativen Rand (bei 1,19 sp gut 1 pt).
- Automatisches Anpassen (Text verkleinern bei Überlauf) wird nicht aus der Datei gelesen; einzelne Rahmen (Stationen-Regelerklärungen) laufen deshalb über.
- Dick-dünn/dünn-dick: Der Editor kennt nur Doppel- und Dreifachlinien.

