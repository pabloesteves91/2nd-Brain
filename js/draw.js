// Zeichnen: weisses Blatt im Vollbild, schwarzer Stift, Radierer, Rückgängig.
// Das Ergebnis wird wie ein Foto an die Notiz gehängt (Vorschaubild, Sync).
// shortcut: eine gespeicherte Zeichnung ist ein Bild und lässt sich später nicht weiterbearbeiten.
import { h, updateInert, askConfirm } from './ui.js';
import { tap } from './native.js';
import { t } from './i18n.js';

const PEN = 3, ERASER = 26; // Strichbreite in CSS-Pixeln

// baseSrc: vorhandenes Bild als Untergrund (nachträglich bearbeiten); neue Striche liegen darüber, Radierer wirkt auch darauf
export function openDraw(onDone, baseSrc) {
  const strokes = [];        // [{ erase, pts: [[x, y], …] }] – Rückgängig zeichnet alles ohne den letzten Strich neu
  let tool = 'pen', live = null, base = null, baseRect = null; // base: Bild, baseRect: [x, y, b, h] in Canvas-Pixeln

  const canvas = h('canvas', { class: 'draw-canvas', 'aria-label': t('Zeichenfläche') });
  const ctx = canvas.getContext('2d');
  const toolBtn = (id, label) => h('button', { type: 'button', class: 'draw-tool', 'aria-pressed': String(tool === id), onclick: () => setTool(id) }, label);
  const pen = toolBtn('pen', t('✎ Stift'));
  const eraser = toolBtn('eraser', t('⌫ Radierer'));
  const undo = h('button', { type: 'button', class: 'draw-tool', disabled: true, onclick: () => { strokes.pop(); redraw(); } }, t('↶ Rückgängig'));
  const box = h('div', { class: 'draw', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('Zeichnen') },
    h('div', { class: 'draw-top' },
      h('button', { type: 'button', class: 'draw-cancel', onclick: () => cancel() }, t('Abbrechen')),
      h('span', { class: 'draw-hint' }, t('Mit dem Finger oder Stift zeichnen')),
      h('button', { type: 'button', class: 'draw-done', onclick: () => finish() }, t('Fertig'))),
    canvas,
    h('div', { class: 'draw-tools' }, pen, eraser, undo));

  function setTool(id) {
    tool = id;
    pen.setAttribute('aria-pressed', String(id === 'pen'));
    eraser.setAttribute('aria-pressed', String(id === 'eraser'));
  }

  const dpr = () => canvas.width / canvas.getBoundingClientRect().width || 1;
  function line(s) {
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.strokeStyle = s.erase ? '#fff' : '#1d1d1b';
    ctx.lineWidth = (s.erase ? ERASER : PEN) * dpr();
    ctx.beginPath();
    const [x0, y0] = s.pts[0];
    ctx.moveTo(x0, y0);
    if (s.pts.length === 1) ctx.lineTo(x0 + 0.1, y0); // Punkt
    for (const [x, y] of s.pts.slice(1)) ctx.lineTo(x, y);
    ctx.stroke();
  }
  function redraw() {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (base) ctx.drawImage(base, ...baseRect);
    strokes.forEach(line);
    undo.disabled = !strokes.length;
  }
  const at = e => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) * dpr(), (e.clientY - r.top) * dpr()]; };

  canvas.addEventListener('pointerdown', e => {
    if (live) return; // zweiter Finger: ignorieren
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    live = { id: e.pointerId, erase: tool === 'eraser', pts: [at(e)] };
    strokes.push(live);
    line(live);
    undo.disabled = false;
  });
  canvas.addEventListener('pointermove', e => {
    if (!live || e.pointerId !== live.id) return;
    const evs = e.getCoalescedEvents?.() || [e]; // Apple Pencil: alle Zwischenpunkte für glatte Linien
    const from = live.pts.length - 1;
    for (const ev of evs) live.pts.push(at(ev));
    line({ erase: live.erase, pts: live.pts.slice(from) });
  });
  const end = e => { if (live && e.pointerId === live.id) live = null; };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);

  const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); cancel(); } };
  const close = () => { box.remove(); document.removeEventListener('keydown', onKey, true); updateInert(); };
  async function cancel() {
    if (strokes.length && !(await askConfirm({ title: t('Zeichnung verwerfen?'), text: t('Was du gezeichnet hast, wird nicht gespeichert.'), ok: t('Verwerfen') }))) return;
    close();
  }
  function finish() {
    if (!strokes.length) return close();
    tap();
    // nur den gezeichneten Bereich (mit Rand) speichern – so zeigt das Vorschaubild die ganze Zeichnung
    const pts = strokes.filter(s => !s.erase).flatMap(s => s.pts);
    const pad = 28 * dpr();
    // Rand nur um neue Striche – ein vorhandenes Bild zählt ohne Rand dazu (sonst wächst es bei jedem Bearbeiten)
    const boxes = pts.map(([x, y]) => [x - pad, y - pad, x + pad, y + pad]);
    if (baseRect) { const [bx, by, bw, bh] = baseRect; boxes.push([bx, by, bx + bw, by + bh]); }
    if (!boxes.length) return close();
    const x0 = Math.max(0, Math.min(...boxes.map(b => b[0]))), y0 = Math.max(0, Math.min(...boxes.map(b => b[1])));
    const x1 = Math.min(canvas.width, Math.max(...boxes.map(b => b[2]))), y1 = Math.min(canvas.height, Math.max(...boxes.map(b => b[3])));
    const out = document.createElement('canvas');
    out.width = Math.round(x1 - x0); out.height = Math.round(y1 - y0);
    out.getContext('2d').drawImage(canvas, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
    out.toBlob(blob => { close(); if (blob) onDone(new File([blob], 'zeichnung.png', { type: 'image/png' })); }, 'image/png');
  }

  document.body.append(box);
  document.addEventListener('keydown', onKey, true);
  updateInert();
  const r = canvas.getBoundingClientRect();
  canvas.width = Math.round(r.width * (window.devicePixelRatio || 1));
  canvas.height = Math.round(r.height * (window.devicePixelRatio || 1));
  redraw();
  if (baseSrc) {
    const img = new Image();
    img.onload = () => {
      // eingepasst, nicht vergrössert (gespeichert wurde in Canvas-Pixeln), mittig
      const s = Math.min(1, (canvas.width - 32) / img.width, (canvas.height - 32) / img.height);
      const w = img.width * s, hh = img.height * s;
      base = img; baseRect = [(canvas.width - w) / 2, (canvas.height - hh) / 2, w, hh];
      redraw();
    };
    img.src = baseSrc;
  }
  return box;
}
