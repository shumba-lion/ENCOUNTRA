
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

const PROFILE_FIELDS =
  'id, display_name, age, intent, bio, avatar_url, location, interests';

const MESSAGE_FIELDS =
  'id, match_id, sender_id, content, created_at, read_at';

const LOCATION_FIELDS =
  'match_id, user_id, latitude, longitude, expires_at, updated_at';

function errorText(error, fallback = 'Something went wrong. Please try again.') {
  return error?.message || fallback;
}

function formatMessageTime(value) {
  if (!value) return '';
  return new Date(value).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit'
  });
}

function formatLocationExpiry(value) {
  if (!value) return '';
  return new Date(value).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit'
  });
}

function UnreadBadge({ count }) {
  if (!count) return null;

  return (
    <span
      className="unread-badge"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        minWidth: '20px',
        height: '20px',
        padding: '0 6px',
        marginLeft: '7px',
        borderRadius: '20px',
        background: '#e85d91',
        color: '#fff',
        fontSize: '11px',
        fontWeight: 700,
        lineHeight: 1
      }}
    >
      {count > 99 ? '99+' : count}
    </span>
  );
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
  const [tab, setTab] = useState('discover');

  const [profile, setProfile] = useState(null);
  const [members, setMembers] = useState([]);
  const [likedIds, setLikedIds] = useState([]);
  const [matches, setMatches] = useState([]);
  const [unreadCounts, setUnreadCounts] = useState({});

  const [bio, setBio] = useState('');
  const [location, setLocation] = useState('');
  const [interests, setInterests] = useState('');

  const [photo, setPhoto] = useState(null);
  const [photoPreview, setPhotoPreview] = useState('');
  const [savedPhotoUrl, setSavedPhotoUrl] = useState('');

  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [likingId, setLikingId] = useState('');

  const [activeMatch, setActiveMatch] = useState(null);
  const [chatMessages, setChatMessages] = useState([]);
  const [chatDraft, setChatDraft] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [sendingMessage, setSendingMessage] = useState(false);
  const [chatError, setChatError] = useState('');

  // LIVE LOCATION STATE
  const [sharedLocations, setSharedLocations] = useState([]);
  const [locationDuration, setLocationDuration] = useState(15);
  const [locationBusy, setLocationBusy] = useState(false);
  const [locationError, setLocationError] = useState('');
  const [locationStatus, setLocationStatus] = useState('');

  const photoInputRef = useRef(null);
  const screenRequestRef = useRef('automatic');
  const currentUserIdRef = useRef(null);
  const likingLockRef = useRef(false);
  const messageEndRef = useRef(null);
  const chatChannelRef = useRef(null);
  const activeMatchIdRef = useRef(null);

  // LIVE LOCATION REFS
  const locationWatchRef = useRef(null);
  const locationExpiryRef = useRef(null);
  const lastLocationUpdateRef = useRef(0);

  // --------------------------------------------------
  // PROFILE HELPERS
  // --------------------------------------------------

  const hydrateProfile = useCallback((row) => {
    setProfile(row);
    setName(row?.display_name || '');
    setAge(row?.age == null ? '' : String(row.age));
    setIntent(row?.intent || '');
    setBio(row?.bio || '');
    setLocation(row?.location || '');
    setInterests(
      Array.isArray(row?.interests) ? row.interests.join(', ') : ''
    );
    setPhoto(null);
    setPhotoPreview('');
    setSavedPhotoUrl('');
  }, []);

  const withPhotoUrls = useCallback(async (rows) => {
    return Promise.all(
      (rows || []).map(async (row) => {
        if (!row.avatar_url) return { ...row, photoUrl: '' };

        try {
          const { data, error } = await supabase.storage
            .from(PHOTO_BUCKET)
            .createSignedUrl(row.avatar_url, 3600);

          return {
            ...row,
            photoUrl: error ? '' : data?.signedUrl || ''
          };
        } catch (error) {
          console.error('Photo URL error:', error);
          return { ...row, photoUrl: '' };
        }
      })
    );
  }, []);

  // --------------------------------------------------
  // UNREAD COUNTS
  // --------------------------------------------------

  const loadUnreadCounts = useCallback(async (userId) => {
    if (!userId) {
      setUnreadCounts({});
      return;
    }

    try {
      const { data, error } = await supabase
        .from('messages')
        .select('match_id')
        .is('read_at', null)
        .neq('sender_id', userId);

      if (error) throw error;
      if (currentUserIdRef.current !== userId) return;

      const counts = {};

      (data || []).forEach((row) => {
        if (row.match_id) {
          counts[row.match_id] = (counts[row.match_id] || 0) + 1;
        }
      });

      setUnreadCounts(counts);
    } catch (error) {
      console.error('Unread counts error:', error);
    }
  }, []);

  // --------------------------------------------------
  // MARK CONVERSATION READ
  // --------------------------------------------------

  const markConversationRead = useCallback(async (matchId, userId) => {
    if (!matchId || !userId) return false;

    try {
      const { error } = await supabase.rpc(
        'mark_match_messages_read',
        { p_match_id: matchId }
      );

      if (error) throw error;

      setUnreadCounts(current => ({
        ...current,
        [matchId]: 0
      }));

      const { data, error: fetchError } = await supabase
        .from('messages')
        .select(MESSAGE_FIELDS)
        .eq('match_id', matchId)
        .order('created_at', { ascending: true })
        .limit(200);

      if (fetchError) throw fetchError;

      if (activeMatchIdRef.current === matchId) {
        setChatMessages(current => {
          const updated = new Map(current.map(item => [item.id, item]));

          (data || []).forEach(item => {
            updated.set(item.id, {
              ...updated.get(item.id),
              ...item
            });
          });

          return [...updated.values()].sort(
            (a, b) => new Date(a.created_at) - new Date(b.created_at)
          );
        });
      }

      await loadUnreadCounts(userId);
      return true;
    } catch (error) {
      console.error('Mark messages read error:', error);

      if (activeMatchIdRef.current === matchId) {
        setChatError(
          `Could not update read receipts: ${errorText(error)}`
        );
      }

      return false;
    }
  }, [loadUnreadCounts]);

  // --------------------------------------------------
  // LIVE LOCATION HELPERS
  // --------------------------------------------------

  function clearLocationTracking() {
    if (locationWatchRef.current !== null) {
      navigator.geolocation?.clearWatch(locationWatchRef.current);
      locationWatchRef.current = null;
    }

    if (locationExpiryRef.current) {
      clearTimeout(locationExpiryRef.current);
      locationExpiryRef.current = null;
    }
  }

  async function saveLocationUpdate(matchId, userId, latitude, longitude, expiresAt) {
    const { error } = await supabase
      .from('live_locations')
      .upsert(
        {
          match_id: matchId,
          user_id: userId,
          latitude,
          longitude,
          expires_at: expiresAt,
          updated_at: new Date().toISOString()
        },
        {
          onConflict: 'match_id,user_id'
        }
      );

    if (error) throw error;
  }

  async function loadSharedLocations(matchId) {
    if (!matchId) {
      setSharedLocations([]);
      return;
    }

    try {
      const { data, error } = await supabase
        .from('live_locations')
        .select(LOCATION_FIELDS)
        .eq('match_id', matchId)
        .gt('expires_at', new Date().toISOString());

      if (error) throw error;

      if (activeMatchIdRef.current === matchId) {
        setSharedLocations(data || []);
      }
    } catch (error) {
      console.error('Load shared locations error:', error);

      if (activeMatchIdRef.current === matchId) {
        setLocationError(
          `Could not load shared locations: ${errorText(error)}`
        );
      }
    }
  }

  async function startLocationSharing(minutes) {
    if (!user?.id || !activeMatch?.id || locationBusy) return;

    if (!navigator.geolocation) {
      setLocationError('Your browser does not support location sharing.');
      return;
    }

    if (!window.isSecureContext) {
      setLocationError('Location sharing requires a secure HTTPS connection.');
      return;
    }

    setLocationBusy(true);
    setLocationError('');
    setLocationStatus('Requesting your location permission…');

    try {
      const position = await new Promise((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(
          resolve,
          reject,
          {
            enableHighAccuracy: true,
            timeout: 20000,
            maximumAge: 0
          }
        );
      });

      const matchId = activeMatch.id;
      const userId = user.id;
      const expiresAt = new Date(
        Date.now() + minutes * 60 * 1000
      ).toISOString();

      await saveLocationUpdate(
        matchId,
        userId,
        position.coords.latitude,
        position.coords.longitude,
        expiresAt
      );

      setLocationStatus(
        `Your location is being shared until ${formatLocationExpiry(expiresAt)}.`
      );

      await loadSharedLocations(matchId);

      clearLocationTracking();

      // Update location when the device reports a meaningful movement.
      locationWatchRef.current = navigator.geolocation.watchPosition(
        async nextPosition => {
          if (activeMatchIdRef.current !== matchId) return;

          // Avoid excessive database writes.
          const now = Date.now();
          if (now - lastLocationUpdateRef.current < 5000) return;
          lastLocationUpdateRef.current = now;

          try {
            await saveLocationUpdate(
              matchId,
              userId,
              nextPosition.coords.latitude,
              nextPosition.coords.longitude,
              expiresAt
            );
          } catch (error) {
            console.error('Live location update error:', error);
            setLocationError(
              `Location update failed: ${errorText(error)}`
            );
          }
        },
        error => {
          console.error('Location tracking error:', error);
          setLocationError(
            'Your location could not be updated. Check your device location permission.'
          );
        },
        {
          enableHighAccuracy: true,
          maximumAge: 5000,
          timeout: 20000
        }
      );

      locationExpiryRef.current = setTimeout(() => {
        stopLocationSharing(matchId, userId);
      }, minutes * 60 * 1000);
    } catch (error) {
      console.error('Start location sharing error:', error);

      let explanation = errorText(error);

      if (error?.code === 1) {
        explanation = 'Location permission was denied. Allow location access in your browser settings to share.';
      } else if (error?.code === 2) {
        explanation = 'Your device could not determine your location. Check that location services are enabled.';
      } else if (error?.code === 3) {
        explanation = 'Location request timed out. Please try again.';
      }

      setLocationError(explanation);
      setLocationStatus('');
    } finally {
      setLocationBusy(false);
    }
  }

  async function stopLocationSharing(matchId = activeMatch?.id, userId = user?.id) {
    clearLocationTracking();

    if (!matchId || !userId) {
      setLocationStatus('');
      return;
    }

    setLocationBusy(true);
    setLocationError('');

    try {
      const { error } = await supabase
        .from('live_locations')
        .delete()
        .eq('match_id', matchId)
        .eq('user_id', userId);

      if (error) throw error;

      setSharedLocations(current =>
        current.filter(row =>
          !(row.match_id === matchId && row.user_id === userId)
        )
      );

      setLocationStatus('You stopped sharing your location.');
    } catch (error) {
      console.error('Stop location sharing error:', error);
      setLocationError(
        `Could not stop location sharing: ${errorText(error)}`
      );
    } finally {
      setLocationBusy(false);
    }
  }

  // Load location rows and listen for changes in the active conversation.
  useEffect(() => {
    if (!activeMatch?.id || !user?.id) {
      setSharedLocations([]);
      setLocationError('');
      setLocationStatus('');
      return;
    }

    const matchId = activeMatch.id;

    loadSharedLocations(matchId);

    const channel = supabase
      .channel(`encountra-location-${matchId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'live_locations',
          filter: `match_id=eq.${matchId}`
        },
        () => {
          loadSharedLocations(matchId);
        }
      )
      .subscribe(status => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setLocationError(
            'Live location connection interrupted. Check your internet connection.'
          );
        }
      });

    return () => {
      supabase.removeChannel(channel);
    };
  }, [activeMatch?.id, user?.id]);

  // Stop the local GPS watch if the component is removed.
  useEffect(() => {
    return () => {
      clearLocationTracking();
    };
  }, []);

  const mySharedLocation = sharedLocations.find(
    row => row.user_id === user?.id
  );

  const partnerLocation = sharedLocations.find(
    row => row.user_id === activeMatch?.member?.id
  );

  // --------------------------------------------------
  // DISCOVER
  // --------------------------------------------------

  const loadDiscover = useCallback(async (userId) => {
    if (!userId) {
      setMembers([]);
      return;
    }

    try {
      const { data, error } = await supabase
        .from('profiles')
        .select(`${PROFILE_FIELDS}, created_at`)
        .neq('id', userId)
        .order('created_at', { ascending: false })
        .limit(40);

      if (error) throw error;

      const result = await withPhotoUrls(data || []);

      if (currentUserIdRef.current === userId) {
        setMembers(result);
      }
    } catch (error) {
      console.error('Discover error:', error);

      if (currentUserIdRef.current === userId) {
        setMembers([]);
        setMessage(`Could not load members: ${errorText(error)}`);
      }
    }
  }, [withPhotoUrls]);

  // --------------------------------------------------
  // LIKES
  // --------------------------------------------------

  const loadLikes = useCallback(async (userId) => {
    if (!userId) {
      setLikedIds([]);
      return;
    }

    try {
      const { data, error } = await supabase
        .from('likes')
        .select('liked_id')
        .eq('liker_id', userId);

      if (error) throw error;

      if (currentUserIdRef.current === userId) {
        setLikedIds([...new Set((data || []).map(row => row.liked_id))]);
      }
    } catch (error) {
      console.error('Likes error:', error);
      setMessage(`Could not load your likes: ${errorText(error)}`);
    }
  }, []);

  // --------------------------------------------------
  // MATCHES
  // --------------------------------------------------

  const loadMatches = useCallback(async (userId) => {
    if (!userId) {
      setMatches([]);
      setUnreadCounts({});
      return;
    }

    try {
      const { data: matchRows, error } = await supabase
        .from('matches')
        .select('id, user_a, user_b, created_at')
        .or(`user_a.eq.${userId},user_b.eq.${userId}`)
        .order('created_at', { ascending: false });

      if (error) throw error;

      const rows = matchRows || [];

      if (!rows.length) {
        if (currentUserIdRef.current === userId) {
          setMatches([]);
          setUnreadCounts({});
        }
        return;
      }

      const otherIds = [
        ...new Set(
          rows
            .map(row => row.user_a === userId ? row.user_b : row.user_a)
            .filter(Boolean)
        )
      ];

      const { data: people, error: peopleError } = await supabase
        .from('profiles')
        .select(PROFILE_FIELDS)
        .in('id', otherIds);

      if (peopleError) throw peopleError;

      const peopleWithPhotos = await withPhotoUrls(people || []);
      const peopleById = new Map(
        peopleWithPhotos.map(person => [person.id, person])
      );

      const formatted = rows
        .map(row => {
          const otherId = row.user_a === userId ? row.user_b : row.user_a;
          return { ...row, member: peopleById.get(otherId) || null };
        })
        .filter(row => row.member);

      if (currentUserIdRef.current === userId) {
        setMatches(formatted);
        await loadUnreadCounts(userId);
      }
    } catch (error) {
      console.error('Matches error:', error);

      if (currentUserIdRef.current === userId) {
        setMatches([]);
        setMessage(`Could not load matches: ${errorText(error)}`);
      }
    }
  }, [withPhotoUrls, loadUnreadCounts]);

  const refreshMemberData = useCallback(async (userId) => {
    if (!userId) return;

    await Promise.all([
      loadDiscover(userId),
      loadLikes(userId),
      loadMatches(userId)
    ]);
  }, [loadDiscover, loadLikes, loadMatches]);

  // --------------------------------------------------
  // LOAD PROFILE
  // --------------------------------------------------

  const loadProfile = useCallback(async (currentUser, openEditor = false) => {
    if (!currentUser) return;

    if (openEditor) screenRequestRef.current = 'profile';

    setScreen('loading');
    setMessage('');

    try {
      const { data, error } = await supabase
        .from('profiles')
        .select(PROFILE_FIELDS)
        .eq('id', currentUser.id)
        .maybeSingle();

      if (error) throw error;
      if (currentUserIdRef.current !== currentUser.id) return;

      if (!data) {
        const meta = currentUser.user_metadata || {};

        hydrateProfile({
          id: currentUser.id,
          display_name: meta.display_name || '',
          age: meta.age || '',
          intent: meta.intent || '',
          bio: '',
          location: '',
          avatar_url: '',
          interests: []
        });

        setProfile(null);
        setMessage('Let’s finish setting up your member profile.');
        screenRequestRef.current = 'profile';
        setScreen('profile');
        return;
      }

      hydrateProfile(data);

      if (data.avatar_url) {
        try {
          const { data: signed, error: signedError } = await supabase.storage
            .from(PHOTO_BUCKET)
            .createSignedUrl(data.avatar_url, 3600);

          if (!signedError && signed?.signedUrl) {
            setSavedPhotoUrl(signed.signedUrl);
          }
        } catch (photoError) {
          console.error('Saved photo error:', photoError);
        }
      }

      if (currentUserIdRef.current !== currentUser.id) return;

      const complete = Boolean(
        data.display_name?.trim() &&
        Number(data.age) >= 18 &&
        data.bio?.trim() &&
        data.location?.trim()
      );

      const editorRequested =
        openEditor || screenRequestRef.current === 'profile';

      if (complete && !editorRequested) {
        screenRequestRef.current = 'discover';
        setTab('discover');
        setScreen('discover');
        await refreshMemberData(currentUser.id);
      } else {
        screenRequestRef.current = 'profile';
        setScreen('profile');
      }
    } catch (error) {
      console.error('Profile loading error:', error);

      if (currentUserIdRef.current === currentUser.id) {
        setMessage(`Could not load your profile: ${errorText(error)}`);
        screenRequestRef.current = 'profile';
        setScreen('profile');
      }
    }
  }, [hydrateProfile, refreshMemberData]);

  // --------------------------------------------------
  // AUTHENTICATION
  // --------------------------------------------------

  useEffect(() => {
    let active = true;

    const { data: listener } = supabase.auth.onAuthStateChange(
      (event, session) => {
        if (!active) return;

        const nextUser = session?.user || null;
        const nextId = nextUser?.id || null;

        if (nextId !== currentUserIdRef.current) {
          currentUserIdRef.current = nextId;
          setUser(nextUser);
        }

        if (!nextUser && event === 'SIGNED_OUT') {
          clearLocationTracking();
          screenRequestRef.current = 'automatic';
          setProfile(null);
          setMembers([]);
          setLikedIds([]);
          setMatches([]);
          setUnreadCounts({});
          setActiveMatch(null);
          activeMatchIdRef.current = null;
          setChatMessages([]);
          setSharedLocations([]);
          setScreen('auth');
          setMessage('');
        }
      }
    );

    supabase.auth.getSession()
      .then(({ data, error }) => {
        if (!active) return;
        if (error) setMessage(error.message);

        const sessionUser = data?.session?.user || null;
        currentUserIdRef.current = sessionUser?.id || null;
        setUser(sessionUser);
        setAuthReady(true);

        if (!sessionUser) setScreen('auth');
      })
      .catch(error => {
        if (!active) return;
        setMessage(errorText(error, 'Unable to check your session.'));
        setAuthReady(true);
        setScreen('auth');
      });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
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

  // --------------------------------------------------
  // REAL-TIME UNREAD COUNTS
  // --------------------------------------------------

  useEffect(() => {
    if (!user?.id) return;

    const userId = user.id;

    const channel = supabase
      .channel(`encountra-unread-${userId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'messages'
        },
        () => {
          loadUnreadCounts(userId);
        }
      )
      .subscribe(status => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          console.error('Unread notification connection interrupted.');
        }
      });

    loadUnreadCounts(userId);

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user?.id, loadUnreadCounts]);

  // --------------------------------------------------
  // REAL-TIME CHAT AND READ RECEIPTS
  // --------------------------------------------------

  useEffect(() => {
    if (!activeMatch?.id || !user?.id) {
      activeMatchIdRef.current = null;
      setChatMessages([]);
      setChatLoading(false);
      setChatError('');
      return;
    }

    let cancelled = false;
    const matchId = activeMatch.id;
    const userId = user.id;

    activeMatchIdRef.current = matchId;

    setChatMessages([]);
    setChatLoading(true);
    setChatError('');

    const channel = supabase
      .channel(`encountra-chat-${matchId}-${userId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
          filter: `match_id=eq.${matchId}`
        },
        payload => {
          const incoming = payload.new;
          if (!incoming?.id) return;

          setChatMessages(current => {
            if (current.some(item => item.id === incoming.id)) {
              return current;
            }

            return [...current, incoming].sort(
              (a, b) => new Date(a.created_at) - new Date(b.created_at)
            );
          });

          if (incoming.sender_id !== userId) {
            markConversationRead(matchId, userId);
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'messages',
          filter: `match_id=eq.${matchId}`
        },
        async payload => {
          const updated = payload.new;

          if (updated?.id) {
            setChatMessages(current =>
              current.map(item =>
                item.id === updated.id
                  ? { ...item, ...updated }
                  : item
              )
            );
          }

          try {
            const { data, error } = await supabase
              .from('messages')
              .select(MESSAGE_FIELDS)
              .eq('match_id', matchId)
              .order('created_at', { ascending: true })
              .limit(200);

            if (error) throw error;
            if (cancelled || activeMatchIdRef.current !== matchId) return;

            setChatMessages(data || []);
          } catch (error) {
            console.error('Read receipt refresh error:', error);
          }
        }
      )
      .subscribe(status => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          if (!cancelled) {
            setChatError(
              'Live connection interrupted. Check your internet connection.'
            );
          }
        }
      });

    chatChannelRef.current = channel;

    async function fetchMessages() {
      try {
        const { data, error } = await supabase
          .from('messages')
          .select(MESSAGE_FIELDS)
          .eq('match_id', matchId)
          .order('created_at', { ascending: true })
          .limit(200);

        if (error) throw error;
        if (cancelled) return;

        setChatMessages(data || []);

        await markConversationRead(matchId, userId);
      } catch (error) {
        if (!cancelled) {
          console.error('Chat loading error:', error);
          setChatError(`Could not load messages: ${errorText(error)}`);
        }
      } finally {
        if (!cancelled) setChatLoading(false);
      }
    }

    fetchMessages();

    return () => {
      cancelled = true;

      if (chatChannelRef.current === channel) {
        chatChannelRef.current = null;
      }

      supabase.removeChannel(channel);
    };
  }, [activeMatch?.id, user?.id, markConversationRead]);

  useEffect(() => {
    messageEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages]);

  // --------------------------------------------------
  // OPEN AND CLOSE CHAT
  // --------------------------------------------------

  async function openChat(match) {
    if (!match?.id || !match.member) return;

    if (activeMatch?.id && activeMatch.id !== match.id && user?.id) {
      await stopLocationSharing(activeMatch.id, user.id);
    }

    setActiveMatch(match);
    activeMatchIdRef.current = match.id;
    setChatDraft('');
    setChatError('');
    setChatMessages([]);
    setTab('chats');
    setMessage('');

    await markConversationRead(match.id, user?.id);
  }

  function closeChat() {
    if (activeMatch?.id && user?.id) {
      stopLocationSharing(activeMatch.id, user.id);
    }

    clearLocationTracking();
    activeMatchIdRef.current = null;
    setActiveMatch(null);
    setChatMessages([]);
    setChatDraft('');
    setChatError('');
    setSharedLocations([]);
    setLocationError('');
    setLocationStatus('');
  }

  // --------------------------------------------------
  // SEND MESSAGE
  // --------------------------------------------------

  async function sendChatMessage(event) {
    event.preventDefault();

    const content = chatDraft.trim();

    if (!user || !activeMatch || !content || sendingMessage) return;

    if (content.length > 5000) {
      setChatError('Messages must be 5,000 characters or fewer.');
      return;
    }

    setSendingMessage(true);
    setChatError('');

    try {
      const { data, error } = await supabase
        .from('messages')
        .insert({
          match_id: activeMatch.id,
          sender_id: user.id,
          content
        })
        .select(MESSAGE_FIELDS)
        .single();

      if (error) throw error;

      setChatMessages(current => {
        if (current.some(item => item.id === data.id)) return current;

        return [...current, data].sort(
          (a, b) => new Date(a.created_at) - new Date(b.created_at)
        );
      });

      setChatDraft('');
    } catch (error) {
      console.error('Send message error:', error);
      setChatError(`Message could not be sent: ${errorText(error)}`);
    } finally {
      setSendingMessage(false);
    }
  }

  // --------------------------------------------------
  // AUTH MODE AND ACCOUNT ACTIONS
  // --------------------------------------------------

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

        setMessage(
          data.session
            ? 'Welcome to ENCOUNTRA. Let’s complete your profile.'
            : 'Account created. Check your email to confirm your address, then log in.'
        );
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password
        });

        if (error) throw error;
      }
    } catch (error) {
      setMessage(errorText(error));
    } finally {
      setLoading(false);
    }
  }

  // --------------------------------------------------
  // PHOTO SELECTION
  // --------------------------------------------------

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

  // --------------------------------------------------
  // SAVE PROFILE
  // --------------------------------------------------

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
        const extension = {
          'image/jpeg': 'jpg',
          'image/png': 'png',
          'image/webp': 'webp'
        }[photo.type];

        avatarPath = `${user.id}/avatar.${extension}`;

        const { error } = await supabase.storage
          .from(PHOTO_BUCKET)
          .upload(avatarPath, photo, {
            upsert: true,
            contentType: photo.type
          });

        if (error) throw error;
      }

      const interestList = interests
        .split(',')
        .map(item => item.trim())
        .filter(Boolean)
        .slice(0, 20);

      const profileData = {
        id: user.id,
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
        .upsert(profileData, { onConflict: 'id' })
        .select(PROFILE_FIELDS)
        .single();

      if (error) throw error;
      if (!data) throw new Error('Your profile could not be saved.');

      hydrateProfile(data);

      if (data.avatar_url) {
        const { data: signed, error: signedError } = await supabase.storage
          .from(PHOTO_BUCKET)
          .createSignedUrl(data.avatar_url, 3600);

        if (!signedError && signed?.signedUrl) {
          setSavedPhotoUrl(signed.signedUrl);
        }
      }

      screenRequestRef.current = 'discover';
      setTab('discover');
      setScreen('discover');
      setMessage('Your profile is saved. Welcome to Discover!');

      await refreshMemberData(user.id);
    } catch (error) {
      console.error('Save profile error:', error);
      setMessage(errorText(error, 'We could not save your profile.'));
    } finally {
      setLoading(false);
    }
  }

  // --------------------------------------------------
  // LIKE A MEMBER
  // --------------------------------------------------

  async function handleLike(member) {
    if (
      !user ||
      !member?.id ||
      member.id === user.id ||
      likingLockRef.current ||
      likedIds.includes(member.id)
    ) return;

    likingLockRef.current = true;
    setLikingId(member.id);
    setMessage('');

    try {
      const { error } = await supabase
        .from('likes')
        .insert({ liker_id: user.id, liked_id: member.id });

      if (error) {
        if (error.code === '23505') {
          setLikedIds(current =>
            current.includes(member.id) ? current : [...current, member.id]
          );
          setMessage('You have already liked this member.');
          return;
        }
        throw error;
      }

      setLikedIds(current =>
        current.includes(member.id) ? current : [...current, member.id]
      );

      const { data: matchRows, error: matchError } = await supabase
        .from('matches')
        .select('id, user_a, user_b')
        .or(`user_a.eq.${user.id},user_b.eq.${user.id}`);

      if (matchError) {
        setMessage(`Your like was sent, but matches could not refresh: ${matchError.message}`);
        return;
      }

      const isMutual = (matchRows || []).some(row =>
        (row.user_a === user.id && row.user_b === member.id) ||
        (row.user_b === user.id && row.user_a === member.id)
      );

      await loadMatches(user.id);

      setMessage(
        isMutual
          ? `It's a match! You and ${member.display_name || 'this member'} liked each other.`
          : `Like sent to ${member.display_name || 'this member'}.`
      );
    } catch (error) {
      console.error('Like error:', error);
      setMessage(`Could not send your like: ${errorText(error)}`);
    } finally {
      likingLockRef.current = false;
      setLikingId('');
    }
  }

  // --------------------------------------------------
  // LOGOUT AND NAVIGATION
  // --------------------------------------------------

  async function handleLogout() {
    setLoading(true);

    try {
      if (activeMatch?.id && user?.id) {
        await stopLocationSharing(activeMatch.id, user.id);
      }

      clearLocationTracking();

      const { error } = await supabase.auth.signOut();
      if (error) throw error;

      currentUserIdRef.current = null;
      activeMatchIdRef.current = null;
      setUser(null);
      setProfile(null);
      setMembers([]);
      setLikedIds([]);
      setMatches([]);
      setUnreadCounts({});
      setActiveMatch(null);
      setChatMessages([]);
      setSharedLocations([]);
      setScreen('auth');
      setMessage('');
      screenRequestRef.current = 'automatic';
    } catch (error) {
      setMessage(errorText(error, 'Could not log out.'));
    } finally {
      setLoading(false);
    }
  }

  async function openMyProfile() {
    if (!user || loading) return;
    closeChat();
    screenRequestRef.current = 'profile';
    await loadProfile(user, true);
  }

  async function refreshAll() {
    if (!user || loading) return;

    setLoading(true);

    try {
      await refreshMemberData(user.id);
    } finally {
      setLoading(false);
    }
  }

  async function openMatches() {
    if (!user) return;
    closeChat();
    setTab('matches');
    setMessage('');
    await loadMatches(user.id);
  }

  async function openChats() {
    if (!user) return;
    closeChat();
    setTab('chats');
    setMessage('');
    await loadMatches(user.id);
  }

  const totalUnread = Object.values(unreadCounts).reduce(
    (total, count) => total + (Number(count) || 0),
    0
  );

  // --------------------------------------------------
  // LOCATION MAP
  // --------------------------------------------------

  function LocationMap({ location: sharedLocation }) {
    if (!sharedLocation) return null;

    const lat = Number(sharedLocation.latitude);
    const lon = Number(sharedLocation.longitude);

    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

    const delta = 0.01;
    const bbox = [
      lon - delta,
      lat - delta,
      lon + delta,
      lat + delta
    ].join('%2C');

    const mapUrl =
      `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}` +
      `&layer=mapnik&marker=${lat}%2C${lon}`;

    return (
      <div className="shared-location-map">
        <iframe
          title="Shared live location"
          src={mapUrl}
          width="100%"
          height="240"
          style={{
            border: 0,
            borderRadius: '14px',
            display: 'block'
          }}
          loading="lazy"
          referrerPolicy="no-referrer-when-downgrade"
        />
        <a
          href={`https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=16/${lat}/${lon}`}
          target="_blank"
          rel="noreferrer"
          className="text-button"
        >
          Open larger map ↗
        </a>
      </div>
    );
  }

  // --------------------------------------------------
  // LOADING SCREEN
  // --------------------------------------------------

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

  // --------------------------------------------------
  // AUTH SCREEN
  // --------------------------------------------------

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

          <form className="auth-form" onSubmit={handleAuthSubmit}>
            {mode === 'signup' && (
              <>
                <div className="field-group">
                  <label htmlFor="display-name">Display name</label>
                  <input
                    id="display-name"
                    name="display_name"
                    type="text"
                    autoComplete="nickname"
                    placeholder="How should people know you?"
                    value={name}
                    onChange={e => setName(e.target.value)}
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
                    onChange={e => setAge(e.target.value)}
                    required
                  />
                  <span className="field-hint">ENCOUNTRA is exclusively for adults aged 18+.</span>
                </div>

                <div className="field-group">
                  <label htmlFor="intent">What are you looking for?</label>
                  <select
                    id="intent"
                    name="intent"
                    value={intent}
                    onChange={e => setIntent(e.target.value)}
                    required
                  >
                    <option value="">Choose your intention</option>
                    {INTENT_OPTIONS.map(option => (
                      <option key={option} value={option}>
                        {option === 'Long-term relationship'
                          ? 'A long-term relationship'
                          : option}
                      </option>
                    ))}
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
                onChange={e => setEmail(e.target.value)}
                required
              />
            </div>

            <div className="field-group">
              <label htmlFor="password">Password</label>
              <input
                id="password"
                name="password"
                type="password"
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                placeholder={mode === 'signup' ? 'At least 8 characters' : 'Enter your password'}
                value={password}
                onChange={e => setPassword(e.target.value)}
                minLength={mode === 'signup' ? 8 : undefined}
                required
              />
              {mode === 'signup' && (
                <span className="field-hint">Use at least 8 characters.</span>
              )}
            </div>

            {mode === 'signup' && (
              <label className="age-confirmation" htmlFor="adult-confirmation">
                <input
                  id="adult-confirmation"
                  name="adult"
                  type="checkbox"
                  checked={adult}
                  onChange={e => setAdult(e.target.checked)}
                  required
                />
                <span>I confirm that I am 18 or older.</span>
              </label>
            )}

            <button className="primary-button" type="submit" disabled={loading}>
              {loading
                ? 'Please wait…'
                : mode === 'signup'
                  ? 'Create my account'
                  : 'Log in'}
              {!loading && <span aria-hidden="true">→</span>}
            </button>
          </form>

          {message && (
            <p className="form-message" role="status" aria-live="polite">
              {message}
            </p>
          )}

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

  // --------------------------------------------------
  // PROFILE SCREEN
  // --------------------------------------------------

  if (screen === 'profile') {
    return (
      <main className="app-shell">
        <header className="app-header">
          <div className="header-brand">
            <div className="brand-mark small-mark">E</div>
            <div>
              <p className="eyebrow">MEET BEYOND CHANCE</p>
              <div className="app-brand">ENCOUNTRA</div>
            </div>
          </div>
          <button
            className="text-button"
            type="button"
            onClick={handleLogout}
            disabled={loading}
          >
            Log out
          </button>
        </header>

        <section className="profile-panel">
          <p className="eyebrow">YOUR FIRST IMPRESSION</p>
          <h1 className="section-title">
            {profile ? 'Edit your profile' : 'Complete your profile'}
          </h1>
          <p className="section-copy">
            A little about you helps people get to know the real you.
          </p>

          <form className="profile-form" onSubmit={saveProfile}>
            <div className="photo-picker">
              <button
                className="photo-circle"
                type="button"
                onClick={() => photoInputRef.current?.click()}
                aria-label="Choose a profile photo"
              >
                {photoPreview ? (
                  <img src={photoPreview} alt="Selected profile preview" />
                ) : savedPhotoUrl ? (
                  <img src={savedPhotoUrl} alt="Your saved profile" />
                ) : (
                  <span>{profile?.avatar_url ? 'Photo saved' : '＋'}</span>
                )}
              </button>

              <div className="photo-copy">
                <strong>Profile photo</strong>
                <p className="field-hint">
                  Add a clear photo. JPG, PNG or WebP, up to 5 MB.
                </p>
                <button
                  className="text-button upload-button"
                  type="button"
                  onClick={() => photoInputRef.current?.click()}
                >
                  Choose photo
                </button>
                <input
                  ref={photoInputRef}
                  className="visually-hidden"
                  id="profile-photo"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handlePhotoChange}
                />
              </div>
            </div>

            <div className="field-group">
              <label htmlFor="profile-name">Display name</label>
              <input
                id="profile-name"
                value={name}
                onChange={e => setName(e.target.value)}
                maxLength={60}
                required
              />
            </div>

            <div className="field-group">
              <label htmlFor="profile-age">Age</label>
              <input
                id="profile-age"
                type="number"
                min="18"
                max="120"
                step="1"
                inputMode="numeric"
                value={age}
                onChange={e => setAge(e.target.value)}
                required
              />
              <span className="field-hint">
                ENCOUNTRA is for adults aged 18 and over.
              </span>
            </div>

            <div className="field-group">
              <label htmlFor="profile-intent">Relationship intention</label>
              <select
                id="profile-intent"
                value={intent}
                onChange={e => setIntent(e.target.value)}
              >
                <option value="">Choose your intention</option>
                {INTENT_OPTIONS.map(option => (
                  <option key={option} value={option}>{option}</option>
                ))}
              </select>
            </div>

            <div className="field-group">
              <label htmlFor="profile-bio">About you</label>
              <textarea
                id="profile-bio"
                rows="4"
                maxLength={500}
                placeholder="Share a little about your personality and what makes you, you."
                value={bio}
                onChange={e => setBio(e.target.value)}
                required
              />
            </div>

            <div className="field-group">
              <label htmlFor="profile-location">City or town</label>
              <input
                id="profile-location"
                placeholder="e.g. Harare"
                value={location}
                onChange={e => setLocation(e.target.value)}
                maxLength={80}
                required
              />
            </div>

            <div className="field-group">
              <label htmlFor="profile-interests">Interests</label>
              <input
                id="profile-interests"
                placeholder="Music, reading, travel…"
                value={interests}
                onChange={e => setInterests(e.target.value)}
              />
              <span className="field-hint">Separate interests with commas.</span>
            </div>

            <button className="primary-button" type="submit" disabled={loading}>
              {loading ? 'Saving profile…' : 'Save and discover'}
              <span aria-hidden="true">→</span>
            </button>

            {profile && (
              <button
                className="outline-button"
                type="button"
                onClick={() => {
                  screenRequestRef.current = 'discover';
                  setTab('discover');
                  setScreen('discover');
                }}
                disabled={loading}
              >
                Back to Discover
              </button>
            )}
          </form>

          {message && (
            <p className="form-message" role="status" aria-live="polite">
              {message}
            </p>
          )}
        </section>
      </main>
    );
  }

  // --------------------------------------------------
  // CHAT SCREEN
  // --------------------------------------------------

  if (tab === 'chats') {
    return (
      <main className="app-shell">
        <header className="app-header">
          <div className="header-brand">
            <div className="brand-mark small-mark">E</div>
            <div>
              <p className="eyebrow">MEET BEYOND CHANCE</p>
              <div className="app-brand">ENCOUNTRA</div>
            </div>
          </div>
          <button
            className="text-button"
            type="button"
            onClick={handleLogout}
            disabled={loading}
          >
            Log out
          </button>
        </header>

        {activeMatch ? (
          <section className="chat-page">
            <header className="chat-header">
              <button className="outline-button" type="button" onClick={closeChat}>
                ← Back
              </button>

              <div className="chat-person">
                {activeMatch.member.photoUrl ? (
                  <img src={activeMatch.member.photoUrl} alt="" />
                ) : (
                  <div className="chat-avatar-placeholder">E</div>
                )}
                <div>
                  <strong>
                    {activeMatch.member.display_name || 'ENCOUNTRA member'}
                  </strong>
                  <span>Your match</span>
                </div>
              </div>
            </header>

            {/* PRIVATE LIVE LOCATION PANEL */}
            <section
              className="location-panel"
              style={{
                margin: '14px 0',
                padding: '16px',
                borderRadius: '16px',
                border: '1px solid rgba(232, 93, 145, 0.25)',
                background: 'rgba(232, 93, 145, 0.06)'
              }}
            >
              <div style={{ marginBottom: '12px' }}>
                <strong style={{ display: 'block', marginBottom: '5px' }}>
                  <span aria-hidden="true">📍 </span>Live location
                </strong>
                <p className="field-hint" style={{ margin: 0 }}>
                  Share your location privately with this match. Sharing is optional and expires automatically.
                </p>
              </div>

              {!mySharedLocation ? (
                <div>
                  <label
                    htmlFor="location-duration"
                    style={{ display: 'block', marginBottom: '7px' }}
                  >
                    Sharing duration
                  </label>

                  <select
                    id="location-duration"
                    value={locationDuration}
                    onChange={event => setLocationDuration(Number(event.target.value))}
                    disabled={locationBusy}
                    style={{
                      width: '100%',
                      marginBottom: '10px'
                    }}
                  >
                    <option value={15}>15 minutes</option>
                    <option value={60}>1 hour</option>
                    <option value={480}>8 hours</option>
                  </select>

                  <button
                    type="button"
                    className="primary-button"
                    style={{ width: '100%' }}
                    onClick={() => startLocationSharing(locationDuration)}
                    disabled={locationBusy}
                  >
                    {locationBusy ? 'Please wait…' : 'Share my live location'}
                  </button>
                </div>
              ) : (
                <div>
                  <p style={{ margin: '0 0 8px', color: '#e85d91', fontWeight: 700 }}>
                    <span aria-hidden="true">● </span>Your location is being shared
                  </p>
                  <p className="field-hint">
                    Sharing ends at {formatLocationExpiry(mySharedLocation.expires_at)}.
                  </p>
                  <button
                    type="button"
                    className="outline-button"
                    style={{ width: '100%' }}
                    onClick={() => stopLocationSharing()}
                    disabled={locationBusy}
                  >
                    {locationBusy ? 'Stopping…' : 'Stop sharing location'}
                  </button>
                </div>
              )}

              {locationStatus && (
                <p className="field-hint" role="status" style={{ marginTop: '10px' }}>
                  {locationStatus}
                </p>
              )}

              {locationError && (
                <p className="chat-error" role="alert" style={{ marginTop: '10px' }}>
                  {locationError}
                </p>
              )}

              <div style={{ marginTop: '14px' }}>
                {partnerLocation ? (
                  <>
                    <p style={{ fontWeight: 700, marginBottom: '8px' }}>
                      {activeMatch.member.display_name || 'Your match'} is sharing their location
                    </p>
                    <LocationMap location={partnerLocation} />
                    <p className="field-hint" style={{ marginTop: '8px' }}>
                      Last updated: {formatMessageTime(partnerLocation.updated_at)} · Expires at {formatLocationExpiry(partnerLocation.expires_at)}
                    </p>
                  </>
                ) : (
                  <p className="field-hint" style={{ margin: 0 }}>
                    Your match is not currently sharing their location.
                  </p>
                )}
              </div>
            </section>

            <div className="chat-messages" aria-live="polite">
              {chatLoading && (
                <p className="chat-status">Loading your conversation…</p>
              )}

              {!chatLoading && chatMessages.length === 0 && (
                <div className="chat-empty">
                  <div className="empty-icon">♡</div>
                  <h2>Start something meaningful.</h2>
                  <p>Say hello and start getting to know each other.</p>
                </div>
              )}

              {chatMessages.map(item => {
                const mine = item.sender_id === user.id;

                return (
                  <div
                    key={item.id}
                    className={`chat-message-row ${mine ? 'my-message-row' : 'their-message-row'}`}
                  >
                    <div className={`chat-bubble ${mine ? 'my-message' : 'their-message'}`}>
                      <p>{item.content}</p>
                      <time>{formatMessageTime(item.created_at)}</time>

                      {mine && (
                        <small
                          className="read-receipt"
                          style={{
                            display: 'block',
                            textAlign: 'right',
                            marginTop: '4px',
                            fontSize: '11px',
                            color: '#f3a0c2',
                            fontWeight: 600
                          }}
                        >
                          {item.read_at ? 'Seen' : 'Sent'}
                        </small>
                      )}
                    </div>
                  </div>
                );
              })}

              <div ref={messageEndRef} />
            </div>

            {chatError && (
              <p className="chat-error" role="alert">{chatError}</p>
            )}

            <form className="chat-composer" onSubmit={sendChatMessage}>
              <textarea
                value={chatDraft}
                onChange={e => setChatDraft(e.target.value)}
                placeholder="Write a message…"
                rows="1"
                maxLength={5000}
                aria-label="Your message"
                disabled={sendingMessage}
                onKeyDown={e => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    e.currentTarget.form?.requestSubmit();
                  }
                }}
              />
              <button
                type="submit"
                className="primary-button"
                disabled={!chatDraft.trim() || sendingMessage}
              >
                {sendingMessage ? 'Sending…' : 'Send'}
              </button>
            </form>
            <p className="chat-hint">Enter to send · Shift + Enter for a new line</p>
          </section>
        ) : (
          <section className="discover-content">
            <div className="discover-heading">
              <div>
                <p className="eyebrow">KEEP THE CONNECTION GOING</p>
                <h1 className="section-title">Your chats</h1>
                <p className="section-copy">
                  Conversations with people you've matched with.
                </p>
              </div>
              <button
                className="outline-button"
                type="button"
                onClick={openChats}
                disabled={loading}
              >
                Refresh
              </button>
            </div>

            {message && (
              <p className="form-message" role="status">{message}</p>
            )}

            {matches.length === 0 ? (
              <div className="empty-state">
                <div className="empty-icon">♡</div>
                <h2>No conversations yet</h2>
                <p>
                  When you match with someone, you can start a private
                  conversation here.
                </p>
                <button
                  className="outline-button"
                  type="button"
                  onClick={openMatches}
                >
                  View matches
                </button>
              </div>
            ) : (
              <div className="chat-inbox">
                {matches.map(match => {
                  const unread = unreadCounts[match.id] || 0;

                  return (
                    <button
                      type="button"
                      className="chat-inbox-item"
                      key={match.id}
                      onClick={() => openChat(match)}
                    >
                      {match.member.photoUrl ? (
                        <img src={match.member.photoUrl} alt="" />
                      ) : (
                        <div className="chat-avatar-placeholder">E</div>
                      )}

                      <span className="chat-inbox-copy">
                        <strong>
                          {match.member.display_name || 'ENCOUNTRA member'}
                        </strong>
                        <small>{match.member.location || 'Your match'}</small>
                        <span>Open conversation</span>
                      </span>

                      {unread > 0 && <UnreadBadge count={unread} />}

                      <span className="chat-inbox-arrow">›</span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        )}

        <nav className="bottom-nav" aria-label="Main navigation">
          <button
            type="button"
            onClick={() => {
              closeChat();
              setTab('discover');
              setMessage('');
            }}
          >
            Discover
          </button>
          <button type="button" onClick={openMatches}>
            Matches{matches.length ? ` (${matches.length})` : ''}
          </button>
          <button type="button" className="nav-active" aria-current="page">
            Chats<UnreadBadge count={totalUnread} />
          </button>
          <button type="button" onClick={openMyProfile} disabled={loading}>
            Profile
          </button>
        </nav>
      </main>
    );
  }

  // --------------------------------------------------
  // DISCOVER AND MATCHES
  // --------------------------------------------------

  const peopleToShow = tab === 'discover'
    ? members
    : matches.map(match => match.member);

  return (
    <main className="app-shell">
      <header className="app-header">
        <div className="header-brand">
          <div className="brand-mark small-mark">E</div>
          <div>
            <p className="eyebrow">MEET BEYOND CHANCE</p>
            <div className="app-brand">ENCOUNTRA</div>
          </div>
        </div>

        <button
          className="text-button"
          type="button"
          onClick={handleLogout}
          disabled={loading}
        >
          Log out
        </button>
      </header>

      <section className="discover-content">
        <div className="discover-heading">
          <div>
            <p className="eyebrow">
              {tab === 'discover'
                ? 'A NEW CONNECTION AWAITS'
                : 'WHEN INTEREST IS MUTUAL'}
            </p>
            <h1 className="section-title">
              {tab === 'discover' ? 'Discover' : 'Your matches'}
            </h1>
            <p className="section-copy">
              {tab === 'discover'
                ? 'Meet people and see where a conversation leads.'
                : 'People who liked you back.'}
            </p>
          </div>

          {tab === 'discover' ? (
            <button
              className="outline-button"
              type="button"
              onClick={openMyProfile}
              disabled={loading}
            >
              Edit profile
            </button>
          ) : (
            <button
              className="outline-button"
              type="button"
              onClick={openMatches}
              disabled={loading}
            >
              Refresh
            </button>
          )}
        </div>

        {message && (
          <p className="form-message" role="status" aria-live="polite">
            {message}
          </p>
        )}

        {peopleToShow.length === 0 ? (
          <div className="empty-state">
            <div className="empty-icon">♡</div>
            <h2>
              {tab === 'discover' ? "You're among the first" : 'No matches yet'}
            </h2>
            <p>
              {tab === 'discover'
                ? 'There are no other member profiles to show yet. Invite people to join ENCOUNTRA and check back soon.'
                : "When someone you liked likes you back, you'll find the connection here."}
            </p>
            <button
              className="outline-button"
              type="button"
              onClick={tab === 'discover' ? refreshAll : () => setTab('discover')}
              disabled={loading}
            >
              {tab === 'discover'
                ? (loading ? 'Refreshing…' : 'Refresh members')
                : 'Explore members'}
            </button>
          </div>
        ) : (
          <div className="member-grid">
            {tab === 'discover'
              ? members.map(member => {
                  const alreadyLiked = likedIds.includes(member.id);

                  return (
                    <article className="member-card" key={member.id}>
                      {member.photoUrl ? (
                        <img
                          className="member-photo"
                          src={member.photoUrl}
                          alt={`${member.display_name || 'Member'} profile`}
                          loading="lazy"
                        />
                      ) : (
                        <div
                          className="member-photo photo-placeholder"
                          aria-label="No profile photo"
                        >
                          E
                        </div>
                      )}

                      <div className="member-details">
                        <h2>
                          {member.display_name || 'ENCOUNTRA member'}
                          {member.age ? <span>, {member.age}</span> : null}
                        </h2>
                        {member.location && (
                          <p className="member-location">{member.location}</p>
                        )}
                        {member.bio && (
                          <p className="member-bio">{member.bio}</p>
                        )}
                        {member.intent && (
                          <span className="intent-chip">{member.intent}</span>
                        )}
                        {Array.isArray(member.interests) &&
                          member.interests.length > 0 && (
                            <p className="interest-list">
                              {member.interests.join(' · ')}
                            </p>
                          )}

                        <button
                          className={`primary-button like-button ${alreadyLiked ? 'liked' : ''}`}
                          type="button"
                          onClick={() => handleLike(member)}
                          disabled={alreadyLiked || Boolean(likingId)}
                        >
                          {likingId === member.id
                            ? 'Sending…'
                            : alreadyLiked
                              ? '♥ Liked'
                              : '♡ Like'}
                        </button>
                      </div>
                    </article>
                  );
                })
              : matches.map(match => {
                  const member = match.member;

                  return (
                    <article className="member-card" key={match.id}>
                      {member.photoUrl ? (
                        <img
                          className="member-photo"
                          src={member.photoUrl}
                          alt={`${member.display_name || 'Match'} profile`}
                          loading="lazy"
                        />
                      ) : (
                        <div
                          className="member-photo photo-placeholder"
                          aria-label="No profile photo"
                        >
                          E
                        </div>
                      )}

                      <div className="member-details">
                        <h2>
                          {member.display_name || 'ENCOUNTRA member'}
                          {member.age ? <span>, {member.age}</span> : null}
                        </h2>
                        {member.location && (
                          <p className="member-location">{member.location}</p>
                        )}
                        {member.bio && (
                          <p className="member-bio">{member.bio}</p>
                        )}
                        {member.intent && (
                          <span className="intent-chip">{member.intent}</span>
                        )}
                        <p className="interest-list">It's a mutual match ♥</p>
                        <button
                          className="primary-button"
                          type="button"
                          onClick={() => openChat(match)}
                        >
                          Message {member.display_name || 'your match'} →
                        </button>
                      </div>
                    </article>
                  );
                })}
          </div>
        )}
      </section>

      <nav className="bottom-nav" aria-label="Main navigation">
        <button
          className={tab === 'discover' ? 'nav-active' : ''}
          type="button"
          aria-current={tab === 'discover' ? 'page' : undefined}
          onClick={() => {
            setTab('discover');
            setMessage('');
          }}
        >
          Discover
        </button>

        <button
          className={tab === 'matches' ? 'nav-active' : ''}
          type="button"
          aria-current={tab === 'matches' ? 'page' : undefined}
          onClick={openMatches}
        >
          Matches{matches.length ? ` (${matches.length})` : ''}
        </button>

        <button type="button" onClick={openChats}>
          Chats<UnreadBadge count={totalUnread} />
        </button>

        <button type="button" onClick={openMyProfile} disabled={loading}>
          Profile
        </button>
      </nav>
    </main>
  );
}
