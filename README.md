# Publitor

Kostenloses Layoutprogramm (DTP) für Windows, das Microsoft-Publisher-Dateien (`.pub`) öffnet und bearbeitet.

*Free desktop publishing app for Windows that opens and edits Microsoft Publisher (`.pub`) files. [English summary below](#english).*

> Microsoft beendet den Support für Publisher. Wer seine Flyer, Formulare, Urkunden und Eintrittskarten weiter bearbeiten will, braucht eine Alternative, die die alten Dateien zuverlässig öffnet und sich vertraut anfühlt.

Publitor ist für kleine Firmen, Vereine, Schulen und alle, die bisher mit Publisher ihre Drucksachen gestaltet haben: alte Dateien öffnen, weiter bearbeiten, drucken oder als PDF an die Druckerei schicken.

![Publitor mit einem Flyer](docs/images/editor.png)

## Funktionen

- **`.pub`-Dateien öffnen** – Text, Bilder, Formen, WordArt, Tabellen, Masterseiten und Seriendruckfelder werden übernommen ([wie das funktioniert](#wie-pub-dateien-gelesen-werden)); ganze Ordner lassen sich auf einmal in `.pbe` und/oder PDF umwandeln
- **Vertraute Oberfläche** mit Menüband (Start, Einfügen, Seitenentwurf, Sendungen, Ansicht, Überprüfen, Format), Seitenleiste und Kontextmenüs
- **Text**: Textfelder, Schriftart-Dialog, Absätze, Tabstopps, Aufzählungen, Formatvorlagen, verknüpfte Textfelder, Textumbruch um Objekte, Silbentrennung, Grundlinienraster, Suchen und Ersetzen, Rechtschreibprüfung, Thesaurus
- **Objekte**: Bilder mit Zuschneiden, Bildrahmen und Effekten; rund 70 Formen; WordArt; Tabellen mit verbundenen Zellen; Linienarten, Pfeile, Rahmenart, Verläufe, Schatten; Gruppieren, Ausrichten, Auswahlbereich, intelligente Hilfslinien
- **Seiten**: Seitengrößen von Visitenkarte bis Banner, Masterseiten (auch zweiseitig), Kopf- und Fußzeile, Seitenzahlen, Hintergründe, Farb- und Schriftschemas
- **Vorlagen und Bausteine**: 26 eigene Vorlagen (Flyer, Plakat, Urkunde, Gutschein, Visitenkarte, Eintrittskarte, Brief nach DIN 5008, Vereinszeitung, Etiketten …), eigene Vorlagen und Bausteine, Unternehmensinformationen
- **Seriendruck**: Excel, CSV, Access oder eigene Adressliste; Nummerierung für Eintrittskarten; Katalog mit mehreren Datensätzen pro Bogen (Etiketten, Namensschilder)
- **Ausgabe**: Drucken (auch mehrere pro Blatt, Broschüre, gefaltete Karte), PDF, PDF für die Druckerei mit Beschnittzugabe und Schnittmarken, kleines PDF für E-Mail
- **Designprüfung**: findet übergelaufenen Text, Objekte am Rand, Bilder mit zu geringer Auflösung, fehlende Schriften und mehr
- **Schriften**: über 130 Google Fonts sind offline dabei, Ersatzschriften für fehlende Office-Schriften, optional alle Google Fonts herunterladen
- **Sicher arbeiten**: automatische Sicherung jede Minute mit Wiederherstellung nach Absturz, mehrere Fenster, automatische Updates
- **Eingebaute Hilfe** (<kbd>F1</kbd>) mit Inhaltsverzeichnis und Suche

| Vorlagen | Hilfe |
|---|---|
| ![Neu aus Vorlage](docs/images/vorlagen.png) | ![Eingebaute Hilfe mit Suche](docs/images/hilfe.png) |

Was sich zwischen den Versionen geändert hat, steht im [CHANGELOG](CHANGELOG.md).

## Herunterladen und installieren

1. Auf der Seite [Releases](https://github.com/DubstechCMS/pub-editor/releases) die neueste Version öffnen und `Publitor-Setup-<Version>.exe` herunterladen.
2. Die Datei starten und den Anweisungen folgen. Der Installationsordner ist wählbar; eine Verknüpfung auf dem Desktop wird angelegt, `.pub`- und `.pbe`-Dateien öffnen sich danach per Doppelklick mit Publitor.
3. Windows zeigt beim ersten Start eventuell „Der Computer wurde durch Windows geschützt“, weil das Programm noch nicht signiert ist: auf „Weitere Informationen“ und dann „Trotzdem ausführen“ klicken.

**Updates** kommen automatisch: Einige Sekunden nach dem Start fragt Publitor bei GitHub Releases nach einer neueren Version und bietet sie an. Das Update wird heruntergeladen und nach einem Neustart oder beim nächsten Schließen installiert. Von Hand: *Datei › Nach Updates suchen*.

Publitor braucht kein Internet, außer für Updates und den optionalen Download aller Google Fonts.

## Wie `.pub`-Dateien gelesen werden

Das Publisher-Format ist nicht offen dokumentiert. Publitor liest es mit einem Fork von [libmspub](https://git.libreoffice.org/libmspub) aus dem LibreOffice-Projekt (MPL 2.0), der für Publitor an vielen Stellen verbessert wurde (WordArt, Tabellenränder und Zellfarben, Tabstopps, Aufzählungen, Masterseiten, Seitenzahlfelder, Zeilenabstände, lange Dokumente …; siehe [docs/import-changes.md](docs/import-changes.md)).

1. Der kleine Konverter `pub2json` (in `import/pub2json/`) liest die `.pub`-Datei mit libmspub und gibt die Zeichenbefehle als JSON aus.
2. Der Importer im Editor (`app/renderer/importer.js`) baut daraus ein Publitor-Dokument: Textfelder, Bilder, Formen, Tabellen, Gruppen und Masterseiten. Text in Symbolschriften (Wingdings & Co.) wird in Unicode umgesetzt, fehlende Schriften bekommen eine Ersatzschrift.
3. Gespeichert wird im eigenen Format `.pbe` (JSON mit eingebetteten Bildern). Die `.pub`-Datei bleibt unverändert; zurück ins `.pub`-Format schreibt Publitor nicht.

Getestet wird mit echten Publisher-Dateien (Formulare, Briefe, Serienbriefe, Urkunden, Eintrittskarten, Katalog) und mit Referenzdateien, deren Druckbild mit PDFs aus Publisher verglichen wurde.

**Grenzen:** „Text automatisch anpassen“ aus Publisher und verknüpfte Textfelder werden nicht aus der Datei gelesen; gestrichelte Tabellenrahmen, Zelleninnenränder und Tabellenformate fehlen; die Verformung von WordArt ist eine Annäherung; Linien „dick-dünn“ werden als Doppellinie gezeichnet; mit Ersatzschriften, die nicht dieselben Zeichenbreiten haben, können Zeilen anders umbrechen. Dateien aus Publisher 2002 und neuer werden am besten gelesen, Publisher 97/2000 nur eingeschränkt. Die eingebaute Hilfe (Kapitel „.pub-Dateien öffnen“) beschreibt die Grenzen im Einzelnen.

## Aufbau

- `import/libmspub/` – Fork von [libmspub](https://git.libreoffice.org/libmspub) (MPL 2.0) mit Verbesserungen am Einlesen, siehe [docs/import-changes.md](docs/import-changes.md)
- `import/pub2json/` – kleiner Konverter, der eine `.pub`-Datei mit libmspub einliest und als JSON ausgibt
- `app/` – der Editor (Electron): Menüband, Seitenleiste, Seitenansicht, PDF-Export
- `app/renderer/help/` – die eingebaute Hilfe (HTML)
- `.github/workflows/windows.yml` – baut den Windows-Installer
- `tools/` – Hilfsskripte zum Testen der Umwandlung und zum Laden der mitgelieferten Schriften
- `docs/` – Notizen zum Dateiformat und zum Projekt

## Aus dem Quellcode bauen

### Windows-Installer (GitHub Actions)

Der Workflow [`.github/workflows/windows.yml`](.github/workflows/windows.yml) baut bei jedem Push und Pull Request auf `windows-latest`:

1. libmspub mit MSYS2/MinGW (librevenge, Boost, ICU, zlib) statisch bauen,
2. `pub2json.exe` kompilieren und die nötigen DLLs danebenlegen,
3. die mitgelieferten Google Fonts laden (`tools/fetch-google-fonts.mjs`, mit Cache),
4. mit `electron-builder` den NSIS-Installer `Publitor-Setup-<Version>.exe` erzeugen.

Das Ergebnis liegt als Artefakt „pub-editor-setup“ am Workflow-Lauf. Bei einem Push auf `main` wird die Version aus `app/package.json` als Release `v<Version>` veröffentlicht (mit `latest.yml` und Blockmap für die automatischen Updates); 0.x-Versionen erscheinen als Vorabversion. Eine neue Version entsteht also, indem man `version` in `app/package.json` erhöht.

### Den Importer bauen und testen (Linux)

```bash
sudo apt install build-essential autoconf automake libtool pkg-config \
  librevenge-dev libboost-dev libicu-dev zlib1g-dev libreoffice-draw poppler-utils
cd import/libmspub
./autogen.sh && ./configure --disable-werror --without-docs && make -j
cd ../..
tools/convert.sh datei.pub ausgabe/   # PDF mit dem verbesserten Importer erzeugen
```

### Den Editor starten (Entwicklung)

```bash
# nach dem Bauen des Importers (siehe oben):
L=import/libmspub
mkdir -p app/bin
g++ -O2 -std=c++17 import/pub2json/pub2json.cpp -o app/bin/pub2json -I$L/inc \
  $(pkg-config --cflags --libs librevenge-0.0 librevenge-stream-0.0) -L$L/src/lib/.libs -lmspub-0.1
cd app && npm install
LD_LIBRARY_PATH=../import/libmspub/src/lib/.libs npm start
```

Ohne die mitgelieferten Schriften läuft der Editor auch; sie werden mit `node tools/fetch-google-fonts.mjs --out app/fonts-bundle` geladen.

## Mitmachen

Fehlermeldungen und Vorschläge sind willkommen, am liebsten als [Issue](https://github.com/DubstechCMS/pub-editor/issues). Wenn eine `.pub`-Datei falsch dargestellt wird, hilft eine Beschreibung mit Bildschirmfoto; bitte keine Dateien mit persönlichen Daten öffentlich hochladen. Pull Requests sind willkommen. Mit einem Beitrag erklären Sie sich einverstanden, dass er unter der Lizenz des Projekts (siehe unten) veröffentlicht wird; Änderungen in `import/libmspub/` bleiben unter der MPL 2.0.

## Rechtliches

Dieses Projekt ist nicht mit Microsoft verbunden. „Microsoft“ und „Publisher“ sind Marken der Microsoft Corporation und werden nur genannt, um zu beschreiben, welche Dateien das Programm öffnet. Das Dateiformat wird ausschließlich zum Zweck der Interoperabilität analysiert. Es wird kein Code von Microsoft verwendet.

## Lizenz

Publitor steht unter der **PolyForm Shield License 1.0.0** (siehe [`LICENSE`](LICENSE)). Kurz gesagt: Du darfst das Programm kostenlos nutzen, weitergeben und verändern, auch in deiner Firma. Nicht erlaubt ist, Publitor oder eine veränderte Fassung als konkurrierendes Produkt anzubieten oder zu verkaufen. Maßgeblich ist der Lizenztext.

Ausnahme: Der Ordner `import/libmspub/` steht weiterhin unter der Mozilla Public License 2.0 (siehe `import/libmspub/COPYING.MPL`). Electron und weitere Bibliotheken behalten ihre eigenen Lizenzen.

Die WMF/EMF-Umwandlung in `app/renderer/vendor/` stammt aus rtf.js 3.0.9 (WMFJS und EMFJS, © Thomas Bluemel, MIT-Lizenz, siehe `app/renderer/vendor/rtf.js-LICENSE.txt`).

Die Synonymdaten in `app/renderer/thesaurus/openthesaurus.txt` stammen unverändert aus OpenThesaurus (© Daniel Naber, https://www.openthesaurus.de) und stehen unter der GNU Lesser General Public License 2.1 oder später (siehe `app/renderer/thesaurus/COPYING.LGPL-2.1.txt`). Die Datei wird nur zur Laufzeit gelesen und kann durch eine neuere Fassung im selben Format ersetzt werden.

Weitere mitgelieferte Teile:

| Teil | Herkunft | Lizenz |
|---|---|---|
| Schriften im Installer (`fonts-bundle`, Liste in `tools/google-fonts-families.json`) | [Google Fonts](https://github.com/google/fonts) | SIL Open Font License 1.1, Apache License 2.0 bzw. Ubuntu Font Licence 1.0; der Lizenztext liegt jeder Schriftfamilie bei |
| Deutsche Trennmuster in `app/renderer/hyph-de.js` | hyph-utf8 / tex-hyphen (de-1996), Deutschsprachige Trennmustermannschaft | MIT (Text im Dateikopf) |
| Synonyme in `app/renderer/thesaurus/` | OpenThesaurus | LGPL 2.1 oder später (siehe oben) |
| Einlesen von `.pub` in `import/libmspub/` | libmspub (LibreOffice) | MPL 2.0 (siehe oben) |

<a id="english"></a>
## English

**Publitor** is a free desktop publishing app for Windows that opens and edits Microsoft Publisher (`.pub`) files, aimed at small businesses, clubs and schools whose flyers, certificates, tickets and forms were made with Publisher. The user interface is in German.

- **Opens `.pub` files** via an improved fork of [libmspub](https://git.libreoffice.org/libmspub) (MPL 2.0): text with formatting, pictures, shapes, WordArt, tables, master pages and mail-merge fields; whole folders can be batch-converted. Documents are saved in Publitor's own open format `.pbe` (JSON with embedded pictures); `.pub` files are never modified or written. Not read from `.pub`: autofit, linked text boxes, dashed table borders; WordArt warps are approximated; missing fonts are replaced by bundled look-alikes.
- **Editor** with a ribbon UI: text boxes, styles, bullets, tabs, linked text, text wrap, hyphenation, spell check, pictures with effects, about 70 shapes, WordArt, tables, grouping, selection pane, master pages, headers/footers, page numbers, templates, building blocks, mail merge (Excel, CSV, Access), labels, printing incl. booklets, PDF incl. print-shop PDF with bleed and crop marks, design checker, several windows, built-in help (F1).
- **Download:** get `Publitor-Setup-<version>.exe` from [Releases](https://github.com/DubstechCMS/pub-editor/releases). The app updates itself from GitHub Releases.
- **Build:** see [`.github/workflows/windows.yml`](.github/workflows/windows.yml) (MSYS2 + electron-builder) and the Linux instructions above.
- **Licence:** [PolyForm Shield 1.0.0](LICENSE) for Publitor (free to use, share and modify, but not to offer as a competing product); `import/libmspub/` stays under MPL 2.0; bundled fonts are under OFL/Apache/UFL, OpenThesaurus data under LGPL 2.1+, German hyphenation patterns under MIT.
- Publitor is not affiliated with Microsoft. “Microsoft” and “Publisher” are trademarks of Microsoft Corporation and are only used to describe which files the program opens.
