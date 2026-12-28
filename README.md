# Törnclip

PWA für Android/Chrome: macht aus den Aufnahmen eines Segeltags ein 30-Sekunden-Video
im Hochformat (1080×1920, MP4, ohne Ton). Läuft komplett offline, alle Daten bleiben auf dem Gerät.

## Ausbau nach Schritt 7

- Wind und Wetter pro Tag (Karte 1, von Hand, offline): Beaufort, Richtung, Himmel. Erscheint unter dem Tempo auf der Routenkarte („☀️ 4 Bft NO“, PL „4°B“, EN „F4“), im Törnlogbuch und in den KI-Texten. Wird mit dem Tagesfilm gespeichert. Code: `src/weather.ts`
- Luftdruck (hPa) mit Tendenz und „🌤️ Wetter aus GPX holen“ (optional, nur mit Netz): Abfahrt und Ankunft aus der GPX (200-m-Kreis um ersten/letzten Punkt), dazwischen alle 2/3/4 Stunden ein Messpunkt an der Position laut GPX. Eine Anfrage an Open-Meteo (ohne Schlüssel, `cell_selection=sea`, Positionen auf 0,1° gerundet, Tage älter als 85 Tage über die Historical-Forecast-API). Füllt die Tagesfelder (mittlerer Wind, Vektormittel der Richtung, häufigstes Wetter, mittlerer Druck und Tendenz), Messpunkte in `Weather.samples`, im Törnlogbuch als Tabelle „Wetter unterwegs“. Wetterdaten: Open-Meteo.com, CC BY 4.0. Code: `src/weatherFetch.ts`
- Logbuch mit Pflichtangaben (Heute → „📓 Logbuch: Motor, Tanks, Batterie“): Motorstunden nach Zählerstand (Übernahme einmal pro Törn, pro Tag nur der Abendstand, Rückgabe optional; beim Katamaran Backbord/Steuerbord), Diesel/Wasser am Abend mit getankten Litern, Batterie morgens/abends in Volt oder Prozent, Liegeplatz über Nacht, Bemerkungen. Im Törn die Kachel „📖 Logbuch“ für das PDF ohne KI. Code: `src/logbook/dayLog.ts`, `src/ui/logPanel.ts`
- Fotos auf der Karte: Aufnahmezeit (und GPS, falls vorhanden) aus dem EXIF (`src/media/exif.ts`), Zuordnung zur GPX-Spur (`src/route/photoPlace.ts`, Zeit ±20 min, GPS ≤ 3 km). Die Fotos poppen auf der Routenkarte auf, wenn das Boot vorbeikommt, und bleiben klein liegen; die Karte wird dafür bis 3 s länger. Schalter „📍 Fotos auf der Karte zeigen“ in Karte 4. Pro Foto lässt sich die Uhrzeit für die Karte von Hand setzen (überschreibt die Aufnahmezeit, gilt für den GPX-Tag); passt ein Foto nicht, steht der Grund in der Liste. Die Android-Fotoauswahl entfernt meist die GPS-Daten, darum zählt in der Praxis die Aufnahmezeit. Nur für neu geladene GPX (Zeiten pro Punkt: `RouteData.startMs/tSec`).
- Teilen aus der Galerie/Navionics (Web Share Target, nur installierte App): Manifest `share_target` (POST `./share-target`), der Service Worker lädt `public/share-target.js` per `importScripts` und legt die Dateien in den Cache `toernclip-share` (Eingangskorb, `src/share-inbox.ts`). Fotos/Clips kommen in die Liste und bleiben im Korb, bis sich die App die Dateien selbst gemerkt hat (ein zweites Teilen lädt die Seite neu, nichts geht verloren). GPX wird sofort als Route geladen.
- Meilenkonto (Karte „📊 Meilenkonto“ unter Törn): Summen über alle Törns oder ein Jahr (Seemeilen, Tage, Stunden unterwegs, Nachtstunden), Liste pro Törn, optionaler Übertrag aus früheren Törns (localStorage `toernclip.milesCarry`, nur bei „Alle Jahre“), PDF DE/PL/EN mit Lizenz und Unterschrift. Pro Törn abschaltbar („zählt im Meilenkonto“, z. B. Test-Törns; localStorage `toernclip.milesOff`), Löschen eines Törns entfernt ihn ebenfalls. Code: `src/miles/`, `src/ui/milesPanel.ts`
- Crew-Briefing ohne KI (Karte „🧭 Crew-Briefing“ im Törn): feste Bordregeln und Packliste von Tomek in DE/PL/EN (`src/briefing/rules.ts`, `src/briefing/packing.ts`, Abschnittsarten check/info/avoid/numbered), PDF zweispaltig mit Kästchen (`src/certificate/crewGuide.ts`), „Infos zum Törn“ unverändert (localStorage `toernclip.ai.plan.<törn>`), Zusatzeinträge aus den Skipper-Einstellungen unter „Außerdem“. Mit KI schreibt Haiku nur Begrüßung und Abschnitte dazu.
- Sicherheitseinweisung bestätigen (unten im Crew-Briefing, `src/ui/signoffPanel.ts`): Punkte aus „Sicherheitseinweisung am ersten Tag“ (`briefingTopics`), jede Person unterschreibt auf einem hellen Vollbild-Schirm in DE/PL/EN (Vorauswahl aus der Nationalität), Zeit pro Unterschrift automatisch. Gespeichert in `Toern.signoff` (IndexedDB, damit auch in der Törn-Sicherung); nach der ersten Unterschrift sind die Punkte fest. PDF eine Seite A4 mit Skipper-Unterschrift im Kopf (`src/certificate/signoff.ts`), Sprache wie das Briefing.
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
- Optional ein Lied für den ganzen Törn (Ausnahme pro Tag möglich): Schläge werden auf dem Gerät gesucht (src/media/beats.ts), die Schnitte liegen auf betonten Schlägen (src/render/beatPlan.ts). Jeder Tag setzt dort fort, wo der vorige aufhört, im Gesamtfilm läuft das Lied durch (src/media/toernSound.ts)
- Optional Musik im Gesamtfilm: wird auf Filmlänge gekürzt oder mit Überblendung wiederholt, ein-/ausgeblendet (AAC, sonst Opus)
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
- Klassisch: Überblenden, Schieben ←, Schieben ↑, Zoom, Zoom-Slide (Karte gleitet weiter, auch in Dynamisch), Umblättern, Polaroid, Kacheln, Kamerablitz. Maritim: Welle, Segelwischer, Bullauge, Fernglas, Leuchtturm, Kompass, Gischt, Eintauchen. Wow-Effekte (`wow.ts`): Glas zerspringt, 3D-Würfel, Strudel, Wassertropfen, Flagge im Wind, Sand und Gischt (Dynamisch: Glas, Würfel, Sand; Maritim: Strudel, Tropfen, Flagge). Wolkenflug (`cloud.ts`, Flug durch Wolkenschichten; in Ruhig, Maritim, Dynamisch). Künstlerisch (`art.ts`): Aquarell, Tusche im Wasser, Pinselstrich, Papier reißen, Ölgemälde (auch einzeln in Ruhig, Maritim, Dynamisch)
- Stile Gemischt (Standard), Ruhig, Maritim, Dynamisch, Künstlerisch; Zufall ohne direkte Wiederholung; „Neu würfeln“
- Pro Schnitt von Hand wählbar (bleibt beim Würfeln), Auswahl pro Tag (Datum) gespeichert
- Neuer Übergang: Funktion in `classic.ts`/`maritime.ts`/`wow.ts`/`art.ts` (oder eigener Datei wie `cloud.ts`) anlegen und in `TRANSITIONS` (index.ts) eintragen

