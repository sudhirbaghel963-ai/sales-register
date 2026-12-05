import React, { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { DEFAULT_BUSINESS_NAME } from '../../types';

export const LoginScreen: React.FC = () => {
  const { signIn } = useAuth();
  const [userId, setUserId] = useState('');
  const [password, setPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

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
        {errorMsg && (
          <div className="p-2.5 rounded-cm-input bg-cm-badge-critical-bg text-cm-badge-critical-text text-xs flex items-center gap-2">
            <span className="material-symbols-outlined text-[16px] shrink-0">error</span>
            <span>{errorMsg}</span>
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
              onChange={(e) => setUserId(e.target.value)}
              placeholder="Enter email or User ID"
              autoComplete="username"
              className="w-full px-3 py-2 text-xs bg-cm-surface border border-cm-border-input hover:border-cm-text-muted focus:border-cm-primary rounded-cm-input text-cm-text placeholder:text-cm-text-disabled focus:outline-none transition"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-cm-text-muted uppercase tracking-wider mb-1">
              Password
            </label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter password"
              autoComplete="current-password"
              className="w-full px-3 py-2 text-xs bg-cm-surface border border-cm-border-input hover:border-cm-text-muted focus:border-cm-primary rounded-cm-input text-cm-text placeholder:text-cm-text-disabled focus:outline-none transition"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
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
      </div>
    </div>
  );
};
