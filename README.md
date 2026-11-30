# Publitor

Kostenloses DTP-Programm für Windows, das Microsoft-Publisher-Dateien (`.pub`) öffnet und bearbeitet.

*Free desktop publishing app for Windows that opens and edits Microsoft Publisher (`.pub`) files.*

> Microsoft beendet den Support für Publisher. Wer seine Flyer, Formulare, Urkunden und Eintrittskarten weiter bearbeiten will, braucht eine Alternative, die die alten Dateien zuverlässig öffnet und sich vertraut anfühlt.

## Status

Frühe Entwicklung. Erste Editor-Version: `.pub` öffnen, Textfelder, Bilder und Formen bearbeiten, als PDF speichern und drucken.

| Schritt | Inhalt | Stand |
|---|---|---|
| 1 | `.pub`-Dateien originalgetreu einlesen | in Arbeit |
| 2 | Offenes Dateiformat (`.pbe`) und Massenumwandlung alter Dateien | Format da, Massenumwandlung geplant |
| 3 | Editor (Textfelder, Bilder, Formen, PDF, Druck, Seriendruck) | in Arbeit |
| 4 | Windows-Installer (`Setup.exe`) und Veröffentlichung | Build eingerichtet |

## Aufbau

- `import/libmspub/` – Fork von [libmspub](https://git.libreoffice.org/libmspub) (MPL 2.0) mit Verbesserungen am Einlesen, siehe [docs/import-changes.md](docs/import-changes.md)
- `import/pub2json/` – kleiner Konverter, der eine `.pub`-Datei mit libmspub einliest und als JSON ausgibt
- `app/` – der Editor (Electron): Menüband, Seitenleiste, Seitenansicht, PDF-Export
- `.github/workflows/windows.yml` – baut den Windows-Installer
- `tools/` – Hilfsskripte zum Testen der Umwandlung
- `docs/` – Notizen zum Dateiformat und zum Projekt

## Den Importer bauen und testen (Linux)

```bash
sudo apt install build-essential autoconf automake libtool pkg-config \
  librevenge-dev libboost-dev libicu-dev zlib1g-dev libreoffice-draw poppler-utils
cd import/libmspub
./autogen.sh && ./configure --disable-werror --without-docs && make -j
cd ../..
tools/convert.sh datei.pub ausgabe/   # PDF mit dem verbesserten Importer erzeugen
```

## Den Editor starten (Entwicklung)

```bash
# nach dem Bauen des Importers (siehe oben):
L=import/libmspub
mkdir -p app/bin
g++ -O2 -std=c++17 import/pub2json/pub2json.cpp -o app/bin/pub2json -I$L/inc \
  $(pkg-config --cflags --libs librevenge-0.0 librevenge-stream-0.0) -L$L/src/lib/.libs -lmspub-0.1
cd app && npm install
LD_LIBRARY_PATH=../import/libmspub/src/lib/.libs npm start
```

Der Windows-Installer wird bei jedem Push von GitHub Actions gebaut (Artefakt „pub-editor-setup“). Jede neue Version (Feld `version` in `app/package.json`) wird automatisch als Release veröffentlicht.

## Rechtliches

Dieses Projekt ist nicht mit Microsoft verbunden. „Microsoft“ und „Publisher“ sind Marken der Microsoft Corporation und werden nur genannt, um zu beschreiben, welche Dateien das Programm öffnet. Das Dateiformat wird ausschließlich zum Zweck der Interoperabilität analysiert. Es wird kein Code von Microsoft verwendet.

## Lizenz

Publitor steht unter der **PolyForm Shield License 1.0.0** (siehe [`LICENSE`](LICENSE)). Kurz gesagt: Du darfst das Programm kostenlos nutzen, weitergeben und verändern, auch in deiner Firma. Nicht erlaubt ist, Publitor oder eine veränderte Fassung als konkurrierendes Produkt anzubieten oder zu verkaufen. Maßgeblich ist der Lizenztext.

Ausnahme: Der Ordner `import/libmspub/` steht weiterhin unter der Mozilla Public License 2.0 (siehe `import/libmspub/COPYING.MPL`). Electron und weitere Bibliotheken behalten ihre eigenen Lizenzen.

Die Synonymdaten in `app/renderer/thesaurus/openthesaurus.txt` stammen unverändert aus OpenThesaurus (© Daniel Naber, https://www.openthesaurus.de) und stehen unter der GNU Lesser General Public License 2.1 oder später (siehe `app/renderer/thesaurus/COPYING.LGPL-2.1.txt`). Die Datei wird nur zur Laufzeit gelesen und kann durch eine neuere Fassung im selben Format ersetzt werden.
