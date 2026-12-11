// End-to-End-Test der Iteration 5 (Vorbereitung der Validierung) gegen eine
// laufende API: Rolle «Projektteam», Koordinationsrecht, rueckblickende
// Support Journey, ausgelassene und individuelle Schritte, Verwaltung der
// Communities, Loeschen von Konten.
// Voraussetzung: frisch befuellte Datenbank (npm run seed), Server mit
// REQUIRE_APPROVAL=false auf API_URL (Standard http://localhost:4000/api).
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
const login = async (email, password = 'stars1234') => (await call(null, 'POST', '/auth/login', { email, password })).data.token;

const admin = await login('admin@the-stars.ch');
const anna = await login('anna.keller@example.com');

// --- Rolle «Projektteam» und Koordinationsrecht -------------------------------
let r = await call(null, 'POST', '/auth/register', {
  email: 'bcp.student@test.local', password: 'geheim123', name: 'BCP Student', role: 'team', signup_note: 'BCP-Team EEM 2026',
});
check('Registrierung als Projektteam', r.status === 201 && r.data.user?.role === 'team', JSON.stringify(r.data));
const team = r.data.token;
const teamId = r.data.user.id;

r = await call(admin, 'GET', '/mentors');
check('Projektteam erscheint nicht im Verzeichnis der Expert:innen', !JSON.stringify(r.data).includes('BCP Student'));

r = await call(team, 'GET', '/journey/eems');
check('Projektteam hat das Koordinationsrecht automatisch', r.status === 200);
r = await call(admin, 'POST', `/users/${teamId}/coordinate`, { enabled: false });
r = await call(team, 'GET', '/journey/eems');
check('Ohne Koordinationsrecht kein Zugriff auf die Fallführung', r.status === 403);
r = await call(admin, 'POST', `/users/${teamId}/status`, { status: 'active', role: 'mentor' });
r = await call(admin, 'POST', `/users/${teamId}/status`, { status: 'active', role: 'team' });
r = await call(team, 'GET', '/journey/eems');
check('Rollenwechsel zum Projektteam erteilt das Koordinationsrecht', r.status === 200);
r = await call(admin, 'POST', `/users/${teamId}/coordinate`, { enabled: false });
r = await call(admin, 'POST', `/users/${teamId}/coordinate`, { enabled: true });
check('Admin erteilt Koordinationsrecht', r.status === 200);
r = await call(team, 'GET', '/auth/me');
check('Profil zeigt Koordinationsrecht', r.data.user?.can_coordinate === true);

// --- Rueckblickende Support Journey -------------------------------------------
r = await call(team, 'GET', '/journey/eems');
const eemRow = r.data.eems?.find((e) => e.name === 'Prasanna Karki');
check('Koordination sieht Entrepreneurs ohne offenen Fall', !!eemRow && !eemRow.open_case_id, JSON.stringify(r.data).slice(0, 200));

r = await call(anna, 'POST', '/journey/cases', { eem_id: eemRow.id, motivation: 'x', mode: 'retrospective' });
check('Expert:in kann keinen Fall für andere eröffnen', r.status === 403);

r = await call(team, 'POST', '/journey/cases', { eem_id: eemRow.id, motivation: 'Markteintritt in einem neuen Land', mode: 'retrospective' });
check('Koordination eröffnet rückblickenden Fall', r.status === 201 && r.data.case?.mode === 'retrospective', JSON.stringify(r.data));
const id = r.data.case.id;
r = await call(team, 'POST', '/journey/cases', { eem_id: eemRow.id, motivation: 'y' });
check('Zweiter offener Fall für dieselbe Person abgelehnt', r.status === 409);

const notifBefore = (await call(await login('prasanna.karki@example.com'), 'GET', '/notifications')).data.notifications.length;

r = await call(team, 'POST', `/journey/cases/${id}/skip-step`, { step: 'intake', reason: 'x' });
check('Aufnahme kann nicht ausgelassen werden', r.status === 400);
r = await call(team, 'POST', `/journey/cases/${id}/skip-step`, { step: 'agreement' });
check('Auslassen ohne Begründung abgelehnt', r.status === 400);
r = await call(team, 'POST', `/journey/cases/${id}/skip-step`, { step: 'agreement', reason: 'Im Rückblick gab es keine schriftliche Vereinbarung' });
check('Künftiger Schritt ausgelassen', r.status === 200 && r.data.skipped?.includes('agreement'), JSON.stringify(r.data).slice(0, 200));

