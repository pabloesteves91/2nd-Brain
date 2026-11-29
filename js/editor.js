import { db, newNote, saveNote, localDay } from './db.js';
import { storeImage, imageUrl, removeImage } from './images.js';
import { h, thumbImg, reducedMotion, popMenu, flash, findLinks, linkEl, shortUrl, toast } from './ui.js';
import { applyTags } from './tags.js';
import { tap, canUseCamera, cameraPhotos, startDictation, stopDictation, endDictationListeners } from './native.js';
import { continueList, initSuggest } from './compose.js';
import { t as tr, locale } from './i18n.js';
import { applyMark, shiftMarks, marksIn, richNodes, COLORS } from './format.js';
import { openDraw } from './draw.js';

const ta = () => document.getElementById('note');
const thumbsEl = () => document.getElementById('thumbs');

let current = null;   // die Notiz, die gerade im Editor ist
let timer = null;
let typingTimer = null;
let lastText = '';    // Text vor der letzten Eingabe – zum Mitschieben der Formate

export function autosize() {
  const t = ta();
  const editor = document.getElementById('editor');
  const keep = editor?.scrollTop ?? 0; // beim kurzen Zusammenfallen (height:auto) springt das Blatt sonst nach oben
  t.style.height = 'auto';
  t.style.height = `${t.scrollHeight}px`;
  if (editor) editor.scrollTop = keep;
  renderLinks();
  renderFmt();
}

// Links im Text als antippbare Zeile unter dem Schreibfeld
let lastLinks = '';
function renderLinks() {
  const el = document.getElementById('links');
  if (!el) return;
  const links = findLinks(ta().value);
  const key = links.join('\n');
  if (key === lastLinks) return;
  lastLinks = key;
  el.replaceChildren(...links.slice(0, 6).map(u => linkEl(u, `↗ ${shortUrl(u)}`)));
}

export function initEditor() {
  const t = ta();
  document.getElementById('tap-area').addEventListener('click', () => focusEditor(true));
  initPullDown();
  window.addEventListener('resize', autosize);
  window.visualViewport?.addEventListener('resize', () => { if (document.activeElement === t) keepCaretVisible(); }); // Tastatur geht auf
  t.addEventListener('input', () => {
    if (current?.marks?.length) { current.marks = shiftMarks(current.marks, lastText, t.value); current.dirtyLocal = true; }
    lastText = t.value;
    autosize();
    keepCaretVisible();
    document.body.classList.add('typing');
    clearTimeout(typingTimer);
    typingTimer = setTimeout(() => document.body.classList.remove('typing'), 2500);
    clearTimeout(timer);
    timer = setTimeout(save, 400);
  });
  t.addEventListener('blur', () => {
    document.body.classList.remove('typing');
    flush();
  });

  document.getElementById('file').addEventListener('change', async e => {
    const files = [...e.target.files];
    e.target.value = '';
    if (files.length) await addImages(files);
  });
  // iPhone/iPad-App: eigene Auswahl, damit Kamera-Fotos auch in der Mediathek gespeichert werden
  const fileBtn = document.querySelector('label[for=file]');
  fileBtn.addEventListener('click', e => {
    e.preventDefault();
    pickSource(fileBtn);
  });
  initFormatBar(t);

  t.addEventListener('click', () => toggleAtCaret(t));

  // Schreibhilfen: #Vorschläge und automatische Listen
  const suggest = initSuggest(t);
  t.addEventListener('beforeinput', e => {
    if (e.inputType !== 'insertLineBreak' && e.inputType !== 'insertParagraph') return;
    if (suggest.isOpen()) suggest.close();
    if (continueList(t)) e.preventDefault();
  });

  // Bilder direkt einfügen (Desktop: Cmd+V)
  t.addEventListener('paste', e => {
    const files = [...(e.clipboardData?.files || [])].filter(f => f.type.startsWith('image/'));
    if (files.length) { e.preventDefault(); addImages(files); }
  });
}

export async function flush() {
  if (timer) { clearTimeout(timer); timer = null; await save(); }
}

async function save({ quiet = false } = {}) {
  timer = null;
  const text = ta().value;
  const empty = !text.trim() && (!current || current.images.length === 0);
  if (!current) {
    if (empty) return;
    current = newNote();
  }
  if (current.text === text && !current.dirtyLocal) return;
  if (current.text !== text && current.day !== localDay()) current.edited_day = localDay(); // erscheint dann auch in „heute“
  current.text = text;
  current.deleted = empty;   // leere Notizen verschwinden einfach
  applyTags(current);
  current.dirtyLocal = false;
  await saveNote(current);
  if (!quiet && !empty) flash(tr('gespeichert'));
}

