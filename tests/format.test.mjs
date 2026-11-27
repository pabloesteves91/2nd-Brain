// node --test tests/  – Logik der Textformate (ohne Browser)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyMark, shiftMarks, marksIn } from '../js/format.js';

test('fett umschalten', () => {
  let m = applyMark([], 10, 2, 5, 'b');
  assert.deepEqual(m, [[2, 5, 'b']]);
  m = applyMark(m, 10, 2, 5, 'b');
  assert.deepEqual(m, []);
  m = applyMark([[0, 3, 'b']], 10, 2, 6, 'b'); // nicht überall fett → ganz fett
  assert.deepEqual(m, [[0, 6, 'b']]);
});

test('normal entfernt alles, Farbe ersetzt Farbe', () => {
  let m = applyMark([[0, 10, 'b'], [0, 10, 'c:rot']], 10, 3, 6, 'n');
  assert.deepEqual(m, [[0, 3, 'b'], [0, 3, 'c:rot'], [6, 10, 'b'], [6, 10, 'c:rot']]);
  m = applyMark([[0, 4, 'c:rot']], 10, 0, 4, 'c:blau');
  assert.deepEqual(m, [[0, 4, 'c:blau']]);
  assert.deepEqual(applyMark(m, 10, 0, 4, 'c'), []);
  assert.deepEqual([...marksIn([[0, 4, 'b'], [2, 6, 'i']], 10, 2, 4)].sort(), ['b', 'i']);
});

test('Formate wandern beim Tippen mit', () => {
  const m = [[6, 10, 'b']];                                   // „Hallo Welt!“ → Welt fett
  assert.deepEqual(shiftMarks(m, 'Hallo Welt!', 'Oh, Hallo Welt!'), [[10, 14, 'b']]); // davor getippt
  assert.deepEqual(shiftMarks(m, 'Hallo Welt!', 'Hallo Welt!!!'), [[6, 10, 'b']]);   // danach getippt
  assert.deepEqual(shiftMarks(m, 'Hallo Welt!', 'Hallo Weelt!'), [[6, 11, 'b']]);    // mitten drin → erbt
  assert.deepEqual(shiftMarks(m, 'Hallo Welt!', 'Hallo X Welt!'), [[8, 12, 'b']]);   // direkt davor → erbt nicht
  assert.deepEqual(shiftMarks(m, 'Hallo Welt!', 'Hallo !'), []);                     // Wort gelöscht
  assert.deepEqual(shiftMarks(m, 'Hallo Welt!', 'Hallo Wt!'), [[6, 8, 'b']]);        // teilweise gelöscht
  assert.deepEqual(shiftMarks([[0, 2, 'b']], 'aa', 'aa'), [[0, 2, 'b']]);
});
