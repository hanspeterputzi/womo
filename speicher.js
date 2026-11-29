// Speicherschicht. Mit Code im Link (#CODE): Firestore (familien/{code}/...).
// Ohne Code: lokaler Testmodus im Browser (nur auf localhost). Mit ?emulator: Firestore-Emulator (nur Tests).
import { firebaseConfig } from './firebase-config.js';
import { tageListe } from './regeln.js?v=20261129za';

const V = '11.0.2';
const KEY = 'womo-test-v1';
export const SAMMLUNGEN = ['buchungen', 'uebergaben', 'kosten', 'einzahlungen', 'journal', 'termine', 'zahlstatus', 'wuensche', 'wunschaktionen', 'notfall', 'orte', 'ortstimmen', 'plaetze'];

// Code aus dem Link; wird auf dem Geraet gemerkt, falls der Startbildschirm-Icon ohne Code oeffnet.
const KEY_CODE = 'womo-code';
const imLink = decodeURIComponent(location.hash.replace(/^#/, '')).trim();
let gemerkt = '';
try { if (imLink) localStorage.setItem(KEY_CODE, imLink); else gemerkt = localStorage.getItem(KEY_CODE) || ''; } catch {}
export const code = imLink || gemerkt;
export const online = code.length > 0;

// Code von Hand eingeben (wenn das Startbildschirm-Icon ohne Code oeffnet). Akzeptiert den ganzen Link oder nur den Code.
export function codeSetzen(eingabe) {
  let c = String(eingabe || '').trim();
  const i = c.indexOf('#'); if (i >= 0) c = c.slice(i + 1);
  c = decodeURIComponent(c).trim();
  if (!/^[A-Za-z0-9_-]{16,}$/.test(c)) return false;
  try { localStorage.setItem(KEY_CODE, c); } catch { return false; }
  return true;
}
const lokalerTest = ['localhost', '127.0.0.1'].includes(location.hostname);
const emulator = new URLSearchParams(location.search).has('emulator');

async function hash(pin) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('womo:' + pin));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
export async function pinPasst(person, pin) { return person.pinHash === await hash(pin); }

// ---------- Firestore ----------
let fs, db;
async function fsInit() {
  if (db) return;
  const app = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-app.js`);
  fs = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-firestore.js`);
  const fa = app.initializeApp(firebaseConfig);
  // Zwischenspeicher im Handy: Ohne Netz zeigt die App den zuletzt gesehenen Stand. Nicht im Emulator (Tests).
  try { if (!emulator) db = fs.initializeFirestore(fa, { localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }) }); } catch { db = null; }
  if (!db) db = fs.getFirestore(fa);
  if (emulator) fs.connectFirestoreEmulator(db, '127.0.0.1', 8080);
}
const sauber = (o) => JSON.parse(JSON.stringify(o)); // entfernt undefined

// ---------- Netz ----------
// navigator.onLine allein genuegt nicht (WLAN ohne Internet). Darum eine kurze echte Pruefung gegen die eigene Seite.
// Schreiben geht nur mit Netz: Ohne diese Sperre wuerden Eintraege unbemerkt im Handy warten und erst spaeter ankommen.
const KEY_STAND = 'womo-stand';
let netzLetzte = { t: 0, ok: true };
export async function netzPruefen(frisch = false) {
  if (!online) return true;
  if (!navigator.onLine) { netzLetzte = { t: Date.now(), ok: false }; return false; }
  if (!frisch && Date.now() - netzLetzte.t < 4000) return netzLetzte.ok;
  let ok = false;
  try { const c = new AbortController(), t = setTimeout(() => c.abort(), 4000); const r = await fetch('version.json?n=' + Date.now(), { cache: 'no-store', signal: c.signal }); clearTimeout(t); ok = r.ok; } catch { ok = false; }
  netzLetzte = { t: Date.now(), ok }; return ok;
}
const NETZ_FEHLT = 'Kein Netz: Eintragen geht nur mit Netz. Es wurde nichts gespeichert. Bitte später nochmals versuchen.';
async function nurMitNetz() { if (online && !(await netzPruefen())) throw new Error(NETZ_FEHLT); }
export const standGet = () => { try { return localStorage.getItem(KEY_STAND) || ''; } catch { return ''; } };
const standSetzen = () => { try { localStorage.setItem(KEY_STAND, new Date().toISOString()); } catch {} };