async function fromCamera(fromLibrary) {
  const blobs = await cameraPhotos(fromLibrary);
  if (blobs.length) await addImages(blobs.map((b, i) => new File([b], `foto-${i}.jpg`, { type: b.type || 'image/jpeg' })));
}

// Widget „Foto“: direkt die Kamera; ohne Kamera-Plugin (Mac) die normale Bildauswahl.
export async function takePhoto() {
  if (canUseCamera()) await fromCamera(false);
  else document.getElementById('file').click();
}

// „bild ▾“: Foto (App: Kamera/Mediathek, sonst Dateiauswahl) oder Zeichnen
function pickSource(anchor) {
  const take = fromLibrary => () => fromCamera(fromLibrary);
  const photo = canUseCamera() ? [[tr('Foto aufnehmen'), take(false)], [tr('Aus Mediathek'), take(true)]]
    : [[tr('Bild wählen'), () => document.getElementById('file').click()]];
  popMenu(anchor, [...photo, [tr('Zeichnen'), () => { ta().blur(); openDraw(file => addImages([file])); }]]);
}

export async function addImages(files) {
  if (!current) current = newNote();
  for (const f of files) {
    try {
      const id = await storeImage(f, current.id);
      current.images.push(id);
    } catch (err) {
      console.error(err);
      flash(tr('Bild konnte nicht geladen werden'));
    }
  }
  current.text = ta().value;
  current.dirtyLocal = true;
  await save();
  await renderThumbs();
  ta().focus({ preventScroll: true });
}

async function renderThumbs() {
  const el = thumbsEl();
  el.replaceChildren();
  if (!current) return;
  for (const id of current.images) {
    const src = await imageUrl(id);
    if (!src) continue;
    const del = async () => {
      current.images = current.images.filter(x => x !== id);
      await removeImage(id);
      current.dirtyLocal = true;
      await save({ quiet: true });
      renderThumbs();
    };
    const edit = () => openDraw(file => replaceImage(id, file), src); // Zeichnung (oder Foto) weiterbearbeiten
    el.append(h('div', { class: 'thumb' },
      thumbImg(src, del, edit),
      h('button', { type: 'button', 'aria-label': tr('Bild entfernen'), onclick: del }, '×'),
    ));
  }
}

// Bearbeitetes Bild ersetzt das alte an derselben Stelle
async function replaceImage(oldId, file) {
  if (!current) return;
  const id = await storeImage(file, current.id);
  const i = current.images.indexOf(oldId);
  if (i >= 0) current.images[i] = id; else current.images.push(id);
  await removeImage(oldId);
  current.dirtyLocal = true;
  await save({ quiet: true });
  await renderThumbs();
}

// „Weglegen“: Notiz speichern, sofort leeres Blatt – ein Abbild der alten Notiz fliegt nach unten weg.
// „todo“: aktuelle Notiz weglegen, neues Blatt beginnt mit einem Kreis zum Abhaken.
export async function startTodo() {
  const t = ta();
  if (t.value.trim() || current?.images.length) await putAway();
  else await startFresh({ focus: false });
  t.value = '○ ';
  t.dispatchEvent(new Event('input', { bubbles: true }));
  focusEditor(true);
}

// Kreis am Zeilenanfang angetippt (Cursor davor oder direkt dahinter) → ○ ↔ ✓
function toggleAtCaret(t) {
  const pos = t.selectionStart;
  if (pos !== t.selectionEnd) return;
  const v = t.value;
  const ls = v.lastIndexOf('\n', pos - 1) + 1;
  const ch = v[ls];
  if ((ch !== '○' && ch !== '✓') || pos - ls > 1) return;
  t.setRangeText(ch === '○' ? '✓' : '○', ls, ls + 1, 'preserve');
  const le = v.indexOf('\n', ls);
  t.setSelectionRange(le < 0 ? v.length : le, le < 0 ? v.length : le);
  tap();
  t.dispatchEvent(new Event('input', { bubbles: true }));
}

