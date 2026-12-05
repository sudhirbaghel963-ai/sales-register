import React, { useState } from 'react';
import { supabase } from '../../lib/supabase';
import type { UserRole } from '../../types';
import { AnimatedModal } from '../common/Motion';

interface CreateUserModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export const CreateUserModal: React.FC<CreateUserModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
}) => {
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [role, setRole] = useState<UserRole>('partner');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanFullName = fullName.trim();
    const cleanUsername = username.toLowerCase().trim();

    if (!cleanFullName) {
      setError('Full name is required.');
      return;
    }

    if (!cleanUsername) {
      setError('User ID / Username is required.');
      return;
    }

    // Username pattern validation matching schema: ^[a-z0-9_]{3,30}$
    if (!/^[a-z0-9_]{3,30}$/.test(cleanUsername)) {
      setError('Username must be 3-30 characters with lowercase letters, numbers, or underscores only.');
      return;
    }

    if (!password) {
      setError('Password is required.');
      return;
    }

    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    try {
      setIsSubmitting(true);

      // Secure Administrative Provisioning via Edge Function utilizing official GoTrue Admin API
      // No service-role key is ever exposed to the client.
      const { data, error: fnErr } = await supabase.functions.invoke('admin-create-user', {
        body: {
          username: cleanUsername,
          full_name: cleanFullName,
          password: password,
          role: role,
        },
      });

      if (fnErr) {
        throw new Error(fnErr.message || 'Failed to contact provisioning service.');
      }

      if (data && data.error) {
        throw new Error(data.error);
      }

      onSuccess();
      onClose();
    } catch (err: any) {
      console.error('User creation exception:', err);
      setError(err.message || 'Failed to create user account.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AnimatedModal
      isOpen={isOpen}
      onClose={onClose}
      closeOnBackdrop={!isSubmitting}
      panelClassName="bg-white border border-border rounded-xl shadow-2xl max-w-md w-full overflow-hidden"
    >
      {(requestClose) => (
        <>
          <div className="p-4 border-b border-border flex items-center justify-between bg-light-background">
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-primary text-xl">person_add</span>
              <h2 className="text-sm font-bold text-text-primary">Create New User Account</h2>
            </div>
            <button
              type="button"
              onClick={requestClose}
              className="p-1 text-text-muted hover:text-text-primary rounded-lg transition"
            >
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>
          </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-lg flex items-center gap-2">
              <span className="material-symbols-outlined text-[16px]">error</span>
              <span>{error}</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-text-primary mb-1">
              Full Name <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              required
              autoFocus
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="e.g. Ramesh Kumar"
              className="w-full px-3 py-2 text-xs border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary focus:border-primary transition"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-text-primary mb-1">
              User ID / Username <span className="text-red-500">*</span>
            </label>
            <div className="relative">
              <input
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="e.g. ramesh_k"
                className="w-full px-3 py-2 text-xs border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary focus:border-primary font-mono transition"
              />
            </div>
            <p className="text-[10px] text-text-muted mt-1">
              3-30 lowercase characters (a-z, 0-9, _). Used to sign in.
            </p>
          </div>

          <div>
            <label className="block text-xs font-bold text-text-primary mb-1">
              Role Permission
            </label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as UserRole)}
              className="w-full px-3 py-2 text-xs border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary focus:border-primary font-medium transition"
            >
              <option value="partner">Partner / Staff (Operational Business Access)</option>
              <option value="sales_operator">Sales Operator (New Sale &amp; Own Today&apos;s Sales Only)</option>
              <option value="admin">Administrator (Full Access &amp; User Management)</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-text-primary mb-1">
                Password <span className="text-red-500">*</span>
              </label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Min 6 characters"
                className="w-full px-3 py-2 text-xs border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary focus:border-primary transition"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-text-primary mb-1">
                Confirm Password <span className="text-red-500">*</span>
              </label>
              <input
                type="password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repeat password"
                className="w-full px-3 py-2 text-xs border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary focus:border-primary transition"
              />
            </div>
          </div>

          <div className="pt-2 flex items-center justify-end gap-2 border-t border-border">
            <button
              type="button"
              onClick={requestClose}
              disabled={isSubmitting}
              className="px-4 py-2 border border-border text-xs font-semibold rounded-lg hover:bg-zinc-100 transition text-text-muted hover:text-text-primary"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-4 py-2 bg-primary hover:bg-primary-hover active:scale-95 text-white text-xs font-bold rounded-lg shadow-xs flex items-center gap-1.5 transition disabled:opacity-50"
            >
              {isSubmitting ? (
                <>
                  <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                  <span>Creating Account...</span>
                </>
              ) : (
                <>
                  <span className="material-symbols-outlined text-[16px]">how_to_reg</span>
                  <span>Create User</span>
                </>
              )}
            </button>
          </div>
        </form>
        </>
      )}
    </AnimatedModal>
  );
};
