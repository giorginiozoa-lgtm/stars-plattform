// End-to-End-Test «Passwort zuruecksetzen» gegen eine laufende API.
// Der Test startet selbst einen kleinen SMTP-Empfaenger (Port 2525) und liest
// den Link aus der E-Mail. Voraussetzung: frisch befuellte Datenbank
// (npm run seed) und ein Server mit
//   REQUIRE_APPROVAL=false SMTP_HOST=127.0.0.1 SMTP_PORT=2525 SMTP_SECURE=false
//   SMTP_USER=test SMTP_PASS=test
// auf API_URL (Standard http://localhost:4000/api).
import { createServer } from 'node:net';

const BASE = process.env.API_URL || 'http://localhost:4000/api';
let fails = 0;
async function call(token, method, path, body) {
  const r = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  return { status: r.status, data };
}
function check(label, cond, extra = '') {
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${label} ${cond ? '' : extra}`);
  if (!cond) fails++;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// --- Minimaler SMTP-Empfaenger -------------------------------------------------
const mails = [];
const smtp = createServer((sock) => {
  let buf = '';
  let inData = false;
  let mail = { to: [], data: '' };
  sock.write('220 test ESMTP\r\n');
  sock.on('data', (chunk) => {
    buf += chunk.toString('utf8');
    for (;;) {
      if (inData) {
        const end = buf.indexOf('\r\n.\r\n');
        if (end < 0) return;
        mail.data = buf.slice(0, end);
        buf = buf.slice(end + 5);
        inData = false;
        mails.push(mail);
        mail = { to: [], data: '' };
        sock.write('250 OK\r\n');
        continue;
      }
      const nl = buf.indexOf('\r\n');
      if (nl < 0) return;
      const line = buf.slice(0, nl);
      buf = buf.slice(nl + 2);
      const cmd = line.slice(0, 4).toUpperCase();
      if (cmd === 'EHLO' || cmd === 'HELO') sock.write('250-test\r\n250 AUTH PLAIN LOGIN\r\n');
      else if (cmd === 'AUTH') sock.write('235 OK\r\n');
      else if (cmd === 'RCPT') { mail.to.push(line); sock.write('250 OK\r\n'); }
      else if (cmd === 'DATA') { inData = true; sock.write('354 go\r\n'); }
      else if (cmd === 'QUIT') { sock.write('221 bye\r\n'); sock.end(); }
      else sock.write('250 OK\r\n');
    }
  });
  sock.on('error', () => {});
});
await new Promise((r) => smtp.listen(2525, '127.0.0.1', r));

// Quoted-Printable aufloesen und den Link aus der E-Mail lesen.
const decode = (s) => s.replace(/=\r\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
const tokenOf = (m) => (/[?&]reset=([0-9a-f]{64})/.exec(decode(m.data)) || [])[1];
async function waitMail(n) {
  for (let i = 0; i < 50 && mails.length < n; i++) await sleep(100);
  return mails[n - 1];
}

// --- Konto anlegen --------------------------------------------------------------
const email = `reset.${Date.now()}@test.local`;
let r = await call(null, 'POST', '/auth/register', { email, password: 'altesPasswort1', name: 'Reset Test', role: 'entrepreneur', signup_note: 'Test' });
check('Konto registriert', r.status === 201, JSON.stringify(r.data));

// --- Link anfordern -------------------------------------------------------------
r = await call(null, 'POST', '/auth/forgot', { email: 'gibt.es.nicht@test.local' });
check('Unbekannte Adresse: gleiche Antwort', r.status === 200 && r.data.ok === true);
r = await call(null, 'POST', '/auth/forgot', {});
check('Ohne Adresse: 400', r.status === 400);
r = await call(null, 'POST', '/auth/forgot', { email: email.toUpperCase() });
check('Link angefordert (Gross-/Kleinschreibung egal), Versand aktiv', r.status === 200 && r.data.mail === true, JSON.stringify(r.data));
const m1 = await waitMail(1);
check('Genau eine E-Mail an das Konto', !!m1 && mails.length === 1 && m1.to.join().includes(email), JSON.stringify(m1?.to));
const token = m1 && tokenOf(m1);
check('E-Mail enthält den Link', !!token);

// --- Neues Passwort setzen ------------------------------------------------------
r = await call(null, 'GET', `/auth/reset/${token}`);
check('Link ist gültig', r.data.valid === true);
r = await call(null, 'GET', '/auth/reset/' + 'a'.repeat(64));
check('Erfundener Link ist ungültig', r.data.valid === false);
r = await call(null, 'POST', '/auth/reset', { token, password: 'kurz' });
check('Zu kurzes Passwort abgelehnt', r.status === 400 && r.data.code === 'too_short');
r = await call(null, 'POST', '/auth/reset', { token: 'a'.repeat(64), password: 'neuesPasswort1' });
check('Erfundener Link abgelehnt', r.status === 400 && r.data.code === 'invalid_token');
r = await call(null, 'POST', '/auth/reset', { token, password: 'neuesPasswort1' });
check('Passwort zurückgesetzt', r.status === 200 && r.data.ok === true, JSON.stringify(r.data));
r = await call(null, 'POST', '/auth/login', { email, password: 'altesPasswort1' });
check('Altes Passwort gilt nicht mehr', r.status === 401);
r = await call(null, 'POST', '/auth/login', { email, password: 'neuesPasswort1' });
check('Anmeldung mit neuem Passwort', r.status === 200 && !!r.data.token);
const userToken = r.data.token;
const userId = r.data.user?.id;
r = await call(null, 'POST', '/auth/reset', { token, password: 'nochEinPasswort1' });
check('Link ist nur einmal verwendbar', r.status === 400 && r.data.code === 'invalid_token');

// --- Passwort im Profil aendern --------------------------------------------------
r = await call(userToken, 'POST', '/auth/me/password', { current: 'falsch', password: 'drittesPasswort1' });
check('Falsches bisheriges Passwort abgelehnt', r.status === 400 && r.data.code === 'wrong_password');
r = await call(userToken, 'POST', '/auth/me/password', { current: 'neuesPasswort1', password: 'drittesPasswort1' });
check('Passwort im Profil geändert', r.status === 200);
r = await call(null, 'POST', '/auth/login', { email, password: 'drittesPasswort1' });
check('Anmeldung mit geändertem Passwort', r.status === 200);

// --- Link durch die Administration -----------------------------------------------
const admin = (await call(null, 'POST', '/auth/login', { email: 'admin@the-stars.ch', password: 'stars1234' })).data.token;
r = await call(userToken, 'POST', `/users/${userId}/reset-link`);
check('Nur die Administration erzeugt Links', r.status === 403);
r = await call(admin, 'POST', `/users/${userId}/reset-link`);
const adminToken = (/reset=([0-9a-f]{64})/.exec(r.data.url || '') || [])[1];
check('Administration erhält einen Link', r.status === 200 && !!adminToken, JSON.stringify(r.data));
r = await call(null, 'POST', '/auth/reset', { token: adminToken, password: 'viertesPasswort1' });
check('Link der Administration funktioniert', r.status === 200);
r = await call(null, 'POST', '/auth/login', { email, password: 'viertesPasswort1' });
check('Anmeldung nach Link der Administration', r.status === 200);

// --- Begrenzung: hoechstens drei Anfragen pro Stunde ------------------------------
for (let i = 0; i < 4; i++) await call(null, 'POST', '/auth/forgot', { email });
await sleep(1500);
check('Höchstens drei E-Mails pro Stunde', mails.length === 3, `(${mails.length})`);

// --- Gesperrtes Konto -------------------------------------------------------------
r = await call(admin, 'POST', `/users/${userId}/reset-link`);
const lateToken = (/reset=([0-9a-f]{64})/.exec(r.data.url || '') || [])[1];
await call(admin, 'POST', `/users/${userId}/status`, { status: 'rejected' });
r = await call(null, 'POST', '/auth/reset', { token: lateToken, password: 'fuenftesPasswort1' });
check('Gesperrtes Konto kann kein Passwort setzen', r.status === 400);
await call(admin, 'DELETE', `/users/${userId}`);

smtp.close();
console.log(fails ? `\n${fails} Prüfung(en) fehlgeschlagen` : '\nAlle Prüfungen bestanden');
process.exit(fails ? 1 : 0);
