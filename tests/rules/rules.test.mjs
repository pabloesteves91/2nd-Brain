// Prüft firestore.rules für geteilte Notizen (shared/{sid}) im Firebase-Emulator.
// Start im Projektordner: npm run test:rules  (installiert beim ersten Mal den Emulator; braucht Java)
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, arrayUnion, arrayRemove, collection, query, where, getDocs, deleteField } from 'firebase/firestore';
import { readFileSync } from 'node:fs';

const env = await initializeTestEnvironment({
  projectId: 'demo-2ndbrain',
  firestore: { rules: readFileSync(process.argv[2], 'utf8'), host: '127.0.0.1', port: 8080 },
});
const mail = uid => `${uid}@test.ch`;
const db = uid => env.authenticatedContext(uid, { email: mail(uid) }).firestore();
const anon = env.unauthenticatedContext().firestore();
let fails = 0;
const t = async (name, p) => { try { await p; console.log('OK   ' + name); } catch (e) { fails++; console.log('FAIL ' + name + ' – ' + e.message); } };
const base = { owner: 'alice', members: ['alice'], names: { alice: mail('alice') }, display: { alice: 'Alice' }, invite: 'abcdefghijkl1234', text: '○ Milch', updated_at: 'x', updated_by: 'alice' };

await t('Besitzerin legt geteilte Notiz an', assertSucceeds(setDoc(doc(db('alice'), 'shared/s1'), base)));
await t('Anlegen mit falscher E-Mail verboten', assertFails(setDoc(doc(db('bob'), 'shared/s4'), { ...base, owner: 'bob', members: ['bob'], names: { bob: 'fake@x.ch' } })));
await t('Anlegen für jemand anderen verboten', assertFails(setDoc(doc(db('bob'), 'shared/s2'), { ...base, owner: 'alice' })));
await t('Anlegen mit fremden Mitgliedern verboten', assertFails(setDoc(doc(db('bob'), 'shared/s3'), { ...base, owner: 'bob', members: ['bob', 'eve'] })));
await t('Ohne Konto nichts lesen', assertFails(getDoc(doc(anon, 'shared/s1'))));
await t('Fremde können nicht lesen', assertFails(getDoc(doc(db('eve'), 'shared/s1'))));
await t('Fremde können Text nicht ändern', assertFails(updateDoc(doc(db('eve'), 'shared/s1'), { text: 'hack', updated_at: 'y', updated_by: 'eve' })));
await t('Beitreten mit falschem Code verboten', assertFails(updateDoc(doc(db('eve'), 'shared/s1'), { members: arrayUnion('eve'), joinToken: 'falsch' })));
await t('Beitreten und gleich jemand anderen mitnehmen verboten', assertFails(updateDoc(doc(db('eve'), 'shared/s1'), { members: arrayUnion('eve', 'mallory'), joinToken: base.invite })));
await t('Beitreten mit gefälschter E-Mail verboten', assertFails(updateDoc(doc(db('bob'), 'shared/s1'), { members: arrayUnion('bob'), joinToken: base.invite, 'names.bob': 'chef@firma.ch' })));
await t('Beitreten und fremden Namen ändern verboten', assertFails(updateDoc(doc(db('bob'), 'shared/s1'), { members: arrayUnion('bob'), joinToken: base.invite, 'names.bob': mail('bob'), 'names.alice': 'x' })));
await t('Beitreten mit fremdem Anzeigenamen verboten', assertFails(updateDoc(doc(db('bob'), 'shared/s1'), { members: arrayUnion('bob'), joinToken: base.invite, 'names.bob': mail('bob'), 'display.alice': 'Hacker' })));
await t('Beitreten mit richtigem Code und Namen', assertSucceeds(updateDoc(doc(db('bob'), 'shared/s1'), { members: arrayUnion('bob'), joinToken: base.invite, 'names.bob': mail('bob'), 'display.bob': 'Bob' })));
await t('Eigenen Namen ändern', assertSucceeds(updateDoc(doc(db('bob'), 'shared/s1'), { 'display.bob': 'Bobby' })));
await t('Fremden Namen ändern verboten', assertFails(updateDoc(doc(db('bob'), 'shared/s1'), { 'display.alice': 'x' })));
await t('Name über 40 Zeichen verboten', assertFails(updateDoc(doc(db('bob'), 'shared/s1'), { 'display.bob': 'x'.repeat(41) })));
await t('Dritte Person tritt bei', assertSucceeds(updateDoc(doc(db('carol'), 'shared/s1'), { members: arrayUnion('carol'), joinToken: base.invite, 'names.carol': mail('carol'), 'display.carol': 'Carol' })));
await t('Mitglied darf andere nicht entfernen', assertFails(updateDoc(doc(db('bob'), 'shared/s1'), { members: arrayRemove('carol'), 'names.carol': deleteField() })));
await t('Besitzerin entfernt eine Person', assertSucceeds(updateDoc(doc(db('alice'), 'shared/s1'), { members: arrayRemove('carol'), 'names.carol': deleteField(), 'display.carol': deleteField() })));
await t('Entfernte Person hat keinen Zugriff mehr', assertFails(getDoc(doc(db('carol'), 'shared/s1'))));
await t('Mitglied liest', assertSucceeds(getDoc(doc(db('bob'), 'shared/s1'))));
await t('Mitglied findet seine geteilten Notizen per Abfrage', assertSucceeds(getDocs(query(collection(db('bob'), 'shared'), where('members', 'array-contains', 'bob')))));
await t('Mitglied ändert Text', assertSucceeds(updateDoc(doc(db('bob'), 'shared/s1'), { text: '✓ Milch', updated_at: 'y', updated_by: 'bob' })));
await t('Mitglied darf nicht als jemand anderes schreiben', assertFails(updateDoc(doc(db('bob'), 'shared/s1'), { text: 'x', updated_at: 'z', updated_by: 'alice' })));
await t('Mitglied darf Besitzer/Code nicht ändern', assertFails(updateDoc(doc(db('bob'), 'shared/s1'), { owner: 'bob' })));
await t('Mitglied darf andere nicht hinauswerfen', assertFails(updateDoc(doc(db('bob'), 'shared/s1'), { members: arrayRemove('alice') })));
await t('Mitglied darf nicht löschen', assertFails(deleteDoc(doc(db('bob'), 'shared/s1'))));
await t('Mitglied verlässt die Notiz', assertSucceeds(updateDoc(doc(db('bob'), 'shared/s1'), { members: arrayRemove('bob'), 'names.bob': deleteField(), 'display.bob': deleteField() })));
await t('Nach dem Verlassen kein Zugriff mehr', assertFails(getDoc(doc(db('bob'), 'shared/s1'))));
await t('Besitzerin darf nicht „verlassen“ (nur beenden)', assertFails(updateDoc(doc(db('alice'), 'shared/s1'), { members: arrayRemove('alice') })));
await t('Mitglied darf nicht „beendet“ setzen', assertFails(updateDoc(doc(db('dave'), 'shared/s1'), { ended: true })));
await t('Mitglied darf nicht „beendet“ + Text leeren', assertFails(updateDoc(doc(db('alice'), 'shared/s1'), { ended: true, text: 'x' })));
await t('Besitzerin beendet das Teilen (beendet + Text leer)', assertSucceeds(updateDoc(doc(db('alice'), 'shared/s1'), { ended: true, text: '' })));
await t('Nach dem Ende kein Beitreten mehr', assertFails(updateDoc(doc(db('frank'), 'shared/s1'), { members: arrayUnion('frank'), joinToken: base.invite, 'names.frank': mail('frank'), 'display.frank': 'F' })));
await t('Besitzerin darf löschen', assertSucceeds(deleteDoc(doc(db('alice'), 'shared/s1'))));
await t('Verlassen im eigenen Bereich merken', assertSucceeds(setDoc(doc(db('bob'), 'users/bob/meta/shared'), { left: arrayUnion('s1') }, { merge: true })));
await t('Fremder Bereich verboten', assertFails(setDoc(doc(db('eve'), 'users/bob/meta/shared'), { left: ['x'] })));
await t('Eigene Notizen bleiben privat', assertFails(getDoc(doc(db('eve'), 'users/alice/notes/n1'))));

await env.cleanup();
console.log(fails ? `${fails} FEHLER` : 'alle Regeln ok');
process.exit(fails ? 1 : 0);
