# Törnclip

PWA für Android/Chrome: macht aus den Aufnahmen eines Segeltags ein 30-Sekunden-Video
im Hochformat (1080×1920, MP4, ohne Ton). Läuft komplett offline, alle Daten bleiben auf dem Gerät.

## Ausbau nach Schritt 7

- Wind und Wetter pro Tag (Karte 1, von Hand, offline): Beaufort, Richtung, Himmel. Erscheint unter dem Tempo auf der Routenkarte („☀️ 4 Bft NO“, PL „4°B“, EN „F4“), im Törnlogbuch und in den KI-Texten. Wird mit dem Tagesfilm gespeichert. Code: `src/weather.ts`
- Fotos auf der Karte: Aufnahmezeit (und GPS, falls vorhanden) aus dem EXIF (`src/media/exif.ts`), Zuordnung zur GPX-Spur (`src/route/photoPlace.ts`, Zeit ±20 min, GPS ≤ 3 km). Die Fotos poppen auf der Routenkarte auf, wenn das Boot vorbeikommt, und bleiben klein liegen; die Karte wird dafür bis 3 s länger. Schalter „📍 Fotos auf der Karte zeigen“ in Karte 4. Die Android-Fotoauswahl entfernt meist die GPS-Daten, darum zählt in der Praxis die Aufnahmezeit. Nur für neu geladene GPX (Zeiten pro Punkt: `RouteData.startMs/tSec`).
- Teilen aus der Galerie/Navionics (Web Share Target, nur installierte App): Manifest `share_target` (POST `./share-target`), der Service Worker lädt `public/share-target.js` per `importScripts` und legt die Dateien in den Cache `toernclip-share` (Eingangskorb, `src/share-inbox.ts`). Fotos/Clips kommen in die Liste und bleiben im Korb, bis sie entfernt werden oder „Neuer Tag“ gedrückt wird (ein zweites Teilen lädt die Seite neu, nichts geht verloren). GPX wird sofort als Route geladen.
- Meilenkonto (Karte „📊 Meilenkonto“ unter Törn): Summen über alle Törns oder ein Jahr (Seemeilen, Tage, Stunden unterwegs, Nachtstunden), Liste pro Törn, optionaler Übertrag aus früheren Törns (localStorage `toernclip.milesCarry`, nur bei „Alle Jahre“), PDF DE/PL/EN mit Lizenz und Unterschrift. Code: `src/miles/`, `src/ui/milesPanel.ts`
- Clip von Hand kürzen (optional, nie automatisch): pro Clip „✂️ Kürzen“ mit Vorschau und Schiebern für Anfang/Ende (mind. 1 s). `ClipReader.open(file, trim)` startet den Decoder ab dem Anfang (`VideoSampleSink.samples(t0)`). Ohne Kürzung läuft der Clip wie bisher voll.

## Schritt 7 – KI-Helfer (optional, im Aufbau)

- Nur mit eigenem Anthropic-API-Schlüssel (Einstellungen „KI-Helfer“, bleibt im localStorage) und Netz; ohne Schlüssel ist alles wie bisher
- Modell Claude Haiku 5.5 (`claude-haiku-5-5`), direkt aus dem Browser über `@anthropic-ai/sdk` (`dangerouslyAllowBrowser`), Structured Outputs mit zod, effort `low`; SDK und zod werden erst beim ersten Aufruf geladen
- 7a: Schlüssel, Verbindungstest, Kostenanzeige gesamt und pro Törn (`src/ai/haiku.ts`)
- 7b: drei Vorschläge für Tagestext und Bildunterschriften aus Stichworten, verkleinerten Fotos (max. 768 px) und Routenzahlen, Ton locker/poetisch/knapp; Übersetzen in die zweite Filmsprache im Format „A / B“; Übernehmen und Rückgängig (`src/ai/dayTexts.ts`, `src/ui/aiPanel.ts`)
- 7c: Fotoauswahl: bis zu 30 Fotos laden (512 px an Haiku), Vorschlag mit Reihenfolge und Grund, antippen zum Ändern, Übernehmen fügt sie dem Tag hinzu (max. 10 Aufnahmen)
- 7d/7f im Törn (`src/ai/toernTexts.ts`, `src/ui/aiToernPanel.ts`): WhatsApp-Nachricht an die Crew (Dankeschön-Link hängt die App selbst an), Törnbericht als Text oder HTML mit Etappentabelle aus den echten Daten, Instagram/Facebook-Text mit Hashtags, fünf Titel (als Törnname übernehmbar); Sprache DE/PL/EN wählbar; Crew nur mit Vornamen
- 7e Törnlogbuch-PDF (`src/certificate/logbook.ts`): Deckblatt mit Gesamtroute, Summen und Etappen, eine Seite pro Tag mit Karte, Zahlen, Momenten und von Haiku formuliertem Logbucheintrag (sonst Tagestext); volle Namen nur im PDF auf dem Handy
- Übergänge nach Stimmung (Karte 3, „Passend zu den Bildern wählen“): Haiku sieht kleine Vorschaubilder (384 px) und wählt pro Schnitt einen der vorhandenen Übergänge, mit kurzer Begründung; die Wahl ist festgelegt (✋) und bleibt änderbar
- Vor dem Törn (im Törn, „KI-Texte zum Törn“): Infos-Feld pro Törn (localStorage `toernclip.ai.plan.<id>`), Einladung zum nächsten Törn als WhatsApp-Text, Crew-Briefing als PDF (`src/certificate/briefing.ts`: Treffpunkt, Ablauf, Bordkasse, Packliste zum Abhaken) plus Text; eigene Packliste und Bordregeln in den Skipper-Einstellungen kommen immer unverändert hinein (bei PL/EN übersetzt), die KI ergänzt nur Fehlendes (abschaltbar) und die App nennt die Ergänzungen
- Jahresrückblick: Blogartikel über alle Törns eines Jahres, Summen und Tabelle aus den echten Daten, als Text oder HTML
- 7f im Tag: Kurzinfo zur Bucht („Wusstest du?“, immer zum Prüfen), an den Tagestext anhängbar
- Tagesfilme speichern jetzt auch Tagestext, Bildunterschriften und Stichworte (für Bericht und Logbuch)
- Gesendet werden nie Videos, GPX-Punkte, Unterschrift oder Lizenz

