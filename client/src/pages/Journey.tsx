// Iteration 2 – Uebersicht der Support Journey: Entrepreneurs beantragen die
// Aufnahme und sehen ihren Fall, Unterstuetzer:innen ihre Anfragen, die
// Programmkoordination alle Faelle nach Prozessschritt.
// Iteration 5: Leitfaden zum Aufbau der acht Schritte, Fall eroeffnen durch die
// Koordination (laufend oder rueckblickend), Anzeige ausgelassener und
// individueller Schritte.
import { useEffect, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { api, ApiError } from '../api';
import { useAuth } from '../auth';
import { useI18n, lx, trx } from '../i18n';
import { Avatar, Spinner, timeAgo } from '../components';
import { STEP_ORDER, STEP_LABEL, STEP_OUTPUT, STEP_GUIDE, CASE_TYPE_LABEL, ROLE_LABEL } from '../journey';
import type { CaseListItem, CustomStep, Step } from '../types';

export function StepBadge({ step }: { step: Step }) {
  useI18n();
  const cls = step === 'closed' ? 'badge-resolved' : step === 'intake' ? 'badge-open' : 'badge-matched';
  return <span className={`badge ${cls}`}>{lx(STEP_LABEL[step])}</span>;
}

// Rueckblickender Fall: bisherige Begleitung wird vom Projektteam nachvollzogen.
export function RetroBadge() {
  useI18n();
  return (
    <span className="badge badge-retro" title={trx('Die bisherige Begleitung wird rückblickend nachvollzogen.', 'The support so far is being retraced retrospectively.')}>
      ↺ {trx('Rückblick', 'Retrospective')}
    </span>
  );
}

export function Stepper({ step, skipped = [], custom = [] }: { step: Step; skipped?: Step[]; custom?: CustomStep[] }) {
  useI18n();
  const idx = step === 'closed' ? STEP_ORDER.length : STEP_ORDER.indexOf(step);
  return (
    <ol className="stepper">
      {STEP_ORDER.map((s, i) => {
        const isSkipped = skipped.includes(s);
        const cls = isSkipped ? 'skipped' : i < idx ? 'done' : i === idx ? 'current' : '';
        return [
          <li key={s} className={cls} title={isSkipped ? trx('Für diesen Fall ausgelassen', 'Skipped for this case') : lx(STEP_OUTPUT[s])}>
            <span className="n">{isSkipped ? '–' : i < idx ? '✓' : i + 1}</span>
            <span className="l">{lx(STEP_LABEL[s])}</span>
          </li>,
          ...custom.filter((c) => c.after_step === s).map((c) => (
            <li key={`c${c.id}`} className={`custom ${c.done_at ? 'done' : ''}`} title={`${trx('Individueller Schritt', 'Individual step')}: ${c.title}`}>
              <span className="n">◆</span>
              <span className="l">{c.title}</span>
            </li>
          )),
        ];
      })}
    </ol>
  );
}

// Leitfaden: Wie sind die acht Schritte aufgebaut? Wer macht was, was entsteht?
export function JourneyGuide({ defaultOpen = false }: { defaultOpen?: boolean }) {
  useI18n();
  const tx = trx;
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="card">
      <div className="flex items-center gap-sm" style={{ cursor: 'pointer' }} onClick={() => setOpen((o) => !o)}>
        <h3 style={{ margin: 0 }}>{tx('So ist die Support Journey aufgebaut', 'How the Support Journey works')}</h3>
        <button className="btn-ghost btn-sm right" aria-expanded={open} aria-label={tx('Leitfaden ein- oder ausblenden', 'Show or hide the guide')}>{open ? '▲' : '▼'}</button>
      </div>
      {!open && <small className="muted">{tx('Acht Schritte, je mit einem festen Ergebnis – hier aufklappen.', 'Eight steps, each with a defined result – expand here.')}</small>}
      {open && (
        <>
          <p className="muted" style={{ margin: '.5rem 0 0' }}>{tx(
            'Jeder Schritt endet mit einem festen Ergebnis. Erst wenn es vorliegt, geht der Fall in den nächsten Schritt (Übergabe). Die Plattform zeigt im Fall jederzeit an, was für die Übergabe noch fehlt.',
            'Each step ends with a defined result. Only once it is available does the case move to the next step (handover). Inside a case, the platform always shows what is still missing for the handover.'
          )}</p>
          <ol className="guide-steps">
            {STEP_ORDER.map((s, i) => (
              <li key={s}>
                <span className="n">{i + 1}</span>
                <div>
                  <h4>{lx(STEP_LABEL[s])}</h4>
                  <p>{lx(STEP_GUIDE[s].what)}</p>
                  <div className="guide-cols">
                    <div><b>{tx('Wer', 'Who')}</b>{lx(STEP_GUIDE[s].who)}</div>
                    <div><b>{tx('Ergebnis für die Übergabe', 'Result for the handover')}</b>{lx(STEP_OUTPUT[s])}</div>
                  </div>
                </div>
              </li>
            ))}
          </ol>
          <div className="notice mt">
            <b>{tx('Standard und individuell', 'Standard and individual')}</b><br />
            {tx(
              'Die acht Schritte sind die Standardvorlage. Weil jede Begleitung anders verläuft, kann die Koordination je Fall einzelne Schritte mit Begründung auslassen und eigene Schritte ergänzen. Nach dem Re-Assessment folgt ein neuer Zyklus oder der Abschluss.',
              'The eight steps are the standard template. Because every support process is different, the coordination team can skip individual steps for a case (with a reason) and add its own steps. After the re-assessment, a new cycle or the closure follows.'
            )}
          </div>
          <div className="notice mt-sm">
            <b>{tx('Rückblickender Fall', 'Retrospective case')}</b><br />
            {tx(
              'Zum Kennenlernen kann die Koordination die bisherige Begleitung einer Entrepreneur:in Schritt für Schritt nachvollziehen. Die Person erhält dabei keine Benachrichtigungen; Zustimmungen werden stellvertretend festgehalten.',
              'To get familiar with the process, the coordination team can retrace the support an entrepreneur has received so far, step by step. The person receives no notifications; consents are recorded on their behalf.'
            )}
          </div>
        </>
      )}
    </div>
  );
}