## Schritt 3 – Texte
- Eingaben zum Tag: Datum, Start, Ziel, Bucht/Ankerplatz, Tagestext (bleiben lokal gespeichert), Bildunterschrift pro Aufnahme
- Titelbild mit Datum und „Start → Ziel“ (3,5 s), dezente Bildunterschriften, Schlussbild mit Ankerplatz und Tagestext (4–12 s je nach Textlänge)
- Clips laufen in voller Länge (keine automatische Kürzung), Fotos je 3 s; Videolänge ergibt sich daraus
- Querformat-Clips (z. B. Drohne in 16:9) wählbar pro Clip: füllend mit langsamem Schwenk (Standard), füllend mit Bildmitte oder ganzes Bild auf unscharfem Hintergrund. Die letzte Wahl gilt als Standard für neue Clips. Drehung aus den Metadaten wird beachtet
- 1–10 Fotos/Clips wählen. Die Liste zeigt eine Zeile pro Aufnahme, Details (Bildunterschrift, Kürzen, Uhrzeit, Buchtenfilm, ▲ ▼, Entfernen) nach dem Antippen
- Reihenfolge: am Griff ⠿ ziehen (`src/ui/dragSort.ts`) oder „🕒 Nach Uhrzeit sortieren“. Uhrzeit bei Fotos von Hand oder aus dem EXIF, bei Clips aus dem MP4-Kopf (mvhd), sonst aus dem Dateinamen (`src/media/takenTime.ts`); ohne Uhrzeit ans Ende
- Aufnahmen mit Texten und Einstellungen überstehen das Neuladen der App, bis „Neuer Tag“ (`src/store/draft.ts`: Dateien in IndexedDB `draftFiles`, Angaben in localStorage `toernclip.draft`)
- Lied des Törns (`src/ui/songPanel.ts`): oben unter der GPX-Datei eine schmale Zeile zum Wählen und Ändern, der Filmteil im Lied erscheint erst mit Aufnahmen bei „Video erstellen“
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

