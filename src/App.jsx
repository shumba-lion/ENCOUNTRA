
import React, { useEffect, useState } from 'react';
import { supabase } from './supabase';
import './style.css';

export default function App() {
  const [mode, setMode] = useState('signup');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [age, setAge] = useState('');
  const [intent, setIntent] = useState('');
  const [adult, setAdult] = useState(false);
  const [user, setUser] = useState(null);
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let mounted = true;

    supabase.auth.getSession().then(({ data, error }) => {
      if (!mounted) return;
      if (error) setMessage(error.message);
      setUser(data.session?.user ?? null);
    });

    const { data } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        if (mounted) setUser(session?.user ?? null);
      }
    );

    return () => {
      mounted = false;
      data.subscription.unsubscribe();
    };
  }, []);

  function changeMode(nextMode) {
    setMode(nextMode);
    setMessage('');
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setMessage('');

    if (mode === 'signup') {
      const parsedAge = Number(age);

      if (!adult) {
        setMessage(
          'You must confirm that you are 18 or older to create an account.'
        );
        return;
      }

      if (
        !Number.isInteger(parsedAge) ||
        parsedAge < 18 ||
        parsedAge > 120
      ) {
        setMessage('Please enter a valid age between 18 and 120.');
        return;
      }

      if (!name.trim()) {
        setMessage('Please enter your display name.');
        return;
      }

      if (!intent) {
        setMessage('Please choose what you are looking for.');
        return;
      }
    }

    setLoading(true);

    try {
      if (mode === 'signup') {
        // Exact metadata keys expected by public.handle_new_user().
        // The database independently enforces the adult-only requirement.

        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo: 'https://encountra.netlify.app',
            data: {
              display_name: name.trim(),
              age: age,
              intent: intent
            }
          }
        });

        if (error) throw error;

        setMessage(
          data.session
            ? 'Welcome to ENCOUNTRA!'
            : 'Account created. Check your email to confirm your address.'
        );
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password
        });

        if (error) throw error;

        setMessage('Welcome back!');
      }
    } catch (error) {
      setMessage(
        error.message || 'Something went wrong. Please try again.'
      );
    } finally {
      setLoading(false);
    }
  }

  async function logout() {
    setLoading(true);

    const { error } = await supabase.auth.signOut();

    setMessage(
      error ? error.message : 'You have signed out.'
    );

    setLoading(false);
  }

  if (user) {
    return (
      <main className="page-shell">
        <section
          className="auth-card signed-in-card"
          aria-labelledby="welcome-title"
        >
          <div className="brand-mark" aria-hidden="true">E</div>

          <p className="eyebrow">MEET BEYOND CHANCE</p>

          <h1 id="welcome-title" className="brand-name">
            ENCOUNTRA
          </h1>

          <p className="intro-copy">
            Welcome to your new beginning.
          </p>

          <p className="signed-in-email">{user.email}</p>

          <button
            className="primary-button"
            type="button"
            onClick={logout}
            disabled={loading}
          >
            {loading ? 'Please wait…' : 'Log out'}
          </button>

          {message && (
            <p className="form-message" role="status">
              {message}
            </p>
          )}
        </section>
      </main>
    );
  }

  return (
    <main className="page-shell">
      <div className="ambient ambient-one" aria-hidden="true" />
      <div className="ambient ambient-two" aria-hidden="true" />

      <section className="auth-card" aria-labelledby="page-title">
        <header className="brand-header">
          <div className="brand-mark" aria-hidden="true">E</div>

          <p className="eyebrow">MEET BEYOND CHANCE</p>

          <h1 id="page-title" className="brand-name">
            ENCOUNTRA
          </h1>

          <p className="intro-copy">
            Meaningful connections begin with a hello.
          </p>
        </header>

        <div
          className="auth-tabs"
          role="group"
          aria-label="Choose an account action"
        >
          <button
            className={`tab-button ${mode === 'signup' ? 'active' : ''}`}
            type="button"
            aria-pressed={mode === 'signup'}
            onClick={() => changeMode('signup')}
          >
            Create account
          </button>

          <button
            className={`tab-button ${mode === 'login' ? 'active' : ''}`}
            type="button"
            aria-pressed={mode === 'login'}
            onClick={() => changeMode('login')}
          >
            Log in
          </button>
        </div>

        <form className="auth-form" onSubmit={handleSubmit}>
          {mode === 'signup' && (
            <>
              <div className="field-group">
                <label htmlFor="display-name">
                  Display name
                </label>

                <input
                  id="display-name"
                  name="display_name"
                  type="text"
                  autoComplete="nickname"
                  placeholder="How should people know you?"
                  value={name}
                  onChange={event => setName(event.target.value)}
                  maxLength={60}
                  required
                />
              </div>

              <div className="field-group">
                <label htmlFor="age">Age</label>

                <input
                  id="age"
                  name="age"
                  type="number"
                  inputMode="numeric"
                  min="18"
                  max="120"
                  step="1"
                  placeholder="You must be 18 or older"
                  value={age}
                  onChange={event => setAge(event.target.value)}
                  required
                />

                <span className="field-hint">
                  ENCOUNTRA is exclusively for adults aged 18+.
                </span>
              </div>

              <div className="field-group">
                <label htmlFor="intent">
                  What are you looking for?
                </label>

                <select
                  id="intent"
                  name="intent"
                  value={intent}
                  onChange={event => setIntent(event.target.value)}
                  required
                >
                  <option value="">Choose your intention</option>
                  <option value="Long-term relationship">
                    A long-term relationship
                  </option>
                  <option value="Meaningful dating">
                    Meaningful dating
                  </option>
                  <option value="Friendship first">
                    Friendship first
                  </option>
                  <option value="Still figuring it out">
                    Still figuring it out
                  </option>
                </select>
              </div>
            </>
          )}

          <div className="field-group">
            <label htmlFor="email">Email address</label>

            <input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              inputMode="email"
              placeholder="you@example.com"
              value={email}
              onChange={event => setEmail(event.target.value)}
              required
            />
          </div>

          <div className="field-group">
            <label htmlFor="password">Password</label>

            <input
              id="password"
              name="password"
              type="password"
              autoComplete={
                mode === 'signup'
                  ? 'new-password'
                  : 'current-password'
              }
              placeholder={
                mode === 'signup'
                  ? 'At least 8 characters'
                  : 'Enter your password'
              }
              value={password}
              onChange={event => setPassword(event.target.value)}
              minLength={mode === 'signup' ? 8 : undefined}
              required
            />

            {mode === 'signup' && (
              <span className="field-hint">
                Use at least 8 characters.
              </span>
            )}
          </div>

          {mode === 'signup' && (
            <label
              className="age-confirmation"
              htmlFor="adult-confirmation"
            >
              <input
                id="adult-confirmation"
                name="adult"
                type="checkbox"
                checked={adult}
                onChange={event => setAdult(event.target.checked)}
                required
              />

              <span>I confirm that I am 18 or older.</span>
            </label>
          )}

          <button
            className="primary-button"
            type="submit"
            disabled={loading}
          >
            {loading
              ? 'Please wait…'
              : mode === 'signup'
                ? 'Create my account'
                : 'Log in'}

            {!loading && <span aria-hidden="true">→</span>}
          </button>
        </form>

        {message && (
          <p
            className="form-message"
            role="status"
            aria-live="polite"
          >
            {message}
          </p>
        )}

        <footer className="card-footer">
          <span className="footer-line" />

          <p>Real connections. Meaningful beginnings.</p>

          <small>
            ENCOUNTRA is intended for adults aged 18 and over.
          </small>
        </footer>
      </section>

      <p className="page-caption">
        A little closer to something meaningful.
      </p>
    </main>
  );
}
