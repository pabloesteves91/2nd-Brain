# Sicherheit – 2nd Brain

Stand: Januar 2027. Dieses Dokument hält die Sicherheitsprüfung fest und listet die
Einstellungen, die du in der Firebase-Konsole selbst setzen musst.

## Befunde aus der Code-Prüfung (nach Wichtigkeit)

### 1. App Check fehlt (wichtigster Punkt)
Die Firebase-Zugangsdaten in `js/config.js` sind öffentlich (so ist Firebase gedacht). Die **Daten**
sind durch die Regeln geschützt – niemand sieht fremde Notizen. Ungeschützt ist aber der **Zugang zur
Infrastruktur selbst**: Jemand kann mit der öffentlichen Config ein eigenes Skript schreiben und
damit direkt auf deine Firebase-Instanz zugreifen. Möglich wäre:
- sehr viele **Feedback**-Einträge ohne Konto schreiben (Spam, Kosten),
- massenhaft **Konten** anlegen,
- als angemeldeter Nutzer **unbegrenzt Daten und Bilder** in den eigenen Bereich laden (deine Kosten).

**Lösung: App Check aktivieren und erzwingen.** App Check lässt nur deine echte App durch
(iOS: App Attest/DeviceCheck, Android: Play Integrity, Web: reCAPTCHA). Siehe Checkliste unten.
Zusätzlich ein **Budget-Alarm**, damit Kosten bei Missbrauch nicht unbemerkt steigen.

### 2. Kein Mengen-Limit pro Konto (Kostenrisiko)
Die Regeln begrenzen die **Grösse** (Bild ≤ 15 MB, geteilter Text ≤ 20 000 Zeichen), aber nicht die
**Anzahl**. Ein böswilliger angemeldeter Nutzer könnte sehr viele Bilder/Notizen hochladen.
Das trifft nur seinen eigenen Bereich, kostet aber **dich**. App Check + Budget-Alarm + ein
Storage-Lebenszyklus (Checkliste) entschärfen das. Ein hartes Limit pro Konto wäre später über eine
Cloud Function möglich – vorerst nicht nötig.

### 3. Auth-Bypass im Biometrie-Plugin (Face-ID-Sperre)
`npm audit` meldet **GHSA-vx5f-vmr6-32wf** in `@capgo/capacitor-native-biometric` (7.6.0):
ein möglicher Umgehungsfehler der Biometrie-Prüfung.
- **Risiko: begrenzt.** Die Sperre (`js/lock.js`) verdeckt nur die Oberfläche; die Daten liegen
  ohnehin auf dem entsperrten Gerät. Ausnutzbar nur mit **physischem Zugriff** auf ein Gerät, dessen
  Betriebssystem bereits entsperrt ist. Kein Cloud-/Fernzugriff-Risiko.
- **Fix braucht ein grösseres Upgrade:** Die sichere Plugin-Version verlangt **Capacitor 8 oder 9** –
  die App läuft auf **Capacitor 7**. Das ist ein getrenntes, grösseres Update (iOS + Android, Xcode +
  Gradle), das auf deinem Rechner getestet werden muss. **Nicht zwischendurch** machen.

### 4. Behoben im Januar 2027
- **„Entpack-Bombe“** in Teilen-Links: Entpacken bricht ab 256 KB ab (`js/share-codec.js`).
- **Konto löschen** liess Bilder, Einstellungen sowie Name/E-Mail in gemeinsamen Notizen zurück. Jetzt wird
  alles entfernt; eigene gemeinsame Notizen werden beendet (die anderen behalten ihre Kopie).
- **Entfernte Personen** kamen mit dem alten Einladungslink zurück. Beim Entfernen wird der Link jetzt erneuert.
- **Einladungen** werden erst nach Rückfrage angenommen (Name und E-Mail werden für andere sichtbar).
- **Gelöschte Notizen**: Text und Bilder verschwinden auch aus der Cloud. „Alles löschen“ meldet ab,
  damit der Sync die Notizen nicht zurückholt.

⚠️ Reihenfolge: **zuerst** `firestore.rules` und `storage.rules` in der Firebase-Konsole veröffentlichen, **dann**
die neue App-Version. Mit den alten Regeln kann die neue App keiner gemeinsamen Notiz beitreten.

