// Freigabe neuer Registrierungen durch stars (Administration).
import { useEffect, useState } from 'react';
import { api } from '../api';
import { useI18n, lx, trx } from '../i18n';
import { Avatar, Spinner, timeAgo, useFocusTarget } from '../components';
import type { Role } from '../types';

interface Account {
  id: number;
  email: string;
  name: string;
  role: Role;
  country: string | null;
  headline: string | null;
  signup_note: string | null;
  status: 'pending' | 'active' | 'rejected';
  created_at: string;
  reviewed_at: string | null;
  can_view_analytics: number;
  can_coordinate: number;
}

const STATUS: Record<Account['status'], { de: string; en: string; cls: string }> = {
  pending: { de: 'wartet auf Freigabe', en: 'awaiting approval', cls: 'badge-gold' },
  active: { de: 'aktiv', en: 'active', cls: 'badge-resolved' },
  rejected: { de: 'abgelehnt / gesperrt', en: 'rejected / blocked', cls: 'badge-open' },
};

export default function Registrations() {
  const { locale, t } = useI18n();
  const tx = trx;
  const [users, setUsers] = useState<Account[] | null>(null);
  const [roles, setRoles] = useState<Record<number, Role>>({});
  const [filter, setFilter] = useState('');
  const [link, setLink] = useState<{ id: number; url: string; copied: boolean } | null>(null);

  // Link zum Zuruecksetzen des Passworts erzeugen, falls die Person keine E-Mail erhaelt.
  async function resetLink(u: Account) {
    const r = await api.post<{ url: string }>(`/users/${u.id}/reset-link`);
    let copied = false;
    try { await navigator.clipboard.writeText(r.url); copied = true; } catch { /* Link wird angezeigt */ }
    setLink({ id: u.id, url: r.url, copied });
  }

  const load = async () => setUsers((await api.get<{ users: Account[] }>('/users')).users);
  useEffect(() => { load(); }, []);
  useFocusTarget(users);

  async function setStatus(u: Account, status: Account['status']) {
    await api.post(`/users/${u.id}/status`, { status, role: roles[u.id] ?? u.role });
    load();
  }

  if (!users) return <Spinner />;
  const pending = users.filter((u) => u.status === 'pending');
  const q = filter.trim().toLowerCase();
  const others = users
    .filter((u) => u.status !== 'pending' && u.role !== 'admin')
    .filter((u) => !q || `${u.name} ${u.email} ${u.country ?? ''}`.toLowerCase().includes(q));

  return (
    <div>
      <div className="page-head">
        <h1>{tx('Registrierungen', 'Registrations')}</h1>
        <p>{tx(
          'Neue Konten können die Plattform erst nutzen, wenn stars sie freigibt. So bleibt die Plattform auf Personen beschränkt, die am Projekt beteiligt sind: Entrepreneurs, Alumni, Fachpersonen und das Projektteam.',
          'New accounts can use the platform only after stars approves them. This keeps the platform limited to people involved in the project: entrepreneurs, alumni, experts and the project team.'
        )}</p>
      </div>

      <div className="card">
        <h3>{tx('Zur Freigabe', 'Awaiting approval')} ({pending.length})</h3>
        {pending.length === 0 && <p className="muted">{tx('Keine offenen Registrierungen.', 'No pending registrations.')}</p>}
        {pending.map((u) => (
          <div key={u.id} className="list-item" data-focus={u.id}>
            <Avatar name={u.name} size="sm" />
            <div className="grow">
              <b>{u.name}</b> <small className="muted">{u.email} · {timeAgo(u.created_at, locale)}</small>
              <div className="muted">{[u.country, u.headline].filter(Boolean).join(' · ')}</div>
              {u.signup_note && <div>«{u.signup_note}»</div>}
            </div>
            <div className="flex gap-sm wrap items-center" style={{ justifyContent: 'flex-end' }}>
              <select style={{ width: 'auto' }} value={roles[u.id] ?? u.role} onChange={(e) => setRoles({ ...roles, [u.id]: e.target.value as Role })} aria-label={tx('Rolle', 'Role')}>
                <option value="entrepreneur">{t('role.entrepreneur')}</option>
                <option value="mentor">{t('role.mentor')}</option>
                <option value="team">{t('role.team')}</option>
              </select>
              <button className="btn-gold btn-sm" onClick={() => setStatus(u, 'active')}>{tx('Freigeben', 'Approve')}</button>
              <button className="btn-outline btn-sm" onClick={() => setStatus(u, 'rejected')}>{tx('Ablehnen', 'Reject')}</button>
            </div>
          </div>
        ))}
      </div>

      <div className="card mt">
        <div className="flex items-center gap-sm">
          <h3 style={{ margin: 0 }}>{tx('Alle Konten', 'All accounts')} ({others.length})</h3>
          <input className="right" style={{ maxWidth: 260 }} value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={tx('Suchen …', 'Search …')} />
        </div>
        {others.map((u) => (
          <div key={u.id} className="list-item" data-focus={u.id} style={{ flexWrap: 'wrap', alignItems: 'center' }}>
            <Avatar name={u.name} size="sm" />
            <div className="grow">
              <b>{u.name}</b> <small className="muted">{u.email}</small>
              <div className="muted">{[u.country, u.signup_note].filter(Boolean).join(' · ')}</div>
            </div>
            <select style={{ width: 'auto' }} value={u.role} aria-label={tx('Rolle', 'Role')}
              onChange={async (e) => { await api.post(`/users/${u.id}/status`, { status: u.status, role: e.target.value }); load(); }}>
              <option value="entrepreneur">{t('role.entrepreneur')}</option>
              <option value="mentor">{t('role.mentor')}</option>
              <option value="team">{t('role.team')}</option>
            </select>
            {u.status === 'active' && (
              <button className={u.can_coordinate ? 'btn-gold btn-sm' : 'btn-outline btn-sm'} aria-pressed={!!u.can_coordinate}
                title={tx('Koordinationsrecht: Support Journeys führen und Communities verwalten (ohne Admin-Rechte)', 'Coordination right: run Support Journeys and manage communities (without admin rights)')}
                onClick={async () => { await api.post(`/users/${u.id}/coordinate`, { enabled: !u.can_coordinate }); load(); }}>
                ➜ {u.can_coordinate ? tx('Koordination', 'Coordinator') : tx('Koordination freigeben', 'Grant coordination')}
              </button>
            )}
            {u.status === 'active' && (
              <button className={u.can_view_analytics ? 'btn-gold btn-sm' : 'btn-outline btn-sm'} aria-pressed={!!u.can_view_analytics}
                title={tx('Lesezugriff auf das KPI-Dashboard (ohne Admin-Rechte)', 'Read access to the KPI dashboard (without admin rights)')}
                onClick={async () => { await api.post(`/users/${u.id}/analytics`, { enabled: !u.can_view_analytics }); load(); }}>
                📊 {u.can_view_analytics ? tx('Dashboard-Zugriff', 'Dashboard access') : tx('Dashboard freigeben', 'Grant dashboard')}
              </button>
            )}
            <span className={`badge ${STATUS[u.status].cls}`} style={{ alignSelf: 'center' }}>{lx(STATUS[u.status])}</span>
            {u.status === 'active'
              ? <button className="btn-ghost btn-sm" onClick={() => setStatus(u, 'rejected')}>{tx('Sperren', 'Block')}</button>
              : <button className="btn-outline btn-sm" onClick={() => setStatus(u, 'active')}>{tx('Freigeben', 'Approve')}</button>}
            {u.status !== 'rejected' && (
              <button className="icon-btn" title={tx('Link zum Zurücksetzen des Passworts erzeugen', 'Create a password reset link')}
                aria-label={tx('Link zum Zurücksetzen des Passworts erzeugen', 'Create a password reset link')} onClick={() => resetLink(u)}>🔑</button>
            )}
            <button className="icon-btn" title={tx('Konto löschen', 'Delete account')} aria-label={tx('Konto löschen', 'Delete account')}
              onClick={async () => {
                if (!window.confirm(`${tx('Konto und alle Inhalte dieser Person endgültig löschen?', 'Permanently delete this account and all of this person’s content?')}\n${u.name} (${u.email})`)) return;
                await api.del(`/users/${u.id}`); load();
              }}>🗑</button>
            {link?.id === u.id && (
              <div className="notice" style={{ flexBasis: '100%' }}>
                <b>{tx('Link zum Zurücksetzen des Passworts', 'Password reset link')}</b>{link.copied ? ` – ${tx('in die Zwischenablage kopiert', 'copied to the clipboard')}` : ''}<br />
                {tx('24 Stunden gültig, einmal verwendbar. Gib ihn nur dieser Person weiter (z. B. per E-Mail oder WhatsApp).',
                  'Valid for 24 hours, usable once. Pass it on to this person only (e.g. by email or WhatsApp).')}
                <input readOnly value={link.url} onFocus={(e) => e.target.select()} style={{ marginTop: '.4rem' }} />
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