## Logo
- Tomeks Logo in `public/brand/` (`logo.svg` blau, `logo-white.svg` weiß, auf viewBox 34 90 295 210 zugeschnitten), Helfer `src/brand/logo.ts` (`preloadLogos`, `drawLogo`, `ownerLine`, `drawPdfFooter`).
- Im Einsatz: Kopf und Fußzeile aller PDFs (Crew-Briefing, Meilennachweis mit Stempel neben der Unterschrift, Logbuch, Meilenkonto, Kombüsenplan), Danke-Abspann und Titel des Gesamtfilms, App-Symbol (`public/icons`, erzeugt aus dem weißen Logo), Kopfzeile der App, Dankeseite, HTML-Download von Törnbericht und Jahresrückblick.

## Crew aus Tabelle, WhatsApp, Crewliste für Behörden
- `src/crew/import.ts`: liest HTML-Tabellen (Buchungsportal), CSV/TSV, eingefügten Text und .xlsx (eigener kleiner ZIP-Leser). Spalten werden an Überschriften erkannt (DE/PL/EN), ohne Überschrift am Inhalt. „Nachname, Vorname“ in einer Spalte wird getrennt. Skipper-Zeile und leere Plätze werden übersprungen. Vorschau mit Haken, „Als Crew übernehmen“ oder „Zur Crew dazu“ (gleicher Name wird ergänzt). Vorlage `Crew-Vorlage.csv`.
- Crewmitglied hat zusätzlich `first`, `last`, `phone`, `email`, `birth`, `nationality`, `doc`. Diese Angaben bleiben auf dem Gerät, nie im Film, nie an die KI.
- 💬 WhatsApp pro Person über `https://wa.me/<Nummer>` (ohne gespeicherten Kontakt); Nummern ohne + bekommen die Ländervorwahl aus den Skipper-Einstellungen (Standard 49).
- Crewliste-PDF (`src/certificate/crewList.ts`, `src/ui/crewListPanel.ts`): A4 quer, Anlass Crewliste/Einklarieren/Ausklarieren, Yacht, Hafen, Datum, Skipper + Crew mit Geburtsdatum, Nationalität, Ausweis, Unterschrift; Spaltenköpfe zweisprachig mit Englisch.

## Story-Bild pro Tag

In „Heute“ unter der Vorschau: „📸 Story-Bild erstellen“ macht ohne Video ein Hochformat-Bild (1080 × 1920, JPEG) für WhatsApp-Status oder Instagram. Foto vollflächig, oben Datum, „Tag N“ und Start → Ziel, unten Routen-Kärtchen mit Strecke, Zeit, Ø Tempo und Wetter. Mit ◀ ▶ eine andere Aufnahme wählen; bei Clips das Bild aus der Clipmitte. Speichern oder direkt teilen. Sprache = Filmsprache des Törns.

## Kino-Titelbild

Karte „🎬 Titelbild“ in „Heute“ (unter den Aufnahmen) und im Gesamtfilm. Eine Aufnahme des Tages (bei Clips das Bild aus der Mitte), „Ohne Foto“ oder ein eigenes Bild „📷 Aus Galerie“ (nur im Titel, in IndexedDB `titleImages`) blendet dunkel und unscharf auf, wird in 2 s scharf und zoomt langsam heran. Stimmungen Natürlich, Morgenblau, Türkis, Sonnenuntergang, Sturmgrau; Effekte Glitzern, Möwen, Regen (Leicht/Mittel/Stark, gleiches Ergebnis in Vorschau und Film). Wahl pro Tag in `toernclip.title.day:<Datum>`, im Gesamtfilm `toernclip.title.toern:<id>` (Bild aus der Mitte eines Tagesfilms); Stimmung und Effekt gelten als Vorgabe für den nächsten Tag. Mit KI-Schlüssel optional „✨ Titelbild von der KI einstellen“ mit Rückgängig. Code: `src/render/titleLook.ts`, `src/ui/titlePanel.ts`, `src/ai/titleAi.ts`.

## Meine Ankerplätze

Unter „Mehr“ → „⚓ Meine Ankerplätze“: alle Plätze aus allen Törns auf einer Karte und in einer Liste. Sie entstehen automatisch aus gespeicherten Tagen mit GPX (Anfang und Ende der Route; Name aus Start bzw. Bucht/Ziel, Art aus dem Logbuch-Liegeplatz; unter 300 m = derselbe Platz). Pro Platz Notizen: Grund, Tiefe, Halt, Schwell, Windschutz per Windrose, Restaurant, Notizen, Sterne, Foto. Filter nach Törn und „Wind aus …“ (grün = geschützt). „📖 Revierhandbuch als PDF“. In „Heute“ im Logbuch: „⚓ Notiz zum Ankerplatz“. Die Plätze sind in jeder Törn-Sicherung (ZIP) enthalten.

## Filme auslagern

Törn → „💾 Sicherung“ → „📦 Filme dieses Törns auslagern“: löscht nach einer Sicherung nur die Videos des Törns (Platz auf dem Handy). Tage, Routen, Logbuch, Meilenkonto und Ankerplätze bleiben. „📂 Sicherung laden“ holt die Videos zurück und behält dabei neuere Angaben.

