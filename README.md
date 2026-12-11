# Törnclip

PWA für Android/Chrome: macht aus den Aufnahmen eines Segeltags ein 30-Sekunden-Video
im Hochformat (1080×1920, MP4, ohne Ton). Läuft komplett offline, alle Daten bleiben auf dem Gerät.

## Stand: Schritt 1 – Fotos zu MP4
- 1–10 Fotos wählen, Reihenfolge mit ▲ ▼ ändern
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
- `src/media/photo.ts` – Foto laden, verkleinern, unscharfen Hintergrund vorberechnen
- `src/render/timeline.ts` – Aufteilung der 30 s auf die Bilder
- `src/render/drawPhoto.ts` – Zoombewegung, Hoch-/Querformat
- `src/render/scene.ts` – zeichnet das Bild zur Zeit t
- `src/render/exportMp4.ts` – Bild für Bild in MP4 kodieren
- `src/share.ts` – Teilen, Download, Wake Lock

Deployment: `.github/workflows/pages.yml` baut bei jedem Push auf `main` und veröffentlicht auf GitHub Pages.
