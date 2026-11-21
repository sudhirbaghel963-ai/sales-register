import React, { useState } from 'react';
import { useAuth } from '../../context/AuthContext';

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
      setErrorMsg('Please enter both User ID and password.');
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
      <div className="max-w-[360px] w-full bg-cm-surface border border-cm-border rounded-cm-card p-6 shadow-cm-card space-y-4">
        {/* Brand Header */}
        <div className="text-center space-y-1">
          <div className="w-9 h-9 rounded-cm-input bg-cm-primary text-white mx-auto flex items-center justify-center font-bold text-base shadow-sm">
            <span className="material-symbols-outlined text-[20px]">storefront</span>
          </div>
          <h1 className="text-base font-bold tracking-tight text-cm-text">
            Apex Trading Co.
          </h1>
          <p className="text-xs text-cm-text-muted">
            Sales Register &amp; Digital Khata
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
              User ID
            </label>
            <input
              type="text"
              value={userId}
              onChange={(e) => setUserId(e.target.value)}
              placeholder="e.g. admin or partner_rahul"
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
            className="w-full h-10 bg-cm-primary hover:bg-cm-primary-hover active:scale-[0.99] disabled:opacity-50 text-white font-semibold text-xs rounded-cm-input shadow-sm transition flex items-center justify-center gap-2 mt-2"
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

        {/* Quick Demo Credentials Footer */}
        <div className="pt-3 border-t border-cm-divider text-[11px] text-cm-text-muted space-y-1.5">
          <div className="font-semibold text-cm-text flex items-center justify-between">
            <span>Quick Auto-Fill:</span>
            <span className="text-[10px] text-cm-badge-paid-text font-normal">Active</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setUserId('admin');
              setPassword('adminpassword123');
            }}
            className="w-full text-left flex justify-between items-center p-2 rounded-cm-input bg-cm-surface-subtle hover:bg-cm-surface-hover border border-cm-border transition cursor-pointer"
          >
            <div>
              <span className="font-semibold text-cm-text block">Admin Account</span>
              <span className="font-mono text-[10px] text-cm-text-muted">admin • adminpassword123</span>
            </div>
            <span className="text-[10px] font-semibold text-cm-text bg-cm-surface px-2 py-0.5 rounded border border-cm-border">
              Fill Admin
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              setUserId('partner_rahul');
              setPassword('partner123');
            }}
            className="w-full text-left flex justify-between items-center p-2 rounded-cm-input bg-cm-surface-subtle hover:bg-cm-surface-hover border border-cm-border transition cursor-pointer"
          >
            <div>
              <span className="font-semibold text-cm-text block">Partner Account</span>
              <span className="font-mono text-[10px] text-cm-text-muted">partner_rahul • partner123</span>
            </div>
            <span className="text-[10px] font-semibold text-cm-text bg-cm-surface px-2 py-0.5 rounded border border-cm-border">
              Fill Partner
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
