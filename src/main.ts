import './style.css';
import { registerSW } from 'virtual:pwa-register';
import { FILL_MAX_ASPECT, MAX_ITEMS, VIDEO } from './config';
import { CLIP_FITS, type ClipFit } from './render/drawClip';
import { AiPanel } from './ui/aiPanel';
import { AiToernPanel } from './ui/aiToernPanel';
import { ClipReader, clipStill, type ClipTrim, isVideoFile, probeClip } from './media/clip';
import { preparePhoto } from './media/photo';
import { ExportCancelled, exportMp4, pickCodec } from './render/exportMp4';
import { endSeconds, formatDateDe, hasEnd, hasTitle, type DayInfo } from './render/cards';
import { photoTime, routeTime, Scene, timelineItem, titleTime, type SceneItem } from './render/scene';
import { buildTimeline, totalSeconds, type TimelineItem } from './render/timeline';
import { canShareFile, downloadFile, keepAwake, shareFile } from './share';
import { TransitionsPanel } from './ui/transitionsPanel';
import { TRANSITIONS } from './transitions';
import { RoutePanel } from './ui/routePanel';
import { DRAW_SEC, mapStyleOf, prepareRouteMap, rememberMapStyle, ROUTE_SEC, type MapPhoto, type MapStyle } from './render/routeCard';
import { readPhotoMeta, type PhotoMeta } from './media/exif';
import { MilesPanel } from './ui/milesPanel';
import { BriefPanel } from './ui/briefPanel';
import { SignoffPanel } from './ui/signoffPanel';
import { clearInbox, dropFromInbox, isGpxFile, readInbox } from './share-inbox';
import { gpxSpan, manualMeta, MAP_PHOTOS_KEY, mapPhotosOn, metaHm, photoPlaceReason, placePhoto, routeExtraSec, type PhotoPlace } from './route/photoPlace';
import { nearestPlace } from './route/places';
import { formatNm, mergeRoutes, type RouteData } from './route/gpx';
import { contactLine, listLines, loadSkipper, saveSkipper, type SkipperSettings } from './skipper';
import { archiveToernVideos, deleteBayShotsOfDay, listDays, listToerns, putBayShot, deleteDraftFile, putDraftFile, requestPersistence, saveDay, updateDay, type DayFilm } from './store/db';
import { makeBayShot, type BayRole } from './anchor/bayShots';
import { ToernPanel } from './ui/toernPanel';
import { SignaturePad } from './ui/signaturePad';
import { CertPanel } from './ui/certPanel';
import { CrewPanel } from './ui/crewPanel';
import { CrewListPanel } from './ui/crewListPanel';
import { hasWeather, SKIES, dirLabel, pressureText, type Weather, type WxSample } from './weather';
import { fetchDayWeather, WeatherFetchError } from './weatherFetch';
import { initNav, placeResult, setDayInfo } from './ui/nav';
import { LogbookPanel, LogPanel } from './ui/logPanel';
import { hasLog } from './logbook/dayLog';
import { GalleyPanel } from './ui/galleyPanel';
import { exportToern, importToern, safeName } from './store/backup';
import { FilmText, langsLabel, loadDefaultLangs, saveDefaultLangs, thanksUrlFor, type FilmLangs, type Lang } from './i18n';
import { putToern, renameToern } from './store/db';
import type { BoatKind } from './render/boat';
import { fitMusic } from './media/music';
import type { SongAnalysis } from './media/beats';
import { toernSound } from './media/toernSound';
import { continueAfter, isToernSong, planSong, TOERN_FADE, type Song, type SongPlan, type SongUse } from './render/daySong';
import { clipTakenMs, timeFromName } from './media/takenTime';
import { clearDraft, loadDraft, pruneDraft, saveDraft, type DraftItem } from './store/draft';
import { dragSort } from './ui/dragSort';
import { SongPanel } from './ui/songPanel';
import { preloadLogos } from './brand/logo';
import { StoryPanel } from './ui/storyPanel';
import { AnchorPanel } from './ui/anchorPanel';
import { mediaThumb, toDataUrl } from './media/thumb';
import { TitlePanel, type TitleCandidate } from './ui/titlePanel';
import { routeLabel } from './render/cards';

// Logo für Filme und PDFs früh laden (offline aus dem Cache)
void preloadLogos();

declare const __BUILD_TIME__: string;

registerSW({ immediate: true });

interface Item {
  id: number;
  /** Schlüssel, unter dem sich die App die Aufnahme bis „Neuer Tag“ merkt */
  key: string;
  /** Details in der Liste aufgeklappt */
  open?: boolean;
  /** Nur Clips: Aufnahmezeit (ms), null = steht nicht in der Datei */
  takenMs?: number | null;
  file: File;
  kind: 'photo' | 'clip';
  /** Vorschaubild; bei Clips erst nach dem Einlesen vorhanden. */
  thumbUrl: string;
  /** Cliplänge in Sekunden (nur Clips). */
  duration?: number;
  state: 'loading' | 'ready' | 'error';
  error?: string;
  /** Optionale Bildunterschrift. */
  caption: string;
  /** Nur Querformat-Clips: wie sie ins Hochformat kommen. */
  fit?: ClipFit;
  landscape?: boolean;
  /** Nur Fotos: Aufnahmezeit und GPS aus EXIF (undefined = noch nicht gelesen) */
  meta?: PhotoMeta | null;
  /** Aus der Galerie geteilt: Schlüssel im Eingangskorb (dort nur, bis sich die App die Datei selbst gemerkt hat) */
  shareKey?: string;
  /** Nur Fotos: von Hand gesetzte Uhrzeit „HH:MM“ für die Karte (statt der Aufnahmezeit) */
  mapTime?: string;
  /** Nur Clips: von Hand gekürzt (Sekunden ab Clipbeginn); ohne Angabe läuft der Clip voll */
  trim?: ClipTrim;
  trimOpen?: boolean;
  /** Vorschau-Video zum Kürzen */
  videoUrl?: string;
  /** Auch in den Buchtenfilm: „end“ = Bucht am Ziel, „start“ = Ablegeplatz; ohne Angabe nur im Tagesfilm */
  bay?: BayRole;
}

/** Länge, mit der ein Clip in den Film kommt */
function clipLen(it: Item): number {
  const d = it.duration ?? 0;
  return it.trim ? Math.max(0, Math.min(d, it.trim.end) - it.trim.start) : d;
}

/** Bereich „✂️ Kürzen“ unter einem Clip: Anfang/Ende mit Vorschau. Nie automatisch. */
function trimEditor(it: Item): HTMLElement {
  const box = document.createElement('div');
  box.className = 'trim-box';
  const d = it.duration ?? 0;
  it.videoUrl ??= URL.createObjectURL(it.file);
  const video = document.createElement('video');
  video.src = it.videoUrl;
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  const mk = (label: string, value: number) => {
    const l = document.createElement('label');
    l.className = 'trim-row';
    const span = document.createElement('span');
    const r = document.createElement('input');
    r.type = 'range';
    r.min = '0';
    r.max = String(d);
    r.step = '0.1';
    r.value = String(value);
    l.append(span, r);
    return { l, span, r, label };
  };
  const a = mk('Anfang', it.trim?.start ?? 0);
  const b = mk('Ende', it.trim?.end ?? d);
  const info = document.createElement('p');
  info.className = 'hint';
  const reset = document.createElement('button');
  reset.type = 'button';
  reset.className = 'btn btn-secondary small';
  reset.textContent = '↺ Ganzen Clip nehmen';
  const sec = (x: number) => (x < 60 ? `${x.toFixed(1).replace('.', ',')} s` : `${fmtDuration(x)} min`);
  const update = (moved: 'a' | 'b' | null) => {
    let s = Number(a.r.value);
    let e = Number(b.r.value);
    if (e - s < 1) {
      if (moved === 'a') s = Math.max(0, e - 1);
      else e = Math.min(d, s + 1);
      a.r.value = String(s);
      b.r.value = String(e);
    }
    it.trim = s > 0.05 || e < d - 0.05 ? { start: s, end: e } : undefined;
    a.span.textContent = `${a.label} ${sec(s)}`;
    b.span.textContent = `${b.label} ${sec(e)}`;
    info.textContent = it.trim ? `Im Film: ${sec(e - s)} von ${sec(d)}.` : `Der Clip läuft voll (${sec(d)}).`;
    reset.hidden = !it.trim;
    if (moved && video.readyState >= 1) video.currentTime = moved === 'a' ? s : Math.max(0, e - 0.05);
    const num = box.closest('li')?.querySelector('.num');
    if (num) num.textContent = num.textContent!.replace(/Clip .*?(?= · |$)/, clipLabel(it));
  };
  a.r.oninput = () => update('a');
  b.r.oninput = () => update('b');
  a.r.onchange = b.r.onchange = () => updateSummary();
  reset.onclick = () => {
    a.r.value = '0';
    b.r.value = String(d);
    update(null);
    updateSummary();
  };
  video.addEventListener('loadedmetadata', () => (video.currentTime = Number(a.r.value)), { once: true });
  box.append(video, a.l, b.l, info, reset);
  update(null);
  return box;
}

function clipLabel(it: Item): string {
  if (it.state !== 'ready') return `Clip ${it.state === 'loading' ? '…' : '⚠️'}`;
  return it.trim ? `Clip ${fmtDuration(clipLen(it))} ✂️ (von ${fmtDuration(it.duration ?? 0)})` : `Clip ${fmtDuration(it.duration ?? 0)}`;
}

/** Wo das Foto auf der Tagesroute liegt (null: nicht zuordenbar oder ausgeschaltet) */
function photoPlaceOf(it: Item): PhotoPlace | null {
  const route = routePanel.getRoute();
  if (it.kind !== 'photo' || !route || !mapPhotosOn()) return null;
  return placePhoto(route, it.mapTime ? manualMeta(route, it.mapTime) : it.meta);
}
function mapPhotoCount(): number {
  return items.filter((it) => photoPlaceOf(it)).length;
}

