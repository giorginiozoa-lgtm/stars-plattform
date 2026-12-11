import { useEffect, useState } from 'react';
import { useAuth } from '../auth';
import { api, ApiError } from '../api';
import { useI18n, trx } from '../i18n';
import { LanguageToggle } from '../components';
import { isDemo } from '../config';
import { STARS_LOGO, PLATFORM_NAME } from '../brand';

export const MIN_PASSWORD = 8;

// resetToken: Die Seite wurde ueber einen Link «Passwort zuruecksetzen»
// (/?reset=<token>) geoeffnet; onResetDone raeumt die Adresse wieder auf.
export default function AuthScreen({ resetToken, onResetDone }: { resetToken?: string | null; onResetDone?: () => void } = {}) {
  const { t } = useI18n();
  const tx = trx;
  const { login, register } = useAuth();
  const [mode, setMode] = useState<'login' | 'register' | 'forgot' | 'reset'>(resetToken ? 'reset' : 'login');
  const [password2, setPassword2] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState('');
  const [form, setForm] = useState({
    email: '', password: '', name: '', role: 'entrepreneur', country: '', headline: '', signup_note: '',
  });

  const set = (k: string) => (e: any) => setForm({ ...form, [k]: e.target.value });

  function go(m: typeof mode) {
    setMode(m);
    setError('');
    setInfo('');
  }
  function leaveReset() {
    onResetDone?.();
    setPassword2('');
    setForm((f) => ({ ...f, password: '' }));
  }

  // Abgelaufene oder schon benutzte Links sofort melden, nicht erst nach dem Absenden.
  useEffect(() => {
    if (!resetToken) return;
    api.get<{ valid: boolean }>(`/auth/reset/${encodeURIComponent(resetToken)}`).then((r) => {
      if (r.valid) return;
      leaveReset();
      setMode('forgot');
      setError(tx('Dieser Link ist ungültig oder abgelaufen. Bitte fordere einen neuen an.', 'This link is invalid or has expired. Please request a new one.'));
    }).catch(() => { /* Pruefung folgt beim Absenden */ });
  }, [resetToken]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setInfo('');
    setBusy(true);
    try {
      if (mode === 'login') await login(form.email, form.password);
      else if (mode === 'forgot') {
        const r = await api.post<{ mail: boolean }>('/auth/forgot', { email: form.email });
        setInfo(r.mail
          ? tx('Falls zu dieser Adresse ein Konto besteht, haben wir dir einen Link zum Zurücksetzen geschickt. Er ist 60 Minuten gültig. Bitte prüfe auch den Spam-Ordner.',
            'If an account exists for this address, we have sent you a reset link. It is valid for 60 minutes. Please check your spam folder too.')
          : tx('Auf diesem Server ist der E-Mail-Versand noch nicht eingerichtet. Falls zu dieser Adresse ein Konto besteht, wurde die stars-Administration informiert und schickt dir einen Link zum Zurücksetzen.',
            'Email delivery is not set up on this server yet. If an account exists for this address, the stars administration has been informed and will send you a reset link.'));
        setMode('login');
      } else if (mode === 'reset') {
        if (form.password.length < MIN_PASSWORD) throw new Error(tx('Das Passwort muss mindestens 8 Zeichen lang sein.', 'The password must be at least 8 characters long.'));
        if (form.password !== password2) throw new Error(tx('Die beiden Passwörter stimmen nicht überein.', 'The two passwords do not match.'));
        try {
          await api.post('/auth/reset', { token: resetToken, password: form.password });
        } catch (err) {
          if (err instanceof ApiError && err.data?.code === 'invalid_token') {
            leaveReset();
            setMode('forgot');
            throw new Error(tx('Dieser Link ist ungültig oder abgelaufen. Bitte fordere einen neuen an.', 'This link is invalid or has expired. Please request a new one.'));
          }
          throw err;
        }
        leaveReset();
        setInfo(tx('Dein Passwort ist geändert. Du kannst dich jetzt anmelden.', 'Your password has been changed. You can now log in.'));
        setMode('login');
      } else {
        const r = await register(form);
        if (r.pending) {
          setInfo(t('auth.pendingInfo'));
          setMode('login');
          setForm({ ...form, password: '' });
        }
      }
    } catch (err: any) {
      setError(err.message || 'Fehler');
    } finally {
      setBusy(false);
    }
  }

  function demo(email: string) {
    setForm({ ...form, email, password: 'stars1234' });
    setMode('login');
  }

  return (
    <div className="auth-wrap">
      <div className="auth-hero">
        <h1>{PLATFORM_NAME}</h1>
        <p>{t('app.tagline')}</p>
        <ul>
          <li>{trx('Support Journey: vom Bedarf zur passenden Begleitung', 'Support Journey: from need to the right support')}</li>
          <li>{trx('Communities of Practice mit Entrepreneurs und Alumni', 'Communities of practice with entrepreneurs and alumni')}</li>
          <li>{trx('Persönliche Vorstellungen im stars-Netzwerk', 'Personal introductions within the stars network')}</li>
          <li>{trx('Foren, Expertenfragen und Microlearning', 'Forums, expert questions and microlearning')}</li>
        </ul>
      </div>

      <div className="auth-form">
        <div className="auth-lang"><LanguageToggle /></div>
        <form className="card" onSubmit={submit}>
          <img className="auth-logo" src={STARS_LOGO} alt="stars – for Leaders of the Next Generation" width={170} height={76} />
          <h2>{mode === 'login' ? t('auth.welcome') : mode === 'register' ? t('auth.createAccount')
            : mode === 'forgot' ? tx('Passwort vergessen', 'Forgot password') : tx('Neues Passwort wählen', 'Choose a new password')}</h2>
          {mode === 'forgot' && (
            <p className="muted">{tx('Gib die E-Mail-Adresse deines Kontos ein. Wir schicken dir einen Link, mit dem du ein neues Passwort wählen kannst.',
              'Enter the email address of your account. We will send you a link to choose a new password.')}</p>
          )}

          {mode === 'register' && (
            <>
              <div className="field">
                <label>{t('auth.name')}</label>
                <input value={form.name} onChange={set('name')} required />
              </div>
              <div className="field">
                <label>{t('auth.role')}</label>
                <select value={form.role} onChange={set('role')}>
                  <option value="entrepreneur">{t('auth.role.entrepreneur')}</option>
                  <option value="mentor">{t('auth.role.mentor')}</option>
                  <option value="team">{t('auth.role.team')}</option>
                </select>
              </div>
              <div className="row">
                <div className="field">
                  <label>{t('auth.country')} <small>({t('common.optional')})</small></label>
                  <input value={form.country} onChange={set('country')} />
                </div>
                <div className="field">
                  <label>{t('auth.headline')} <small>({t('common.optional')})</small></label>
                  <input value={form.headline} onChange={set('headline')} />
                </div>
              </div>
              <div className="field">
                <label>{t('auth.signupNote')}</label>
                <textarea rows={2} value={form.signup_note} onChange={set('signup_note')} required placeholder={t('auth.signupNoteHint')} />
              </div>
            </>
          )}

          {mode !== 'reset' && (
            <div className="field">
              <label>{t('auth.email')}</label>
              <input type="email" value={form.email} onChange={set('email')} required autoComplete="email" />
            </div>
          )}
          {mode !== 'forgot' && (
            <div className="field">
              <label>{mode === 'reset' ? tx('Neues Passwort', 'New password') : t('auth.password')}</label>
              <input type="password" value={form.password} onChange={set('password')} required
                minLength={mode === 'login' ? undefined : MIN_PASSWORD}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
              {mode !== 'login' && <small className="muted">{tx('Mindestens 8 Zeichen.', 'At least 8 characters.')}</small>}
            </div>
          )}
          {mode === 'reset' && (
            <div className="field">
              <label>{tx('Neues Passwort wiederholen', 'Repeat new password')}</label>
              <input type="password" value={password2} onChange={(e) => setPassword2(e.target.value)} required autoComplete="new-password" />
            </div>
          )}

          {info && <div className="notice">{info}</div>}
          {error && <div className="error">{error}</div>}

          <button className="btn-gold btn-block" disabled={busy} type="submit">
            {mode === 'login' ? t('auth.login') : mode === 'register' ? t('auth.register')
              : mode === 'forgot' ? tx('Link anfordern', 'Send reset link') : tx('Passwort speichern', 'Save password')}
          </button>

          {mode === 'login' && (
            <p style={{ textAlign: 'center', margin: '.8rem 0 0' }}>
              <a href="#" onClick={(e) => { e.preventDefault(); go('forgot'); }}>{tx('Passwort vergessen?', 'Forgot your password?')}</a>
            </p>
          )}
          <p className="mt-sm" style={{ textAlign: 'center', margin: '.8rem 0 0' }}>
            {mode === 'forgot' || mode === 'reset' ? (
              <a href="#" onClick={(e) => { e.preventDefault(); if (mode === 'reset') leaveReset(); go('login'); }}>{tx('Zurück zur Anmeldung', 'Back to login')}</a>
            ) : (
              <a href="#" onClick={(e) => { e.preventDefault(); go(mode === 'login' ? 'register' : 'login'); }}>
                {mode === 'login' ? t('auth.noAccount') + ' ' + t('auth.register') : t('auth.hasAccount') + ' ' + t('auth.login')}
              </a>
            )}
          </p>

          {/* Demo-Zugaenge nur lokal und in der Browser-Demo, nie auf dem echten Server */}
          {mode === 'login' && (import.meta.env.DEV || isDemo()) && (
            <div className="notice mt">
              <b>{t('auth.demoHint')}</b>
              <div className="mt-sm flex wrap gap-sm">
                <button type="button" className="btn-sm btn-outline" onClick={() => demo('admin@the-stars.ch')}>Admin</button>
                <button type="button" className="btn-sm btn-outline" onClick={() => demo('anna.keller@example.com')}>Mentor:in</button>
                <button type="button" className="btn-sm btn-outline" onClick={() => demo('amara.okafor@example.com')}>Entrepreneur:in</button>
                <button type="button" className="btn-sm btn-outline" onClick={() => demo('bcp.team@example.com')}>{t('role.team')}</button>
              </div>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
