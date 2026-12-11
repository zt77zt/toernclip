# Törnclip

PWA für Android/Chrome: macht aus den Aufnahmen eines Segeltags ein 30-Sekunden-Video
im Hochformat (1080×1920, MP4, ohne Ton). Läuft komplett offline, alle Daten bleiben auf dem Gerät.

## Stand: Schritt 2 – Fotos und Clips zu MP4
- Clips laufen in voller Länge (keine automatische Kürzung), Fotos je 3 s; Videolänge ergibt sich daraus
- Querformat-Clips liegen auf unscharfem Hintergrund, Drehung aus den Metadaten wird beachtet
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
- `src/render/drawClip.ts` – Clipbild zeichnen
- `src/media/photo.ts` – Foto laden, verkleinern, unscharfen Hintergrund vorberechnen
- `src/render/timeline.ts` – Zeitplan aus Fotos (3 s) und Clips (volle Länge) mit Überblendungen
- `src/render/drawPhoto.ts` – Zoombewegung, Hoch-/Querformat
- `src/render/scene.ts` – zeichnet das Bild zur Zeit t
- `src/render/exportMp4.ts` – Bild für Bild in MP4 kodieren
- `src/share.ts` – Teilen, Download, Wake Lock

Deployment: `.github/workflows/pages.yml` baut bei jedem Push auf `main` und veröffentlicht auf GitHub Pages.