r = await call(team, 'POST', `/journey/cases/${id}/intake`, { decision: 'accepted', expectations: 'Rückblick auf 2026' });
check('Aufnahme -> assessment', r.data.case?.step === 'assessment');

r = await call(team, 'POST', `/journey/cases/${id}/skip-step`, { step: 'assessment', reason: 'Profil wurde nie strukturiert erhoben' });
check('Aktueller Schritt ausgelassen -> prioritization', r.data.case?.step === 'prioritization', JSON.stringify(r.data.case));
r = await call(team, 'POST', `/journey/cases/${id}/skip-step`, { step: 'assessment', skip: false });
check('Durchlaufener Schritt kann nicht wieder aufgenommen werden', r.status === 409);

// Individueller Schritt nach der Priorisierung
r = await call(team, 'POST', `/journey/cases/${id}/custom-steps`, { title: 'Teilnahme am Symposium', description: 'Kontakte vor Ort', after_step: 'prioritization' });
check('Individueller Schritt angelegt', r.status === 201 && r.data.custom_steps?.length === 1, JSON.stringify(r.data).slice(0, 200));
const customId = r.data.custom_steps[0].id;

const tags = (await call(null, 'GET', '/tags')).data.tags;
const tag = (slug) => tags.find((t) => t.slug === slug).id;
r = await call(team, 'POST', `/journey/cases/${id}/needs`, {
  goal: 'Vertriebspartner in Indien', bottleneck: 'kein Zugang zu Institutionen', support_needed: 'Zugang zu Entwicklungsorganisationen',
  success_criterion: 'Zwei Gespräche mit Institutionen', tagIds: [tag('net-distribution'), tag('market-sa')],
});
const needId = r.data.needs[0].id;
await call(team, 'PATCH', `/journey/needs/${needId}`, { priority_rank: 1 });

r = await call(team, 'POST', `/journey/cases/${id}/advance`);
check('Offener individueller Schritt blockiert die Übergabe', r.status === 409 && r.data.missing?.some((m) => m.code === `custom_${customId}`), JSON.stringify(r.data));
r = await call(team, 'POST', `/journey/custom-steps/${customId}/done`, { note: 'Juni 2026 in der Schweiz' });
check('Individueller Schritt erledigt', r.status === 200 && !!r.data.custom_steps[0].done_at);
r = await call(team, 'POST', `/journey/cases/${id}/advance`);
check('prioritization -> support_plan', r.data.case?.step === 'support_plan', JSON.stringify(r.data));

await call(team, 'PUT', `/journey/needs/${needId}/plan`, { items: [{ format: 'introductions', note: 'Warm Intro' }] });
await call(team, 'PUT', `/journey/needs/${needId}/brief`, { main_role: 'connector', language: 'en' });
r = await call(team, 'POST', `/journey/cases/${id}/plan-consent`);
check('Zustimmung im Rückblick stellvertretend erfasst', r.status === 200 && !!r.data.case?.plan_consent_at, JSON.stringify(r.data).slice(0, 200));
r = await call(team, 'POST', `/journey/cases/${id}/advance`);
check('support_plan -> matching', r.data.case?.step === 'matching', JSON.stringify(r.data));

r = await call(team, 'GET', `/journey/needs/${needId}/candidates`);
const cand = r.data.candidates?.[0];
check('Koordination erhält Matching-Vorschläge', !!cand, JSON.stringify(r.data).slice(0, 200));
r = await call(team, 'POST', `/journey/needs/${needId}/invite`, { supporterId: cand.supporter.id, role: 'connector' });
const matchId = r.data.needs[0].matches[0].id;
r = await call(team, 'POST', `/journey/matches/${matchId}/respond`, { accept: true });
check('Match im Rückblick stellvertretend bestätigt', r.data.status === 'confirmed', JSON.stringify(r.data));