function CaseCard({ c }: { c: CaseListItem }) {
  const { locale } = useI18n();
  const nav = useNavigate();
  const tx = trx;
  const skipped = c.skipped?.length || 0;
  return (
    <div className="card card-hover" style={{ cursor: 'pointer', padding: '.8rem' }} onClick={() => nav(`/journey/${c.id}`)}>
      <div className="flex items-center gap-sm">
        <Avatar name={c.eem.name} seed={c.eem.avatar_seed} size="sm" />
        <div style={{ minWidth: 0 }}>
          <b className="clamp" style={{ display: 'block' }}>{c.eem.name}</b>
          <small>{c.eem.country}{c.case_type ? ` · ${lx(CASE_TYPE_LABEL[c.case_type])}` : ''}</small>
        </div>
      </div>
      {c.prioritized.length > 0 && (
        <ul className="mini-list">
          {c.prioritized.map((n) => (
            <li key={n.id} className={n.status === 'achieved' ? 'ok' : ''}>{n.goal}</li>
          ))}
        </ul>
      )}
      {c.step === 'intake' && c.motivation && <p className="muted clamp" style={{ margin: '.4rem 0 0' }}>{c.motivation}</p>}
      <div className="flex wrap gap-sm mt-sm">
        {c.mode === 'retrospective' && <RetroBadge />}
        {c.step !== 'closed' && (
          c.handover.canAdvance
            ? <span className="badge badge-resolved">{tx('Bereit für nächsten Schritt', 'Ready for next step')}</span>
            : <span className="badge">{c.handover.missing.length} {tx('offen', 'open')}</span>
        )}
        {(skipped > 0 || (c.custom_count || 0) > 0) && (
          <span className="badge" title={tx('Individuell angepasster Ablauf', 'Individually adapted process')}>
            ✎ {skipped > 0 ? `${skipped} ${tx('ausgelassen', 'skipped')}` : ''}{skipped > 0 && c.custom_count ? ' · ' : ''}{c.custom_count ? `${c.custom_count} ${tx('individuell', 'individual')}` : ''}
          </span>
        )}
        {c.next_review && <span className="badge badge-stage">Review {c.next_review}</span>}
        {c.my_invitations?.map((m) => (
          <span key={m.id} className={`badge ${m.status === 'confirmed' ? 'badge-resolved' : 'badge-gold'}`}>
            {lx(ROLE_LABEL[m.role])} · {m.status === 'confirmed' ? tx('bestätigt', 'confirmed') : m.supporter_ok ? tx('zugesagt', 'accepted') : tx('Anfrage offen', 'request open')}
          </span>
        ))}
      </div>
      <small className="muted">{tx('aktualisiert', 'updated')} {timeAgo(c.updated_at, locale)}</small>
    </div>
  );
}