// ---------- lokal (Testmodus) ----------
function lesen() { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } }
function schreiben(d) { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch {} }
function ergaenzen(d) { for (const s of SAMMLUNGEN) d[s] = d[s] || {}; d.uebergabefotos = d.uebergabefotos || {}; d.start = d.start || ''; return d; }

export async function laden() {
  if (!online && !lokalerTest) throw new Error('Bitte die Womo-App über den Link mit dem Code öffnen.');
  if (online) {
    await fsInit();
    const ohne = !navigator.onLine;   // ohne Netz sofort aus dem Zwischenspeicher lesen (kein Warten)
    const KEIN = 'Kein Netz, und auf diesem Handy sind noch keine Daten gespeichert. Bitte die App einmal mit Netz öffnen.';
    let fam;
    try { fam = await (ohne ? fs.getDocFromCache : fs.getDoc)(fs.doc(db, 'familien', code)); }
    catch (e) { if (/offline|unavailable|cache/i.test(String(e && (e.message || e.code)))) throw new Error(KEIN); throw e; }
    if (!fam.exists()) throw new Error('Dieser Link ist ungültig.');
    const d = ergaenzen({ personen: {}, adminId: fam.data().adminId, start: fam.data().start || '' });
    let ps;
    try { ps = await (ohne ? fs.getDocsFromCache : fs.getDocs)(fs.collection(db, 'familien', code, 'personen')); }
    catch (e) { if (/offline|unavailable|cache/i.test(String(e && (e.message || e.code)))) throw new Error(KEIN); throw e; }
    ps.forEach((x) => { d.personen[x.id] = x.data(); });
    return d;   // Sammlungen füllt abonnieren() mit dem ersten Snapshot (kein doppeltes Lesen)
  }
  let d = lesen();
  if (!d) {
    const h = await hash('1111'); // TESTDATEN, PIN aller Personen: 1111
    d = { personen: {
      hp: { name: 'HP', konto: 'eltern', pinHash: h }, fr: { name: 'Nora', konto: 'eltern', pinHash: h },
      t: { name: 'Nanouk', konto: 'kind-1', pinHash: h }, s: { name: 'Nene', konto: 'kind-2', pinHash: h } },
      adminId: 'hp' };
    ergaenzen(d); schreiben(d);
  }
  return ergaenzen(d);
}

// Live-Updates: gleiche Familie auf anderen Handys. cb() wird bei Aenderungen gerufen.
// Liefert erst, wenn alle Sammlungen einmal angekommen sind. Danach rufen Aenderungen cb().
export async function abonnieren(d, cb) {
  if (!online) return;
  await fsInit();
  const erste = [];
  for (const s of SAMMLUNGEN) {
    erste.push(new Promise((ok, nein) => {
      let first = true;
      fs.onSnapshot(fs.collection(db, 'familien', code, s), (snap) => {
        const neu = {}; snap.forEach((x) => { neu[x.id] = { ...x.data(), id: x.id }; }); d[s] = neu;
        if (!snap.metadata.fromCache) standSetzen();
        if (first) { first = false; ok(); } else cb();
      }, nein);
    }));
  }
  fs.onSnapshot(fs.doc(db, 'familien', code), (x) => { if (x.exists()) { d.start = x.data().start || ''; d.adminId = x.data().adminId; cb(); } });
  await Promise.all(erste);
}