r = await call(team, 'POST', `/journey/cases/${id}/advance`);
check('matching -> implementation (Vereinbarung ausgelassen)', r.data.case?.step === 'implementation', JSON.stringify(r.data.case));
await call(team, 'POST', `/journey/cases/${id}/events`, { body: 'Zwei Gespräche geführt', type: 'progress' });
r = await call(team, 'POST', `/journey/cases/${id}/advance`);
check('implementation -> reassessment', r.data.case?.step === 'reassessment');
await call(team, 'POST', `/journey/needs/${needId}/reviews`, { progress: 'partial', outcome: 'Pilot vereinbart', next_step: 'continue' });
r = await call(team, 'POST', `/journey/cases/${id}/close`, { reason: 'goal_achieved', note: 'Rückblick abgeschlossen' });
check('Fall abgeschlossen', r.data.case?.step === 'closed');

const notifAfter = (await call(await login('prasanna.karki@example.com'), 'GET', '/notifications')).data.notifications.length;
check('Rückblickender Fall erzeugt keine Benachrichtigungen für die Entrepreneur:in', notifAfter === notifBefore, `${notifBefore} -> ${notifAfter}`);

// Laufender Fall: Zustimmung bleibt bei der Entrepreneur:in
const joyce = (await call(admin, 'GET', '/journey/eems')).data.eems.find((e) => e.name === 'Joyce Rugano');
r = await call(team, 'POST', '/journey/cases', { eem_id: joyce.id, motivation: 'Wachstumskapital' });
check('Koordination eröffnet laufenden Fall', r.status === 201 && r.data.case?.mode === 'live');
r = await call(team, 'POST', `/journey/cases/${r.data.case.id}/plan-consent`);
check('Im laufenden Fall keine stellvertretende Zustimmung', r.status === 403);

// --- Communities verwalten ----------------------------------------------------
r = await call(anna, 'POST', '/communities', { name_en: 'x' });
check('Ohne Koordinationsrecht keine neue Community', r.status === 403);
r = await call(team, 'POST', '/communities', { name_en: 'Market Access', description_en: 'Validation CoP', invite_only: true });
check('Koordination legt geschlossene Community an', r.status === 201);
const cid = r.data.id;
r = await call(anna, 'POST', `/communities/${cid}/join`);
check('Kein Selbstbeitritt in geschlossene Community', r.status === 403);
r = await call(anna, 'GET', `/communities/${cid}`);
check('Nichtmitglied sieht keine Inhalte', r.data.restricted === true && r.data.posts.length === 0);
r = await call(team, 'GET', `/communities/${cid}/candidates`);
const annaRow = r.data.users?.find((u) => u.name === 'Dr. Anna Keller');
check('Moderation sieht aufnehmbare Personen', !!annaRow);
r = await call(team, 'POST', `/communities/${cid}/members`, { user_id: annaRow.id, role: 'moderator' });
check('Person als Moderation aufgenommen', r.status === 200);
r = await call(anna, 'GET', `/communities/${cid}`);
check('Neue Moderation kann moderieren', r.data.canModerate === true && r.data.restricted === false);
r = await call(anna, 'PATCH', `/communities/${cid}`, { description_en: 'Updated', invite_only: false });
check('Moderation bearbeitet Community', r.status === 200);
r = await call(team, 'DELETE', `/communities/${cid}/members/${annaRow.id}`);
check('Mitglied entfernt', r.status === 200);
r = await call(anna, 'DELETE', `/communities/${cid}`);
check('Löschen nur durch Koordination', r.status === 403);
r = await call(team, 'DELETE', `/communities/${cid}`);
check('Koordination löscht Community', r.status === 200);

// --- Konto loeschen -----------------------------------------------------------
r = await call(team, 'DELETE', `/users/${teamId}`);
check('Konten löscht nur die Administration', r.status === 403);
r = await call(admin, 'DELETE', `/users/${teamId}`);
check('Admin löscht Konto', r.status === 200);
r = await call(team, 'GET', '/auth/me');
check('Gelöschtes Konto ist abgemeldet', r.status === 401);

console.log(fails ? `\n${fails} Fehler` : '\nAlle Prüfungen bestanden');
process.exit(fails ? 1 : 0);
