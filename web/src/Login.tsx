import { useState, type FormEvent } from 'react';
import { api, type User } from './api';
import { Icon } from './icons';

export function Login({ onLogin }: { onLogin: (u: User) => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      onLogin(await api.login(username, password));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-page">
      <aside className="login-hero">
        <div className="brand">
          <span className="logo">
            <Icon name="logo" size={22} />
          </span>
          <span className="brand-name">Asset Status</span>
        </div>
        <div>
          <h2>Know which assets need attention, before they fail.</h2>
          <p>Vehicles, generators and radios in one view, rated OK, Warning or Critical by configurable rules.</p>
        </div>
        <ul className="hero-stats">
          <li>
            <span className="dot ok" /> OK
          </li>
          <li>
            <span className="dot warning" /> Warning
          </li>
          <li>
            <span className="dot critical" /> Critical
          </li>
        </ul>
      </aside>

      <form className="login-card" onSubmit={submit}>
        <h1>Sign in</h1>
        <p className="muted">Use your viewer or operator account.</p>
        <label>
          Username
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required autoFocus />
        </label>
        <label>
          Password
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        </label>
        {error && (
          <div className="alert" role="alert">
            {error}
          </div>
        )}
        <button className="primary block" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </div>
  );
}
