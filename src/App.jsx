
import React, { useEffect, useState } from 'react';
import { supabase } from './supabase';
import './style.css';

export default function App() {
  const [mode, setMode] = useState('signup');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [adult, setAdult] = useState(false);
  const [user, setUser] = useState(null);
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setUser(data.session?.user ?? null);
    });

    const { data } = supabase.auth.onAuthStateChange(
      (_event, session) => setUser(session?.user ?? null)
    );

    return () => data.subscription.unsubscribe();
  }, []);

  async function handleSubmit(e) {
    e.preventDefault();
    setMessage('');
    setLoading(true);

    try {
      if (mode === 'signup') {
        if (!adult) throw new Error('You must confirm that you are 18 or older.');

        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: { full_name: name }
          }
        });

        if (error) throw error;

        setMessage(
          data.session
            ? 'Welcome to ENCOUNTRA!'
            : 'Check your email to confirm your account.'
        );
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email,
          password
        });

        if (error) throw error;
        setMessage('Welcome back!');
      }
    } catch (error) {
      setMessage(error.message);
    } finally {
      setLoading(false);
    }
  }

  async function logout() {
    await supabase.auth.signOut();
    setMessage('You have signed out.');
  }

  if (user) {
    return (
      <main className="app">
        <h1>ENCOUNTRA</h1>
        <p>Welcome to your new beginning.</p>
        <p>{user.email}</p>
        <button onClick={logout}>Log out</button>
      </main>
    );
  }

  return (
    <main className="app">
      <section className="auth-card">
        <h1>ENCOUNTRA</h1>
        <p>Meet beyond chance.</p>

        <div className="auth-tabs">
          <button onClick={() => setMode('signup')}>
            Create account
          </button>
          <button onClick={() => setMode('login')}>
            Log in
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          {mode === 'signup' && (
            <input
              placeholder="Your full name"
              value={name}
              onChange={e => setName(e.target.value)}
              required
            />
          )}

          <input
            type="email"
            placeholder="Email address"
            value={email}
            onChange={e => setEmail(e.target.value)}
            required
          />

          <input
            type="password"
            placeholder="Password (minimum 8 characters)"
            value={password}
            onChange={e => setPassword(e.target.value)}
            minLength={8}
            required
          />

          {mode === 'signup' && (
            <label>
              <input
                type="checkbox"
                checked={adult}
                onChange={e => setAdult(e.target.checked)}
              />
              I confirm that I am 18 or older.
            </label>
          )}

          <button type="submit" disabled={loading}>
            {loading
              ? 'Please wait...'
              : mode === 'signup'
                ? 'Create my account'
                : 'Log in'}
          </button>
        </form>

        {message && <p>{message}</p>}

        <p>Real connections. Meaningful beginnings.</p>
      </section>
    </main>
  );
}
