import React, { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { DEFAULT_BUSINESS_NAME } from '../../types';

export const LoginScreen: React.FC = () => {
  const { signIn, signInWithGoogle, authError, clearAuthError } = useAuth();
  const [userId, setUserId] = useState('');
  const [password, setPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);

  const displayedError = errorMsg || authError || '';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    clearAuthError();

    if (!userId.trim() || !password) {
      setErrorMsg('Please enter both Email/User ID and password.');
      return;
    }

    setLoading(true);
    const { error } = await signIn(userId, password);
    setLoading(false);

    if (error) {
      setErrorMsg(error.message);
    }
  };

  const handleGoogleSignIn = async () => {
    setErrorMsg('');
    clearAuthError();
    setGoogleLoading(true);

    const { error } = await signInWithGoogle();
    if (error) {
      setErrorMsg(error.message);
      setGoogleLoading(false);
    }
  };

  const isBusy = loading || googleLoading;

  return (
    <div className="min-h-screen bg-cm-canvas flex flex-col items-center justify-center p-4 select-none">
      <div className="vm-section-enter max-w-[360px] w-full bg-cm-surface border border-cm-border rounded-cm-card p-6 shadow-cm-card space-y-4">
        {/* Brand Header */}
        <div className="text-center space-y-1">
          <img
            src="/logo.png"
            alt={`${DEFAULT_BUSINESS_NAME} Logo`}
            className="w-16 h-16 rounded-2xl object-contain bg-[#FEF6EB] mx-auto shadow-md border border-cm-border p-0.5 mb-2"
          />
          <h1 className="text-base font-bold tracking-tight text-cm-text">
            {DEFAULT_BUSINESS_NAME}
          </h1>
          <p className="text-xs text-cm-text-muted">
            Sales Register &amp; Digital Ledger
          </p>
        </div>

        {/* Error Alert */}
        {displayedError && (
          <div className="p-2.5 rounded-cm-input bg-cm-badge-critical-bg text-cm-badge-critical-text text-xs flex items-center gap-2">
            <span className="material-symbols-outlined text-[16px] shrink-0">error</span>
            <span>{displayedError}</span>
          </div>
        )}

        {/* Login Form */}
        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label className="block text-[11px] font-semibold text-cm-text-muted uppercase tracking-wider mb-1">
              Email or User ID
            </label>
            <input
              type="text"
              value={userId}
              disabled={isBusy}
              onChange={(e) => setUserId(e.target.value)}
              placeholder="Enter email or User ID"
              autoComplete="username"
              className="w-full px-3 py-2 text-xs bg-cm-surface border border-cm-border-input hover:border-cm-text-muted focus:border-cm-primary rounded-cm-input text-cm-text placeholder:text-cm-text-disabled focus:outline-none transition disabled:opacity-60"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-cm-text-muted uppercase tracking-wider mb-1">
              Password
            </label>
            <input
              type="password"
              value={password}
              disabled={isBusy}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter password"
              autoComplete="current-password"
              className="w-full px-3 py-2 text-xs bg-cm-surface border border-cm-border-input hover:border-cm-text-muted focus:border-cm-primary rounded-cm-input text-cm-text placeholder:text-cm-text-disabled focus:outline-none transition disabled:opacity-60"
            />
          </div>

          <button
            type="submit"
            disabled={isBusy}
            className="vm-pressable w-full h-10 bg-cm-primary hover:bg-cm-primary-hover active:scale-[0.99] disabled:opacity-50 text-white font-semibold text-xs rounded-cm-input shadow-sm transition flex items-center justify-center gap-2 mt-2 cursor-pointer"
          >
            {loading ? (
              <>
                <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin"></span>
                <span>Signing in...</span>
              </>
            ) : (
              <span>Sign In</span>
            )}
          </button>
        </form>

        {/* Divider */}
        <div className="relative flex items-center py-0.5">
          <div className="flex-grow border-t border-cm-border" />
          <span className="px-2.5 text-[10px] font-semibold uppercase tracking-wider text-cm-text-muted">
            or
          </span>
          <div className="flex-grow border-t border-cm-border" />
        </div>

        {/* Continue with Google */}
        <button
          type="button"
          onClick={handleGoogleSignIn}
          disabled={isBusy}
          aria-label="Continue with Google"
          className="vm-pressable w-full h-10 bg-white hover:bg-zinc-50 active:scale-[0.99] disabled:opacity-50 text-cm-text border border-cm-border hover:border-cm-border-input font-semibold text-xs rounded-cm-input shadow-2xs transition flex items-center justify-center gap-2.5 cursor-pointer"
        >
          {googleLoading ? (
            <>
              <span className="w-3.5 h-3.5 border-2 border-cm-primary/30 border-t-cm-primary rounded-full animate-spin" />
              <span>Redirecting to Google...</span>
            </>
          ) : (
            <>
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.37 24 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.37 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                />
              </svg>
              <span>Continue with Google</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
};
