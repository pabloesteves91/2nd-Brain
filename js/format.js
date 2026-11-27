// Text formatieren: Fett, Kursiv, Unter-/Durchgestrichen, Farbe.
// Der Text bleibt reiner Text (Suche, Sync, Teilen, Todos unverändert); die Formate liegen daneben als
// note.marks = [[start, ende, typ], …] mit typ b | i | u | s | c:<farbe>.

export const COLORS = ['grau', 'rot', 'orange', 'gruen', 'blau', 'lila'];
const TYPES = ['b', 'i', 'u', 's'];

// Pro Zeichen die Formate (Set) – einfach und robust für Umschalten/Zusammenführen.
function toChars(marks, len) {
  const chars = Array.from({ length: len }, () => new Set());
  for (const [s, e, t] of marks || []) for (let i = Math.max(0, s); i < Math.min(e, len); i++) chars[i].add(t);
  return chars;
}

function fromChars(chars) {
  const out = [];
  const open = new Map(); // typ → start
  const close = (t, i) => { out.push([open.get(t), i, t]); open.delete(t); };
  chars.forEach((set, i) => {
    for (const t of [...open.keys()]) if (!set.has(t)) close(t, i);
    for (const t of set) if (!open.has(t)) open.set(t, i);
  });
  for (const t of [...open.keys()]) close(t, chars.length);
  return out.sort((a, b) => a[0] - b[0] || a[1] - b[1] || (a[2] < b[2] ? -1 : 1));
}

// Formate im Bereich [s, e), die überall gelten
export function marksIn(marks, len, s, e) {
  if (s >= e) return new Set();
  const chars = toChars(marks, len).slice(s, e);
  return new Set([...chars[0]].filter(t => chars.every(c => c.has(t))));
}

// typ: 'n' = normal (alles weg), 'c' = Standardfarbe, 'c:rot' = Farbe, sonst b/i/u/s umschalten
export function applyMark(marks, len, s, e, typ) {
  if (s >= e) return marks || [];
  const chars = toChars(marks, len);
  const range = chars.slice(s, e);
  if (typ === 'n') range.forEach(c => c.clear());
  else if (typ === 'c' || typ.startsWith('c:')) {
    range.forEach(c => { for (const t of [...c]) if (t.startsWith('c:')) c.delete(t); });
    if (typ !== 'c') range.forEach(c => c.add(typ));
  } else if (TYPES.includes(typ)) {
    const all = range.every(c => c.has(typ));
    range.forEach(c => (all ? c.delete(typ) : c.add(typ)));
  }
  return fromChars(chars);
}

// Text wurde geändert (Tippen, Diktat, Fremdänderung) → Formate mitschieben.
// Eingefügter Text erbt ein Format nur, wenn er mitten in dessen Bereich steht.
export function shiftMarks(marks, oldText, newText) {
  if (!marks?.length || oldText === newText) return marks || [];
  const max = Math.min(oldText.length, newText.length);
  let p = 0;
  while (p < max && oldText[p] === newText[p]) p++;
  let q = 0;
  while (q < max - p && oldText[oldText.length - 1 - q] === newText[newText.length - 1 - q]) q++;
  const oldEnd = oldText.length - q, d = newText.length - oldText.length, ins = newText.length - q - p;
  const out = marks.map(([s, e, t]) => [
    s < p ? s : s >= oldEnd ? s + d : p + ins,
    e <= p ? e : e >= oldEnd ? e + d : p,
    t,
  ]).filter(([s, e]) => e > s);
  return fromChars(toChars(out, newText.length));
}

// Darstellung: Abschnitte mit gleichen Formaten. wrap(text) liefert die Knoten für reinen Text (z. B. Links).
// editor = true: breitenneutral (Fett als Kontur, Kursiv schräg pro Wort), damit der Cursor der Textarea genau passt.
export function richNodes(text, marks, { offset = 0, wrap = s => [s], editor = false } = {}) {
  const rel = (marks || []).map(([s, e, t]) => [s - offset, e - offset, t]).filter(([s, e]) => e > 0 && s < text.length);
  if (!rel.length) return wrap(text);
  const cuts = [...new Set([0, text.length, ...rel.flatMap(([s, e]) => [Math.max(0, s), Math.min(text.length, e)])])].sort((a, b) => a - b);
  const out = [];
  for (let k = 0; k < cuts.length - 1; k++) {
    const a = cuts[k], b = cuts[k + 1], part = text.slice(a, b);
    const types = rel.filter(([s, e]) => s <= a && e >= b).map(m => m[2]);
    if (!types.length) { out.push(...wrap(part)); continue; }
    out.push(styled(part, types, wrap, editor));
  }
  return out;
}

function styled(part, types, wrap, editor) {
  const span = document.createElement('span');
  const deco = [types.includes('u') && 'underline', types.includes('s') && 'line-through'].filter(Boolean).join(' ');
  const color = types.find(t => t.startsWith('c:'));
  if (color) span.style.color = `var(--c-${color.slice(2)})`;
  if (deco) span.style.textDecorationLine = deco;
  if (types.includes('b')) { if (editor) span.classList.add('fb'); else span.style.fontWeight = '700'; }
  if (types.includes('i') && !editor) span.style.fontStyle = 'italic';
  if (types.includes('i') && editor) {
    // schräg pro Wort (inline-block); Linien gehen nicht in inline-blocks hinein → am Wort selbst setzen
    for (const piece of part.split(/(\s+)/)) {
      if (!piece) continue;
      if (/^\s+$/.test(piece)) { span.append(piece); continue; }
      const w = document.createElement('span');
      w.className = 'fi';
      if (deco) w.style.textDecorationLine = deco;
      w.append(piece);
      span.append(w);
    }
  } else span.append(...wrap(part));
  return span;
}
