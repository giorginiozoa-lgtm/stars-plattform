// Auth-Endpunkte: Registrierung, Login, aktuelles Profil, Tag-Zuordnung.
import { Router } from 'express';
import { createHash, randomBytes } from 'node:crypto';
import { db, withTx } from '../db.js';
import { hashPassword, verifyPassword, signToken, authRequired, statusMessage } from '../auth.js';
import { publicUser, userTags, notify } from '../helpers.js';
import { APP_URL, mailConfigured, sendPasswordResetMail } from '../mailer.js';

// Neue Registrierungen muessen von stars freigegeben werden (abschaltbar fuer lokale Tests).
const REQUIRE_APPROVAL = process.env.REQUIRE_APPROVAL !== 'false';

const router = Router();

router.post('/register', (req, res) => {
  const { email, password, name, role, country, region, headline, bio, languages, signup_note } = req.body || {};
  if (!email || !password || !name || !role) {
    return res.status(400).json({ error: 'email, password, name und role sind erforderlich' });
  }
  // Admin-Konten entstehen nur ueber den Seed bzw. die Datenbank, nie per
  // Selbstregistrierung (wichtig fuer den oeffentlichen Testbetrieb).
  if (!['entrepreneur', 'mentor', 'team'].includes(role)) {
    return res.status(400).json({ error: 'Ungültige Rolle' });
  }
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) return res.status(409).json({ error: 'E-Mail bereits registriert' });

  const info = db
    .prepare(
      `INSERT INTO users (email, password_hash, name, role, country, region, headline, bio, languages, avatar_seed, status, signup_note, can_coordinate)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      email,
      hashPassword(password),
      name,
      role,
      country || null,
      region || null,
      headline || null,
      bio || null,
      Array.isArray(languages) ? languages.join(',') : languages || 'en',
      name,
      REQUIRE_APPROVAL ? 'pending' : 'active',
      signup_note ? String(signup_note).slice(0, 1000) : null,
      // Das Projektteam fuehrt die Support Journeys: Koordinationsrecht von
      // Anfang an (wirksam ab der Freigabe; die Administration kann es entziehen).
      role === 'team' ? 1 : 0
    );

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
  if (REQUIRE_APPROVAL) {
    for (const a of db.prepare(`SELECT id FROM users WHERE role = 'admin'`).all()) {
      notify(a.id, {
        type: 'system', title: 'New registration awaiting approval',
        body: `${name} (${role === 'mentor' ? 'Expert' : role === 'team' ? 'Project team' : 'Entrepreneur'})`, link: `/registrations?focus=${user.id}`,
      });
    }
    return res.status(202).json({ pending: true, message: statusMessage('pending') });
  }
  res.status(201).json({ token: signToken(user), user: publicUser(user) });
});

router.post('/login', (req, res) => {
  const { email, password } = req.body || {};
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!user || !verifyPassword(password || '', user.password_hash)) {
    return res.status(401).json({ error: 'E-Mail oder Passwort falsch' });
  }
  if ((user.status || 'active') !== 'active') {
    return res.status(403).json({ error: statusMessage(user.status), code: user.status });
  }
  res.json({ token: signToken(user), user: publicUser(user) });
});

// ---------------------------------------------------------------------------
// Passwort zuruecksetzen
// ---------------------------------------------------------------------------
// Ablauf: Die Person gibt ihre E-Mail-Adresse an (/forgot) und erhaelt einen
// einmaligen, befristeten Link (/?reset=<token>). Mit dem Token setzt sie ein
// neues Passwort (/reset). Ist auf dem Server kein E-Mail-Versand eingerichtet
// oder schlaegt er fehl, wird die Administration benachrichtigt; sie kann unter
// «Registrierungen» einen Link erzeugen und der Person selbst zukommen lassen.
export const MIN_PASSWORD = 8;
const RESET_MINUTES = 60;
const hashToken = (token) => createHash('sha256').update(String(token)).digest('hex');

// Legt einen Reset-Link an und gibt die Adresse zurueck. Das Token steht nur
// im Link; in der Datenbank liegt sein Hash.
export function createResetLink(userId, minutes = RESET_MINUTES, createdBy = null) {
  const token = randomBytes(32).toString('hex');
  db.prepare(
    `INSERT INTO password_resets (user_id, token_hash, expires_at, created_by)
     VALUES (?, ?, datetime('now', ?), ?)`
  ).run(userId, hashToken(token), `+${Math.round(minutes)} minutes`, createdBy);
  return `${APP_URL}/?reset=${token}`;
}

function findReset(token) {
  if (!token || typeof token !== 'string') return null;
  return db
    .prepare(
      `SELECT r.id, r.user_id FROM password_resets r JOIN users u ON u.id = r.user_id
       WHERE r.token_hash = ? AND r.used_at IS NULL AND r.expires_at > datetime('now') AND u.status != 'rejected'`
    )
    .get(hashToken(token));
}

// Die Antwort ist immer gleich, damit sich nicht pruefen laesst, ob zu einer
// E-Mail-Adresse ein Konto besteht.
router.post('/forgot', async (req, res) => {
  const email = String((req.body || {}).email || '').trim();
  if (!email) return res.status(400).json({ error: 'email erforderlich' });
  res.json({ ok: true, mail: mailConfigured });

  try {
    const user = db.prepare(`SELECT * FROM users WHERE lower(email) = lower(?) AND status != 'rejected'`).get(email);
    if (!user) return;
    // Hoechstens drei Anfragen pro Stunde und Konto.
    const recent = db
      .prepare(`SELECT COUNT(*) n FROM password_resets WHERE user_id = ? AND created_by IS NULL AND created_at > datetime('now', '-1 hour')`)
      .get(user.id).n;
    if (recent >= 3) return;
    const url = createResetLink(user.id);
    let sent = false;
    try {
      sent = await sendPasswordResetMail(user.email, user.name, url, RESET_MINUTES);
    } catch (err) {
      console.error('[mail] Passwort-Link konnte nicht versandt werden:', err.message || err);
    }
    if (!sent && user.role !== 'admin' && recent === 0) {
      for (const a of db.prepare(`SELECT id FROM users WHERE role = 'admin' AND status = 'active'`).all()) {
        notify(a.id, {
          type: 'system', title: 'Password reset requested',
          body: `${user.name} (${user.email}) cannot log in. No email could be sent – create a reset link under Registrations and pass it on.`,
          link: `/registrations?focus=${user.id}`,
        });
      }
    }
  } catch (err) {
    console.error('[auth] Passwort zurücksetzen:', err.message || err);
  }
});

// Prueft einen Link, bevor das Formular fuer das neue Passwort erscheint.
router.get('/reset/:token', (req, res) => {
  res.json({ valid: !!findReset(req.params.token) });
});

router.post('/reset', (req, res) => {
  const { token, password } = req.body || {};
  if (typeof password !== 'string' || password.length < MIN_PASSWORD) {
    return res.status(400).json({ error: `Das Passwort muss mindestens ${MIN_PASSWORD} Zeichen lang sein.`, code: 'too_short' });
  }
  const r = findReset(token);
  if (!r) return res.status(400).json({ error: 'Dieser Link ist ungültig oder abgelaufen. Bitte fordere einen neuen an.', code: 'invalid_token' });
  withTx(() => {
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(password), r.user_id);
    // Alle offenen Links dieses Kontos verfallen.
    db.prepare(`UPDATE password_resets SET used_at = datetime('now') WHERE user_id = ? AND used_at IS NULL`).run(r.user_id);
  });
  res.json({ ok: true });
});

// Eigenes Passwort aendern (angemeldet, mit dem bisherigen Passwort).
router.post('/me/password', authRequired, (req, res) => {
  const { current, password } = req.body || {};
  if (typeof password !== 'string' || password.length < MIN_PASSWORD) {
    return res.status(400).json({ error: `Das Passwort muss mindestens ${MIN_PASSWORD} Zeichen lang sein.`, code: 'too_short' });
  }
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!user || !verifyPassword(String(current || ''), user.password_hash)) {
    return res.status(400).json({ error: 'Das bisherige Passwort ist falsch.', code: 'wrong_password' });
  }
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(password), user.id);
  db.prepare(`UPDATE password_resets SET used_at = datetime('now') WHERE user_id = ? AND used_at IS NULL`).run(user.id);
  res.json({ ok: true });
});

router.get('/me', authRequired, (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!user) return res.status(404).json({ error: 'Nutzer nicht gefunden' });
  res.json({ user: publicUser(user), tags: userTags(user.id) });
});

// Profil aktualisieren (inkl. Sprache/Bio/Headline).
router.patch('/me', authRequired, (req, res) => {
  const { name, country, region, headline, bio, languages, support_roles, capacity_hours, available,
    offers_peer_support } = req.body || {};
  const roles = Array.isArray(support_roles)
    ? support_roles.filter((r) => ['lead_mentor', 'expert', 'connector'].includes(r)).join(',')
    : null;
  const capacity =
    capacity_hours === undefined || capacity_hours === null || capacity_hours === ''
      ? null
      : Math.max(0, Math.min(80, Number(capacity_hours) || 0));
  db.prepare(
    `UPDATE users SET
       name = COALESCE(?, name),
       country = COALESCE(?, country),
       region = COALESCE(?, region),
       headline = COALESCE(?, headline),
       bio = COALESCE(?, bio),
       languages = COALESCE(?, languages),
       support_roles = COALESCE(?, support_roles),
       capacity_hours = COALESCE(?, capacity_hours),
       available = COALESCE(?, available),
       offers_peer_support = COALESCE(?, offers_peer_support)
     WHERE id = ?`
  ).run(
    name ?? null,
    country ?? null,
    region ?? null,
    headline ?? null,
    bio ?? null,
    Array.isArray(languages) ? languages.join(',') : languages ?? null,
    roles,
    capacity,
    available === undefined ? null : available ? 1 : 0,
    offers_peer_support === undefined ? null : offers_peer_support ? 1 : 0,
    req.user.id
  );
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  res.json({ user: publicUser(user), tags: userTags(user.id) });
});

// Onboarding abgeschlossen (oder uebersprungen).
router.post('/me/onboarded', authRequired, (req, res) => {
  db.prepare(`UPDATE users SET onboarded_at = COALESCE(onboarded_at, datetime('now')) WHERE id = ?`).run(req.user.id);
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  res.json({ user: publicUser(user) });
});

// Eigene Fachgebiete/Interessen setzen (ersetzt die bestehende Auswahl).
router.put('/me/tags', authRequired, (req, res) => {
  const { tags } = req.body || {}; // [{ tag_id, weight }]
  if (!Array.isArray(tags)) return res.status(400).json({ error: 'tags-Array erwartet' });
  const del = db.prepare('DELETE FROM user_tags WHERE user_id = ?');
  const ins = db.prepare(
    'INSERT INTO user_tags (user_id, tag_id, weight) VALUES (?, ?, ?) ON CONFLICT DO NOTHING'
  );
  withTx(() => {
    del.run(req.user.id);
    for (const t of tags) ins.run(req.user.id, t.tag_id, Math.min(5, Math.max(1, t.weight || 3)));
  });
  res.json({ tags: userTags(req.user.id) });
});

export default router;
