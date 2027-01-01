// Prüft storage.rules und firestore.rules für geteilte Notizen (shared/{sid}) im Firebase-Emulator.
// Start im Projektordner: npm run test:rules  (installiert beim ersten Mal den Emulator; braucht Java)
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, arrayUnion, arrayRemove, collection, query, where, getDocs, deleteField } from 'firebase/firestore';
import { ref, uploadBytes, deleteObject, listAll } from 'firebase/storage';
import { readFileSync } from 'node:fs';

const env = await initializeTestEnvironment({
  projectId: 'demo-2ndbrain',
  firestore: { rules: readFileSync(process.argv[2], 'utf8'), host: '127.0.0.1', port: 8080 },
  storage: { rules: readFileSync(process.argv[3], 'utf8'), host: '127.0.0.1', port: 9199 },
});
const mail = uid => `${uid}@test.ch`;
const db = uid => env.authenticatedContext(uid, { email: mail(uid) }).firestore();
const anon = env.unauthenticatedContext().firestore();
let fails = 0;
const t = async (name, p) => { try { await p; console.log('OK   ' + name); } catch (e) { fails++; console.log('FAIL ' + name + ' – ' + e.message); } };
const join = (uid, token) => ({ members: arrayUnion(uid), joinToken: token, [`names.${uid}`]: mail(uid), [`display.${uid}`]: uid });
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
await t('Entfernen mit neuem Code', assertSucceeds((async () => {
  await updateDoc(doc(db('dora'), 'shared/s1'), join('dora', 'dora_' + base.invite));
  await updateDoc(doc(db('alice'), 'shared/s1'), { members: arrayRemove('dora'), 'names.dora': deleteField(), 'display.dora': deleteField(), invite: 'neuneuneuneu9999', rotated: true });
})()));
await t('Entfernte Person kommt mit altem Link nicht zurück', assertFails(updateDoc(doc(db('dora'), 'shared/s1'), join('dora', 'dora_' + base.invite))));
await t('Neuer Code funktioniert', assertSucceeds(updateDoc(doc(db('gina'), 'shared/s1'), join('gina', 'gina_neuneuneuneu9999'))));
await t('Beitreten ohne eigenen Code verboten, auch wenn schon jemand beigetreten ist', assertFails(updateDoc(doc(db('dora'), 'shared/s1'), { members: arrayUnion('dora'), 'names.dora': mail('dora') })));
await t('Mitglied darf den Code nicht erneuern', assertFails(updateDoc(doc(db('gina'), 'shared/s1'), { invite: 'x'.repeat(16), rotated: true })));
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
await t('Beenden mit gefälschten Namen verboten', assertFails(updateDoc(doc(db('alice'), 'shared/s1'), { ended: true, text: '', names: { gina: 'x' }, display: {} })));
await t('Besitzerin beendet das Teilen (beendet + Text leer)', assertSucceeds(updateDoc(doc(db('alice'), 'shared/s1'), { ended: true, text: '' })));
await t('Beim Beenden Namen und E-Mails leeren', assertSucceeds(updateDoc(doc(db('alice'), 'shared/s1'), { ended: true, text: '', names: {}, display: {} })));
await t('Nach dem Ende kein Text mehr', assertFails(updateDoc(doc(db('gina'), 'shared/s1'), { text: 'x', updated_at: 'z', updated_by: 'gina' })));
await t('Nach dem Ende kein Beitreten mehr', assertFails(updateDoc(doc(db('frank'), 'shared/s1'), { members: arrayUnion('frank'), joinToken: base.invite, 'names.frank': mail('frank'), 'display.frank': 'F' })));
await t('Besitzerin darf löschen', assertSucceeds(deleteDoc(doc(db('alice'), 'shared/s1'))));
await t('Verlassen im eigenen Bereich merken', assertSucceeds(setDoc(doc(db('bob'), 'users/bob/meta/shared'), { left: arrayUnion('s1') }, { merge: true })));
await t('Fremder Bereich verboten', assertFails(setDoc(doc(db('eve'), 'users/bob/meta/shared'), { left: ['x'] })));
await t('Eigene Notizen bleiben privat', assertFails(getDoc(doc(db('eve'), 'users/alice/notes/n1'))));

// Bilder (Storage)
const pic = (uid, type = 'image/jpeg') => uploadBytes(ref(env.authenticatedContext(uid).storage(), 'users/bob/images/a.jpg'), new Uint8Array(10), { contentType: type });
const bobs = (uid, path = 'users/bob/images/a.jpg') => ref(env.authenticatedContext(uid).storage(), path);
await t('Eigenes Bild hochladen', assertSucceeds(pic('bob')));
await t('Fremdes Bild hochladen verboten', assertFails(pic('eve')));
await t('Andere Dateien als Bilder verboten', assertFails(pic('bob', 'text/html')));
await t('Eigene Bilder auflisten', assertSucceeds(listAll(bobs('bob', 'users/bob/images'))));
await t('Fremde Bilder auflisten verboten', assertFails(listAll(bobs('eve', 'users/bob/images'))));
await t('Fremdes Bild löschen verboten', assertFails(deleteObject(bobs('eve'))));
await t('Eigenes Bild löschen', assertSucceeds(deleteObject(bobs('bob'))));

await env.cleanup();
console.log(fails ? `${fails} FEHLER` : 'alle Regeln ok');
process.exit(fails ? 1 : 0);
