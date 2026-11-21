import React, { createContext, useContext, useEffect, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { userIdToEmail } from '../lib/authUtils';

export interface UserProfile {
  id: string;
  username: string;
  full_name: string;
  role: 'admin' | 'partner';
  is_active: boolean;
}

interface AuthContextType {
  user: User | null;
  profile: UserProfile | null;
  session: Session | null;
  loading: boolean;
  isAdmin: boolean;
  signIn: (userId: string, password: string) => Promise<{ error: Error | null }>;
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

  const isConfigured = Boolean(
    import.meta.env.VITE_SUPABASE_URL && 
    import.meta.env.VITE_SUPABASE_ANON_KEY &&
    !import.meta.env.VITE_SUPABASE_URL.includes('your-project.supabase.co') &&
    !import.meta.env.VITE_SUPABASE_URL.includes('placeholder-project')
  );

  // Fetch user profile from PostgreSQL profiles table
  const fetchProfile = async (userId: string) => {
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .single();

      if (error || !data) {
        console.error('Error fetching profile:', error);
        return null;
      }
      return data as UserProfile;
    } catch (err) {
      console.error('Profile fetch exception:', err);
      return null;
    }
  };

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
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      setSession(session);
      setUser(session?.user ?? null);
      if (session?.user) {
        const userProfile = await fetchProfile(session.user.id);
        if (userProfile && !userProfile.is_active) {
          // Inactive user block: Immediately force sign out
          await supabase.auth.signOut();
          setSession(null);
          setUser(null);
          setProfile(null);
        } else {
          setProfile(userProfile);
        }
      }
      setLoading(false);
    });

    // 2. Realtime Auth State Listener
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      async (_event, session) => {
        setSession(session);
        setUser(session?.user ?? null);
        if (session?.user) {
          const userProfile = await fetchProfile(session.user.id);
          if (userProfile && !userProfile.is_active) {
            await supabase.auth.signOut();
            setSession(null);
            setUser(null);
            setProfile(null);
          } else {
            setProfile(userProfile);
          }
        } else {
          setProfile(null);
        }
        setLoading(false);
      }
    );

    return () => {
      subscription.unsubscribe();
    };
  }, [isConfigured]);

  // Sign In using User ID and Password
  const signIn = async (userId: string, pass: string): Promise<{ error: Error | null }> => {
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

  const signOut = async () => {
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

  const value: AuthContextType = {
    user,
    profile,
    session,
    loading,
    isAdmin: profile?.role === 'admin' && profile?.is_active === true,
    signIn,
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