const CLIP_FIT_KEY = 'toernclip.clipFit';
function defaultClipFit(): ClipFit {
  const v = localStorage.getItem(CLIP_FIT_KEY);
  return v === 'center' || v === 'full' ? v : 'pan';
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const dayFields = {
  date: $<HTMLInputElement>('day-date'),
  start: $<HTMLInputElement>('day-start'),
  dest: $<HTMLInputElement>('day-dest'),
  bay: $<HTMLInputElement>('day-bay'),
  dayText: $<HTMLTextAreaElement>('day-text'),
};
const weatherFields = {
  bft: $<HTMLSelectElement>('day-bft'),
  dir: $<HTMLSelectElement>('day-dir'),
  sky: $<HTMLSelectElement>('day-sky'),
  hpa: $<HTMLInputElement>('day-hpa'),
  trend: $<HTMLSelectElement>('day-trend'),
};
/** Messpunkte von Open-Meteo für den aktuellen Tag (leer, wenn nichts geholt). */
let wxSamples: WxSample[] = [];
function readWeather(): Weather {
  const hpa = Number(weatherFields.hpa.value);
  return {
    bft: weatherFields.bft.value === '' ? null : Number(weatherFields.bft.value),
    dir: weatherFields.dir.value,
    sky: weatherFields.sky.value,
    pressure: weatherFields.hpa.value !== '' && hpa >= 900 && hpa <= 1080 ? Math.round(hpa) : null,
    trend: weatherFields.trend.value,
    ...(wxSamples.length ? { samples: wxSamples, source: 'open-meteo' as const } : {}),
  };
}
function setWeather(w: Weather | undefined): void {
  weatherFields.bft.value = w?.bft === null || w?.bft === undefined ? '' : String(w.bft);
  weatherFields.dir.value = w?.dir ?? '';
  weatherFields.sky.value = w?.sky ?? '';
  weatherFields.hpa.value = w?.pressure == null ? '' : String(w.pressure);
  weatherFields.trend.value = w?.trend ?? '';
  wxSamples = w?.samples ?? [];
  updateWxUi();
}

const wxEls = {
  btn: $<HTMLButtonElement>('wx-fetch-btn'),
  interval: $<HTMLSelectElement>('wx-interval'),
  status: $<HTMLParagraphElement>('wx-status'),
  list: $<HTMLOListElement>('wx-samples'),
};
const WX_INTERVAL_KEY = 'toernclip.wxInterval';
wxEls.interval.value = localStorage.getItem(WX_INTERVAL_KEY) ?? '3';
wxEls.interval.addEventListener('change', () => localStorage.setItem(WX_INTERVAL_KEY, wxEls.interval.value));
let wxBusy = false;
/** Route des Tages; wird nach dem Anlegen des Routen-Panels gesetzt. */
let wxRoute: () => RouteData | null = () => null;

/** Eingetragenes Wetter in der eingeklappten Zeile, damit man es ohne Aufklappen sieht. */
function updateWxSum(): void {
  const w = readWeather();
  const sky = SKIES.find((k) => k.id === w.sky);
  $('wx-sum').textContent = [[w.bft === null ? '' : `${w.bft} Bft`, w.dir && dirLabel(w.dir, 'de')].filter(Boolean).join(' '), sky ? `${sky.emoji} ${sky.de}` : '', pressureText(w)]
    .filter(Boolean)
    .join(' · ');
}

/** Knopf, Hinweis und Liste der Messpunkte auf den Stand bringen. */
function updateWxUi(msg?: string): void {
  const route = wxRoute();
  const timed = !!route?.tSec;
  wxEls.btn.disabled = wxBusy || !timed;
  if (msg !== undefined) wxEls.status.textContent = msg;
  else if (wxBusy) wxEls.status.textContent = 'Wetter wird bei Open-Meteo geholt …';
  else if (!route) wxEls.status.textContent = 'Braucht Netz und die GPX-Datei des Tages (ganz oben laden). Gesendet werden nur Datum und ungefähre Positionen.';
  else if (!timed) wxEls.status.textContent = 'Diese Route hat keine Uhrzeiten. Bitte die GPX-Datei neu laden.';
  else if (wxSamples.length) wxEls.status.textContent = 'Wetterdaten: Open-Meteo.com. Werte oben kannst du jederzeit von Hand ändern.';
  else wxEls.status.textContent = 'Holt Wind, Böen, Luftdruck und Wetter für Abfahrt, unterwegs und Ankunft (braucht Netz).';
  updateWxSum();
  wxEls.list.hidden = !wxSamples.length;
  wxEls.list.replaceChildren(
    ...wxSamples.map((x) => {
      const li = document.createElement('li');
      const sky = SKIES.find((k) => k.id === x.sky);
      const tag = x.kind === 'dep' ? ' Abfahrt' : x.kind === 'arr' ? ' Ankunft' : '';
      const left = document.createElement('div');
      const b = document.createElement('b');
      b.textContent = x.hm;
      left.append(b);
      if (tag) {
        const small = document.createElement('small');
        small.textContent = tag.trim();
        left.append(small);
      }
      const mid = document.createElement('div');
      const main = document.createElement('span');
      main.textContent = `${sky ? `${sky.emoji} ` : ''}${x.bft} Bft ${x.dir ? dirLabel(x.dir, 'de') : ''}`.trim();
      const sub = document.createElement('small');
      sub.textContent = [`${x.kn} kn`, x.gust != null ? `Böen ${x.gust} kn` : '', x.hPa != null ? `${x.hPa} hPa` : ''].filter(Boolean).join(' · ');
      mid.append(main, sub);
      li.append(left, mid);
      return li;
    }),
  );
}

wxEls.btn.addEventListener('click', async () => {
  const route = routePanel.getRoute();
  if (!route || wxBusy) return;
  wxBusy = true;
  updateWxUi();
  try {
    const w = await fetchDayWeather(route, Number(wxEls.interval.value) || 3);
    wxBusy = false;
    setWeather(w);
    localStorage.setItem(DAY_KEY, JSON.stringify(readDay()));
    updateSummary();
    updateWxUi(`${w.samples?.length ?? 0} Messpunkte eingetragen. Wetterdaten: Open-Meteo.com. Werte oben kannst du von Hand ändern.`);
  } catch (err) {
    wxBusy = false;
    updateWxUi(err instanceof WeatherFetchError ? err.message : 'Wetter konnte nicht geholt werden. Später nochmal versuchen oder von Hand eintragen.');
    console.warn(err);
  }
});
const fileInput = $<HTMLInputElement>('file-input');
const list = $<HTMLOListElement>('photo-list');
const countHint = $<HTMLParagraphElement>('count-hint');
const lengthHint = $<HTMLParagraphElement>('length-hint');
const renderBtn = $<HTMLButtonElement>('render-btn');
const progressBox = $<HTMLDivElement>('progress-box');
const progressBar = $<HTMLDivElement>('progress-bar');
const progressText = $<HTMLParagraphElement>('progress-text');
const cancelBtn = $<HTMLButtonElement>('cancel-btn');
const errorText = $<HTMLParagraphElement>('error-text');
const resultCard = $<HTMLElement>('result-card');
const resultVideo = $<HTMLVideoElement>('result-video');
const resultInfo = $<HTMLParagraphElement>('result-info');
const shareBtn = $<HTMLButtonElement>('share-btn');
const downloadBtn = $<HTMLButtonElement>('download-btn');
const resultTitle = $('result-title');
const saveBox = $('save-box');
const saveBtn = $<HTMLButtonElement>('save-btn');
const saveStatus = $('save-status');
const toernRenderBtn = $<HTMLButtonElement>('toern-render-btn');

// ---- Skipper-Einstellungen ----
let skipper: SkipperSettings = loadSkipper();
const skFields = {
  name: $<HTMLInputElement>('sk-name'),
  email: $<HTMLInputElement>('sk-email'),
  website: $<HTMLInputElement>('sk-website'),
  paypalMe: $<HTMLInputElement>('sk-paypal'),
  thanksUrl: $<HTMLInputElement>('sk-thanks-url'),
};
const skContact = $<HTMLInputElement>('sk-contact');
for (const [k, el] of Object.entries(skFields) as [keyof typeof skFields, HTMLInputElement][]) {
  el.value = skipper[k];
  el.addEventListener('input', () => {
    skipper = { ...skipper, [k]: el.value };
    saveSkipper(skipper);
  });
}
for (const [k, id] of [
  ['licence', 'sk-licence'],
  ['licenceNo', 'sk-licence-no'],
  ['fullName', 'sk-full-name'],
  ['birth', 'sk-birth'],
  ['nationality', 'sk-nationality'],
  ['docNo', 'sk-doc'],
  ['countryCode', 'sk-cc'],
] as const) {
  const el = $<HTMLInputElement>(id);
  el.value = skipper[k];
  el.addEventListener('input', () => {
    skipper = { ...skipper, [k]: el.value };
    saveSkipper(skipper);
  });
}
new SignaturePad($<HTMLCanvasElement>('sig-pad'), $<HTMLButtonElement>('sig-clear'), $<HTMLInputElement>('sig-input'), skipper.signature, (url) => {
  skipper = { ...skipper, signature: url };
  saveSkipper(skipper);
});
for (const [k, id] of [
  ['packList', 'sk-pack'],
  ['boardRules', 'sk-rules'],
] as const) {
  const el = $<HTMLTextAreaElement>(id);
  el.value = skipper[k];
  el.addEventListener('input', () => {
    skipper = { ...skipper, [k]: el.value };
    saveSkipper(skipper);
  });
}
const skAiExtras = $<HTMLInputElement>('sk-ai-extras');
skAiExtras.checked = skipper.briefingAiExtras;
skAiExtras.addEventListener('change', () => {
  skipper = { ...skipper, briefingAiExtras: skAiExtras.checked };
  saveSkipper(skipper);
});
skContact.checked = skipper.contactInDayFilms;
skContact.addEventListener('change', () => {
  skipper = { ...skipper, contactInDayFilms: skContact.checked };
  saveSkipper(skipper);
});

/** Was gerade im Ergebnis-Bereich gezeigt wird. */
type ResultKind =
  | { kind: 'day'; day: DayInfo; route: RouteData | null; durationSec: number; song?: SongUse }
  | { kind: 'toern'; name: string; langs: FilmLangs }
  | { kind: 'preview'; of: 'day' | 'toern' }
  | { kind: 'saved' };
let resultKind: ResultKind = { kind: 'saved' };

const transitions = new TransitionsPanel(
  $('style-buttons'),
  $<HTMLButtonElement>('reroll-btn'),
  $<HTMLOListElement>('cut-list'),
  () => updateSummary(),
  { box: $<HTMLDetailsElement>('cut-box'), title: $('cut-title') },
);

const songPanel = new SongPanel($('song-top'), $('song-film'), {
  onChange: () => {
    updateSummary();
    const s = songPanel.toern();
    $('toern-song').hidden = !s;
    $('toern-song').textContent = s ? `🎵 „${s.name}“ läuft durch den ganzen Film.` : '';
  },
  continues: (song) => continueFrom(song),
});

/** Letzter gespeicherter Tag vor heute, der das Törn-Lied benutzt: dort geht es weiter. */
function continueFrom(song: Song): { label: string; at: number } | null {
  const prev = toernPanel
    .days()
    .filter((d) => d.date < dayFields.date.value && d.song?.id === song.id)
    .pop();
  return prev?.song ? { label: formatDateDe(prev.date), at: continueAfter(song.analysis, prev.song, prev.durationSec) } : null;
}

const routePanel = new RoutePanel(
  {
    input: $<HTMLInputElement>('gpx-input'),
    pick: $('gpx-pick'),
    box: $('gpx-box'),
    preview: $<HTMLCanvasElement>('gpx-preview'),
    summary: $('gpx-summary'),
    daySelect: $<HTMLSelectElement>('gpx-day'),
    dateBtn: $<HTMLButtonElement>('gpx-date-btn'),
    removeBtn: $<HTMLButtonElement>('gpx-remove'),
    error: $('gpx-error'),
    status: $('gpx-status'),
  },
  () => dayFields.date.value,
  (iso) => {
    dayFields.date.value = iso;
    dayFields.date.dispatchEvent(new Event('input'));
    dayFields.date.dispatchEvent(new Event('change'));
  },
  () => {
    renderList();
    updateWxUi();
  },
  (route) => void suggestPlaces(route),
);
wxRoute = () => routePanel.getRoute();
updateWxUi();

/**
 * Start und Ziel aus der Route setzen: nächster Ort der eingebauten Liste.
 * Beim Laden einer GPX-Datei werden die Felder immer neu gesetzt (Tomeks Wunsch: alte Namen vom Vortag weg);
 * liegt kein Ort in der Nähe, wird das Feld geleert.
 */
async function suggestPlaces(route: RouteData): Promise<void> {
  const first = route.points[0];
  const last = route.points[route.points.length - 1];
  try {
    const [s, z] = await Promise.all([nearestPlace(first[1], first[0]), nearestPlace(last[1], last[0])]);
    dayFields.start.value = s ?? '';
    dayFields.dest.value = z ?? '';
    localStorage.setItem(DAY_KEY, JSON.stringify(readDay()));
    updateSummary();
  } catch (err) {
    console.warn('Ortsvorschlag nicht möglich:', err);
  }
}

const toernPanel = new ToernPanel(
  {
    select: $<HTMLSelectElement>('toern-select'),
    newBox: $('toern-new'),
    newName: $<HTMLInputElement>('toern-new-name'),
    newBtn: $<HTMLButtonElement>('toern-new-btn'),
    days: $<HTMLOListElement>('toern-days'),
    info: $('toern-info'),
    musicInput: $<HTMLInputElement>('music-input'),
    musicBox: $('music-box'),
    musicName: $('music-name'),
    musicRemove: $<HTMLButtonElement>('music-remove'),
    thanks: $<HTMLInputElement>('thanks-toggle'),
    renderBtn: toernRenderBtn,
    deleteBtn: $<HTMLButtonElement>('toern-delete'),
    saveSelect: $<HTMLSelectElement>('save-toern'),
    saveNewName: $<HTMLInputElement>('save-new-name'),
  },
  (d) => showSaved(d),
  (on) => {
    skipper = { ...skipper, thanksInToernFilm: on };
    saveSkipper(skipper);
  },
);
toernPanel.setThanks(skipper.thanksInToernFilm);
void toernPanel.refresh();

let items: Item[] = [];
/** Erst nach dem Laden der gemerkten Aufnahmen speichern, sonst würde die leere Liste sie überschreiben. */
let draftReady = false;
/** Liste nicht neu aufbauen, solange eine Aufnahme mit dem Finger verschoben wird. */
let dragging = false;
/** Reihenfolge vor „Nach Uhrzeit sortieren“, bis sich die Liste das nächste Mal ändert */
let beforeSort: Item[] | null = null;
let nextId = 1;
let busy = false;
let aiPanel: AiPanel | null = null;
/** Titelbild des Tages und des Gesamtfilms */
let titleDay: TitlePanel | null = null;
let titleToern: TitlePanel | null = null;
let aiToernPanel: AiToernPanel | null = null;
let resultFile: File | null = null;
let resultUrl: string | null = null;
let abort: AbortController | null = null;

// Tagesangaben: bleiben bis zum nächsten Öffnen erhalten (nur lokal auf dem Gerät).
const DAY_KEY = 'toernclip.day';
const logPanel = new LogPanel(() => {
  localStorage.setItem(DAY_KEY, JSON.stringify(readDay()));
  syncSavedLog();
});
let logSyncTimer = 0;
/** Ist der Tag schon im Törn gespeichert, Logbuch-Angaben dort nachtragen (Film bleibt). */
function syncSavedLog(): void {
  clearTimeout(logSyncTimer);
  logSyncTimer = window.setTimeout(() => {
    const saved = toernPanel.days().find((d) => d.date === dayFields.date.value);
    if (!saved) return;
    const log = logPanel.read();
    saved.log = hasLog(log) ? log : undefined;
    void updateDay(saved);
  }, 700);
}

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function readDay(): DayInfo {
  return {
    date: dayFields.date.value,
    start: dayFields.start.value,
    dest: dayFields.dest.value,
    bay: dayFields.bay.value,
    dayText: dayFields.dayText.value,
    weather: readWeather(),
    log: logPanel.read(),
  };
}

(function restoreDay() {
  let saved: Partial<DayInfo> = {};
  try {
    saved = JSON.parse(localStorage.getItem(DAY_KEY) ?? '{}') as Partial<DayInfo>;
  } catch {
    /* ignorieren */
  }
  dayFields.date.value = saved.date || todayIso();
  dayFields.start.value = saved.start ?? '';
  dayFields.dest.value = saved.dest ?? '';
  dayFields.bay.value = saved.bay ?? '';
  dayFields.dayText.value = saved.dayText ?? '';
  setWeather(saved.weather);
  logPanel.set(saved.log);
})();

for (const el of [...Object.values(dayFields), ...Object.values(weatherFields)]) {
  el.addEventListener('input', () => {
    localStorage.setItem(DAY_KEY, JSON.stringify(readDay()));
    updateSummary();
    updateWxSum();
  });
}
// Übergänge des Tages laden (nach Wechsel des Datums die gespeicherte Auswahl dieses Tages)
dayFields.date.addEventListener('change', () => {
  transitions.setDate(dayFields.date.value);
  void songPanel.setDate(dayFields.date.value);
  routePanel.dateChanged();
});

initNav();
setDayInfo(() => {
  const t = toernPanel.currentToern();
  return t ? { name: t.name, dates: toernPanel.days().map((d) => d.date) } : null;
});
$('foot').textContent = `Version ${__BUILD_TIME__} · läuft offline, Daten bleiben auf dem Gerät · Ortsnamen: GeoNames (CC BY 4.0) · Karte: © OpenStreetMap-Mitwirkende (ODbL)`;

fileInput.addEventListener('change', () => {
  const files = Array.from(fileInput.files ?? []).filter((f) => f.type.startsWith('image/') || isVideoFile(f) || f.type === '');
  fileInput.value = '';
  addFiles(files);
});

function addFiles(files: File[], shareKeys?: string[]): void {
  const room = MAX_ITEMS - items.length;
  if (files.length > room) showError(`Höchstens ${MAX_ITEMS} Aufnahmen. ${files.length - room} wurden nicht übernommen.`);
  else hideError();
  const added = files.slice(0, room).map((file, k) => newItem(file, { key: crypto.randomUUID(), caption: '', shareKey: shareKeys?.[k] }));
  items.push(...added);
  beforeSort = null;
  renderList();
  void keepFiles(added);
}

/** Aufnahme für die Liste, neu gewählt oder vom letzten Mal gemerkt. */
function newItem(file: File, draft: DraftItem): Item {
  const base = { ...draft, id: nextId++, file };
  if (isVideoFile(file)) {
    const it: Item = { ...base, kind: 'clip', thumbUrl: '', state: 'loading' };
    void loadClipInfo(it);
    return it;
  }
  const it: Item = { ...base, kind: 'photo', thumbUrl: URL.createObjectURL(file), state: 'ready' };
  void readPhotoMeta(file).then((m) => {
    it.meta = m;
    renderList();
  });
  return it;
}

/** Dateien auf dem Gerät ablegen, damit sie ein Neuladen der App überstehen. Nacheinander, Clips sind groß. */
async function keepFiles(added: Item[]): Promise<void> {
  if (!added.length) return;
  await requestPersistence();
  let failed = 0;
  for (const it of added) {
    if (!items.includes(it)) continue;
    try {
      await putDraftFile(it.key, it.file);
      // währenddessen entfernt oder „Neuer Tag“
      if (!items.includes(it)) await deleteDraftFile(it.key);
      else if (it.shareKey) await dropFromInbox(it.shareKey);
    } catch (err) {
      console.warn('Aufnahme nicht gemerkt:', err);
      failed++;
    }
  }
  if (failed) showDraftNote(`${failed === 1 ? 'Eine Aufnahme konnte' : `${failed} Aufnahmen konnten`} nicht dauerhaft gemerkt werden (Speicher voll?). Der Film geht trotzdem, nur nach einem Neuladen der App müsstest du sie noch einmal wählen.`);
}

function showDraftNote(text: string): void {
  $('draft-note').textContent = text;
  $('draft-note').hidden = !text;
}

/** Reihenfolge, Texte und Einstellungen der Aufnahmen merken. */
function rememberItems(): void {
  if (!draftReady) return;
  saveDraft(items.map(({ key, caption, fit, mapTime, trim, bay, shareKey }) => ({ key, caption, fit, mapTime, trim, bay, shareKey })));
}

/** Beim Start: Aufnahmen vom letzten Mal zurückholen. */
async function restoreItems(): Promise<void> {
  try {
    const { items: kept, missing } = await loadDraft();
    items = [...kept.map(({ draft, file }) => newItem(file, draft)), ...items];
    if (missing) showDraftNote(`${missing === 1 ? 'Eine Aufnahme war' : `${missing} Aufnahmen waren`} beim Schließen der App noch nicht fertig gespeichert. Bitte noch einmal hinzufügen.`);
  } catch (err) {
    console.warn('Gemerkte Aufnahmen nicht lesbar:', err);
  }
  draftReady = true;
  renderList();
  void pruneDraft().catch((err) => console.warn('Aufräumen nicht möglich:', err));
}

async function loadClipInfo(it: Item): Promise<void> {
  try {
    const [info, taken] = await Promise.all([probeClip(it.file), clipTakenMs(it.file)]);
    it.takenMs = taken;
    it.duration = info.duration;
    it.thumbUrl = info.thumbUrl;
    it.landscape = info.width / info.height > FILL_MAX_ASPECT;
    if (it.landscape) it.fit ??= defaultClipFit();
    it.state = 'ready';
  } catch (err) {
    console.error(err);
    it.state = 'error';
    it.error = err instanceof Error ? err.message : String(err);
  }
  renderList();
}

function fmtDuration(sec: number): string {
  const s = Math.round(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Schalter „⚓ Auch in den Buchtenfilm“ (aus = nur im Tagesfilm, z. B. Fotos mit Crew) und Wahl Ziel/Start */
function bayToggle(it: Item): HTMLElement {
  const box = document.createElement('div');
  box.className = 'bay-box' + (it.bay ? ' on' : '');
  const lab = document.createElement('label');
  lab.className = 'bay-check';
  const cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.checked = !!it.bay;
  cb.disabled = busy;
  cb.onchange = () => {
    it.bay = cb.checked ? 'end' : undefined;
    renderList();
  };
  lab.append(cb, document.createTextNode('⚓ Auch in den Buchtenfilm'));
  box.append(lab);
  if (it.bay) {
    const endName = dayFields.bay.value.trim() || dayFields.dest.value.trim();
    const startName = dayFields.start.value.trim();
    const seg = document.createElement('div');
    seg.className = 'bay-seg';
    for (const [role, label] of [
      ['end', `Ziel${endName ? `: ${endName}` : ' / Bucht'}`],
      ['start', `Start${startName ? `: ${startName}` : ''}`],
    ] as [BayRole, string][]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.className = it.bay === role ? 'on' : '';
      b.disabled = busy;
      b.onclick = () => {
        it.bay = role;
        renderList();
      };
      seg.append(b);
    }
    box.append(seg);
  }
  return box;
}

/** Uhrzeit fehlt für die Karte (nur bei Fotos mit geladener Route) */
function placeWarning(it: Item): string {
  const route = routePanel.getRoute();
  if (it.kind !== 'photo' || !route || !mapPhotosOn() || photoPlaceOf(it)) return '';
  return it.mapTime ? photoPlaceReason(route, manualMeta(route, it.mapTime), it.file, true) : photoPlaceReason(route, it.meta, it.file);
}

/** Kurze Zeile unter dem Titel eines Eintrags: Fehler, Bildunterschrift oder Dateiname */
function setItemLine(li: HTMLElement, it: Item): void {
  const name = li.querySelector<HTMLElement>('.name')!;
  const caption = it.caption.trim();
  name.textContent = it.state === 'error' ? (it.error ?? 'Fehler') : caption ? `„${caption}“` : it.file.name;
  name.classList.toggle('error', it.state === 'error');
}

/** Eine Zeile pro Aufnahme, alles Weitere erst nach dem Antippen. */
function renderList(): void {
  if (dragging) return;
  list.replaceChildren(
    ...items.map((it, i) => {
      const li = document.createElement('li');
      li.className = 'photo-item' + (it.open ? ' open' : '');
      li.innerHTML = `
        <button class="grip" type="button" aria-label="Mit dem Finger verschieben">⠿</button>
        <button class="row" type="button" aria-expanded="${!!it.open}">
          <img alt="" loading="lazy" />
          <span class="meta"><span class="num"></span><span class="name"></span><span class="flag" hidden></span></span>
          <span class="chev" aria-hidden="true">${it.open ? '▴' : '▾'}</span>
        </button>`;
      const img = li.querySelector('img')!;
      if (it.thumbUrl) img.src = it.thumbUrl;
      const marks = [photoPlaceOf(it) ? '📍' : '', it.bay ? '⚓' : ''].filter(Boolean).join(' ');
      li.querySelector('.num')!.textContent = `${i + 1} · ${it.kind === 'photo' ? 'Foto' : clipLabel(it)}${marks ? ` · ${marks}` : ''}`;
      setItemLine(li, it);
      const why = placeWarning(it);
      const flag = li.querySelector<HTMLElement>('.flag')!;
      flag.hidden = !why;
      flag.textContent = '🕒 nicht auf der Karte';
      li.querySelector<HTMLButtonElement>('.grip')!.disabled = busy || items.length < 2;
      li.querySelector<HTMLButtonElement>('.row')!.onclick = () => {
        it.open = !it.open;
        renderList();
      };
      if (it.open) li.append(itemDetails(it, i, li, why));
      return li;
    }),
  );
  updateMapPhotosHint();
  updateSummary();
}

/** Aufgeklappter Teil eines Eintrags */
function itemDetails(it: Item, i: number, row: HTMLElement, why: string): HTMLElement {
  const li = document.createElement('div');
  li.className = 'item-more';
  li.innerHTML = `
    <input class="caption" type="text" maxlength="120" enterkeyhint="done" placeholder="Bildunterschrift (optional)" />`;
  if (it.kind === 'clip' && it.landscape) {
    const sel = document.createElement('select');
    sel.className = 'clip-fit';
    sel.setAttribute('aria-label', 'Querformat-Clip im Hochformat');
    for (const f of CLIP_FITS) sel.add(new Option(f.label, f.id));
    sel.value = it.fit ?? defaultClipFit();
    sel.disabled = busy;
    sel.onchange = () => {
      it.fit = sel.value as ClipFit;
      localStorage.setItem(CLIP_FIT_KEY, it.fit);
      rememberItems();
    };
    li.append(sel);
  }
  if (it.kind === 'clip' && it.state === 'ready' && (it.duration ?? 0) > 1.5) {
    const tb = document.createElement('button');
    tb.type = 'button';
    tb.className = 'trim-btn';
    tb.textContent = it.trimOpen ? '✂️ Fertig' : it.trim ? '✂️ Gekürzt – ändern' : '✂️ Kürzen (optional)';
    tb.disabled = busy;
    tb.onclick = () => {
      it.trimOpen = !it.trimOpen;
      renderList();
    };
    li.append(tb);
    if (it.trimOpen && !busy) li.append(trimEditor(it));
  }
  if (it.state === 'ready') li.append(bayToggle(it));
  const cap = li.querySelector<HTMLInputElement>('.caption')!;
  cap.value = it.caption;
  cap.disabled = busy;
  cap.oninput = () => {
    it.caption = cap.value;
    setItemLine(row, it);
    rememberItems();
  };
  const route = routePanel.getRoute();
  if (it.kind === 'photo' && route && mapPhotosOn()) {
    // Uhrzeit für die Karte: aus dem Foto oder von Hand (überschreibt die Aufnahmezeit)
    if (route.tSec?.length && it.meta !== undefined) {
      const row = document.createElement('label');
      row.className = 'map-time';
      const span = document.createElement('span');
      span.textContent = it.mapTime ? '🕒 Auf der Karte um (von Hand)' : '🕒 Auf der Karte um';
      const inp = document.createElement('input');
      inp.type = 'time';
      // Aufnahmezeit nur vorbelegen, wenn sie zur GPX passt (sonst leer, damit jede Eingabe zählt)
      const exifFits = !!placePhoto(route, it.meta);
      inp.value = it.mapTime ?? (exifFits ? metaHm(it.meta) : '');
      inp.disabled = busy;
      const gs = gpxSpan(route);
      if (gs) {
        inp.min = gs.from;
        inp.max = gs.to;
      }
      inp.onchange = () => {
        const v = inp.value;
        it.mapTime = v && !(exifFits && v === metaHm(it.meta)) ? v : undefined;
        renderList();
      };
      row.append(span, inp);
      if (it.mapTime && exifFits) {
        const back = document.createElement('button');
        back.type = 'button';
        back.className = 'icon-btn small-icon';
        back.setAttribute('aria-label', 'Aufnahmezeit nehmen');
        back.textContent = '↺';
        back.onclick = (e) => {
          e.preventDefault();
          it.mapTime = undefined;
          renderList();
        };
        row.append(back);
      }
      li.append(row);
    }
    if (why) {
      const w = document.createElement('div');
      w.className = 'why';
      w.textContent = why;
      li.append(w);
    }
  }
  const tools = document.createElement('div');
  tools.className = 'tools';
  tools.innerHTML = `
    <button class="icon-btn" type="button" aria-label="Nach oben">▲</button>
    <button class="icon-btn" type="button" aria-label="Nach unten">▼</button>
    <button class="btn btn-secondary small" type="button">✕ Entfernen</button>`;
  li.append(tools);
  const [up, down, del] = tools.querySelectorAll<HTMLButtonElement>('button');
  up.disabled = i === 0 || busy;
  down.disabled = i === items.length - 1 || busy;
  del.disabled = busy;
  up.onclick = () => move(i, i - 1);
  down.onclick = () => move(i, i + 1);
  del.onclick = () => remove(i);
  return li;
}

function updateMapPhotosHint(): void {
  const hint = document.getElementById('map-photos-hint');
  if (!hint) return;
  const photos = items.filter((it) => it.kind === 'photo');
  const base = 'Fotos poppen an der Stelle auf, an der sie entstanden sind (nach Aufnahmezeit und GPX).';
  if (!mapPhotosOn() || !photos.length || !routePanel.getRoute()) {
    hint.textContent = base;
    return;
  }
  const n = photos.filter((it) => photoPlaceOf(it)).length;
  if (!n && !routePanel.getRoute()?.tSec) {
    hint.textContent = 'Diese GPX wurde vor dem Update geladen: bitte die GPX-Datei noch einmal laden, dann kommen die Fotos auf die Karte.';
    return;
  }
  hint.textContent =
    n === photos.length
      ? `Alle ${n} Fotos liegen auf der Route.`
      : `${n} von ${photos.length} Fotos liegen auf der Route. Bei den anderen in der Fotoliste die Uhrzeit eintragen.`;
}

/** Zeitplan, wie er beim Export entsteht (für die Längenanzeige). */
function plannedTimeline(): TimelineItem[] {
  const day = readDay();
  const out: TimelineItem[] = [];
  if (hasTitle(day)) out.push(titleTime());
  if (routePanel.getRoute()) out.push(routeTime(ROUTE_SEC + routeExtraSec(mapPhotoCount())));
  for (const it of items) {
    out.push(it.kind === 'clip' ? { kind: 'clip', duration: clipLen(it) } : photoTime());
  }
  if (hasEnd(day)) out.push({ kind: 'still', duration: endSeconds(day) });
  return out;
}

let lastPlan: { key: string; analysis: SongAnalysis; plan: SongPlan } | null = null;
/** Schnitte auf die Schläge des Tageslieds legen, null ohne Lied. Neu gerechnet wird nur, wenn sich etwas geändert hat. */
function songPlan(timeline: TimelineItem[]): SongPlan | null {
  const song = songPanel.current();
  if (!song) return null;
  const wanted = transitions.cutSeconds();
  const continueAt = isToernSong(song) ? (continueFrom(song)?.at ?? null) : null;
  const key = JSON.stringify([timeline, wanted, song.key, song.start, continueAt]);
  if (lastPlan?.key !== key || lastPlan.analysis !== song.analysis) {
    lastPlan = { key, analysis: song.analysis, plan: planSong(song, timeline, wanted, continueAt) };
  }
  return lastPlan.plan;
}

/** Namen der Elemente in Videoreihenfolge, für die Schnitt-Liste. */
function sequenceNames(): string[] {
  const day = readDay();
  const names: string[] = [];
  if (hasTitle(day)) names.push('Titel');
  if (routePanel.getRoute()) names.push('Route');
  items.forEach((_, i) => names.push(String(i + 1)));
  if (hasEnd(day)) names.push('Schluss');
  return names;
}

function updateSummary(): void {
  aiPanel?.refresh();
  titleDay?.refresh();
  const names = items.length ? sequenceNames() : [];
  transitions.setCutLabels(names.slice(1).map((n, i) => `${names[i]} → ${n}`));
  const n = items.length;
  const loading = items.some((it) => it.state === 'loading');
  const broken = items.some((it) => it.state === 'error');
  countHint.textContent =
    n === 0
      ? 'Noch nichts gewählt. Empfohlen: 3 bis 10 Fotos oder Clips.'
      : `${n} von ${MAX_ITEMS}. Antippen für Text und mehr, am Griff ⠿ ziehen zum Verschieben.`;
  updateSort();
  rememberItems();
  renderBtn.disabled = n === 0 || busy || loading || broken || songPanel.pending;
  /** Filmteil im Lied, steht erst mit den Aufnahmen fest */
  let filmPart: SongPlan | null = null;
  if (n === 0) {
    lengthHint.textContent = `Fotos je ${VIDEO.photoSec} s, Clips in voller Länge. Hochformat 1080 × 1920, ohne Ton.`;
  } else if (loading) {
    lengthHint.textContent = 'Clips werden eingelesen …';
  } else if (broken) {
    lengthHint.textContent = 'Bitte die markierte Aufnahme entfernen.';
  } else {
    const timeline = plannedTimeline();
    const plan = songPlan(timeline);
    filmPart = plan;
    const total = totalSeconds(
      plan
        ? buildTimeline(timeline.map((it, i) => ({ ...it, duration: plan.durations[i] })), plan.cutSeconds)
        : buildTimeline(timeline, transitions.cutSeconds()),
    );
    const photos = plan ? `Fotos ${VIDEO.photoBeatSec.min} bis ${VIDEO.photoBeatSec.max} s im Takt` : `Fotos je ${VIDEO.photoSec} s`;
    lengthHint.textContent = `Länge: ${fmtDuration(total)} min (Titel, Route, ${photos}, Clips voll, Schlussbild). Hochformat 1080 × 1920, ${plan ? 'mit Lied' : 'ohne Ton'}.`;
  }
  songPanel.showPlan(filmPart);
}

function move(from: number, to: number): void {
  if (to < 0 || to >= items.length || from === to) return;
  items.splice(to, 0, ...items.splice(from, 1));
  beforeSort = null;
  renderList();
}

function remove(i: number): void {
  const it = items[i];
  if (it.kind === 'photo') URL.revokeObjectURL(it.thumbUrl);
  if (it.videoUrl) URL.revokeObjectURL(it.videoUrl);
  if (it.shareKey) void dropFromInbox(it.shareKey);
  void deleteDraftFile(it.key).catch(() => {});
  items.splice(i, 1);
  beforeSort = null;
  renderList();
}

dragSort(list, '.grip', move, (on) => {
  dragging = on;
  if (!on) renderList();
});

// ---- Nach Uhrzeit sortieren ----
/** Aufnahmezeit in ms: von Hand gesetzt, aus der Datei oder aus dem Dateinamen; null = unbekannt */
function takenMs(it: Item): number | null {
  if (it.kind === 'clip') return it.takenMs ?? null;
  const route = routePanel.getRoute();
  const manual = route && it.mapTime ? manualMeta(route, it.mapTime) : null;
  return manual?.timeMs ?? it.meta?.timeMs ?? timeFromName(it.file.name);
}

const sortBtn = $<HTMLButtonElement>('sort-btn');
const sortNote = $('sort-note');
sortBtn.addEventListener('click', () => {
  if (busy) return;
  if (beforeSort) {
    items = beforeSort;
    beforeSort = null;
  } else {
    beforeSort = items;
    // ohne Uhrzeit ans Ende, dort in der bisherigen Reihenfolge
    items = [...items].sort((a, b) => (takenMs(a) ?? Infinity) - (takenMs(b) ?? Infinity) || 0);
  }
  renderList();
});

function updateSort(): void {
  sortBtn.hidden = items.length < 2;
  sortBtn.disabled = busy || items.some((it) => (it.kind === 'photo' ? it.meta === undefined : it.state === 'loading'));
  sortBtn.textContent = beforeSort ? '↩️ Vorherige Reihenfolge' : '🕒 Nach Uhrzeit sortieren';
  const n = items.filter((it) => takenMs(it) === null).length;
  sortNote.hidden = !beforeSort;
  sortNote.textContent = !n
    ? 'Nach Uhrzeit sortiert.'
    : n === items.length
      ? 'In keiner Aufnahme steht eine Uhrzeit, die Reihenfolge bleibt.'
      : `Nach Uhrzeit sortiert. ${n === 1 ? 'Eine Aufnahme' : `${n} Aufnahmen`} ohne Uhrzeit ${n === 1 ? 'steht' : 'stehen'} am Ende.`;
}

renderBtn.addEventListener('click', () => void render());
const previewBtn = $<HTMLButtonElement>('preview-btn');
previewBtn.addEventListener('click', () => void render(true));
const toernPreviewBtn = $<HTMLButtonElement>('toern-preview-btn');
toernPreviewBtn.addEventListener('click', () => void renderToern(true));
// Vorschau-Knöpfe folgen den Film-Knöpfen (aktiv/inaktiv)
for (const [src, dst] of [[renderBtn, previewBtn], [toernRenderBtn, toernPreviewBtn]] as const) {
  const sync = () => (dst.disabled = src.disabled);
  new MutationObserver(sync).observe(src, { attributes: true, attributeFilter: ['disabled'] });
  sync();
}

// ---- Story-Bild (Standbild für WhatsApp-Status/Instagram) ----
/** „Tag 3“: Platz des Datums unter den gespeicherten Tagen des Törns (inkl. heute) */
function storyDayNo(date: string): number | null {
  if (!toernPanel.currentToern() || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const dates = new Set(toernPanel.days().map((d) => d.date));
  dates.add(date);
  return [...dates].sort().indexOf(date) + 1;
}
function storyFooter(): string {
  const web = skipper.website.trim().replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/$/, '');
  return [toernPanel.currentToern()?.name.trim() ?? '', web].filter(Boolean).join(' · ');
}
const storyPanel = new StoryPanel({
  sources: () => items.filter((it) => it.state === 'ready').map((it) => ({ kind: it.kind, file: it.file, trim: it.trim })),
  input: () => {
    const info = readDay();
    return {
      info,
      route: routePanel.getRoute() ?? null,
      mapStyle: currentMapStyle(),
      boat: currentBoat(),
      ft: new FilmText(currentLangs()),
      dayNo: storyDayNo(info.date),
      footer: storyFooter(),
    };
  },
});
{
  const sync = () => storyPanel.setDisabled(items.every((it) => it.state !== 'ready') || busy);
  new MutationObserver(sync).observe(renderBtn, { attributes: true, attributeFilter: ['disabled'] });
  sync();
}
cancelBtn.addEventListener('click', () => abort?.abort());

// ---- Titelbild (Kino-Titel) ----
function itemKey(it: Item): string {
  return [it.file.name, it.file.size, it.trim ? `${it.trim.start}-${it.trim.end}` : ''].join('|');
}
titleDay = new TitlePanel($('title-day'), {
  scope: () => (/^\d{4}-\d{2}-\d{2}$/.test(dayFields.date.value) ? `day:${dayFields.date.value}` : null),
  candidates: () => {
    let nPhoto = 0;
    let nClip = 0;
    return items
      .filter((it) => it.state === 'ready')
      .map((it): TitleCandidate => {
        const clip = it.kind === 'clip';
        return {
          key: itemKey(it),
          label: clip ? `Clip ${++nClip}` : `Foto ${++nPhoto}`,
          badge: clip ? 'Clip' : undefined,
          thumbUrl: it.thumbUrl,
          still: async () => (clip ? clipStill(it.file, it.trim, 0.5, 2160) : (await preparePhoto(it.file)).image),
        };
      });
  },
  text: () => {
    const day = readDay();
    return { top: new FilmText(currentLangs()).date(day.date), main: routeLabel(day), mainSub: '', logo: false };
  },
  aiInfo: () => {
    const day = readDay();
    return [day.date && `Datum ${day.date}`, routeLabel(day) && `Route ${routeLabel(day)}`, day.bay.trim() && `Bucht ${day.bay.trim()}`, day.weather?.sky && `Himmel ${day.weather.sky}`]
      .filter(Boolean)
      .join(', ');
  },
  toernId: () => toernPanel.currentToern()?.id ?? null,
});
const titleToernThumbs = new Map<string, string>();
titleToern = new TitlePanel($('title-toern'), {
  scope: () => {
    const t = toernPanel.currentToern();
    return t ? `toern:${t.id}` : null;
  },
  candidates: () =>
    toernPanel
      .days()
      .filter((d) => !d.archived)
      .map((d, i): TitleCandidate => {
        const key = `${d.id}|${d.createdAt}`;
        return {
          key,
          label: `Tag ${i + 1}`,
          badge: `Tag ${i + 1}`,
          thumbUrl: titleToernThumbs.get(key) ?? '',
          // Standbild aus der Mitte des Tagesfilms (schon im Hochformat)
          thumb: async () => {
            const url = toDataUrl(await clipStill(d.video, null, 0.5, 400), 400);
            titleToernThumbs.set(key, url);
            return url;
          },
          still: () => clipStill(d.video, null, 0.5, 2160),
        };
      }),
  text: () => {
    const t = toernPanel.currentToern();
    const days = toernPanel.days();
    const ft = new FilmText(t?.langs ?? loadDefaultLangs());
    const main = ft.own(t?.name ?? '');
    return { top: days.length ? ft.dateRange(days[0].date, days[days.length - 1].date) : [], main: main[0] ?? '', mainSub: main[1] ?? '', logo: true };
  },
  aiInfo: () => {
    const t = toernPanel.currentToern();
    const days = toernPanel.days();
    return [t && `Törn „${t.name}“`, days.length && `${days.length} Tage, ${days[0].date} bis ${days[days.length - 1].date}`].filter(Boolean).join(', ');
  },
  toernId: () => toernPanel.currentToern()?.id ?? null,
});
// Standbilder der Tagesfilme erst laden, wenn der Gesamtfilm geöffnet wird
$<HTMLDetailsElement>('gesamt-box').addEventListener('toggle', () => {
  if ($<HTMLDetailsElement>('gesamt-box').open) titleToern?.refresh();
});

async function render(preview = false): Promise<void> {
  if (busy || items.length === 0) return;
  hideError();
  setBusy(true);
  resultCard.hidden = true;
  progressBox.hidden = false;
  setProgress(0, 'Fotos werden vorbereitet …');
  abort = new AbortController();
  const release = await keepAwake();
  let sceneItems: SceneItem[] = [];
  const mapPhotos: MapPhoto[] = [];
  const day = readDay();
  try {
    if (!(await pickCodec())) {
      throw new Error('Dieses Gerät/dieser Browser kann kein Video kodieren. Bitte aktuelles Chrome verwenden.');
    }
    if (hasTitle(day)) {
      setProgress(0, 'Titelbild wird vorbereitet …');
      sceneItems.push({ kind: 'title', info: day, look: titleDay ? await titleDay.titleLook() : undefined });
    }
    const route = routePanel.getRoute();
    if (route) {
      setProgress(0, 'Karte wird vorbereitet …');
      const mapStyle = currentMapStyle();
      await prepareRouteMap(route, mapStyle).catch((err) => console.warn('Karte nicht verfügbar:', err));
      const extra = routeExtraSec(mapPhotoCount());
      sceneItems.push({
        kind: 'route',
        route,
        info: day,
        seconds: ROUTE_SEC + extra,
        opts: { boat: { kind: currentBoat(), view: 'top' }, mapStyle, drawSec: DRAW_SEC + extra, photos: mapPhotos },
      });
    }
    for (let i = 0; i < items.length; i++) {
      setProgress(0, `Aufnahme ${i + 1} von ${items.length} wird vorbereitet …`);
      const it = items[i];
      const caption = it.caption.trim();
      if (it.kind === 'photo') {
        const photo = await preparePhoto(it.file);
        const place = photoPlaceOf(it);
        if (place) mapPhotos.push({ img: photo.image, w: photo.image.width, h: photo.image.height, index: place.index });
        sceneItems.push({ kind: 'photo', photo, caption });
      } else {
        sceneItems.push({ kind: 'clip', clip: await ClipReader.open(it.file, it.trim), caption, fit: it.fit });
      }
    }
    if (hasEnd(day)) {
      sceneItems.push({ kind: 'end', info: day, contact: skipper.contactInDayFilms ? contactLine(skipper) : '' });
    }
    const song = songPanel.current();
    const plan = songPlan(sceneItems.map(timelineItem));
    const cuts = transitions.sceneCuts().map((c, i) => (plan ? { ...c, seconds: plan.cutSeconds[i] } : c));
    const scene = new Scene(sceneItems, cuts, new FilmText(currentLangs()), plan?.durations);
    let audio: AudioBuffer | null = null;
    if (song && plan) {
      setProgress(0, 'Lied wird angepasst …');
      audio = await fitMusic(song.file, scene.duration, plan.start, song.analysis);
    }
    const res = await exportMp4(
      scene,
      (p) =>
        setProgress(
          p.fraction,
          `${preview ? 'Vorschau' : 'Video'} wird erstellt … ${Math.round(p.fraction * 100)} % (${fmtDuration(p.fraction * scene.duration)} von ${fmtDuration(scene.duration)})`,
        ),
      { signal: abort.signal, preview, audio },
    );
    resultKind = preview ? { kind: 'preview', of: 'day' } : { kind: 'day', day, route: route ?? null, durationSec: scene.duration, song: song && plan ? { id: song.id, start: plan.start } : undefined };
    const stamp = /^\d{4}-\d{2}-\d{2}$/.test(day.date) ? day.date : todayIso();
    showResult(res.blob, `toernclip-${stamp}${preview ? '-vorschau' : ''}.mp4`, [res.codec.toUpperCase(), res.audioCodec ? `Lied ${res.audioCodec.toUpperCase()}` : 'ohne Ton', `erstellt in ${Math.round(res.seconds)} s`].join(' · '));
  } catch (err) {
    if (err instanceof ExportCancelled) {
      showError('Abgebrochen.');
    } else {
      console.error(err);
      showError(`Fehler: ${err instanceof Error ? err.message : String(err)}`);
    }
  } finally {
    for (const it of sceneItems) {
      if (it.kind === 'photo') it.photo.image.close();
      else if (it.kind === 'clip') await it.clip.close();
    }
    sceneItems = [];
    release();
    abort = null;
    progressBox.hidden = true;
    setBusy(false);
  }
}

function showResult(blob: Blob, name: string, extra: string): void {
  resultFile = blob instanceof File && blob.name === name ? blob : new File([blob], name, { type: 'video/mp4' });
  if (resultUrl) URL.revokeObjectURL(resultUrl);
  resultUrl = URL.createObjectURL(resultFile);
  resultVideo.src = resultUrl;
  const mb = (blob.size / 1024 / 1024).toFixed(1);
  resultInfo.textContent = `${resultFile.name} · ${mb} MB${extra ? ' · ' + extra : ''}`;
  const isPreview = resultKind.kind === 'preview';
  shareBtn.hidden = isPreview || !canShareFile(resultFile);
  downloadBtn.hidden = isPreview;
  $('download-hint').hidden = isPreview;
  $('preview-note').hidden = !isPreview;
  $('preview-silent').hidden = !(resultKind.kind === 'preview' && resultKind.of === 'toern');
  resultCard.dataset.kind = resultKind.kind;
  resultTitle.textContent =
    resultKind.kind === 'toern'
      ? '✨ Gesamtfilm fertig'
      : resultKind.kind === 'day'
        ? '✅ Tagesfilm fertig'
        : resultKind.kind === 'preview'
          ? resultKind.of === 'day' ? '⚡ Vorschau Tagesfilm' : '⚡ Vorschau Gesamtfilm'
          : '▶ Gespeicherter Tagesfilm';
  saveBox.hidden = resultKind.kind !== 'day';
  saveStatus.textContent = '';
  saveBtn.disabled = false;
  if (resultKind.kind === 'day') resultSaved = false;
  placeResult(resultKind.kind === 'day' || (resultKind.kind === 'preview' && resultKind.of === 'day') ? 'heute' : 'toern');
  resultCard.hidden = false;
  resultCard.scrollIntoView({ behavior: 'smooth' });
}

function showSaved(d: DayFilm): void {
  if (d.archived) {
    showError('Dieser Film ist ausgelagert. Mit „Törn → Sicherung → Sicherung laden“ holst du ihn zurück.');
    return;
  }
  resultKind = { kind: 'saved' };
  showResult(d.video, `toernclip-${d.date}.mp4`, [d.start, d.dest].filter(Boolean).join(' → '));
}

// ---- Neuer Tag: alles leeren, Datum auf den Folgetag ----
let resultSaved = false;

function nextIso(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date();
  d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Nur nachfragen, wenn ein fertiger Tagesfilm noch nicht im Törn gespeichert ist. */
function startNewDay(): void {
  if (busy) return;
  const unsaved = !resultCard.hidden && resultKind.kind === 'day' && !resultSaved;
  if (unsaved && !window.confirm('Der Tagesfilm ist noch nicht im Törn gespeichert. Trotzdem neuen Tag beginnen?')) return;
  for (const it of items) {
    if (it.kind === 'photo') URL.revokeObjectURL(it.thumbUrl);
    if (it.videoUrl) URL.revokeObjectURL(it.videoUrl);
  }
  items = [];
  beforeSort = null;
  showDraftNote('');
  void clearDraft().catch((err) => console.warn('Aufnahmen nicht gelöscht:', err));
  void clearInbox();
  shareNote.hidden = true;
  const oldDate = dayFields.date.value;
  dayFields.date.value = nextIso(dayFields.date.value);
  dayFields.start.value = '';
  dayFields.dest.value = '';
  dayFields.bay.value = '';
  dayFields.dayText.value = '';
  setWeather(undefined);
  logPanel.nextDay(oldDate);
  localStorage.setItem(DAY_KEY, JSON.stringify(readDay()));
  routePanel.clear();
  aiPanel?.reset();
  storyPanel.reset();
  transitions.setDate(dayFields.date.value);
  void songPanel.setDate(dayFields.date.value, true);
  resultCard.hidden = true;
  resultKind = { kind: 'saved' };
  resultFile = null;
  if (resultUrl) URL.revokeObjectURL(resultUrl);
  resultUrl = null;
  resultVideo.removeAttribute('src');
  hideError();
  renderList();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

$('new-day-btn').addEventListener('click', startNewDay);

/**
 * Angehakte Aufnahmen für den Buchtenfilm bei der Bucht ablegen (die Originale behält die App sonst
 * nicht). Beim Ersetzen eines Tages werden seine bisherigen Buchten-Aufnahmen vorher entfernt.
 * Gibt einen Satz für die Statuszeile zurück.
 */
async function saveBayShots(dayId: string, replaced: boolean, route: DayFilm['route'], toernName: string): Promise<string> {
  if (replaced) await deleteBayShotsOfDay(dayId);
  const picked = items.filter((it) => it.state === 'ready' && it.bay);
  if (!picked.length) return '';
  if (!route?.points?.length) return ' ⚓ Die Aufnahmen für den Buchtenfilm wurden nicht abgelegt: ohne GPX-Route weiß die App nicht, zu welcher Bucht sie gehören.';
  const t0 = Date.now();
  let done = 0;
  for (const [i, it] of picked.entries()) {
    const head = `Gespeichert in „${toernName}“. ⚓ Aufnahme ${i + 1} von ${picked.length} wird für den Buchtenfilm abgelegt`;
    saveStatus.textContent = `${head} …`;
    try {
      const shot = await makeBayShot(it, { dayId, role: it.bay }, t0 + i, (f) => {
        saveStatus.textContent = `${head} … ${Math.round(f * 100)} %`;
      });
      await putBayShot(shot);
      done++;
    } catch (err) {
      console.warn('Buchten-Aufnahme nicht abgelegt:', err);
    }
  }
  const underway = logPanel.read().berth === 'underway' && picked.some((it) => it.bay === 'end');
  const n = `${done} ${done === 1 ? 'Aufnahme' : 'Aufnahmen'}`;
  return done < picked.length
    ? ` ⚓ ${n} für den Buchtenfilm abgelegt, ${picked.length - done} ging${picked.length - done === 1 ? '' : 'en'} nicht.`
    : ` ⚓ ${n} für den Buchtenfilm abgelegt (Mehr → Meine Ankerplätze).${underway ? ' Achtung: Liegeplatz „unterwegs“, die Ziel-Aufnahmen haben deshalb vielleicht keine Bucht.' : ''}`;
}

saveBtn.addEventListener('click', async () => {
  if (resultKind.kind !== 'day' || !resultFile) return;
  const rk = resultKind;
  saveBtn.disabled = true;
  saveStatus.textContent = 'Wird gespeichert …';
  try {
    const toern = await toernPanel.toernForSaving();
    await requestPersistence();
    // letzte Aufnahme = meist die Ankunft in der Bucht: als Bild für Meine Ankerplätze
    const lastItem = [...items].reverse().find((it) => it.state === 'ready');
    const thumb = lastItem ? await mediaThumb(lastItem).catch(() => undefined) : undefined;
    const { replaced, id: dayId } = await saveDay({
      toernId: toern.id,
      date: rk.day.date || todayIso(),
      start: rk.day.start.trim(),
      dest: rk.day.dest.trim(),
      bay: rk.day.bay.trim(),
      route: rk.route,
      durationSec: rk.durationSec,
      song: rk.song,
      sizeBytes: resultFile.size,
      video: resultFile,
      dayText: rk.day.dayText.trim(),
      captions: items.map((it) => it.caption.trim()),
      keywords: (localStorage.getItem('toernclip.ai.keywords') ?? '').trim(),
      weather: hasWeather(rk.day.weather) ? rk.day.weather : undefined,
      // aktuelle Angaben nehmen, auch wenn sie nach dem Erstellen des Films eingetragen wurden
      log: hasLog(logPanel.read()) ? logPanel.read() : undefined,
      thumb,
    });
    await songPanel.adopt(toern.id);
    const bayNote = await saveBayShots(dayId, replaced, rk.route, toern.name);
    saveStatus.textContent = `${replaced ? 'Ersetzt' : 'Gespeichert'} in „${toern.name}“. Zu finden im Bereich „Törn“.${bayNote}`;
    void anchorPanel.updateTile();
    resultSaved = true;
    await toernPanel.refresh();
    void milesPanel.refresh();
  } catch (err) {
    saveBtn.disabled = false;
    saveStatus.textContent = `Speichern fehlgeschlagen: ${err instanceof Error ? err.message : String(err)}`;
  }
});

toernRenderBtn.addEventListener('click', () => void renderToern());

/** Gesamtfilm: Törn-Titel, Gesamtroute, alle Tagesfilme chronologisch, optional Dankeschön und Musik. */
async function renderToern(preview = false): Promise<void> {
  const toern = toernPanel.currentToern();
  const days = toernPanel.days();
  if (busy || !toern || days.length === 0) return;
  if (days.some((d) => d.archived)) {
    showError('Die Filme dieses Törns sind ausgelagert. Lade zuerst die Sicherung (Törn → Sicherung → Sicherung laden), dann geht der Gesamtfilm wieder.');
    return;
  }
  hideError();
  setBusy(true);
  resultCard.hidden = true;
  await preloadLogos();
  progressBox.hidden = false;
  setProgress(0, 'Gesamtfilm wird vorbereitet …');
  abort = new AbortController();
  const release = await keepAwake();
  let sceneItems: SceneItem[] = [];
  try {
    if (!(await pickCodec())) throw new Error('Dieses Gerät kann kein Video kodieren.');
    const first = days[0];
    const last = days[days.length - 1];
    const blank: DayInfo = { date: first.date, start: '', dest: '', bay: '', dayText: '' };
    const ft = new FilmText(toern.langs ?? loadDefaultLangs());
    setProgress(0, 'Titelbild wird vorbereitet …');
    sceneItems.push({ kind: 'titleText', top: ft.dateRange(first.date, last.date), main: toern.name, look: titleToern ? await titleToern.titleLook() : undefined });
    // Crew direkt nach dem Titel vorstellen (Tomeks Wunsch), dann die Gesamtroute.
    const crew = crewPanel.members();
    if (crewToggle.checked && crew.length) sceneItems.push({ kind: 'crew', skipperName: skipper.name, crew });
    const routes = days.map((d) => d.route).filter((r): r is RouteData => !!r && r.points.length >= 2);
    if (routes.length) {
      const merged = mergeRoutes(routes);
      setProgress(0, 'Karte wird vorbereitet …');
      const mapStyle = mapStyleOf(toern);
      await prepareRouteMap(merged.route, mapStyle).catch((err) => console.warn('Karte nicht verfügbar:', err));
      const drawSec = Math.min(9, 3 + routes.length * 0.6);
      sceneItems.push({
        kind: 'route',
        route: merged.route,
        info: blank,
        seconds: drawSec + 2.5,
        opts: {
          headline: ft.line('ourVoyage'),
          startLabel: first.start,
          endLabel: last.dest,
          statsSub: ft.t('daysAtSea', days.length),
          dayEnds: merged.dayEnds,
          drawSec,
          boat: { kind: toern.boat ?? currentBoat(), view: 'top' },
          mapStyle,
        },
      });
    }
    for (let i = 0; i < days.length; i++) {
      setProgress(0, `Tagesfilm ${i + 1} von ${days.length} wird geöffnet …`);
      sceneItems.push({ kind: 'clip', clip: await ClipReader.open(days[i].video) });
    }
    if (toernPanel.thanksOn) sceneItems.push({ kind: 'thanks', skipper });
    const cuts = sceneItems.slice(1).map(() => ({ transition: 'fade', seconds: TOERN_FADE }));
    const scene = new Scene(sceneItems, cuts, ft);

    let audio: AudioBuffer | null = null;
    const music = toernPanel.musicFile;
    if (!preview) {
      setProgress(0, 'Ton wird vorbereitet …');
      const firstDay = sceneItems.findIndex((it) => it.kind === 'clip');
      audio = await toernSound(
        days.map((d, i) => ({ video: d.video, start: scene.segment(firstDay + i).start, end: scene.segment(firstDay + i).end, song: d.song })),
        songPanel.toern(),
        music,
        scene.duration,
      );
    }
    const res = await exportMp4(
      scene,
      (p) =>
        setProgress(
          p.fraction,
          `${preview ? 'Vorschau' : 'Gesamtfilm'} wird erstellt … ${Math.round(p.fraction * 100)} % (${fmtDuration(p.fraction * scene.duration)} von ${fmtDuration(scene.duration)})`,
        ),
      { signal: abort.signal, audio, target: 'disk', preview },
    );
    resultKind = preview ? { kind: 'preview', of: 'toern' } : { kind: 'toern', name: toern.name, langs: ft.langs };
    const safe = toern.name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'toern';
    const total = routes.length ? formatNm(routes.reduce((n, r) => n + r.distanceNm, 0)) : '';
    showResult(
      res.blob,
      `toernclip-${safe}${preview ? '-vorschau' : ''}.mp4`,
      [res.codec.toUpperCase(), res.audioCodec ? `Musik ${res.audioCodec.toUpperCase()}` : 'ohne Ton', total, `erstellt in ${Math.round(res.seconds)} s`]
        .filter(Boolean)
        .join(' · '),
    );
  } catch (err) {
    if (err instanceof ExportCancelled) showError('Abgebrochen.');
    else {
      console.error(err);
      showError(`Fehler: ${err instanceof Error ? err.message : String(err)}`);
    }
  } finally {
    for (const it of sceneItems) if (it.kind === 'clip') await it.clip.close();
    sceneItems = [];
    release();
    abort = null;
    progressBox.hidden = true;
    setBusy(false);
  }
}

shareBtn.addEventListener('click', async () => {
  if (!resultFile) return;
  try {
    let text: string | undefined;
    if (resultKind.kind === 'toern') {
      const ft = new FilmText(resultKind.langs);
      text = ft.shareText(resultKind.name, skipper.thanksInToernFilm ? thanksUrlFor(skipper.thanksUrl, ft.pageLang) : '');
    }
    await shareFile(resultFile, text);
  } catch (err) {
    showError(`Teilen fehlgeschlagen: ${err instanceof Error ? err.message : String(err)}`);
  }
});
downloadBtn.addEventListener('click', () => resultFile && downloadFile(resultFile));

// ---- Sprache im Film (pro Törn) ----
const langPrimary = $<HTMLSelectElement>('lang-primary');
const langSecond = $<HTMLSelectElement>('lang-second');
const langHint = $('lang-hint');

function currentLangs(): FilmLangs {
  return toernPanel.currentToern()?.langs ?? loadDefaultLangs();
}

function showLangs(): void {
  const l = currentLangs();
  boatSelect.value = currentBoat();
  mapStyleSelect.value = currentMapStyle();
  langPrimary.value = l.primary;
  langSecond.value = l.second ?? '';
  const t = toernPanel.currentToern();
  langHint.textContent =
    (t ? `Gilt für alle Filme des Törns „${t.name}“ (${langsLabel(l)}). ` : '') +
    (l.second ? 'Eigene Texte zweisprachig mit „/“ trennen, z. B. „Traumbucht / Wymarzona zatoka“.' : 'Eigene Texte erscheinen so, wie du sie schreibst.');
}

// ---- Boot auf der Karte (pro Törn, Standard zuletzt gewählt) ----
const boatSelect = $<HTMLSelectElement>('boat-kind');
const BOAT_KEY = 'toernclip.boat';
function currentBoat(): BoatKind {
  const b = toernPanel.currentToern()?.boat ?? localStorage.getItem(BOAT_KEY);
  return b === 'cat' ? 'cat' : 'mono';
}
boatSelect.addEventListener('change', async () => {
  const b: BoatKind = boatSelect.value === 'cat' ? 'cat' : 'mono';
  localStorage.setItem(BOAT_KEY, b);
  const t = toernPanel.currentToern();
  if (t) {
    t.boat = b;
    await putToern(t);
  }
});

// ---- Kartenstil (pro Törn, Standard zuletzt gewählt, sonst Seekarte) ----
const mapStyleSelect = $<HTMLSelectElement>('map-style');
function currentMapStyle(): MapStyle {
  return mapStyleOf(toernPanel.currentToern());
}
const mapPhotosBox = $<HTMLInputElement>('map-photos');
mapPhotosBox.checked = mapPhotosOn();
mapPhotosBox.addEventListener('change', () => {
  localStorage.setItem(MAP_PHOTOS_KEY, mapPhotosBox.checked ? '1' : '0');
  renderList();
});
mapStyleSelect.addEventListener('change', async () => {
  const s: MapStyle = mapStyleSelect.value === 'nacht' ? 'nacht' : 'seekarte';
  rememberMapStyle(s);
  const t = toernPanel.currentToern();
  if (t) {
    t.mapStyle = s;
    await putToern(t);
  }
});

async function onLangChange(): Promise<void> {
  const primary = langPrimary.value as Lang;
  const second = (langSecond.value || null) as Lang | null;
  const l: FilmLangs = { primary, second: second === primary ? null : second };
  saveDefaultLangs(l);
  const t = toernPanel.currentToern();
  if (t) {
    t.langs = l;
    await putToern(t);
    void toernPanel.refresh();
  }
  showLangs();
  aiPanel?.refresh();
}
langPrimary.addEventListener('change', () => void onLangChange());
langSecond.addEventListener('change', () => void onLangChange());
const certPanel = new CertPanel(
  () => skipper,
  (b) => setBusy(b),
  () => busy,
);
let signoffPanel: SignoffPanel | undefined;
const crewPanel = new CrewPanel(
  (crew) => {
    certPanel.setCrew(crew);
    galleyPanel.refresh();
    crewListPanel.refresh();
    signoffPanel?.refresh();
  },
  {
    skipperNames: () => [skipper.fullName, skipper.name],
    countryCode: () => skipper.countryCode || '49',
  },
);
const crewListPanel = new CrewListPanel({
  toern: () => toernPanel.currentToern(),
  crew: () => crewPanel.members(),
  skipper: () => skipper,
  defaultLang: () => currentLangs().primary,
  firstDate: () => toernPanel.days().map((d) => d.date).sort()[0] ?? null,
});
const galleyPanel = new GalleyPanel({
  toern: () => toernPanel.currentToern(),
  crew: () => crewPanel.members().map((m) => m.name),
  skipperName: () => skipper.name.trim() || 'Skipper',
  defaultLang: () => currentLangs().primary,
  firstDate: () => toernPanel.days().map((d) => d.date).sort()[0] ?? null,
});
const briefPanel = new BriefPanel({
  toern: () => toernPanel.currentToern(),
  defaultLang: () => currentLangs().primary,
  extras: () => {
    const t = toernPanel.currentToern();
    return {
      skipperFull: skipper.fullName.trim() || skipper.name.trim() || 'Skipper',
      crew: (t?.crew ?? []).filter((m) => m.name.trim()),
      yacht: t?.yacht ?? null,
    };
  },
  ownLists: () => ({ packing: listLines(skipper.packList), rules: listLines(skipper.boardRules) }),
});
signoffPanel = new SignoffPanel({
  toern: () => toernPanel.currentToern(),
  crew: () => crewPanel.members(),
  lang: () => ($<HTMLSelectElement>('brief-lang').value as Lang) || currentLangs().primary,
  skipper: () => ({ full: skipper.fullName.trim() || skipper.name.trim() || 'Skipper', licence: skipper.licence.trim(), signature: skipper.signature }),
  yacht: () => toernPanel.currentToern()?.yacht ?? null,
  place: () => {
    const first = [...toernPanel.days()].sort((a, b) => a.date.localeCompare(b.date))[0];
    return first?.start.trim() || dayFields.start.value.trim();
  },
});
$<HTMLDetailsElement>('brief-box').addEventListener('toggle', () => signoffPanel?.refresh());
const crewToggle = $<HTMLInputElement>('crew-toggle');
crewToggle.checked = localStorage.getItem('toernclip.crewCredits') !== '0';
crewToggle.addEventListener('change', () => localStorage.setItem('toernclip.crewCredits', crewToggle.checked ? '1' : '0'));
toernPanel.onCurrent = (t) => {
  void songPanel.setToern(t?.id ?? null);
  showLangs();
  if ($<HTMLDetailsElement>('gesamt-box').open) titleToern?.refresh();
  crewPanel.set(t);
  certPanel.set(t, toernPanel.days(), currentLangs().primary);
  certPanel.setCrew(crewPanel.members());
  galleyPanel.refresh();
  crewListPanel.refresh();
  briefPanel.refresh();
  signoffPanel?.refresh();
  aiPanel?.refresh();
  aiToernPanel?.refresh();
  logPanel.refresh();
  logbookPanel.refresh();
};
showLangs();
logPanel.attach({
  toern: () => toernPanel.currentToern(),
  days: () => toernPanel.days(),
  date: () => dayFields.date.value,
  twin: () => currentBoat() === 'cat',
});
boatSelect.addEventListener('change', () => {
  logPanel.refresh();
  logbookPanel.refresh();
});
dayFields.date.addEventListener('change', () => logPanel.refresh());
const logbookPanel = new LogbookPanel(
  {
    toern: () => toernPanel.currentToern(),
    days: () => toernPanel.days(),
    date: () => dayFields.date.value,
    twin: () => currentBoat() === 'cat',
    defaultLang: () => currentLangs().primary,
    make: async (lang, engine, twin) => {
      const t = toernPanel.currentToern();
      if (!t) throw new Error('Kein Törn gewählt.');
      const { makeLogbook } = await import('./certificate/logbook');
      const base = { de: 'Toernlogbuch', pl: 'Dziennik-rejsu', en: 'Logbook' }[lang];
      return makeLogbook({
        lang,
        toernName: t.name,
        days: toernPanel.days(),
        yacht: t.yacht ?? null,
        skipper: skipper.fullName.trim() || skipper.name.trim() || 'Skipper',
        crew: (t.crew ?? []).filter((m) => m.name.trim()),
        entries: {},
        boat: t.boat ?? currentBoat(),
        mapStyle: currentMapStyle(),
        fileBase: `${base}-${safeName(t.name.replace(/ł/g, 'l').replace(/Ł/g, 'L').replace(/ß/g, 'ss'))}`,
        engine,
        twin,
      });
    },
  },
  () => logPanel.refresh(),
);

// ---- Sicherung eines Törns ----
const backupBtn = $<HTMLButtonElement>('backup-btn');
const restoreInput = $<HTMLInputElement>('restore-input');
const restoreLabel = $('restore-label');
const backupStatus = $('backup-status');

// ---- Filme auslagern: nur Videos löschen, erst nach einer Sicherung ----
const BACKUP_AT = 'toernclip.backupAt.';
const archiveBtn = $<HTMLButtonElement>('archive-btn');
const archiveHint = $('archive-hint');
function fmtDe(ms: number): string {
  return new Date(ms).toLocaleDateString('de-DE', { day: 'numeric', month: 'numeric', year: 'numeric' });
}
async function updateArchive(): Promise<void> {
  const toern = toernPanel.currentToern();
  const days = toern ? await listDays(toern.id) : [];
  const open = days.filter((d) => !d.archived);
  const mb = Math.round(open.reduce((n, d) => n + d.video.size, 0) / 1048576);
  const at = toern ? Number(localStorage.getItem(BACKUP_AT + toern.id) ?? 0) : 0;
  const newest = Math.max(0, ...open.map((d) => d.createdAt));
  archiveBtn.hidden = open.length === 0;
  archiveBtn.disabled = busy || !at || at < newest;
  if (!toern || days.length === 0) archiveHint.textContent = '';
  else if (open.length === 0) archiveHint.textContent = '✅ Alle Filme dieses Törns sind ausgelagert. Mit „📂 Sicherung laden“ holst du sie zurück.';
  else if (!at || at < newest)
    archiveHint.textContent = `Erst „💾 Törn sichern“ tippen und die ZIP-Datei in Google Drive o. Ä. ablegen${at ? ' (seit der letzten Sicherung kamen neue Tage dazu)' : ''}. Danach kannst du hier ${mb} MB frei machen.`;
  else archiveHint.textContent = `Gesichert am ${fmtDe(at)}. Auslagern macht ${mb} MB frei (${open.length} ${open.length === 1 ? 'Film' : 'Filme'}).`;
}
archiveBtn.addEventListener('click', async () => {
  const toern = toernPanel.currentToern();
  if (busy || !toern) return;
  const at = Number(localStorage.getItem(BACKUP_AT + toern.id) ?? 0);
  if (!window.confirm(`Die Videos von „${toern.name}“ werden aus der App gelöscht. Sie sind dann nur noch in deiner Sicherung vom ${fmtDe(at)}. Liegt die ZIP-Datei sicher in Google Drive o. Ä.?`)) return;
  setBusy(true);
  try {
    const freed = await archiveToernVideos(toern.id);
    await toernPanel.refresh();
    backupStatus.textContent = `📦 ${Math.round(freed / 1048576)} MB frei gemacht. Routen, Logbuch, Meilen und Ankerplätze sind geblieben.`;
  } catch (err) {
    backupStatus.textContent = `Auslagern fehlgeschlagen: ${err instanceof Error ? err.message : String(err)}`;
  } finally {
    setBusy(false);
    void updateArchive();
  }
});
$('backup-box').addEventListener('toggle', () => void updateArchive());

backupBtn.addEventListener('click', async () => {
  const toern = toernPanel.currentToern();
  if (busy || !toern) return;
  if (toernPanel.days().length === 0) {
    backupStatus.textContent = 'Dieser Törn hat noch keine Tagesfilme, es gibt nichts zu sichern.';
    return;
  }
  setBusy(true);
  try {
    const file = await exportToern(toern, (f) => (backupStatus.textContent = `Sicherung wird vorbereitet … ${Math.round(f * 100)} %`));
    downloadFile(file);
    localStorage.setItem(BACKUP_AT + toern.id, String(Date.now()));
    void updateArchive();
    const arch = toernPanel.days().filter((d) => d.archived).length;
    backupStatus.textContent =
      `✅ ${file.name} (${(file.size / 1048576).toFixed(0)} MB) liegt im Download-Ordner. Am besten zusätzlich in Google Drive o. Ä. ablegen.` +
      (arch ? ` Ohne die ${arch} ausgelagerten Filme: Die stecken nur in deiner älteren Sicherung, die also bitte behalten.` : '');
  } catch (err) {
    backupStatus.textContent = `Sichern fehlgeschlagen: ${err instanceof Error ? err.message : String(err)}`;
  } finally {
    setBusy(false);
  }
});

restoreInput.addEventListener('change', async () => {
  const file = restoreInput.files?.[0];
  restoreInput.value = '';
  if (!file || busy) return;
  setBusy(true);
  try {
    const r = await importToern(file, (f) => (backupStatus.textContent = `Sicherung wird geladen … ${Math.round(f * 100)} %`));
    await toernPanel.select(r.toern.id);
    // wer eine Sicherung lädt, hat sie als Datei: gilt als gesichert
    localStorage.setItem(BACKUP_AT + r.toern.id, String(Date.now()));
    void updateArchive();
    backupStatus.textContent = `✅ ${r.days} ${r.days === 1 ? 'Tagesfilm' : 'Tagesfilme'} geladen in „${r.toern.name}“${r.merged ? ' (vorhandener Törn ergänzt, gleiche Tage ersetzt)' : ''}.`;
  } catch (err) {
    backupStatus.textContent = `Laden fehlgeschlagen: ${err instanceof Error ? err.message : String(err)}`;
  } finally {
    setBusy(false);
  }
});

function setBusy(b: boolean): void {
  busy = b;
  backupBtn.disabled = b;
  restoreInput.disabled = b;
  restoreLabel.classList.toggle('disabled', b);
  renderList();
  fileInput.disabled = b;
  for (const el of Object.values(dayFields)) el.disabled = b;
  transitions.setDisabled(b);
  songPanel.setDisabled(b);
  routePanel.setDisabled(b);
  toernPanel.setDisabled(b);
  certPanel.setDisabled(b);
  crewToggle.disabled = b;
  aiPanel?.refresh();
  aiToernPanel?.refresh();
}

function setProgress(fraction: number, text: string): void {
  progressBar.style.width = `${(fraction * 100).toFixed(1)}%`;
  progressText.textContent = text;
}

function showError(msg: string): void {
  errorText.textContent = msg;
  errorText.hidden = false;
}

function hideError(): void {
  errorText.hidden = true;
}

// Optionaler KI-Helfer (Schritt 7): erscheint nur mit eigenem API-Schlüssel
aiPanel = new AiPanel({
  day: readDay,
  setDayText: (text) => {
    dayFields.dayText.value = text;
    dayFields.dayText.dispatchEvent(new Event('input'));
  },
  media: () =>
    items.map((it) => ({ kind: it.kind, file: it.file, thumbUrl: it.thumbUrl, caption: it.caption, ready: it.state === 'ready' })),
  setCaptions: (caps) => {
    items.forEach((it, n) => {
      if (caps[n] !== undefined) it.caption = caps[n];
    });
    renderList();
  },
  route: () => routePanel.getRoute(),
  langs: currentLangs,
  toernId: () => toernPanel.currentToern()?.id ?? null,
  busy: () => busy,
  room: () => MAX_ITEMS - items.length,
  addPhotos: addFiles,
  filmElements: () => {
    if (!items.length) return [];
    const day = readDay();
    const out: { label: string; text: string; src: Blob | string | null }[] = [];
    if (hasTitle(day)) out.push({ label: 'Titel', text: `Titelbild mit Datum und Etappe ${day.start.trim()} → ${day.dest.trim()}`, src: null });
    if (routePanel.getRoute()) out.push({ label: 'Route', text: 'animierte Routenkarte der gesegelten Strecke', src: null });
    items.forEach((it, i) =>
      out.push({
        label: `${it.kind === 'clip' ? 'Drohnen-/Videoclip' : 'Foto'} ${i + 1}`,
        text: it.caption.trim() ? `Bildunterschrift: ${it.caption.trim()}` : '',
        src: it.state !== 'ready' ? null : it.kind === 'photo' ? it.file : it.thumbUrl || null,
      }),
    );
    if (hasEnd(day))
      out.push({ label: 'Schluss', text: `Schlussbild${day.bay.trim() ? ` mit Ankerplatz ${day.bay.trim()}` : ''}${day.dayText.trim() ? `, Tagestext: ${day.dayText.trim()}` : ''}`, src: null });
    return out;
  },
  transitionIds: () => ({ ids: TRANSITIONS.map((t) => t.id), names: Object.fromEntries(TRANSITIONS.map((t) => [t.id, t.name])) }),
  transitionStyle: () => transitions.styleName(),
  applyTransitions: (picks) => transitions.applyChoices(picks),
});

aiToernPanel = new AiToernPanel({
  briefingLists: () => ({ packing: listLines(skipper.packList), rules: listLines(skipper.boardRules), aiExtras: skipper.briefingAiExtras }),
  allToerns: async () => {
    const ts = await listToerns();
    return Promise.all(ts.map(async (toern) => ({ toern, days: await listDays(toern.id) })));
  },
  toern: () => toernPanel.currentToern(),
  days: () => toernPanel.days(),
  skipperName: () => skipper.name.trim() || 'Skipper',
  thanksLine: (lang) =>
    skipper.thanksInToernFilm && skipper.thanksUrl.trim()
      ? new FilmText({ primary: lang, second: null }).t('shareThanks', thanksUrlFor(skipper.thanksUrl, lang))[0]
      : '',
  defaultLang: () => currentLangs().primary,
  logbookExtras: () => {
    const t = toernPanel.currentToern();
    return {
      skipperFull: skipper.fullName.trim() || skipper.name.trim() || 'Skipper',
      crew: (t?.crew ?? []).filter((m) => m.name.trim()),
      yacht: t?.yacht ?? null,
      boat: t?.boat ?? currentBoat(),
      mapStyle: currentMapStyle(),
    };
  },
  rename: async (name) => {
    const t = toernPanel.currentToern();
    if (!t) return;
    await renameToern(t, name);
    await toernPanel.refresh();
  },
  busy: () => busy,
});
window.addEventListener('toernclip-ai', () => aiToernPanel?.refresh());

transitions.setDate(dayFields.date.value);
void songPanel.setDate(dayFields.date.value);
routePanel.dateChanged();
renderList();

// ---- Meilenkonto ----
// ---- Meine Ankerplätze (Mehr) und Notiz aus dem Logbuch in Heute ----
const anchorPanel = new AnchorPanel();
void anchorPanel.updateTile();
$<HTMLButtonElement>('log-anchor-btn').addEventListener('click', () => {
  const hint = $('log-anchor-hint');
  const route = routePanel.getRoute();
  const last = route?.points[route.points.length - 1];
  if (!last) {
    hint.hidden = false;
    hint.textContent = 'Erst die GPX-Datei des Tages laden: Der Ankerplatz ist das Ende der Route.';
    return;
  }
  hint.hidden = true;
  void anchorPanel.openForPoint({ lon: last[0], lat: last[1], name: dayFields.bay.value.trim() || dayFields.dest.value.trim(), berth: logPanel.read().berth });
});
const milesPanel = new MilesPanel({ skipper: () => skipper, defaultLang: () => currentLangs().primary });

// ---- Teilen aus der Galerie (Web Share Target) ----
const shareNote = $('share-note');
void restoreItems().then(takeSharedFiles);
/**
 * Holt geteilte Dateien aus dem Eingangskorb: Fotos/Clips in die Liste, GPX in die Route.
 * Fotos und Clips bleiben im Korb, bis sich die App die Dateien selbst gemerkt hat (keepFiles).
 */
async function takeSharedFiles(): Promise<void> {
  const params = new URLSearchParams(location.search);
  const fresh = params.has('share');
  if (fresh) history.replaceState(null, '', location.pathname);
  if (params.get('share') === 'error') {
    showError('Das Teilen hat nicht geklappt. Bitte die Dateien über „Fotos / Clips hinzufügen“ wählen.');
    return;
  }
  let inbox;
  try {
    inbox = await readInbox();
  } catch (err) {
    console.warn('Eingangskorb nicht lesbar:', err);
    return;
  }
  if (!inbox.length) return;
  let gpx = 0;
  const media: File[] = [];
  const keys: string[] = [];
  for (const s of inbox) {
    if (isGpxFile(s.file)) {
      await routePanel.load(s.file);
      await dropFromInbox(s.key);
      gpx++;
    } else if (!items.some((it) => it.shareKey === s.key)) {
      media.push(s.file);
      keys.push(s.key);
    }
  }
  if (media.length) addFiles(media, keys);
  // was nicht mehr in die Liste passte, nicht beim nächsten Start wieder anbieten
  for (const k of keys) if (!items.some((it) => it.shareKey === k)) await dropFromInbox(k);
  const taken = items.filter((it) => it.shareKey && keys.includes(it.shareKey)).length;
  const parts: string[] = [];
  if (taken) parts.push(`${taken} ${taken === 1 ? 'Aufnahme' : 'Aufnahmen'}`);
  if (gpx) parts.push('die GPX-Route');
  if (!parts.length) return;
  shareNote.textContent = `📥 Aus dem Teilen übernommen: ${parts.join(' und ')}. Du kannst gleich noch mehr teilen, es wird ergänzt.`;
  shareNote.hidden = false;
}