## Stand: Schritt 6 – Gesamtfilm
- Tagesfilme werden auf dem Gerät gespeichert (IndexedDB) und Törns zugeordnet; pro Datum ein Film (neuer ersetzt alten)
- Gesamtfilm: Törn-Titel mit Zeitraum, Gesamtroute aller Tage (Karte, Etappenpunkte, Seemeilen), Tagesfilme chronologisch
- Optional Musik: wird auf Filmlänge gekürzt oder mit Überblendung wiederholt, ein-/ausgeblendet (AAC, sonst Opus)
- Optional Dankeschön-Abspann mit QR-Code zur Dankeseite `danke/index.html` (paypal.me, Kontakt); Link auch im Teilen-Text
- Großer Film wird direkt in den privaten Gerätespeicher (OPFS) geschrieben, nicht in den Arbeitsspeicher
- Einstellungen „Skipper und Abspann“ (Name, Kontakt, PayPal.me, Dankeseite, Kontakthinweis in Tagesfilmen, standardmäßig aus)
- Button „Neuer Tag“ (oben in Karte 1): leert Aufnahmen, Texte, Route und Ergebnis, Datum springt auf den Folgetag
- GPX laden setzt Start und Ziel immer neu aus der Route
- Sicherung: „Törn sichern“ legt den Törn als ZIP (toernclip.json + videos/*.mp4, unkomprimiert) in den Download-Ordner, „Sicherung laden“ holt ihn zurück (gleicher Törn wird ergänzt, gleiche Tage ersetzt)
- Sprache im Film (pro Törn, in IndexedDB beim Törn): Deutsch, Polski, English, optional zweite Sprache kleiner darunter. Eigene Texte zweisprachig mit „/“ trennen. Feste Texte in `src/i18n.ts`, Dankeseite mit `?lang=pl|en`
- Meilennachweis (PDF, DE/PL/EN) im Törn: Yachtdaten pro Törn, Name, Funktion, Tage an Bord. Seemeilen, Fahrzeit und Nachtstunden (Sonnenstand) aus GPX, Kartenausschnitt, hinterlegte Unterschrift und Lizenz aus den Einstellungen. Eigener kleiner PDF-Schreiber (`src/certificate/pdf.ts`, JPEG-Seiten), bis 14 Tage auf einer Seite
- Kombüsenplan zum Ausdrucken (Crew-Liste im Törn, `src/certificate/galley.ts`, `src/ui/galleyPanel.ts`): A4 quer, Tage × Crew-Vornamen (ohne Skipper), Kästchen für Frühstück/Kochen/Spülen, Restaurant-Spalte, leere Spalte für Nachzügler, faire Verteilung („jeder übernimmt 2–3× …“) oben und als Soll in der Zählzeile; ohne KI, offline
- Boot auf der Routenkarte (`src/render/boat.ts`): Segelboot oder Katamaran von oben, dreht mit dem Kurs, mit Heckwelle; Auswahl pro Törn in Karte 4
- Kartenstil pro Törn (Karte 4): „Seekarte“ (hell, Standard) oder „Nacht“ (dunkel); beide mit Flachwasser-Saum an der Küste, Ortsnamen, Gradnetz mit Breiten/Längen, Maßstab in sm und Kompassrose; gilt für Tagesfilm, Gesamtroute, Meilennachweis und Törnlogbuch
- Crew-Liste pro Törn (`src/ui/crewPanel.ts`): Crew-Vorstellung im Gesamtfilm direkt nach dem Titel (schaltbar, nur Vornamen, bei gleichem Vornamen mit Nachnamen-Kürzel), Meilennachweise für die ganze Crew mit einem Tipp

## Schritt 5 – GPX-Route
- GPX (Navionics, auch Archivexporte mit mehreren Tagen) wird auf dem Gerät gelesen; der Tag zum Datum wird automatisch gewählt
- Punkte werden ausgedünnt (GPS-Zittern < 10 m, Douglas-Peucker, max. ~1500 Punkte); Strecke in Seemeilen, Dauer; Tempo: Durchschnitt über die Fahrzeit (Abschnitte ab 30 s mit mehr als 1 kn, Liegezeiten zählen nicht) und Höchstgeschwindigkeit (über 15 s gemittelt), auf Tageskarte und Gesamtroute, nur für neu geladene GPX
- Nach dem Titel: animierte Routenlinie auf schlichtem Hintergrund mit Start/Ziel, Nordpfeil, Seemeilen (5,5 s)
- Start und Ziel werden aus dem nächsten Ort einer eingebauten Ortsliste vorgeschlagen (nur leere Felder): `public/data/places-eu.tsv`, erzeugt mit `node scripts/make-places.cjs` aus GeoNames-Daten (CC BY 4.0, über all-the-cities)
- Kartenhintergrund offline: Landflächen aus OpenStreetMap (ODbL, © OpenStreetMap-Mitwirkende) in 1°-Kacheln, `public/data/land-eu.bin` (Europa, Mittelmeer, Kanaren, ~3 MB), erzeugt mit `scripts/make-land.py` (Anleitung im Skript)
- Code: `src/route/gpx.ts`, `src/route/places.ts`, `src/route/land.ts`, `src/render/routeCard.ts`, `src/ui/routePanel.ts`

## Schritt 4 – Übergänge
- Bibliothek in `src/transitions/`: jeder Übergang ist eine Funktion (Bild A, Bild B, Fortschritt 0..1)
- Klassisch: Überblenden, Schieben ←, Schieben ↑, Zoom, Umblättern, Polaroid, Kacheln, Kamerablitz. Maritim: Welle, Segelwischer, Bullauge, Fernglas, Leuchtturm, Kompass, Gischt, Eintauchen. Wow-Effekte (`wow.ts`): Glas zerspringt, 3D-Würfel, Strudel, Wassertropfen, Flagge im Wind, Sand und Gischt (Dynamisch: Glas, Würfel, Sand; Maritim: Strudel, Tropfen, Flagge)
- Stile Gemischt (Standard), Ruhig, Maritim, Dynamisch; Zufall ohne direkte Wiederholung; „Neu würfeln“
- Pro Schnitt von Hand wählbar (bleibt beim Würfeln), Auswahl pro Tag (Datum) gespeichert
- Neuer Übergang: Funktion in `classic.ts`/`maritime.ts`/`wow.ts` anlegen und in `TRANSITIONS` (index.ts) eintragen

## Schritt 3 – Texte
- Eingaben zum Tag: Datum, Start, Ziel, Bucht/Ankerplatz, Tagestext (bleiben lokal gespeichert), Bildunterschrift pro Aufnahme
- Titelbild mit Datum und „Start → Ziel“ (3,5 s), dezente Bildunterschriften, Schlussbild mit Ankerplatz und Tagestext (4–12 s je nach Textlänge)
- Clips laufen in voller Länge (keine automatische Kürzung), Fotos je 3 s; Videolänge ergibt sich daraus
- Querformat-Clips (z. B. Drohne in 16:9) wählbar pro Clip: füllend mit langsamem Schwenk (Standard), füllend mit Bildmitte oder ganzes Bild auf unscharfem Hintergrund. Die letzte Wahl gilt als Standard für neue Clips. Drehung aus den Metadaten wird beachtet
- 1–10 Fotos/Clips wählen, Reihenfolge mit ▲ ▼ ändern
- Fotos mit sanfter Zoombewegung, kurze Überblendung (Platzhalter bis zur Übergangsbibliothek)
- Hochkant-Fotos füllen das Bild, quadratische/breite Fotos liegen auf unscharfem Hintergrund
- Export per WebCodecs + Mediabunny (H.264 bevorzugt), Teilen über das Android-Menü oder als Datei speichern

## Entwicklung
```
npm install
npm run dev       # http://localhost:5173 (WebCodecs braucht localhost oder HTTPS)
npm run build     # Typprüfung + Build nach dist/
```

## Aufbau
- `src/config.ts` – Videoparameter
- `src/media/clip.ts` – Clip einlesen (Länge, Vorschau), Bilder vorwärts dekodieren
- `src/render/cards.ts` – Titel- und Schlussbild
- `src/render/caption.ts`, `src/render/text.ts` – Bildunterschriften, Textumbruch
- `src/render/drawClip.ts` – Clipbild zeichnen
- `src/media/photo.ts` – Foto laden, verkleinern, unscharfen Hintergrund vorberechnen
- `src/render/timeline.ts` – Zeitplan aus Fotos (3 s) und Clips (volle Länge) mit Überblendungen
- `src/render/drawPhoto.ts` – Zoombewegung, Hoch-/Querformat
- `src/render/scene.ts` – zeichnet das Bild zur Zeit t
- `src/render/exportMp4.ts` – Bild für Bild in MP4 kodieren
- `src/share.ts` – Teilen, Download, Wake Lock

Deployment: `.github/workflows/pages.yml` baut bei jedem Push auf `main` und veröffentlicht auf GitHub Pages.
