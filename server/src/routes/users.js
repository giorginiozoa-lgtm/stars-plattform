// Freigabe neuer Registrierungen durch stars (Administration).
// Neue Konten starten mit Status 'pending' und koennen sich erst nach der
// Freigabe anmelden; stars kann Konten auch ablehnen bzw. wieder sperren.
import { Router } from 'express';
import { db, withTx } from '../db.js';
import { authRequired, requireRole } from '../auth.js';
import { notify } from '../helpers.js';
import { createResetLink } from './auth.js';

const router = Router();
router.use(authRequired, requireRole('admin'));

router.get('/', (_req, res) => {
  const users = db
    .prepare(
      `SELECT id, email, name, role, country, headline, signup_note, status, created_at, reviewed_at, can_view_analytics, can_coordinate
       FROM users ORDER BY (status = 'pending') DESC, created_at DESC`
    )
    .all();
  res.json({ users });
});

// Freigeben ('active'), ablehnen/sperren ('rejected') oder zuruecksetzen ('pending');
// optional mit Korrektur der Rolle (Entrepreneur:in / Expert:in / Projektteam).
router.post('/:id/status', (req, res) => {
  const { status, role } = req.body || {};
  if (!['active', 'rejected', 'pending'].includes(status)) return res.status(400).json({ error: 'Ungültiger Status' });
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!u) return res.status(404).json({ error: 'Konto nicht gefunden' });
  if (u.role === 'admin') return res.status(400).json({ error: 'Admin-Konten können hier nicht geändert werden' });
  const newRole = ['entrepreneur', 'mentor', 'team'].includes(role) ? role : u.role;
  db.prepare(`UPDATE users SET status = ?, role = ?, reviewed_at = datetime('now') WHERE id = ?`).run(status, newRole, u.id);
  // Das Koordinationsrecht folgt der Rolle «Projektteam»: Wer sie erhaelt,
  // bekommt das Recht; wer sie verliert, verliert es. Fuer einzelne Konten
  // laesst es sich danach unter /:id/coordinate erteilen oder entziehen.
  if (newRole !== u.role && (newRole === 'team' || u.role === 'team')) {
    db.prepare('UPDATE users SET can_coordinate = ? WHERE id = ?').run(newRole === 'team' ? 1 : 0, u.id);
  }
  if (status === 'active' && u.status !== 'active') {
    notify(u.id, {
      type: 'system', title: 'Welcome to stars!',
      body: 'Your account has been approved. Join a community to get started.', link: '/communities',
    });
  }
  res.json({ ok: true });
});

// Lesezugriff auf das KPI-Dashboard erteilen oder entziehen (ohne Admin-Rechte).
router.post('/:id/analytics', (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!u) return res.status(404).json({ error: 'Konto nicht gefunden' });
  if (u.role === 'admin') return res.status(400).json({ error: 'Admin-Konten haben bereits Zugriff' });
  const enabled = !!(req.body || {}).enabled;
  db.prepare('UPDATE users SET can_view_analytics = ? WHERE id = ?').run(enabled ? 1 : 0, u.id);
  if (enabled && !u.can_view_analytics) {
    notify(u.id, { type: 'system', title: 'Access to the KPI dashboard', body: 'stars has given you read access to the KPI dashboard.', link: '/analytics' });
  }
  res.json({ ok: true });
});

// Koordinationsrecht erteilen oder entziehen: Support Journeys fuehren und
// Communities verwalten, ohne Admin zu sein (z.B. BCP-Team in der Validierung).
router.post('/:id/coordinate', (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!u) return res.status(404).json({ error: 'Konto nicht gefunden' });
  if (u.role === 'admin') return res.status(400).json({ error: 'Admin-Konten haben bereits Zugriff' });
  const enabled = !!(req.body || {}).enabled;
  db.prepare('UPDATE users SET can_coordinate = ? WHERE id = ?').run(enabled ? 1 : 0, u.id);
  if (enabled && !u.can_coordinate) {
    notify(u.id, { type: 'system', title: 'Coordination right granted', body: 'You can now run Support Journeys and manage communities.', link: '/journey' });
  }
  res.json({ ok: true });
});

// Link zum Zuruecksetzen des Passworts erzeugen (24 Stunden gueltig). Fuer den
// Fall, dass die Person keine E-Mail erhaelt: Die Administration gibt den Link
// auf einem anderen Weg weiter. Das Passwort selbst sieht sie dabei nie.
router.post('/:id/reset-link', (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!u) return res.status(404).json({ error: 'Konto nicht gefunden' });
  if (u.role === 'admin') return res.status(400).json({ error: 'Admin-Konten können hier nicht geändert werden' });
  if (u.status === 'rejected') return res.status(400).json({ error: 'Das Konto ist gesperrt' });
  res.json({ url: createResetLink(u.id, 24 * 60, req.user.id), hours: 24 });
});

// Konto endgueltig loeschen (z.B. Testkonten). Eigene Inhalte der Person
// werden mitgeloescht (ON DELETE CASCADE); Feedback bleibt ohne Absender.
router.delete('/:id', (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!u) return res.status(404).json({ error: 'Konto nicht gefunden' });
  if (u.role === 'admin') return res.status(400).json({ error: 'Admin-Konten können hier nicht gelöscht werden' });
  withTx(() => db.prepare('DELETE FROM users WHERE id = ?').run(u.id));
  res.json({ ok: true });
});

export default router;