// Allgemein: Dokument in einer Sammlung speichern / loeschen.
export async function speichern(d, sammlung, id, daten) {
  await nurMitNetz();
  const neuId = id || sammlung.slice(0, 1) + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const voll = sauber({ ...daten, id: neuId, erfasstAm: daten.erfasstAm || new Date().toISOString() });
  if (online) await fs.setDoc(fs.doc(db, 'familien', code, sammlung, neuId), voll);
  d[sammlung][neuId] = voll;
  if (!online) schreiben(d);
  return neuId;
}
export async function loeschen(d, sammlung, id) {
  await nurMitNetz();
  if (online) await fs.deleteDoc(fs.doc(db, 'familien', code, sammlung, id));
  delete d[sammlung][id];
  if (!online) schreiben(d);
}
// ---------- Buchhaltung: Buchungsschluessel ----------
// Nur wer einen Schluessel kennt (HP: «buchung», Nanouk: «stellvertretung»), darf in 'journal' schreiben, aendern oder loeschen.
// Der Schluessel wird je Person auf dem Geraet gemerkt, nie in der Datenbank gespeichert und nie angezeigt. Die App schreibt
// im selben Schritt (Batch) ein einmaliges Ticket mit dem Schluessel, die Datenbankregeln pruefen es (siehe firestore.rules).
const KEY_SCHL = 'womo-buchschluessel-';
export const schluesselGet = (personId) => { try { return localStorage.getItem(KEY_SCHL + personId) || ''; } catch { return ''; } };
export const schluesselSet = (personId, s) => { try { if (s) localStorage.setItem(KEY_SCHL + personId, String(s).trim()); else localStorage.removeItem(KEY_SCHL + personId); } catch {} };
const zufall = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
const abgelehnt = (e, personId) => {
  if (e && e.code === 'permission-denied') { schluesselSet(personId, ''); return new Error('Die Buchhaltung hat die Buchung abgelehnt: Der Buchungsschlüssel fehlt oder ist falsch. Er wurde gelöscht, bitte beim nächsten Buchen neu eingeben.'); }
  return e;
};
export async function journalSpeichern(d, daten, personId) {
  await nurMitNetz();
  const neuId = daten.id || 'j' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const voll = sauber({ ...daten, id: neuId, erfasstAm: daten.erfasstAm || new Date().toISOString() });
  if (online) {
    await fsInit();
    const s = schluesselGet(personId);
    if (!s) throw new Error('Der Buchungsschlüssel fehlt.');
    const ticket = 't' + zufall(), batch = fs.writeBatch(db);
    batch.set(fs.doc(db, 'familien', code, 'tickets', ticket), { s });
    batch.set(fs.doc(db, 'familien', code, 'journal', neuId), { ...voll, ticket });
    try { await batch.commit(); } catch (e) { throw abgelehnt(e, personId); }
  }
  d.journal[neuId] = voll;
  if (!online) schreiben(d);
  return neuId;
}
// HP erzeugt den Schluessel der Stellvertretung in der App (nur mit seinem Buchungsschluessel). Der neue Schluessel wird nur
// einmal zurueckgegeben (zum Anzeigen), nirgends sonst gespeichert. Ein bisheriger Schluessel gilt danach nicht mehr.
export async function stvSchluesselErzeugen(personId, ziel = 'stellvertretung') {
  await nurMitNetz();
  if (!online) throw new Error('Das geht nur mit dem echten Link.');
  await fsInit();
  const s = schluesselGet(personId);
  if (!s) throw new Error('Der Buchungsschlüssel fehlt.');
  const a = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789', z = crypto.getRandomValues(new Uint32Array(40));
  const neu = Array.from(z, (n) => a[n % a.length]).join(''), ticket = 't' + zufall(), batch = fs.writeBatch(db);
  batch.set(fs.doc(db, 'familien', code, 'tickets', ticket), { s });
  batch.set(fs.doc(db, 'familien', code, 'geheim', ziel), { s: neu, ticket });
  try { await batch.commit(); } catch (e) { throw abgelehnt(e, personId); }
  return neu;
}
export async function journalLoeschen(d, id, personId) {
  await nurMitNetz();
  if (online) {
    await fsInit();
    const s = schluesselGet(personId);
    if (!s) throw new Error('Der Buchungsschlüssel fehlt.');
    const batch = fs.writeBatch(db);
    batch.set(fs.doc(db, 'familien', code, 'tickets', id + '_del'), { s });
    batch.delete(fs.doc(db, 'familien', code, 'journal', id));
    try { await batch.commit(); } catch (e) { throw abgelehnt(e, personId); }
  }
  delete d.journal[id];
  if (!online) schreiben(d);
}

// Uebergabedatum des Fahrzeugs (Beginn Vertragsjahr 1)
export async function startSetzen(d, iso) {
  await nurMitNetz();
  if (online) await fs.updateDoc(fs.doc(db, 'familien', code), { start: iso });
  d.start = iso;
  if (!online) schreiben(d);
}

// Reservierungen mit Tagessperre: pro belegtem Tag gibt es ein Dokument tage/{Datum}. Es kann nur neu angelegt, nie
// ueberschrieben werden (Datenbankregel). Belegt jemand denselben Tag gleichzeitig, schlaegt der ganze Schreibvorgang fehl.
// Reservierung und Tagessperren werden in einem Schritt geschrieben (alles oder nichts).
function tageVon(b) { return b ? tageListe(b.von, b.bis) : []; }

