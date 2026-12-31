import React, { createContext, useContext, useEffect, useState, useRef, useCallback } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { userIdToEmail } from '../lib/authUtils';
import { clearAllAppCaches } from '../lib/appCache';
import type { UserRole } from '../types';

export interface UserProfile {
  id: string;
  username: string;
  full_name: string;
  role: UserRole;
  is_active: boolean;
}

interface AuthContextType {
  user: User | null;
  profile: UserProfile | null;
  session: Session | null;
  loading: boolean;
  authError: string | null;
  isAdmin: boolean;
  isPartner: boolean;
  isSalesOperator: boolean;
  hasFullAccess: boolean;
  signIn: (userId: string, password: string) => Promise<{ error: Error | null }>;
  signInWithGoogle: () => Promise<{ error: Error | null }>;
  clearAuthError: () => void;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

// Local fallback demo accounts when running without live Supabase credentials
const LOCAL_MOCK_ACCOUNTS: Record<string, { pass: string; profile: UserProfile }> = {
  admin: {
    pass: 'admin123',
    profile: {
      id: '00000000-0000-0000-0000-000000000001',
      username: 'admin',
      full_name: 'Sudhir (Admin)',
      role: 'admin',
      is_active: true,
    },
  },
  partner_rahul: {
    pass: 'partner123',
    profile: {
      id: '00000000-0000-0000-0000-000000000002',
      username: 'partner_rahul',
      full_name: 'Rahul (Partner)',
      role: 'partner',
      is_active: true,
    },
  },
  operator_ravi: {
    pass: 'operator123',
    profile: {
      id: '00000000-0000-0000-0000-000000000004',
      username: 'operator_ravi',
      full_name: 'Ravi (Sales Operator)',
      role: 'sales_operator',
      is_active: true,
    },
  },
  inactive_user: {
    pass: 'inactive123',
    profile: {
      id: '00000000-0000-0000-0000-000000000003',
      username: 'inactive_user',
      full_name: 'Deactivated User',
      role: 'partner',
      is_active: false,
    },
  },
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const searchParams = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const rawDesc =
      searchParams.get('error_description') ||
      hashParams.get('error_description') ||
      searchParams.get('error') ||
      hashParams.get('error');
    return rawDesc ? decodeURIComponent(rawDesc.replace(/\+/g, ' ')) : null;
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (
      window.location.search.includes('error') ||
      window.location.hash.includes('error')
    ) {
      window.history.replaceState(null, '', window.location.pathname);
    }
  }, []);

  const isConfigured = Boolean(
    import.meta.env.VITE_SUPABASE_URL && 
    import.meta.env.VITE_SUPABASE_ANON_KEY &&
    !import.meta.env.VITE_SUPABASE_URL.includes('your-project.supabase.co') &&
    !import.meta.env.VITE_SUPABASE_URL.includes('placeholder-project')
  );

  const inflightProfileRef = useRef<{ userId: string; promise: Promise<UserProfile | null> } | null>(null);
  const loadedProfileRef = useRef<UserProfile | null>(null);

  // Fetch user profile from PostgreSQL profiles table (deduplicated + selective columns)
  const fetchProfile = useCallback(async (userId: string, force = false): Promise<UserProfile | null> => {
    if (!force && loadedProfileRef.current?.id === userId) {
      return loadedProfileRef.current;
    }
    if (!force && inflightProfileRef.current?.userId === userId) {
      return inflightProfileRef.current.promise;
    }

    const promise = (async () => {
      try {
        const { data, error } = await supabase
          .from('profiles')
          .select('id, username, full_name, role, is_active')
          .eq('id', userId)
          .single();

        if (error || !data) {
          console.error('Error fetching profile:', error);
          return null;
        }
        const prof = data as UserProfile;
        loadedProfileRef.current = prof;
        return prof;
      } catch (err) {
        console.error('Profile fetch exception:', err);
        return null;
      } finally {
        if (inflightProfileRef.current?.userId === userId) {
          inflightProfileRef.current = null;
        }
      }
    })();

    inflightProfileRef.current = { userId, promise };
    return promise;
  }, []);

  useEffect(() => {
    if (!isConfigured) {
      // Check for saved offline demo session
      const savedMock = localStorage.getItem('apex_sales_mock_profile');
      if (savedMock) {
        try {
          const parsed = JSON.parse(savedMock) as UserProfile;
          setProfile(parsed);
          setUser({ id: parsed.id, email: `${parsed.username}@business.local` } as User);
        } catch {
          localStorage.removeItem('apex_sales_mock_profile');
        }
      }
      setLoading(false);
      return;
    }

    // 1. Initial active session check
    let mounted = true;
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (!mounted) return;
      setSession(session);
      setUser(session?.user ?? null);
      if (session?.user) {
        const userProfile = await fetchProfile(session.user.id);
        if (!mounted) return;
        if (!userProfile || !userProfile.is_active) {
          await supabase.auth.signOut();
          loadedProfileRef.current = null;
          clearAllAppCaches();
          setSession(null);
          setUser(null);
          setProfile(null);
          setAuthError(
            'This account is not authorized or has been deactivated. Contact the Administrator.'
          );
        } else {
          setAuthError(null);
          setProfile(userProfile);
        }
      }
      if (mounted) setLoading(false);
    });

    // 2. Realtime Auth State Listener
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      async (event, session) => {
        if (!mounted) return;
        setSession(session);
        setUser(session?.user ?? null);
        if (session?.user) {
          const forceRefresh = event === 'USER_UPDATED' || event === 'SIGNED_IN';
          const userProfile = await fetchProfile(session.user.id, forceRefresh);
          if (!mounted) return;
          if (!userProfile || !userProfile.is_active) {
            await supabase.auth.signOut();
            loadedProfileRef.current = null;
            clearAllAppCaches();
            setSession(null);
            setUser(null);
            setProfile(null);
            setAuthError(
              'This account is not authorized or has been deactivated. Contact the Administrator.'
            );
          } else {
            setAuthError(null);
            setProfile(userProfile);
          }
        } else {
          loadedProfileRef.current = null;
          clearAllAppCaches();
          setProfile(null);
        }
        if (mounted) setLoading(false);
      }
    );

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [isConfigured, fetchProfile]);

  // Sign In using User ID and Password
  const signIn = async (userId: string, pass: string): Promise<{ error: Error | null }> => {
    setAuthError(null);
    const cleanId = userId.toLowerCase().trim();

    if (!isConfigured) {
      // Offline fallback authentication verification
      const mock = LOCAL_MOCK_ACCOUNTS[cleanId];
      if (!mock || mock.pass !== pass) {
        return { error: new Error('Invalid User ID or password.') };
      }
      if (!mock.profile.is_active) {
        return { error: new Error('Account deactivated. Contact the Administrator.') };
      }

      setProfile(mock.profile);
      setUser({ id: mock.profile.id, email: `${cleanId}@business.local` } as User);
      localStorage.setItem('apex_sales_mock_profile', JSON.stringify(mock.profile));
      return { error: null };
    }

    const email = userIdToEmail(cleanId);
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password: pass,
    });

    if (error) {
      return { error: new Error('Invalid User ID or password.') };
    }

    if (data.user) {
      const userProfile = await fetchProfile(data.user.id);
      if (!userProfile || !userProfile.is_active) {
        await supabase.auth.signOut();
        return { error: new Error('Your account is deactivated. Contact the Administrator.') };
      }
      setProfile(userProfile);
    }

    return { error: null };
  };

  // Continue with Google OAuth
  const signInWithGoogle = async (): Promise<{ error: Error | null }> => {
    setAuthError(null);

    if (!isConfigured) {
      return {
        error: new Error('Google Sign-In requires live Supabase authentication configuration.'),
      };
    }

    const redirectTo = typeof window !== 'undefined' ? window.location.origin : undefined;
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo,
        queryParams: {
          prompt: 'select_account',
        },
      },
    });

    if (error) {
      return {
        error: new Error(
          error.message || 'Could not start Google Sign-In. Please verify Google OAuth settings in Supabase.'
        ),
      };
    }

    return { error: null };
  };

  const clearAuthError = useCallback(() => {
    setAuthError(null);
  }, []);

  const signOut = async () => {
    loadedProfileRef.current = null;
    clearAllAppCaches();
    if (!isConfigured) {
      localStorage.removeItem('apex_sales_mock_profile');
      setProfile(null);
      setUser(null);
      setSession(null);
      return;
    }
    await supabase.auth.signOut();
    setProfile(null);
    setUser(null);
    setSession(null);
  };

  const isActive = profile?.is_active === true;
  const isAdmin = isActive && profile?.role === 'admin';
  const isPartner = isActive && profile?.role === 'partner';
  const isSalesOperator = isActive && profile?.role === 'sales_operator';
  const hasFullAccess = isAdmin || isPartner;

  const value: AuthContextType = {
    user,
    profile,
    session,
    loading,
    authError,
    isAdmin,
    isPartner,
    isSalesOperator,
    hasFullAccess,
    signIn,
    signInWithGoogle,
    clearAuthError,
    signOut,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
