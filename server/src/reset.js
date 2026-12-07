// Iteration 5 – Bereinigung fuer die Validierung (Auftrag M. Prandini, Dez. 2026).
// Die Validierung mit dem BCP-Team soll mit einer «Original-Version» beginnen:
// ohne fiktive Demo-Personen und ohne die bisherigen Test- und Demo-Eintraege.
//
// Laeuft genau einmal je Datenbank (Marke in der Tabelle meta) und nur im
// Produktionsstart (start.js). Lokale Entwicklung, Seed und die Browser-Demo
// behalten ihre Demo-Daten.
//
// Geloescht werden:
//   – alle fiktiven Demo-Konten (@example.com) samt ihren Inhalten,
//   – alle bisherigen Eintraege: Forenbeitraege, Kommentare, Expertenfragen,
//     Nachrichten, Benachrichtigungen, Faelle der Support Journey, EEM-Profile,
//     Communities samt Mitgliedschaften/Beitraegen/Sessions, Intro-Anfragen,
//     Anmeldungen zu Veranstaltungen, Lernfortschritt.
// Erhalten bleiben:
//   – Konten realer Personen (Profil und Fachgebiete),
//   – Struktur: Foren, Fachgebiete, Lernmodule, Veranstaltungen,
//   – Feedback realer Personen an das Entwicklungsteam (Evaluationsdaten),
//   – Profile realer Entrepreneurs, die stars angelegt hat (ohne Login), sofern
//     die Person noch kein eigenes Konto hat. Sie werden fuer rueckblickende
//     Support Journeys gebraucht.
// Vor dem Loeschen wird ein Schnappschuss neben der Datenbank abgelegt.
import { rmSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { db, DB_PATH, withTx, getMeta, setMeta } from './db.js';
import { hashPassword } from './auth.js';

export const RESET_KEY = 'validation_reset_2026_12';

// Reale Entrepreneurs aus dem EEM-Feedback (siehe eemCases.js); ihre Profile
// hat das Projektteam angelegt.
const REAL_EEM_PROFILES = [
  'vedika.murarka@example.com',
  'nonzuzo.makanda@example.com',
  'prasanna.karki@example.com',
  'joyce.rugano@example.com',
  'taonga.chanda@example.com',
];

// Inhalte, die vollstaendig geleert werden (Kindtabellen zuerst).
const CONTENT_TABLES = [
  'event_registrations', 'session_requests', 'intro_request_tags', 'intro_requests',
  'session_attendees', 'community_sessions', 'community_posts', 'community_members', 'communities',
  'case_custom_steps', 'case_events', 'reviews', 'agreements', 'case_matches', 'matching_briefs', 'plan_items',
  'need_tags', 'needs', 'cases', 'eem_profiles',
  'notifications', 'learning_progress',
  'messages', 'conversations', 'matches', 'question_tags', 'questions',
  'comments', 'threads',
];

export const validationResetDone = () => !!getMeta(RESET_KEY);

export function runValidationReset({ snapshot = true } = {}) {
  if (validationResetDone()) return null;

  if (snapshot) {
    const file = `${DB_PATH}.before-validation-reset`;
    rmSync(file, { force: true });
    db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
    console.log(`[reset] Schnappschuss vor der Bereinigung: ${file}`);
  }

  const summary = withTx(() => {
    const demo = db.prepare(`SELECT id, email, name FROM users WHERE email LIKE '%@example.com'`).all();
    const hasOwnAccount = db.prepare(
      `SELECT 1 FROM users WHERE email NOT LIKE '%@example.com' AND lower(trim(name)) = lower(trim(?))`
    );
    const keep = demo.filter((u) => REAL_EEM_PROFILES.includes(u.email) && !hasOwnAccount.get(u.name));
    const keepIds = new Set(keep.map((u) => u.id));
    const remove = demo.filter((u) => !keepIds.has(u.id));

    const deleted = {};
    for (const t of CONTENT_TABLES) deleted[t] = Number(db.prepare(`DELETE FROM ${t}`).run().changes);
    // Feedback der Demo-Konten entfernen (sonst bliebe es ohne Absender stehen).
    const delFeedback = db.prepare('DELETE FROM feedback WHERE user_id = ?');
    deleted.feedback = 0;
    for (const u of demo) deleted.feedback += Number(delFeedback.run(u.id).changes);

    const delUser = db.prepare('DELETE FROM users WHERE id = ?');
    for (const u of remove) delUser.run(u.id);

    // Von stars angelegte Profile: kein Login moeglich, keine Demo-Angebote.
    const lock = db.prepare(
      `UPDATE users SET status = 'rejected', password_hash = ?, offers_peer_support = 0, available = 1,
         signup_note = 'Profil von stars angelegt (noch keine eigene Registrierung)' WHERE id = ?`
    );
    for (const u of keep) lock.run(hashPassword(randomBytes(24).toString('hex')), u.id);

    // Zaehler der geleerten Tabellen zuruecksetzen (neue Eintraege beginnen bei 1).
    try {
      const reset = db.prepare('DELETE FROM sqlite_sequence WHERE name = ?');
      for (const t of CONTENT_TABLES) reset.run(t);
    } catch { /* sqlite_sequence existiert nur bei AUTOINCREMENT-Tabellen */ }

    const result = {
      at: new Date().toISOString(),
      users_removed: remove.length,
      profiles_kept: keep.map((u) => u.name),
      users_left: db.prepare('SELECT COUNT(*) n FROM users').get().n,
      deleted,
    };
    setMeta(RESET_KEY, JSON.stringify(result));
    return result;
  });

  console.log(
    `[reset] Plattform fuer die Validierung bereinigt: ${summary.users_removed} Demo-Konten entfernt, ` +
      `${summary.users_left} Konten verbleiben, Profile ohne Login: ${summary.profiles_kept.join(', ') || 'keine'}.`
  );
  return summary;
}
