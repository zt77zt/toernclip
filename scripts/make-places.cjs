/**
 * Erzeugt public/data/places-eu.tsv: Orte ab ca. 1000 Einwohnern in Europa, Mittelmeer und Kanaren
 * (Quelle: GeoNames über das npm-Paket all-the-cities, Lizenz der Daten: CC BY 4.0).
 * Format pro Zeile: Name <TAB> Breite*1e4 <TAB> Länge*1e4 <TAB> Größenklasse (log2 der Einwohner/1000, 0 bis 15)
 * Aufruf: node scripts/make-places.cjs
 */
const fs = require('fs');
const path = require('path');
const cities = require('all-the-cities');

const BOX = { minLat: 27, maxLat: 72, minLon: -32, maxLon: 45 };
const rows = cities
  .filter((c) => {
    const [lon, lat] = c.loc.coordinates;
    return lat >= BOX.minLat && lat <= BOX.maxLat && lon >= BOX.minLon && lon <= BOX.maxLon && c.name;
  })
  .map((c) => {
    const size = Math.max(0, Math.min(15, Math.floor(Math.log2(Math.max(1, (c.population || 1000) / 1000)))));
    return `${c.name.replace(/[\t\n]/g, ' ')}\t${Math.round(c.loc.coordinates[1] * 1e4)}\t${Math.round(c.loc.coordinates[0] * 1e4)}\t${size}`;
  });
const out = path.join(__dirname, '..', 'public', 'data', 'places-eu.tsv');
fs.writeFileSync(out, rows.join('\n') + '\n');
console.log(`${rows.length} Orte geschrieben nach ${out}`);