export async function buchungSpeichern(d, b) {
  await nurMitNetz();
  const id = b.id || 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const voll = sauber({ ...b, id, erfasstAm: b.erfasstAm || new Date().toISOString() });
  const neu = tageVon(voll), alt = tageVon(d.buchungen[id]);
  if (online) {
    await fsInit();
    const batch = fs.writeBatch(db);
    for (const t of alt) if (!neu.includes(t)) batch.delete(fs.doc(db, 'familien', code, 'tage', t));
    for (const t of neu) if (!alt.includes(t)) batch.set(fs.doc(db, 'familien', code, 'tage', t), { buchungId: id });
    batch.set(fs.doc(db, 'familien', code, 'buchungen', id), voll);
    try { await batch.commit(); }
    catch (e) {
      if (e && e.code === 'permission-denied') {
        if (neu.some((t) => !alt.includes(t))) throw new Error('Dieser Zeitraum wurde soeben von jemand anderem reserviert. Bitte ein anderes Datum wählen.');
        throw new Error('Keine Berechtigung zum Speichern. Bitte die Seite neu laden.');
      }
      throw e;
    }
  }
  d.buchungen[id] = voll;
  if (!online) schreiben(d);
  return id;
}
// Fotos der Uebergaben liegen in 'uebergabefotos' und werden nicht dauernd geladen (zu viele Daten), sondern nur beim Ansehen einer Uebergabe.
const FOTOS = 'uebergabefotos';
export async function fotosLaden(d, uebergabeId) {
  if (!online) return Object.values(d.uebergabefotos || {}).filter((x) => x.uebergabeId === uebergabeId);
  await fsInit();
  const q = fs.query(fs.collection(db, 'familien', code, FOTOS), fs.where('uebergabeId', '==', uebergabeId));
  try { return (await (navigator.onLine ? fs.getDocs : fs.getDocsFromCache)(q)).docs.map((x) => ({ ...x.data(), id: x.id })); } catch { return []; }   // ohne Netz: nur schon gesehene Fotos
}
// Uebergabe und alle Fotos in einem Schritt speichern (alles oder nichts).
export async function uebergabeMitFotos(d, id, u, fotos) {
  await nurMitNetz();
  const jetzt = new Date().toISOString();
  const voll = sauber({ ...u, id, erfasstAm: u.erfasstAm || jetzt });
  const fdocs = Object.entries(fotos).map(([slot, foto]) => ({ id: id + '_' + slot, uebergabeId: id, buchungId: u.buchungId, phase: u.phase, slot, foto, erfasstVon: u.erfasstVon, erfasstAm: jetzt }));
  if (online) {
    await fsInit();
    const batch = fs.writeBatch(db);
    for (const f of fdocs) batch.set(fs.doc(db, 'familien', code, FOTOS, f.id), f);
    batch.set(fs.doc(db, 'familien', code, 'uebergaben', id), voll);
    await batch.commit();
  } else {
    for (const f of fdocs) d.uebergabefotos[f.id] = f;
  }
  d.uebergaben[id] = voll;
  if (!online) schreiben(d);
  return id;
}
export async function buchungLoeschen(d, id) {
  await nurMitNetz();
  if (online) {
    await fsInit();
    const batch = fs.writeBatch(db);
    const fq = await fs.getDocs(fs.query(fs.collection(db, 'familien', code, FOTOS), fs.where('buchungId', '==', id)));
    fq.forEach((x) => batch.delete(x.ref));
    for (const t of tageVon(d.buchungen[id])) batch.delete(fs.doc(db, 'familien', code, 'tage', t));
    for (const ph of ['ab', 'rueck']) if (d.uebergaben[id + '_' + ph]) batch.delete(fs.doc(db, 'familien', code, 'uebergaben', id + '_' + ph));
    batch.delete(fs.doc(db, 'familien', code, 'buchungen', id));
    await batch.commit();
  }
  for (const ph of ['ab', 'rueck']) delete d.uebergaben[id + '_' + ph];   // Übernahme und Rückgabe gehören zur Reservierung
  for (const k of Object.keys(d.uebergabefotos || {})) if (d.uebergabefotos[k].buchungId === id) delete d.uebergabefotos[k];
  delete d.buchungen[id];
  if (!online) schreiben(d);
}

// Einrichtung (nur einrichtung.html): Person mit PIN anlegen.
export async function personAnlegen(id, name, konto, pin) {
  await fsInit();
  await fs.setDoc(fs.doc(db, 'familien', code, 'personen', id), { name, konto, pinHash: await hash(pin) });
}
export async function personenVorhanden() {
  await fsInit();
  return (await fs.getDocs(fs.collection(db, 'familien', code, 'personen'))).size;
}
export function zuruecksetzen() { try { localStorage.removeItem(KEY); } catch {} }