export async function putAway() {
  const t = ta();
  const page = document.getElementById('page');
  const hasContent = t.value.trim() || current?.images.length;
  if (!hasContent) { spring(page); page.style.opacity = ''; return; }
  if (reducedMotion()) { // Bewegung reduzieren: ohne Wegflieg-Animation
    await flush(); tap(); await startFresh({ focus: false }); focusEditor(); flash(tr('weggelegt')); return;
  }

  // Abbild für die Animation
  const r = page.getBoundingClientRect();
  const ghost = page.cloneNode(true);
  ghost.removeAttribute('id');
  ghost.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'));
  const gNote = ghost.querySelector('textarea');
  if (gNote) { gNote.value = t.value; gNote.tabIndex = -1; gNote.readOnly = true; }
  Object.assign(ghost.style, {
    position: 'fixed', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`,
    pointerEvents: 'none', zIndex: 3, margin: 0, transform: page.style.transform, opacity: page.style.opacity || '1',
  });
  ghost.classList.add('ghost');
  document.body.append(ghost);

  // Sofort speichern und frisches Blatt – Tastatur bleibt offen
  await flush();
  tap();
  await startFresh({ focus: false });
  focusEditor();
  page.style.transition = 'none';
  page.style.transform = '';
  page.style.opacity = '0';

  requestAnimationFrame(() => {
    ghost.style.transition = 'transform .34s cubic-bezier(.4,0,.6,1), opacity .34s ease';
    ghost.style.transform = 'translateY(45vh) scale(.96)';
    ghost.style.opacity = '0';
    page.style.transition = 'opacity .3s ease .08s';
    page.style.opacity = '';
  });
  setTimeout(() => ghost.remove(), 420);
  flash(tr('weggelegt'));
}

function spring(page) {
  page.style.transition = 'transform .25s cubic-bezier(.2,.8,.2,1)';
  page.style.transform = '';
}

// Im Schreibfeld nach unten ziehen (nur wenn ganz oben) = weglegen.
function initPullDown() {
  const editor = document.getElementById('editor');
  const page = document.getElementById('page');
  let y0 = null, dy = 0;
  // Beim Markieren von Text (Griffe ziehen, lange drücken) nicht weglegen und nichts verschieben
  const selecting = () => { const t = ta(); return document.activeElement === t && t.selectionStart !== t.selectionEnd; };
  const cancel = () => { if (y0 == null) return; y0 = null; dy = 0; spring(page); page.style.opacity = ''; };
  document.addEventListener('selectionchange', () => { if (selecting()) cancel(); });
  const startAt = y => { if (editor.scrollTop <= 0 && !selecting()) { y0 = y; dy = 0; } };
  const moveTo = (y, e) => {
    if (y0 == null) return;
    if (selecting()) return cancel();
    dy = y - y0;
    if (dy <= 0 || editor.scrollTop > 0) { if (dy < 0) y0 = null; return; }
    if (dy > 8) e?.cancelable && e.preventDefault();
    page.style.transition = 'none';
    page.style.transform = `translateY(${Math.min(dy * 0.5, 160)}px)`;
    page.style.opacity = String(Math.max(0.35, 1 - dy / 400));
  };
  const finish = () => {
    if (y0 == null) return;
    y0 = null;
    if (dy > 120) putAway();
    else { spring(page); page.style.opacity = ''; }
    dy = 0;
  };
  editor.addEventListener('touchstart', e => { if (e.touches.length === 1) startAt(e.touches[0].clientY); }, { passive: true });
  editor.addEventListener('touchmove', e => moveTo(e.touches[0].clientY, e), { passive: false });
  editor.addEventListener('touchend', finish);
  editor.addEventListener('touchcancel', finish);
  // Maus (Desktop): mit gedrückter Maustaste im leeren Bereich ziehen
  editor.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse' && e.target.id !== 'note') startAt(e.clientY); });
  window.addEventListener('pointermove', e => { if (e.pointerType === 'mouse') moveTo(e.clientY); });
  window.addEventListener('pointerup', e => { if (e.pointerType === 'mouse') finish(); });
}

// Leeres Blatt – der Kern des Workflows.
export async function startFresh({ focus = true } = {}) {
  cancelDictation();
  await flush();
  current = null;
  ta().value = '';
  lastText = ta().value;
  autosize();
  thumbsEl().replaceChildren();
  if (focus) focusEditor();
}

export async function openNote(id) {
  cancelDictation();
  await flush();
  const note = await db.get('notes', id);
  if (!note) return;
  current = note;
  ta().value = note.text;
  lastText = ta().value;
  autosize();
  await renderThumbs();
  focusEditor(true);
}

export function focusEditor(toEnd = false) {
  if (document.querySelector('.onboarding')) return; // Einführung offen → keine Tastatur
  const t = ta();
  t.focus({ preventScroll: true });
  if (toEnd) t.setSelectionRange(t.value.length, t.value.length);
}

export function currentNoteId() {
  return current?.id ?? null;
}

// Wenn eine Notiz im Hintergrund (z. B. per Sync) geändert wurde.
export async function refreshCurrent() {
  if (!current || timer) return;
  const fresh = await db.get('notes', current.id);
  if (!fresh) return;
  if (fresh.deleted) return startFresh({ focus: false });
  if (fresh.updated_at > current.updated_at) {
    current = fresh;
    ta().value = fresh.text;
    lastText = ta().value;
    autosize();
    renderThumbs();
  }
}

// ---------- Spracheingabe ----------
// Gesprochenes erscheint live an der Cursor-Position; jedes Teilergebnis ersetzt das vorherige.
let dict = null; // { start, len, sep, quiet, safety }
const speakBtn = () => document.getElementById('speak');

function speakState(on) {
  const b = speakBtn();
  if (!b) return;
  b.classList.toggle('listening', on);
  b.setAttribute('aria-pressed', String(on));
  b.textContent = tr(on ? 'stopp' : 'sprechen');
}

export async function toggleDictation() {
  if (dict) { // zweiter Tipp: Aufnahme beenden, Endergebnis kommt noch
    clearTimeout(dict.quiet);
    dict.safety = setTimeout(cancelDictation, 3000);
    stopDictation();
    return;
  }
  const t = ta();
  const pos = document.activeElement === t ? t.selectionEnd : t.value.length;
  const before = t.value.slice(0, pos);
  dict = { start: pos, len: 0, sep: before && !/\s$/.test(before) ? ' ' : '', quiet: 0, safety: 0 };
  speakState(true);
  tap();
  try {
    await startDictation(locale(), onDictation, cancelDictation);
  } catch (err) {
    cancelDictation();
    const m = String(err?.message || err);
    toast(/denied/.test(m) ? tr('Spracheingabe nicht erlaubt – bitte in den Einstellungen erlauben.')
      : /unavailable/.test(m) ? tr('Spracheingabe ist auf diesem Gerät nicht verfügbar.')
        : tr('Spracheingabe: {e}', { e: m }));
  }
}

function onDictation(text, final) {
  if (!dict || !text) return;
  const t = ta();
  const ins = dict.sep + text;
  t.setRangeText(ins, dict.start, dict.start + dict.len, 'end');
  dict.len = ins.length;
  t.dispatchEvent(new Event('input', { bubbles: true }));
  clearTimeout(dict.quiet);
  if (final) cancelDictation();
  else dict.quiet = setTimeout(() => dict && toggleDictation(), 2500); // nach Stille selbst beenden
}

export function cancelDictation() {
  if (!dict) return;
  clearTimeout(dict.quiet); clearTimeout(dict.safety);
  dict = null;
  stopDictation();
  endDictationListeners();
  speakState(false);
}

// ---------- Schreibstelle sichtbar halten ----------
// Lange Notiz: beim Schreiben am Ende die neue Zeile nicht unter Tastatur oder Menü verschwinden lassen.
const MIRROR_PROPS = ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderLeftWidth', 'boxSizing', 'wordSpacing', 'tabSize'];

function caretTop(t, idx = t.selectionEnd) {
  const m = document.createElement('div');
  const cs = getComputedStyle(t);
  for (const p of MIRROR_PROPS) m.style[p] = cs[p];
  Object.assign(m.style, { position: 'absolute', visibility: 'hidden', whiteSpace: 'pre-wrap', overflowWrap: 'break-word', width: `${t.clientWidth}px`, top: '0', left: '-9999px' });
  m.textContent = t.value.slice(0, idx);
  const mark = document.createElement('span');
  mark.textContent = '\u200b';
  m.append(mark);
  document.body.append(m);
  const y = mark.offsetTop + mark.offsetHeight;
  m.remove();
  return t.getBoundingClientRect().top + y;
}

export function keepCaretVisible() {
  const t = ta();
  const editor = document.getElementById('editor');
  if (!editor || document.activeElement !== t) return;
  if (t.selectionEnd < t.value.trimEnd().length) return; // mitten in der Notiz: Blatt bleibt stehen, nur am Ende mitscrollen
  const menu = document.getElementById('menu')?.getBoundingClientRect();
  const viewBottom = window.visualViewport ? visualViewport.offsetTop + visualViewport.height : innerHeight;
  const limit = Math.min(viewBottom, menu && menu.top > 0 && menu.top < viewBottom ? menu.top : viewBottom) - 16;
  const y = caretTop(t);
  if (y > limit) editor.scrollTop += y - limit;
}

// ---------- Formate (fett, kursiv, …) ----------
// Die Textarea bleibt; formatierte Notizen zeigen den Text in einer Spiegel-Ebene dahinter (#note-fmt),
// die Textarea-Schrift ist dann durchsichtig – Cursor, Markieren, Tastatur bleiben die der Textarea.
function renderFmt() {
  const t = ta(), el = document.getElementById('note-fmt');
  if (!el) return;
  const marks = current?.marks || [];
  t.classList.toggle('rich', marks.length > 0);
  if (!marks.length) { el.replaceChildren(); el.hidden = true; return; }
  const cs = getComputedStyle(t);
  for (const p of MIRROR_PROPS) el.style[p] = cs[p];
  Object.assign(el.style, { top: `${t.offsetTop}px`, left: `${t.offsetLeft}px`, width: `${t.offsetWidth}px`, height: `${t.offsetHeight}px` });
  el.hidden = false;
  el.replaceChildren(...richNodes(t.value, marks, { editor: true }), '​');
}

const FMT_BUTTONS = [['n', 'Aa', 'Normal'], ['b', 'B', 'Fett'], ['i', 'I', 'Kursiv'], ['u', 'U', 'Unterstrichen'], ['s', 'S', 'Durchgestrichen']];
const COLOR_NAMES = { c: 'Standardfarbe', grau: 'Grau', rot: 'Rot', orange: 'Orange', gruen: 'Grün', blau: 'Blau', lila: 'Lila' };

function initFormatBar(t) {
  let bar = null, showTimer = 0;
  const hide = () => { bar?.remove(); bar = null; };
  const sel = () => [t.selectionStart, t.selectionEnd];

  const apply = typ => {
    const [s, e] = sel();
    if (s === e) return;
    if (!current) current = newNote();
    current.marks = applyMark(current.marks, t.value.length, s, e, typ);
    current.dirtyLocal = true;
    renderFmt();
    clearTimeout(timer); timer = setTimeout(save, 400);
    t.setSelectionRange(s, e);
    tap();
    show();
  };
  // Tippen auf einen Knopf darf die Markierung und die Tastatur nicht wegnehmen
  const btn = (cls, label, aria, typ, on) => {
    const b = h('button', { type: 'button', class: cls + (on ? ' on' : ''), 'aria-label': tr(aria), 'aria-pressed': String(!!on), onclick: e => { if (e.detail === 0) apply(typ); } }, label);
    b.addEventListener('pointerdown', e => e.preventDefault());
    b.addEventListener('touchstart', e => e.preventDefault(), { passive: false });
    b.addEventListener('pointerup', () => apply(typ));
    return b;
  };

  function show() {
    const [s, e] = sel();
    if (document.activeElement !== t || s === e) return hide();
    const on = marksIn(current?.marks, t.value.length, s, e);
    const color = [...on].find(x => x.startsWith('c:')) || 'c';
    const next = h('div', { class: 'fmt-bar', role: 'toolbar', 'aria-label': tr('Text formatieren') },
      h('div', { class: 'fmt-row' }, FMT_BUTTONS.map(([typ, label, aria]) => btn('fmt-' + typ, label, aria, typ, typ !== 'n' && on.has(typ)))),
      h('div', { class: 'fmt-row fmt-colors' }, ['c', ...COLORS.map(c => 'c:' + c)].map(typ =>
        btn('fmt-dot', '', COLOR_NAMES[typ === 'c' ? 'c' : typ.slice(2)], typ, typ === color))));
    next.querySelectorAll('.fmt-dot').forEach((d, i) => d.style.setProperty('--dot', i ? `var(--c-${COLORS[i - 1]})` : 'var(--fg)'));
    if (bar) bar.replaceWith(next); else document.body.append(next);
    bar = next;
    // fest unten über Menü/Tastatur – das Kopieren/Einsetzen-Menü des Systems sitzt mal über, mal unter der Markierung.
    // Liegt die Markierung selbst dort unten, kommt die Leiste nach oben.
    const menu = document.getElementById('menu')?.getBoundingClientRect();
    const viewBottom = window.visualViewport ? visualViewport.offsetTop + visualViewport.height : innerHeight;
    const limit = Math.min(viewBottom, menu && menu.top > 0 ? menu.top : viewBottom) - 8;
    const hgt = bar.offsetHeight;
    const docked = limit - hgt;
    const atTop = caretTop(t, e) + 6 >= docked;
    bar.classList.toggle('fmt-top', atTop);
    bar.style.top = atTop ? '' : `${docked}px`;
  }

  document.addEventListener('selectionchange', () => {
    clearTimeout(showTimer);
    if (document.activeElement !== t || t.selectionStart === t.selectionEnd) return hide();
    showTimer = setTimeout(show, bar ? 0 : 250); // erst wenn die Markierung kurz ruht
  });
  t.addEventListener('blur', hide);
  t.addEventListener('scroll', hide);
  window.visualViewport?.addEventListener('resize', () => bar && show()); // Tastatur auf/zu → Leiste mitnehmen
}
