# Google Fonts in Publitor – Schnittstelle (intern)

Keine Schrift wird zur Laufzeit aus dem Netz geladen, außer der Nutzer klickt
„Alle Google Fonts herunterladen“.

## Speicherorte
- Mitgeliefert (Installer): `process.resourcesPath/fonts/` (gepackt),
  im Dev-Modus `app/fonts-bundle/` (von `tools/fetch-google-fonts.mjs` erzeugt, nicht in git).
- Heruntergeladen: `app.getPath('userData')/google-fonts/` (gleiche Struktur).

## Struktur beider Ordner
```
fonts.json
<license>/<dir>/<datei>.ttf        z.B. ofl/roboto/Roboto[wdth,wght].ttf
<license>/<dir>/OFL.txt | LICENSE.txt
```
## fonts.json
```json
{ "version": 1, "source": "github.com/google/fonts@<commit-or-date>",
  "families": [
    { "family": "Roboto", "path": "ofl/roboto", "license": "OFL", "category": "SANS_SERIF",
      "files": [ { "file": "Roboto[wdth,wght].ttf", "style": "normal", "weight": "100 900" },
                 { "file": "Roboto-Italic[wdth,wght].ttf", "style": "italic", "weight": "100 900" } ] }
  ] }
```
`weight` ist bei variablen Schriften ein Bereich "min max", sonst eine Zahl als String ("400").
Die Werte kommen aus METADATA.pb (fonts { style, weight, filename }, axes { tag:"wght" min_value max_value }).
