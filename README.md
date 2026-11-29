# pub-editor (Arbeitstitel)

Kostenloses DTP-Programm für Windows, das Microsoft-Publisher-Dateien (`.pub`) öffnet und bearbeitet.

*Free desktop publishing app for Windows that opens and edits Microsoft Publisher (`.pub`) files.*

> Microsoft beendet den Support für Publisher. Wer seine Flyer, Formulare, Urkunden und Eintrittskarten weiter bearbeiten will, braucht eine Alternative, die die alten Dateien zuverlässig öffnet und sich vertraut anfühlt.

## Status

Frühe Entwicklung. Noch kein installierbares Programm.

| Schritt | Inhalt | Stand |
|---|---|---|
| 1 | `.pub`-Dateien originalgetreu einlesen | in Arbeit |
| 2 | Offenes Dateiformat und Massenumwandlung alter Dateien | geplant |
| 3 | Editor im Stil von Publisher (Textfelder, Bilder, Formen, PDF, Druck, Seriendruck) | geplant |
| 4 | Windows-Installer (`Setup.exe`) und Veröffentlichung | geplant |

## Aufbau

- `import/libmspub/` – Fork von [libmspub](https://git.libreoffice.org/libmspub) (MPL 2.0) mit Verbesserungen am Einlesen, siehe [docs/import-changes.md](docs/import-changes.md)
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

## Rechtliches

Dieses Projekt ist nicht mit Microsoft verbunden. „Microsoft“ und „Publisher“ sind Marken der Microsoft Corporation und werden nur genannt, um zu beschreiben, welche Dateien das Programm öffnet. Das Dateiformat wird ausschließlich zum Zweck der Interoperabilität analysiert. Es wird kein Code von Microsoft verwendet.

## Lizenz

Der Ordner `import/libmspub/` steht unter der Mozilla Public License 2.0 (siehe `import/libmspub/COPYING.MPL`). Die Lizenz für den Rest des Projekts folgt.
