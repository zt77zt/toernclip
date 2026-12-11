"""
Erzeugt public/data/land-eu.bin: Landflächen für Europa, Mittelmeer und Kanaren in 1°-Kacheln.

Quelle: @geo-maps/earth-lands-100m (aus OpenStreetMap, Daten unter ODbL, © OpenStreetMap-Mitwirkende).
Vorverarbeitung (einmalig, mit mapshaper):
  mapshaper -i map.geo.json -clip bbox=-32,27,45,72 -o format=geojson precision=0.0001 eu.geojson
  mapshaper -i eu.geojson -simplify interval=120 keep-shapes -filter-islands min-area=20000 remove-empty \
            -o format=geojson precision=0.0001 eu_120.geojson
Aufruf: python3 scripts/make-land.py eu_120.geojson public/data/land-eu.bin   (braucht shapely)

Dateiformat (little endian):
  'LND1', uint16 Kachelanzahl, dann je Kachel: int16 lon0, int16 lat0, uint32 Offset, uint32 Länge
  Kacheldaten: varint Ringanzahl, je Ring: varint Punktanzahl, dann Punkte als zigzag-varint-Deltas
  in 1e-4 Grad relativ zur Kachelecke. Füllregel: evenodd (Löcher = Seen).
"""
import json, struct, sys, math
from shapely.geometry import shape, box
from shapely import clip_by_rect
from shapely.strtree import STRtree

src, out = sys.argv[1], sys.argv[2]
d = json.load(open(src))
print('geladen', flush=True)
geoms = []
for g in d.get('geometries') or [f['geometry'] for f in d['features']]:
    # Keine Gültigkeitsprüfung: beim riesigen Festland-Polygon dauert sie ewig, und clip_by_rect braucht sie nicht.
    s = shape(g)
    if s.geom_type == 'MultiPolygon':
        geoms.extend(s.geoms)
    elif s.geom_type == 'Polygon':
        geoms.append(s)
    else:
        geoms.extend(p for p in getattr(s, 'geoms', []) if p.geom_type == 'Polygon')
print('Polygone:', len(geoms), flush=True)
tree = STRtree(geoms)

def varint(n, buf):
    while True:
        b = n & 0x7F
        n >>= 7
        if n:
            buf.append(b | 0x80)
        else:
            buf.append(b)
            return

def zz(n):
    return (n << 1) ^ (n >> 63)

def polys_of(g):
    if g.is_empty:
        return []
    if g.geom_type == 'Polygon':
        return [g]
    return [p for p in getattr(g, 'geoms', []) if p.geom_type == 'Polygon']

tiles = []
# Erst in Breitenstreifen, dann in Kacheln schneiden: so wird das riesige Festland-Polygon nicht 3000-mal ganz bearbeitet.
for lat0 in range(27, 72):
    band = box(-32, lat0, 45, lat0 + 1)
    band_polys = []
    for i in tree.query(band):
        band_polys.extend(polys_of(clip_by_rect(geoms[i], -32, lat0, 45, lat0 + 1)))
    if not band_polys:
        continue
    band_tree = STRtree(band_polys)
    for lon0 in range(-32, 45):
        b = box(lon0, lat0, lon0 + 1, lat0 + 1)
        rings = []
        for i in band_tree.query(b):
            for p in polys_of(clip_by_rect(band_polys[i], lon0, lat0, lon0 + 1, lat0 + 1)):
                for r in [p.exterior, *p.interiors]:
                    cs = list(r.coords)[:-1]
                    if len(cs) >= 3:
                        rings.append(cs)
        if not rings:
            continue
        buf = bytearray()
        varint(len(rings), buf)
        for r in rings:
            varint(len(r), buf)
            px, py = lon0 * 10000, lat0 * 10000
            for x, y in r:
                qx, qy = round(x * 10000), round(y * 10000)
                varint(zz(qx - px), buf)
                varint(zz(qy - py), buf)
                px, py = qx, qy
        tiles.append((lon0, lat0, bytes(buf)))
    print('Breite', lat0, 'Kacheln bisher', len(tiles), flush=True)

head = bytearray(b'LND1') + struct.pack('<H', len(tiles))
offset = len(head) + len(tiles) * 12
index = bytearray()
for lon0, lat0, data in tiles:
    index += struct.pack('<hhII', lon0, lat0, offset, len(data))
    offset += len(data)
with open(out, 'wb') as f:
    f.write(head + index)
    for _, _, data in tiles:
        f.write(data)
print('Kacheln:', len(tiles), 'Bytes:', offset)
