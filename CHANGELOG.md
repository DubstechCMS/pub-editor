# Änderungen

Alle Versionen von Publitor mit den wichtigsten Neuerungen. Die Installer gibt es unter [Releases](https://github.com/DubstechCMS/pub-editor/releases); installierte Programme aktualisieren sich ab Version 0.7 selbst.

## 1.11.0 – 02.12.2026

Nachtschicht mit Publisher daneben: Vorlagen live verglichen, letzte Funktionen aus dem Menüband nachgebaut.

- **Zeilenabstand wie in Publisher für alle gängigen Schriften:** Die Zeilenhöhe von 20 Schriften wurde in Publisher selbst nachgemessen. Texte in **Arial, Impact, Times New Roman, Arial Black, Georgia, Verdana** u. a. standen bisher bis zu 12 % zu weit auseinander (z. B. *Katalog und Bestellformular*: Bildunterschriften rutschten unter die Bilder, „3,00 € Aufpreis“ fehlte am Seitenende).
- Zeilen in einer anderen Schrift als Calibri werden nicht mehr zusätzlich höher (die Grundlinien von Absatz- und Textschrift lagen verschieden).
- Ältere Dateien mit Zeilenabstand ohne Einheit (z. B. *Stationen Regelerklärungen*) stehen jetzt wie in Publisher einzeilig, der Text läuft nicht mehr aus dem Kasten.
- WordArt-Verläufe mit aufgehellter Zweitfarbe sind grau statt rosa (*Stationen Regelerklärungen*, *Urkunden*).
- **Silbentrennung** trennt Wortteile mit Bindestrich nicht noch einmal („Gerichts-vollzieher“ statt „Gerichts-vollzie-her“, *Ratenzahlung Vereinbarung*).
- **Punkte bearbeiten** (*Format › Effekte*): Eckpunkte jeder Form ziehen, mit Doppelklick auf die Kontur einfügen, mit Entf löschen, Kurven begradigen.
- **Verknüpfte Textfelder: Weiter / Zurück** springen zum nächsten bzw. vorherigen Feld der Kette, auch auf andere Seiten.
- **Typografie ▾**: Ligaturen, bedingte Ligaturen, Schwungschrift, Versal-/Mediävalziffern, Tabellenziffern und Stil-Sets wie in Publisher.
- Menüband *Start* passt wieder ganz in ein 1280 px breites Fenster.

## 1.10.0 – 01.12.2026

Publisher-Menüband Registerkarte für Registerkarte mit Publitor verglichen; was fehlte, ist jetzt da:

- **Farbauswahl wie in Publisher** für alle Farbfelder: Schemafarben mit Farbtönen, Standardfarben, zuletzt verwendete Farben, *Keine Füllung/Linie*, *Weitere Farben …* mit **RGB, CMYK und HSL** sowie **Pipette**.
- **Format übertragen** (Pinsel, <kbd>Strg</kbd>+<kbd>Umschalt</kbd>+<kbd>C</kbd>/<kbd>V</kbd>) für Text und Objekte.
- **Groß-/Kleinschreibung ändern** und **Formatierung löschen**; **Markieren ▾** (alle Textfelder, Bilder, Formen …).
- **Rechtschreibprüfung als Dialog** (<kbd>F7</kbd>): Wort für Wort mit Vorschlägen, Ändern, Alle ändern, Ignorieren, Hinzufügen.
- **Textrichtung** (Text von oben nach unten) und **Spalten** im Textfeld.
- Bildformat: **Einpassen**, **Ausfüllen**, **Zuschnitt löschen**, **Beschriftung**, **Bilder komprimieren**; Grafik-Korrekturen jetzt in *Bildformat*.
- **Formenarten** (fertige Füllung/Linie/Schatten) und **Höhe/Breite in cm** direkt im Menüband.
- Ansicht: **Seitennavigation** und **Felder** ein-/ausblenden, **Grafik-Manager** mit Auflösung aller Bilder.
- Seitenentwurf: **Ausrichten an Führungslinien / Objekten** abschaltbar.
- Sendungen: **Adressblock**, **Grußzeile** und **Empfängerliste** (suchen, Empfänger ausschließen).
- Neuer automatischer Test: alle Befehle des Menübands an einem leeren Dokument in jedem Auswahlzustand.

## 1.9.1 – 01.12.2026

Fehlerbehebungen nach einem Vergleich mit Microsoft Publisher an echten Vorlagen:

- **WMF/EMF-Grafiken** aus `.pub`-Dateien werden angezeigt (vorher leer, z. B. Urkunde Tanzführerschein, Weihnachts-Bingo).
- **Gedrehte Bilder** stehen richtig herum (z. B. Eintrittskarten XMAS 2024, Faltkarte).
- **Bild-Zuschnitt** und **Neu einfärben** aus Publisher werden übernommen; *Neu einfärben* gibt es jetzt auch unter *Grafik-Korrekturen*.
- **Datumsfelder** aus Publisher bleiben Felder und aktualisieren sich; im Dialog *Datum und Uhrzeit* lässt sich „Automatisch aktualisieren“ wählen.
- **Silbentrennung** in importierten Textfeldern wie in Publisher an; mindestens drei Buchstaben kommen in die nächste Zeile.
- Tabstopps jenseits des rechten Rands werden ignoriert (Fußzeilen brechen nicht mehr um); übergelaufener Text wird zeilenweise ausgeblendet.

## 1.8.0 – 30.11.2026

- **Mehrere Fenster:** Jedes Dokument öffnet in einem eigenen Fenster (Neu, Öffnen, Vorlage, zuletzt verwendet, Datei auf das Fenster ziehen). *Ansicht › Fenster wechseln*, *Neues Fenster*, <kbd>Strg</kbd>+<kbd>F6</kbd>. Objekte samt Bildern lassen sich zwischen Fenstern kopieren; Speichern-Abfrage und Wiederherstellung gelten je Fenster.
- **Neue Registerkarte Überprüfen:** Rechtschreibprüfung je Dokument ein/aus mit Sprachwahl (Deutsch/Englisch), Thesaurus mit deutschen Synonymen aus OpenThesaurus (<kbd>Umschalt</kbd>+<kbd>F7</kbd>), Wörter zählen, Designprüfung.
- **Grundlinienraster** (*Seitenentwurf › Grundlinien*): Zeilen in Textfeldern auf ein gemeinsames Raster setzen.
- Zwei-Seiten-Ansicht: Auf der Nachbarseite kann direkt gearbeitet werden; zweiseitige Masterseiten stehen nebeneinander.
- Text in Formen: automatisch anpassen und Überlaufmarke; Suchen und Ersetzen auch in Tabellenzellen und Formen.
- Symbolschriften (Wingdings, Webdings, Symbol, Marlett) aus `.pub`-Dateien werden in Unicode-Zeichen umgesetzt; neue Ersatzschriften für alle in Vorlagen gefundenen, nicht installierten Schriften.
- Schneller bei großen Dokumenten: Bilder werden nur einmal gehalten, auf dem Bildschirm verkleinert gezeigt und ohne Umweg gespeichert; Miniaturen werden nach Bedarf gezeichnet.
- Überlaufmarken werden nach dem Laden der Schriften neu gemessen und sind genauer.

## 1.7.0 – 30.11.2026

- **Auswahlbereich** (<kbd>Alt</kbd>+<kbd>F10</kbd>): alle Objekte der Seite in Ebenen-Reihenfolge, umbenennen, ausblenden, sperren, per Ziehen umordnen.
- **Intelligente Hilfslinien** beim Verschieben und Vergrößern; Ausrichten an der Seite; gleiche Breite, Höhe oder Größe.
- **Text in Formen** per Doppelklick oder <kbd>F2</kbd>.
- **Bildformat:** auf Form zuschneiden, Bildrahmen, Spiegelung, Leuchten, weiche Kanten; Bildplatzhalter.
- **Mehrere Masterseiten** (A, B, C …), auch zweiseitig, mit Zuweisung zu einzelnen, allen, geraden oder ungeraden Seiten.
- **Kopf- und Fußzeile** mit Feldern für Seitenzahl, Seitenanzahl, Datum und Dateiname; Seitenzahlen als 1, i, I, a oder A mit Startnummer.
- **Broschüre und gefaltete Karte** beim Drucken und als PDF.
- **Vorlagengalerie** mit 26 Vorlagen in Kategorien, Vorschaubildern und eigenen Vorlagen; Seitengrößen und Ausrichtung als Menü (u. a. A6, DIN lang, Postkarte, Banner).
- Import: weitere Masterseiten aus `.pub`-Dateien, genauere Zeilenabstände, Leerzeilen, Standardtabstopps und Hochstellung; WordArt füllt ihren Rahmen; Doppel- und Dreifachlinien.

## 1.6.0 – 30.11.2026

- **Schriftart-Dialog** mit Unterstreichungsarten, Kapitälchen, Umriss, Schatten, Relief, Gravur, Skalierung und Zeichenabstand.
- **Formatvorlagen** für Absätze und Zeichen: anwenden, aus Markierung anlegen, ändern, löschen, aus anderen Dokumenten importieren.
- Formatierungszeichen anzeigen, *Nur Text einfügen* (<kbd>Strg</kbd>+<kbd>Umschalt</kbd>+<kbd>V</kbd>), Textdatei einfügen, Links (<kbd>Strg</kbd>+<kbd>K</kbd>), Dokumenteigenschaften.
- **Designprüfung:** Überlauf, Ränder, leere Textfelder, Bildauflösung, fehlende Schriften, Verknüpfungen, verdeckte Objekte.
- **PDF für die Druckerei** mit Beschnittzugabe, Schnittmarken und Infozeile; PDF-Qualität Standard und E-Mail.
- **Bausteine** mit Galerie und eigenen Bausteinen; Kalender einfügen.
- **Katalog** (mehrere Datensätze pro Bogen) und **Adressliste** im Seriendruck.
- 12 Farbschemas und 12 Schriftschemas.
- Linienarten, Linienenden, Doppel- und Dreifachlinien, Pfeilspitzen, **Rahmenart** mit 17 Mustern.
- Linealführungslinien auf genaue Positionen, Zoomstufen, *Gehe zu Seite* (<kbd>Strg</kbd>+<kbd>G</kbd>), Zwei-Seiten-Ansicht.

## 1.5.0 – 30.11.2026

- **Textumbruch** um Bilder und Formen (Quadrat, Eng, Oben und unten, Hinter/Vor Text).
- **Verknüpfte Textfelder:** Text läuft in einem anderen Feld weiter, auch auf anderen Seiten.
- **Silbentrennung** nach deutschen Trennmustern.
- **WordArt** mit Textformen (Bogen, Kreis, Welle, Perspektive …), Füllung, Verlauf und Kontur.
- Schatten und Fülleffekte (Verläufe, Transparenz); viele neue Formen: Sterne, Banner, Blockpfeile, Legenden, Klammern, Flussdiagramm; *AutoForm ändern*.
- Import: Rahmen und Zellfarben von Tabellen, Schatten von Textfeldern, Schatten und Verläufe von Formen.

## 1.4.0 – 30.11.2026

- **Gruppieren** und Gruppierung aufheben (<kbd>Strg</kbd>+<kbd>Umschalt</kbd>+<kbd>G</kbd>).
- **Tabellen:** einfügen, Zellen bearbeiten, Zeilen und Spalten einfügen/löschen, Zellen verbinden und teilen, Zellfarbe, Rahmen; Registerkarte *Tabellenlayout*. Tabellen aus `.pub`-Dateien werden als Tabelle übernommen.
- Dialoge **Absatz**, **Tabstopps** und **Aufzählungszeichen und Nummerierung**; das Lineal zeigt Einzüge und Tabstopps.
- **Seitenentwurf:** Seitenhintergrund (Farbe, Verlauf, Bild), Layoutführungslinien mit Rändern und Raster, Grafik-Korrekturen, Unternehmensinformationen mit Logo.
- Menüband passt auch auf kleinere Bildschirme.

## 1.3.0 – 29.11.2026

- Rund 130 beliebte **Google Fonts** werden mit dem Installer mitgeliefert und funktionieren ohne Internet; sie erscheinen in der Schriftliste und werden in PDF-Dateien eingebettet.
- *Alle Google Fonts herunterladen*: optional die ganze Sammlung einmalig laden.
- Enthält alle Neuerungen aus 1.2.0.

## 1.2.0 – 29.11.2026

- Besserer Import, geprüft an eigens in Publisher angelegten Referenzdateien: exakte Zeilenabstände, Abstand vor/nach, Tabstopps mit Füllzeichen, Aufzählungen und Nummerierung, Zeichenabstand, leere Seiten und Seitengröße, Masterseiten, Seitenzahlfelder, WordArt-Größe, Textspalten, Tabellen, Ellipsenbögen, gestrichelte Linien.
- Kontextmenüs für Objekte, Seiten und Miniaturen.
- Suchen und Ersetzen, Dialog *Objekt formatieren*, Text automatisch anpassen.
- Eine Ebene nach vorne/hinten, Zeichenabstand, Initial, Symbol und Datum einfügen, Bilder und Text aus anderen Programmen einfügen.

## 1.1.0

Zwischenversion mit den mitgelieferten Google Fonts; nicht einzeln veröffentlicht, siehe 1.3.0.

## 1.0.1 – 29.11.2026

- Neues Programmsymbol.

## 1.0.0 – 29.11.2026

- Erste stabile Version, Lizenz PolyForm Shield 1.0.0.

## 0.9.0 – 29.11.2026

- Neuer Name **Publitor** und Programmsymbol.
- Rechtschreibprüfung mit Vorschlägen per Rechtsklick.
- Übersicht der Tastenkürzel (<kbd>F1</kbd>) und Dialog *Über Publitor*.

## 0.8.0 – 29.11.2026

- Automatische Sicherung jede Minute; nach einem Absturz bietet das Programm beim nächsten Start die Wiederherstellung an.
- Interne Fehler erscheinen in der Statusleiste.

## 0.7.0 – 29.11.2026

- Automatische Updates über GitHub Releases; *Datei › Nach Updates suchen*.
- Druck- und PDF-Optionen: Seitenbereich, Seriendruck, mehrere Seiten pro Blatt mit Blattgröße, Abstand, Blatt füllen und Schnittmarken.
- Zuletzt verwendete Dateien im Bereich *Datei*.

## 0.6.0 – 29.11.2026

- **Mehrere .pub umwandeln:** ganze Ordner (mit Unterordnern) in `.pbe` und/oder PDF.
- Eine Datei, die bei laufendem Programm geöffnet wird, landet im offenen Fenster.
- `.pub`-/`.pbe`-Dateien und Bilder auf das Fenster ziehen.

## 0.5.0 – 29.11.2026

- Masterseite mit Inhalt auf jeder Seite, pro Seite ausblendbar.
- Seitenzahlfeld.
- Seitengröße mit Vorgaben (A3–A6, DIN lang, Visitenkarte, Eintrittskarte) und eigenen Maßen.
- Erste Vorlagen: Flyer, Urkunde, nummerierte Eintrittskarte, Visitenkarte, Brief nach DIN 5008 mit Seriendruckfeldern.

## 0.4.0 – 29.11.2026

- Aufzählungen, Nummerierung, Einzüge, Zeilenabstand, Abstand nach Absätzen.
- Registerkarte *Format*: Füllung, Linienfarbe, Linienstärke, Strichart, Rahmen für Textfelder und Bilder.
- Text an Feld anpassen, Bilder ersetzen und zuschneiden.
- Formenkatalog (abgerundetes Rechteck, Dreieck, Raute, Stern, Herz, Pfeil, Sprechblase, Linie).

## 0.3.0 – 29.11.2026

- Lineale in cm; Hilfslinien aus dem Lineal ziehen.
- Einrasten an Seitenrändern, Rändern, Mitte, Hilfslinien und anderen Objekten (<kbd>Alt</kbd> hält es an).
- Mehrfachauswahl mit <kbd>Umschalt</kbd>/<kbd>Strg</kbd>+Klick, Auswahlrahmen und <kbd>Strg</kbd>+<kbd>A</kbd>.
- Ausrichten und Verteilen, Drehen (90° oder frei), Formen spiegeln.

## 0.2.0 – 29.11.2026

- **Seriendruck** (Registerkarte *Sendungen*): Nummerierung, Datenquellen aus CSV, Excel und Access, Felder einfügen, Vorschau, Seriendruck als PDF und Druck.
- `«Feld»`-Platzhalter aus `.pub`-Dateien werden zu Seriendruckfeldern.
- Alle installierten Schriften in der Schriftliste.
- Frage nach dem Speichern vor Schließen, Öffnen oder Neu.

## 0.1.0 – 29.11.2026

- Erste Version: `.pub`-Dateien öffnen (über einen verbesserten libmspub-Importer), Textfelder, Bilder und Formen bearbeiten, als `.pbe` speichern, als PDF exportieren und drucken.
- Menüband, Seitenleiste und Seitenansicht.
- Windows-Installer.