interface EemOption { id: number; name: string; country: string | null; headline: string | null; status: string; open_case_id: number | null }

// Koordination eroeffnet einen Fall fuer eine Entrepreneur:in – laufend oder rueckblickend.
function OpenCaseForm({ onCancel }: { onCancel: () => void }) {
  useI18n();
  const tx = trx;
  const nav = useNavigate();
  const [eems, setEems] = useState<EemOption[] | null>(null);
  const [f, setF] = useState({ eem_id: '', mode: 'retrospective', motivation: '' });
  const [error, setError] = useState('');
  useEffect(() => { api.get<{ eems: EemOption[] }>('/journey/eems').then((r) => setEems(r.eems)); }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      const r = await api.post<{ case: { id: number } }>('/journey/cases', { ...f, eem_id: Number(f.eem_id) });
      nav(`/journey/${r.case.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    }
  }

  return (
    <form className="card" onSubmit={submit}>
      <h3>{tx('Fall eröffnen', 'Open a case')}</h3>
      <div className="row">
        <div className="field">
          <label>{tx('Entrepreneur:in', 'Entrepreneur')}</label>
          <select value={f.eem_id} onChange={(e) => setF({ ...f, eem_id: e.target.value })} required>
            <option value="">{eems ? tx('– wählen –', '– select –') : '…'}</option>
            {(eems || []).map((u) => (
              <option key={u.id} value={u.id} disabled={!!u.open_case_id}>
                {u.name}{u.country ? ` (${u.country})` : ''}{u.open_case_id ? ` – ${tx('hat bereits einen offenen Fall', 'already has an open case')}` : u.status !== 'active' ? ` – ${tx('Profil ohne Login', 'profile without login')}` : ''}
              </option>
            ))}
          </select>
          {eems && eems.length === 0 && <small className="muted">{tx('Noch keine Entrepreneurs registriert.', 'No entrepreneurs registered yet.')}</small>}
        </div>
        <div className="field">
          <label>{tx('Art des Falls', 'Type of case')}</label>
          <select value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })}>
            <option value="retrospective">{tx('Rückblick: bisherige Begleitung nachvollziehen', 'Retrospective: retrace the support so far')}</option>
            <option value="live">{tx('Laufende Begleitung (mit der Entrepreneur:in)', 'Ongoing support (with the entrepreneur)')}</option>
          </select>
        </div>
      </div>
      <small className="muted" style={{ display: 'block', marginBottom: '.6rem' }}>
        {f.mode === 'retrospective'
          ? tx('Die Entrepreneur:in erhält keine Benachrichtigungen. Zustimmungen und Matches hält die Koordination stellvertretend fest.',
            'The entrepreneur receives no notifications. The coordination team records consents and matches on their behalf.')
          : tx('Die Entrepreneur:in wird benachrichtigt und wirkt in den Schritten mit (Profil, Zustimmung zum Supportplan, Bestätigung des Matches).',
            'The entrepreneur is notified and takes part in the steps (profile, consent to the support plan, confirmation of the match).')}
      </small>
      <div className="field">
        <label>{tx('Anliegen der Entrepreneur:in', 'The entrepreneur’s concern')}</label>
        <textarea value={f.motivation} onChange={(e) => setF({ ...f, motivation: e.target.value })} required />
      </div>
      <div className="flex gap-sm">
        <button className="btn-gold" type="submit">{tx('Fall eröffnen', 'Open case')}</button>
        <button className="btn-outline" type="button" onClick={onCancel}>{tx('Abbrechen', 'Cancel')}</button>
      </div>
      {error && <div className="error">{error}</div>}
    </form>
  );
}

export default function Journey() {
  const { user } = useAuth();
  useI18n();
  const nav = useNavigate();
  const tx = trx;
  const [cases, setCases] = useState<CaseListItem[] | null>(null);
  const [motivation, setMotivation] = useState('');
  const [error, setError] = useState('');
  const [showClosed, setShowClosed] = useState(false);
  const [opening, setOpening] = useState(false);

  useEffect(() => {
    api.get<{ cases: CaseListItem[] }>('/journey/cases').then((r) => setCases(r.cases));
  }, []);

  async function apply(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      const r = await api.post<{ case: { id: number } }>('/journey/cases', { motivation });
      nav(`/journey/${r.case.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    }
  }

  if (!cases) return <Spinner />;

  const coordinator = user!.role === 'admin' || !!user!.can_coordinate;
  const head = (
    <div className="page-head flex items-center">
      <div>
        <h1>Support Journey</h1>
        <p>{tx(
          'Begleitete Unterstützung in acht Schritten: erst Bedarf klären, dann gezielt vermitteln und Fortschritt überprüfen.',
          'Guided support in eight steps: clarify the need first, then connect in a targeted way and review progress.'
        )}</p>
      </div>
      {coordinator && !opening && <button className="btn-gold right" onClick={() => setOpening(true)}>+ {tx('Fall eröffnen', 'Open case')}</button>}
    </div>
  );

  // --- Programmkoordination: Board nach Schritten ---------------------------
  if (coordinator) {
    const active = cases.filter((c) => c.step !== 'closed');
    const closed = cases.filter((c) => c.step === 'closed');
    return (
      <div>
        {head}
        {opening && <OpenCaseForm onCancel={() => setOpening(false)} />}
        <div className={opening ? 'mt' : ''}><JourneyGuide defaultOpen={cases.length === 0 && !opening} /></div>
        {cases.length === 0 && !opening && (
          <div className="card mt">
            <h3>{tx('Noch keine Fälle', 'No cases yet')}</h3>
            <p className="muted">{tx(
              'Tipp für den Einstieg: Eröffne einen rückblickenden Fall für eine Entrepreneur:in, die stars bereits begleitet, und vollziehe die bisherige Begleitung Schritt für Schritt nach.',
              'Tip for getting started: open a retrospective case for an entrepreneur whom stars already supports and retrace the support so far, step by step.'
            )}</p>
            <button className="btn-gold" onClick={() => setOpening(true)}>+ {tx('Fall eröffnen', 'Open case')}</button>
          </div>
        )}
        <div className="board mt">
          {STEP_ORDER.map((s, i) => {
            const list = active.filter((c) => c.step === s);
            return (
              <div key={s} className="board-col">
                <div className="board-head">
                  <b>{i + 1} · {lx(STEP_LABEL[s])}</b>
                  <span className="badge right">{list.length}</span>
                </div>
                <small className="muted" style={{ display: 'block', marginBottom: '.4rem' }}>{lx(STEP_OUTPUT[s])}</small>
                {list.map((c) => <CaseCard key={c.id} c={c} />)}
              </div>
            );
          })}
        </div>
        <div className="card mt">
          <div className="flex items-center">
            <h3 style={{ margin: 0 }}>{tx('Abgeschlossen', 'Closed')} ({closed.length})</h3>
            <button className="btn-ghost btn-sm right" onClick={() => setShowClosed((s) => !s)}>{showClosed ? '▲' : '▼'}</button>
          </div>
          {showClosed && <div className="grid grid-2 mt-sm">{closed.map((c) => <CaseCard key={c.id} c={c} />)}</div>}
        </div>
      </div>
    );
  }

  // --- Entrepreneur -------------------------------------------------------
  if (user!.role === 'entrepreneur') {
    const open = cases.find((c) => c.step !== 'closed');
    return (
      <div>
        {head}
        {open ? (
          <div className="card">
            <div className="flex items-center gap-sm">
              <h3 style={{ margin: 0 }}>{tx('Mein Fall', 'My case')}</h3>
              <span className="right"><StepBadge step={open.step} /></span>
            </div>
            <Stepper step={open.step} skipped={open.skipped} />
            <p className="muted">{tx('Nächster Output', 'Next output')}: {lx(STEP_OUTPUT[open.step])}</p>
            <Link className="btn btn-gold" to={`/journey/${open.id}`}>{tx('Fall öffnen', 'Open case')}</Link>{' '}
            <Link className="btn btn-outline" to="/journey/profile">{tx('Mein EEM-Profil', 'My EEM profile')}</Link>
          </div>
        ) : (
          <form className="card" onSubmit={apply}>
            <h3>{tx('Aufnahme beantragen', 'Apply for intake')}</h3>
            <p className="muted">{tx(
              'Beschreibe kurz dein Anliegen. stars prüft die Aufnahme und klärt mit dir Umfang, Dauer und gegenseitige Erwartungen.',
              'Briefly describe your concern. stars reviews the intake and clarifies scope, duration and mutual expectations with you.'
            )}</p>
            <div className="field">
              <label>{tx('Mein Anliegen', 'My concern')}</label>
              <textarea value={motivation} onChange={(e) => setMotivation(e.target.value)} required />
            </div>
            <button className="btn-gold" type="submit">{tx('Antrag senden', 'Submit application')}</button>
            {error && <div className="error">{error}</div>}
          </form>
        )}
        <div className="mt"><JourneyGuide /></div>
        <div className="card mt">
          <h3>{tx('Community first', 'Community first')}</h3>
          <p className="muted" style={{ margin: 0 }}>{tx(
            'Viele Fragen lösen sich am schnellsten im Austausch mit anderen Entrepreneurs und Alumni. Die Support Journey ist für priorisierte Bedarfe gedacht, die eine gezielte Begleitung brauchen.',
            'Many questions are solved fastest in exchange with other entrepreneurs and alumni. The Support Journey is meant for prioritised needs that require targeted support.'
          )}</p>
          <Link className="btn btn-outline mt-sm" to="/communities">{tx('Zu den Communities', 'Go to communities')}</Link>
        </div>
        {cases.filter((c) => c.step === 'closed').length > 0 && (
          <div className="card mt">
            <h3>{tx('Abgeschlossene Fälle', 'Closed cases')}</h3>
            {cases.filter((c) => c.step === 'closed').map((c) => <CaseCard key={c.id} c={c} />)}
          </div>
        )}
      </div>
    );
  }

  // --- Unterstuetzer:in ----------------------------------------------------
  if (user!.role === 'mentor') {
    return (
      <div>
        {head}
        {cases.length === 0 && (
          <div className="card"><p className="muted" style={{ margin: 0 }}>{tx(
            'Noch keine Anfragen. stars lädt dich ein, wenn dein Profil zu einem Matching Brief passt. Halte Rollen und Kapazität im Profil aktuell.',
            'No requests yet. stars invites you when your profile fits a matching brief. Keep roles and capacity up to date in your profile.'
          )}</p><Link className="btn btn-outline mt-sm" to="/profile">{tx('Profil', 'Profile')}</Link></div>
        )}
        <div className="grid grid-2">{cases.map((c) => <CaseCard key={c.id} c={c} />)}</div>
        <div className="mt"><JourneyGuide /></div>
      </div>
    );
  }

  // --- Projektteam ohne Koordinationsrecht -----------------------------------
  return (
    <div>
      {head}
      <div className="notice">{tx(
        'Um Fälle zu eröffnen und zu führen, brauchst du das Koordinationsrecht. Die stars-Administration erteilt es unter «Registrierungen».',
        'To open and run cases you need the coordination right. The stars administration grants it under “Registrations”.'
      )}</div>
      <div className="mt"><JourneyGuide defaultOpen /></div>
    </div>
  );
}