### 5. Noch offen (klein)
- Das automatische Backup liegt unverschlüsselt in „Dateien“/„Downloads“, auch wenn Face ID aktiv ist.
- Geschenktes Plus (`plusGifts`) prüft nicht, ob die E-Mail-Adresse bestätigt ist.

### Was gut ist
- Firestore- und Storage-Regeln sind streng und mit `tests/rules/rules.test.mjs` getestet
  (eigene Daten, geteilte Notizen, Beitreten nur mit Code, Feedback nicht lesbar).
- Einladungscodes sind zufällig (96 Bit, `crypto.getRandomValues`), nicht erratbar.
- Apple-Anmeldung nutzt einen korrekt gehashten Nonce.
- „Passwort vergessen“ verrät nicht, ob ein Konto existiert.

## Firebase-Konsole: Checkliste (das machst du selbst)

Projekt: **dnbrain-7dbe3**. Reihenfolge empfohlen.

1. **App Check einrichten** (Build → App Check)
   - iOS-App registrieren: Anbieter **App Attest** (Fallback DeviceCheck).
   - Android-App registrieren: Anbieter **Play Integrity**.
   - Web (2ndbrain.ch, falls Sync im Web genutzt wird): **reCAPTCHA v3**.
   - Zuerst **nur überwachen** (Metrics), 1–2 Wochen prüfen, dass echte Nutzer durchkommen.
   - Dann **Erzwingen** einschalten für **Firestore**, **Storage** und **Authentication**.
   - ⚠️ Erst erzwingen, wenn der App-Check-Code in der App ausgeliefert ist (siehe unten), sonst
     sperrst du echte Nutzer aus.

2. **Budget-Alarm** (Google Cloud Console → Billing → Budgets & alerts)
   - Monatsbudget setzen (z. B. CHF 20) mit Alarm bei 50/90/100 %. So siehst du Missbrauch sofort.

3. **Firestore – Backup** (Firestore → Backups)
   - **Point-in-time recovery (PITR)** und/oder geplante Backups aktivieren.

4. **Authentication – Einstellungen** (Authentication → Settings)
   - **Email enumeration protection** aktiviert lassen/aktivieren.
   - **Authorized domains**: nur `2ndbrain.ch`, `dnbrain-7dbe3.firebaseapp.com` und was wirklich
     gebraucht wird. Unbekannte Domains entfernen.
   - Nur die wirklich genutzten Anmeldearten aktiv lassen (Google, Apple, E-Mail).

5. **Storage – Lebenszyklus** (optional, gegen Altlasten/Kosten)
   - Altlast: Bilder von Konten, die vor der Korrektur (Befund 4) gelöscht wurden, liegen noch unter
     `users/…/images`. Ordner ohne zugehöriges Konto (Authentication → Users) von Hand löschen.

6. **Regeln nach jeder Änderung testen**
   - Vor dem Veröffentlichen geänderter Regeln lokal `npm run test:rules` laufen lassen.

## App-Check-Code (Skizze für später, wenn die Konsole bereit ist)

In `js/sync.js`, direkt nach `initializeApp`, vor der ersten Firestore-/Storage-Nutzung:

```js
// nach: const app = initializeApp(FIREBASE_CONFIG);
const { initializeAppCheck, ReCaptchaV3Provider } = await import(`${CDN}/firebase-app-check.js`);
initializeAppCheck(app, {
  provider: new ReCaptchaV3Provider('<reCAPTCHA-Site-Key>'), // Web
  isTokenAutoRefreshEnabled: true,
});
```

Für die native iOS-/Android-App braucht App Check zusätzlich die nativen Provider
(App Attest / Play Integrity) über das Capacitor-Firebase-App-Check-Plugin – das planen wir, wenn es
so weit ist. Erst Code ausliefern, **dann** in der Konsole erzwingen.

## Automatische Prüfungen (bereits eingerichtet)
- `.github/workflows/ci.yml`: bei jedem Push und wöchentlich → Tests, Regel-Tests, `npm audit`
  (blockt bei hohen/kritischen Lücken, zeigt moderate zur Info).
- `.github/dependabot.yml`: wöchentliche Update-Vorschläge für Pakete und GitHub-Actions.
