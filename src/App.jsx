import React, { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from './supabase';
import './style.css';

const PHOTO_BUCKET = 'profile-photos';
const INTENT_OPTIONS = [
  'Long-term relationship',
  'Meaningful dating',
  'Friendship first',
  'Still figuring it out'
];

function getErrorMessage(error, fallback) {
  return error?.message || fallback;
}

export default function App() {
  const [mode, setMode] = useState('signup');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [age, setAge] = useState('');
  const [intent, setIntent] = useState('');
  const [adult, setAdult] = useState(false);

  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [screen, setScreen] = useState('loading');
  const [profile, setProfile] = useState(null);
  const [members, setMembers] = useState([]);

  const [bio, setBio] = useState('');
  const [location, setLocation] = useState('');
  const [interests, setInterests] = useState('');
  const [photo, setPhoto] = useState(null);
  const [photoPreview, setPhotoPreview] = useState('');
  const [savedPhotoUrl, setSavedPhotoUrl] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);

  const photoInputRef = useRef(null);
  const screenRequestRef = useRef('automatic');
  const currentUserIdRef = useRef(null);

  const hydrateProfileForm = useCallback((row) => {
    setProfile(row);
    setName(row?.display_name || '');
    setAge(row?.age !== null && row?.age !== undefined ? String(row.age) : '');
    setIntent(row?.intent || '');
    setBio(row?.bio || '');
    setLocation(row?.location || '');
    setInterests(Array.isArray(row?.interests) ? row.interests.join(', ') : '');
    setPhoto(null);
    setPhotoPreview('');
    setSavedPhotoUrl('');
  }, []);

  const loadDiscover = useCallback(async (currentUserId) => {
    const { data, error } = await supabase
      .from('profiles')
      .select('id, display_name, age, intent, bio, avatar_url, location, interests, created_at')
      .neq('id', currentUserId)
      .order('created_at', { ascending: false })
      .limit(40);

    if (error) {
      setMessage(`Could not load members: ${error.message}`);
      setMembers([]);
      return;
    }

    const withPhotos = await Promise.all((data || []).map(async (member) => {
      if (!member.avatar_url) return { ...member, photoUrl: '' };

      const { data: signedData, error: signedError } = await supabase.storage
        .from(PHOTO_BUCKET)
        .createSignedUrl(member.avatar_url, 3600);

      if (signedError) return { ...member, photoUrl: '' };
      return { ...member, photoUrl: signedData?.signedUrl || '' };
    }));

    setMembers(withPhotos);
  }, []);

  const loadProfile = useCallback(async (currentUser, openEditor = false) => {
    if (!currentUser) return;

    // Remember the requested destination so a routine auth refresh cannot
    // accidentally replace the profile editor with the Discover screen.
    if (openEditor) screenRequestRef.current = 'profile';
    setScreen('loading');
    setMessage('');

    const { data, error } = await supabase
      .from('profiles')
      .select('id, display_name, age, intent, bio, avatar_url, location, interests')
      .eq('id', currentUser.id)
      .maybeSingle();

    if (error) {
      setMessage(`Could not load your profile: ${error.message}`);
      setScreen('profile');
      screenRequestRef.current = 'profile';
      return;
    }

    if (!data) {
      const metadata = currentUser.user_metadata || {};
      const emptyProfile = {
        id: currentUser.id,
        display_name: metadata.display_name || '',
        age: metadata.age || '',
        intent: metadata.intent || '',
        bio: '',
        location: '',
        avatar_url: '',
        interests: []
      };
      hydrateProfileForm(emptyProfile);
      setMessage('Let’s finish setting up your member profile.');
      setScreen('profile');
      screenRequestRef.current = 'profile';
      return;
    }

    hydrateProfileForm(data);

    if (data.avatar_url) {
      const { data: signedData } = await supabase.storage
        .from(PHOTO_BUCKET)
        .createSignedUrl(data.avatar_url, 3600);
      setSavedPhotoUrl(signedData?.signedUrl || '');
    }

    const isComplete = Boolean(
      data.display_name?.trim() &&
      Number(data.age) >= 18 &&
      data.bio?.trim() &&
      data.location?.trim()
    );

    const shouldOpenEditor = openEditor || screenRequestRef.current === 'profile';

    if (isComplete && !shouldOpenEditor) {
      screenRequestRef.current = 'discover';
      setScreen('discover');
      await loadDiscover(currentUser.id);
    } else {
      screenRequestRef.current = 'profile';
      setScreen('profile');
    }
  }, [hydrateProfileForm, loadDiscover]);

  useEffect(() => {
    let active = true;

    const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      const nextUser = session?.user || null;
      const nextId = nextUser?.id || null;

      // Ignore token refreshes and other auth events for the same account.
      // Updating user with a refreshed session object would rerun the profile
      // loader and could override the screen the member is currently viewing.
      if (nextId !== currentUserIdRef.current) {
        currentUserIdRef.current = nextId;
        setUser(nextUser);
      }

      if (!nextUser && event === 'SIGNED_OUT') {
        screenRequestRef.current = 'automatic';
        setProfile(null);
        setMembers([]);
        setScreen('auth');
        setMessage('');
      }
    });

    supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      if (error) setMessage(error.message);
      const sessionUser = data?.session?.user || null;
      currentUserIdRef.current = sessionUser?.id || null;
      setUser(sessionUser);
      setAuthReady(true);
      if (!sessionUser) setScreen('auth');
    }).catch((error) => {
      if (!active) return;
      setMessage(getErrorMessage(error, 'Unable to check your session.'));
      setAuthReady(true);
      setScreen('auth');
    });

    return () => {
      active = false;
      authListener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (authReady && user) {
      screenRequestRef.current = 'automatic';
      loadProfile(user, false);
    }
  }, [authReady, user, loadProfile]);

  useEffect(() => {
    return () => {
      if (photoPreview) URL.revokeObjectURL(photoPreview);
    };
  }, [photoPreview]);

  function changeMode(nextMode) {
    setMode(nextMode);
    setMessage('');
  }

  async function handleAuthSubmit(event) {
    event.preventDefault();
    setMessage('');

    if (mode === 'signup') {
      const parsedAge = Number(age);
      if (!adult) {
        setMessage('You must confirm that you are 18 or older to create an account.');
        return;
      }
      if (!Number.isInteger(parsedAge) || parsedAge < 18 || parsedAge > 120) {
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
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo: window.location.origin,
            data: {
              display_name: name.trim(),
              age: String(age),
              intent
            }
          }
        });
        if (error) throw error;
        setMessage(data.session
          ? 'Welcome to ENCOUNTRA. Let’s complete your profile.'
          : 'Account created. Check your email to confirm your address, then log in.');
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password
        });
        if (error) throw error;
      }
    } catch (error) {
      setMessage(getErrorMessage(error, 'Something went wrong. Please try again.'));
    } finally {
      setLoading(false);
    }
  }

  function handlePhotoChange(event) {
    const file = event.target.files?.[0];
    if (!file) return;

    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setMessage('Choose a JPG, PNG or WebP image.');
      event.target.value = '';
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setMessage('Please choose an image smaller than 5 MB.');
      event.target.value = '';
      return;
    }

    if (photoPreview) URL.revokeObjectURL(photoPreview);
    setPhoto(file);
    setPhotoPreview(URL.createObjectURL(file));
    setMessage('');
  }

  async function saveProfile(event) {
    event.preventDefault();
    if (!user) return;

    const parsedAge = Number(age);
    if (!Number.isInteger(parsedAge) || parsedAge < 18 || parsedAge > 120) {
      setMessage('Your profile must show a valid age of 18 or older.');
      return;
    }
    if (!name.trim() || !bio.trim() || !location.trim()) {
      setMessage('Please complete your display name, bio and city or town.');
      return;
    }

    setLoading(true);
    setMessage('');

    try {
      let avatarPath = profile?.avatar_url || null;

      if (photo) {
        const extensionByType = {
          'image/jpeg': 'jpg',
          'image/png': 'png',
          'image/webp': 'webp'
        };
        const extension = extensionByType[photo.type];
        avatarPath = `${user.id}/avatar.${extension}`;

        const { error: uploadError } = await supabase.storage
          .from(PHOTO_BUCKET)
          .upload(avatarPath, photo, {
            upsert: true,
            contentType: photo.type
          });
        if (uploadError) throw uploadError;
      }

      const interestList = interests
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean)
        .slice(0, 20);

      const updatePayload = {
        display_name: name.trim(),
        age: parsedAge,
        intent: intent || null,
        bio: bio.trim(),
        location: location.trim(),
        interests: interestList,
        avatar_url: avatarPath
      };

      const { data, error } = await supabase
        .from('profiles')
        .update(updatePayload)
        .eq('id', user.id)
        .select('id, display_name, age, intent, bio, avatar_url, location, interests')
        .maybeSingle();

      if (error) throw error;
      if (!data) {
        throw new Error('No profile row was updated. Check that your signup trigger created your profile and that your account can update its own row.');
      }

      hydrateProfileForm(data);
      if (data.avatar_url) {
        const { data: signedData } = await supabase.storage
          .from(PHOTO_BUCKET)
          .createSignedUrl(data.avatar_url, 3600);
        setSavedPhotoUrl(signedData?.signedUrl || '');
      }
      screenRequestRef.current = 'discover';
      setScreen('discover');
      setMessage('Your profile is saved. Welcome to Discover!');
      await loadDiscover(user.id);
    } catch (error) {
      setMessage(getErrorMessage(error, 'We could not save your profile.'));
    } finally {
      setLoading(false);
    }
  }

  async function handleLogout() {
    setLoading(true);
    const { error } = await supabase.auth.signOut();
    if (error) setMessage(error.message);
    setLoading(false);
  }

  async function openMyProfile() {
    if (!user || loading) return;
    screenRequestRef.current = 'profile';
    await loadProfile(user, true);
  }

  async function refreshMembers() {
    if (!user) return;
    setLoading(true);
    await loadDiscover(user.id);
    setLoading(false);
  }

  if (!authReady || screen === 'loading') {
    return (
      <main className="loading-screen">
        <div className="brand-mark">E</div>
        <p className="eyebrow">MEET BEYOND CHANCE</p>
        <h1 className="brand-name">ENCOUNTRA</h1>
        <p className="intro-copy">Preparing your experience…</p>
      </main>
    );
  }

  if (!user || screen === 'auth') {
    return (
      <main className="page-shell">
        <div className="ambient ambient-one" aria-hidden="true" />
        <div className="ambient ambient-two" aria-hidden="true" />
        <section className="auth-card" aria-labelledby="page-title">
          <header className="brand-header">
            <div className="brand-mark" aria-hidden="true">E</div>
            <p className="eyebrow">MEET BEYOND CHANCE</p>
            <h1 id="page-title" className="brand-name">ENCOUNTRA</h1>
            <p className="intro-copy">Meaningful connections begin with a hello.</p>
          </header>

          <div className="auth-tabs" role="group" aria-label="Choose an account action">
            <button className={`tab-button ${mode === 'signup' ? 'active' : ''}`} type="button" aria-pressed={mode === 'signup'} onClick={() => changeMode('signup')}>Create account</button>
            <button className={`tab-button ${mode === 'login' ? 'active' : ''}`} type="button" aria-pressed={mode === 'login'} onClick={() => changeMode('login')}>Log in</button>
          </div>

          <form className="auth-form" onSubmit={handleAuthSubmit}>
            {mode === 'signup' && (
              <>
                <div className="field-group">
                  <label htmlFor="display-name">Display name</label>
                  <input id="display-name" name="display_name" type="text" autoComplete="nickname" placeholder="How should people know you?" value={name} onChange={(event) => setName(event.target.value)} maxLength={60} required />
                </div>
                <div className="field-group">
                  <label htmlFor="age">Age</label>
                  <input id="age" name="age" type="number" inputMode="numeric" min="18" max="120" step="1" placeholder="You must be 18 or older" value={age} onChange={(event) => setAge(event.target.value)} required />
                  <span className="field-hint">ENCOUNTRA is exclusively for adults aged 18+.</span>
                </div>
                <div className="field-group">
                  <label htmlFor="intent">What are you looking for?</label>
                  <select id="intent" name="intent" value={intent} onChange={(event) => setIntent(event.target.value)} required>
                    <option value="">Choose your intention</option>
                    {INTENT_OPTIONS.map((option) => <option key={option} value={option}>{option === 'Long-term relationship' ? 'A long-term relationship' : option}</option>)}
                  </select>
                </div>
              </>
            )}

            <div className="field-group">
              <label htmlFor="email">Email address</label>
              <input id="email" name="email" type="email" autoComplete="email" inputMode="email" placeholder="you@example.com" value={email} onChange={(event) => setEmail(event.target.value)} required />
            </div>
            <div className="field-group">
              <label htmlFor="password">Password</label>
              <input id="password" name="password" type="password" autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} placeholder={mode === 'signup' ? 'At least 8 characters' : 'Enter your password'} value={password} onChange={(event) => setPassword(event.target.value)} minLength={mode === 'signup' ? 8 : undefined} required />
              {mode === 'signup' && <span className="field-hint">Use at least 8 characters.</span>}
            </div>
            {mode === 'signup' && (
              <label className="age-confirmation" htmlFor="adult-confirmation">
                <input id="adult-confirmation" name="adult" type="checkbox" checked={adult} onChange={(event) => setAdult(event.target.checked)} required />
                <span>I confirm that I am 18 or older.</span>
              </label>
            )}
            <button className="primary-button" type="submit" disabled={loading}>
              {loading ? 'Please wait…' : mode === 'signup' ? 'Create my account' : 'Log in'}
              {!loading && <span aria-hidden="true">→</span>}
            </button>
          </form>

          {message && <p className="form-message" role="status" aria-live="polite">{message}</p>}
          <footer className="card-footer">
            <span className="footer-line" />
            <p>Real connections. Meaningful beginnings.</p>
            <small>ENCOUNTRA is intended for adults aged 18 and over.</small>
          </footer>
        </section>
        <p className="page-caption">A little closer to something meaningful.</p>
      </main>
    );
  }

  if (screen === 'profile') {
    return (
      <main className="app-shell">
        <header className="app-header">
          <div className="header-brand">
            <div className="brand-mark small-mark">E</div>
            <div><p className="eyebrow">MEET BEYOND CHANCE</p><div className="app-brand">ENCOUNTRA</div></div>
          </div>
          <button className="text-button" type="button" onClick={handleLogout} disabled={loading}>Log out</button>
        </header>

        <section className="profile-panel">
          <p className="eyebrow">YOUR FIRST IMPRESSION</p>
          <h1 className="section-title">{profile ? 'Edit your profile' : 'Complete your profile'}</h1>
          <p className="section-copy">A little about you helps people get to know the real you.</p>

          <form className="profile-form" onSubmit={saveProfile}>
            <div className="photo-picker">
              <button className="photo-circle" type="button" onClick={() => photoInputRef.current?.click()} aria-label="Choose a profile photo">
                {photoPreview
                  ? <img src={photoPreview} alt="Selected profile preview" />
                  : savedPhotoUrl
                    ? <img src={savedPhotoUrl} alt="Your saved profile" />
                    : <span>{profile?.avatar_url ? 'Photo saved' : '＋'}</span>}
              </button>
              <div className="photo-copy">
                <strong>Profile photo</strong>
                <p className="field-hint">Add a clear photo. JPG, PNG or WebP, up to 5 MB.</p>
                <button className="text-button upload-button" type="button" onClick={() => photoInputRef.current?.click()}>Choose photo</button>
                <input ref={photoInputRef} className="visually-hidden" id="profile-photo" type="file" accept="image/jpeg,image/png,image/webp" onChange={handlePhotoChange} />
              </div>
            </div>

            <div className="field-group"><label htmlFor="profile-name">Display name</label><input id="profile-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={60} required /></div>
            <div className="field-group"><label htmlFor="profile-age">Age</label><input id="profile-age" type="number" min="18" max="120" step="1" inputMode="numeric" value={age} onChange={(event) => setAge(event.target.value)} required /><span className="field-hint">ENCOUNTRA is for adults aged 18 and over.</span></div>
            <div className="field-group">
              <label htmlFor="profile-intent">Relationship intention</label>
              <select id="profile-intent" value={intent} onChange={(event) => setIntent(event.target.value)}>
                <option value="">Choose your intention</option>
                {INTENT_OPTIONS.map((option) => <option key={option} value={option}>{option}</option>)}
              </select>
            </div>
            <div className="field-group"><label htmlFor="profile-bio">About you</label><textarea id="profile-bio" rows="4" maxLength={500} placeholder="Share a little about your personality and what makes you, you." value={bio} onChange={(event) => setBio(event.target.value)} required /></div>
            <div className="field-group"><label htmlFor="profile-location">City or town</label><input id="profile-location" placeholder="e.g. Harare" value={location} onChange={(event) => setLocation(event.target.value)} maxLength={80} required /></div>
            <div className="field-group"><label htmlFor="profile-interests">Interests</label><input id="profile-interests" placeholder="Music, reading, travel…" value={interests} onChange={(event) => setInterests(event.target.value)} /><span className="field-hint">Separate interests with commas.</span></div>
            <button className="primary-button" type="submit" disabled={loading}>{loading ? 'Saving profile…' : 'Save and discover'} <span aria-hidden="true">→</span></button>
            {profile && <button className="outline-button" type="button" onClick={() => { screenRequestRef.current = 'discover'; setScreen('discover'); }} disabled={loading}>Back to Discover</button>}
          </form>

          {message && <p className="form-message" role="status" aria-live="polite">{message}</p>}
        </section>
      </main>
    );
  }

  return (
    <main className="app-shell">
      <header className="app-header">
        <div className="header-brand">
          <div className="brand-mark small-mark">E</div>
          <div><p className="eyebrow">MEET BEYOND CHANCE</p><div className="app-brand">ENCOUNTRA</div></div>
        </div>
        <button className="text-button" type="button" onClick={handleLogout} disabled={loading}>Log out</button>
      </header>

      <section className="discover-content">
        <div className="discover-heading">
          <div><p className="eyebrow">A NEW CONNECTION AWAITS</p><h1 className="section-title">Discover</h1><p className="section-copy">Meet people and see where a conversation leads.</p></div>
          <button className="outline-button" type="button" onClick={openMyProfile} disabled={loading}>Edit profile</button>
        </div>

        {message && <p className="form-message" role="status">{message}</p>}

        {members.length === 0 ? (
          <div className="empty-state">
            <div className="empty-icon">♡</div>
            <h2>You're among the first</h2>
            <p>There are no other member profiles to show yet. Invite people to join ENCOUNTRA and check back soon.</p>
            <button className="outline-button" type="button" onClick={refreshMembers} disabled={loading}>{loading ? 'Refreshing…' : 'Refresh members'}</button>
          </div>
        ) : (
          <div className="member-grid">
            {members.map((member) => (
              <article className="member-card" key={member.id}>
                {member.photoUrl
                  ? <img className="member-photo" src={member.photoUrl} alt={`${member.display_name || 'Member'} profile`} loading="lazy" />
                  : <div className="member-photo photo-placeholder" aria-label="No profile photo">E</div>}
                <div className="member-details">
                  <h2>{member.display_name || 'ENCOUNTRA member'}{member.age ? <span>, {member.age}</span> : null}</h2>
                  {member.location && <p className="member-location">{member.location}</p>}
                  {member.bio && <p className="member-bio">{member.bio}</p>}
                  {member.intent && <span className="intent-chip">{member.intent}</span>}
                  {Array.isArray(member.interests) && member.interests.length > 0 && <p className="interest-list">{member.interests.join(' · ')}</p>}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <nav className="bottom-nav" aria-label="Main navigation">
        <button className="nav-active" type="button" aria-current="page">Discover</button>
        <button type="button" onClick={openMyProfile} disabled={loading}>Profile</button>
      </nav>
    </main>
  );
}
