import React, { useState, useEffect, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import type { UserProfile } from '../../context/AuthContext';
import { AnimatedModal } from '../common/Motion';

export const UserManagementModal: React.FC<{ isOpen: boolean; onClose: () => void }> = ({
  isOpen,
  onClose,
}) => {
  const { profile: currentUserProfile, isAdmin } = useAuth();
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [hasFetched, setHasFetched] = useState(false);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const [newUsername, setNewUsername] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<'admin' | 'partner' | 'sales_operator'>('partner');
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const loadUsers = useCallback(async () => {
    if (!isAdmin) return;
    try {
      setLoadingUsers(true);
      setErrorMsg('');
      const { data, error } = await supabase
        .from('profiles')
        .select('id, username, full_name, role, is_active')
        .order('created_at', { ascending: false });

      if (error) throw error;
      setUsers((data as UserProfile[]) || []);
    } catch (err: any) {
      console.error('Failed to load user directory:', err);
      setErrorMsg(err?.message || 'Failed to load accounts.');
    } finally {
      setLoadingUsers(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    if (!isOpen || !isAdmin) return;
    let cancelled = false;
    (async () => {
      try {
        const { data, error } = await supabase
          .from('profiles')
          .select('id, username, full_name, role, is_active')
          .order('created_at', { ascending: false });
        if (cancelled) return;
        if (error) throw error;
        setUsers((data as UserProfile[]) || []);
      } catch (err: any) {
        if (cancelled) return;
        console.error('Failed to load user directory:', err);
        setErrorMsg(err?.message || 'Failed to load accounts.');
      } finally {
        if (!cancelled) setHasFetched(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isOpen, isAdmin]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    if (!isAdmin) {
      setErrorMsg('Access denied: Only active administrators can create users.');
      return;
    }

    const cleanUsername = newUsername.toLowerCase().trim();
    const cleanFullName = newFullName.trim();
    if (!/^[a-z0-9_]{3,30}$/.test(cleanUsername)) {
      setErrorMsg('User ID must be 3-30 lowercase characters, numbers or underscores.');
      return;
    }

    if (!cleanFullName) {
      setErrorMsg('Full Name is required.');
      return;
    }

    if (users.some((u) => u.username === cleanUsername)) {
      setErrorMsg('User ID already exists. Please pick another.');
      return;
    }

    if (!newPassword || newPassword.length < 6) {
      setErrorMsg('Password must be at least 6 characters.');
      return;
    }

    try {
      setSubmitting(true);
      const { data, error: fnErr } = await supabase.functions.invoke('admin-create-user', {
        body: {
          username: cleanUsername,
          full_name: cleanFullName,
          password: newPassword,
          role: newRole,
        },
      });

      if (fnErr) {
        throw new Error(fnErr.message || 'Failed to contact provisioning service.');
      }
      if (data && data.error) {
        throw new Error(data.error);
      }

      setSuccessMsg(`User ${cleanUsername} created successfully.`);
      setNewUsername('');
      setNewFullName('');
      setNewPassword('');
      await loadUsers();
    } catch (err: any) {
      console.error('User creation error:', err);
      setErrorMsg(err?.message || 'Failed to create user account.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleStatus = async (targetUser: UserProfile) => {
    if (!isAdmin) return;
    setErrorMsg('');
    setSuccessMsg('');

    if (targetUser.role === 'admin' && targetUser.is_active) {
      const activeAdminCount = users.filter((a) => a.role === 'admin' && a.is_active).length;
      if (activeAdminCount <= 1 || targetUser.id === currentUserProfile?.id) {
        setErrorMsg('Cannot deactivate your sole active Administrator account.');
        return;
      }
    }

    try {
      setTogglingId(targetUser.id);
      const nextStatus = !targetUser.is_active;
      const { error: rpcErr } = await supabase.rpc('rpc_admin_toggle_user_status', {
        p_target_user_id: targetUser.id,
        p_is_active: nextStatus,
      });
      if (rpcErr) throw rpcErr;

      setSuccessMsg(
        `Account "${targetUser.username}" ${nextStatus ? 'activated' : 'deactivated'}.`
      );
      await loadUsers();
    } catch (err: any) {
      console.error('Failed to update user status:', err);
      setErrorMsg(err?.message || 'Failed to update account status.');
    } finally {
      setTogglingId(null);
    }
  };

  return (
    <AnimatedModal
      isOpen={isOpen}
      onClose={onClose}
      backdropClassName="bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4"
      panelClassName="bg-light-surface border border-border rounded-2xl shadow-xl max-w-xl w-full max-h-[85vh] overflow-y-auto p-6 space-y-5"
    >
      {(requestClose) => (
        <>
          <div className="flex items-center justify-between border-b border-border pb-3">
            <div>
              <h2 className="text-base font-bold text-text-primary flex items-center gap-2">
                <span className="material-symbols-outlined text-primary text-[20px]">manage_accounts</span>
                User &amp; Partner Management (Admin Only)
              </h2>
              <p className="text-xs text-text-muted">Create staff accounts, activate or deactivate business access</p>
            </div>
            <button
              onClick={requestClose}
              className="p-1 text-text-muted hover:text-text-primary rounded-lg hover:bg-light-background"
            >
              <span className="material-symbols-outlined text-[20px]">close</span>
            </button>
          </div>

        {errorMsg && (
          <div className="p-2.5 rounded-lg bg-danger-subtle text-danger-dark text-xs flex items-center gap-2">
            <span className="material-symbols-outlined text-[16px]">error</span>
            <span>{errorMsg}</span>
          </div>
        )}

        {successMsg && (
          <div className="p-2.5 rounded-lg bg-success-subtle text-success-dark text-xs flex items-center gap-2">
            <span className="material-symbols-outlined text-[16px]">check_circle</span>
            <span>{successMsg}</span>
          </div>
        )}

        {/* Existing Users List (Live Supabase Profiles) */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <div className="text-xs font-semibold text-text-secondary uppercase tracking-wider">
              Accounts ({users.length})
            </div>
            <button
              type="button"
              onClick={loadUsers}
              disabled={loadingUsers}
              className="text-[11px] font-medium text-primary hover:underline disabled:opacity-50"
            >
              {loadingUsers ? 'Refreshing...' : 'Refresh'}
            </button>
          </div>
          <div className="divide-y divide-border border border-border rounded-xl overflow-hidden bg-light-background/40">
            {(!hasFetched || loadingUsers) && users.length === 0 ? (
              <div className="p-4 text-center text-xs text-text-muted bg-light-surface">
                Loading accounts...
              </div>
            ) : users.length === 0 ? (
              <div className="p-4 text-center text-xs text-text-muted bg-light-surface">
                No accounts found.
              </div>
            ) : (
              users.map((u) => (
                <div key={u.id} className="p-3 flex items-center justify-between text-xs bg-light-surface">
                  <div>
                    <div className="font-semibold text-text-primary flex items-center gap-2 flex-wrap">
                      <span>{u.full_name}</span>
                      <span className="font-mono text-text-muted text-[11px]">(@{u.username})</span>
                      <span
                        className={`text-[9px] px-1.5 py-0.2 rounded font-bold uppercase ${
                          u.role === 'admin' ? 'bg-primary/10 text-primary' : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {u.role}
                      </span>
                    </div>
                    <div className="text-[10px] text-text-muted mt-0.5">
                      Status:{' '}
                      <span className={u.is_active ? 'text-success font-semibold' : 'text-danger font-semibold'}>
                        {u.is_active ? 'Active' : 'Deactivated'}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={togglingId === u.id}
                    onClick={() => handleToggleStatus(u)}
                    className={`px-2.5 py-1 text-xs font-semibold rounded-lg border transition disabled:opacity-50 ${
                      u.is_active
                        ? 'border-danger/30 text-danger hover:bg-danger-subtle'
                        : 'border-success/30 text-success hover:bg-success-subtle'
                    }`}
                  >
                    {togglingId === u.id ? 'Updating...' : u.is_active ? 'Deactivate' : 'Activate'}
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Create User Form */}
        <form onSubmit={handleCreateUser} className="space-y-3 pt-3 border-t border-border">
          <div className="text-xs font-semibold text-text-secondary uppercase tracking-wider">
            Create New Account
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-text-muted mb-1">User ID</label>
              <input
                type="text"
                placeholder="e.g. partner_amit"
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-light-background border border-border rounded-lg text-text-primary focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-text-muted mb-1">Full Name</label>
              <input
                type="text"
                placeholder="e.g. Amit Kumar"
                value={newFullName}
                onChange={(e) => setNewFullName(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-light-background border border-border rounded-lg text-text-primary focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-text-muted mb-1">Password</label>
              <input
                type="password"
                placeholder="Min 6 characters"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-light-background border border-border rounded-lg text-text-primary focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-text-muted mb-1">Role</label>
              <select
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as 'admin' | 'partner' | 'sales_operator')}
                className="w-full px-2 py-1.5 text-xs bg-light-background border border-border rounded-lg text-text-primary focus:outline-none focus:ring-1 focus:ring-primary"
              >
                <option value="partner">Partner</option>
                <option value="sales_operator">Sales Operator</option>
                <option value="admin">Admin</option>
              </select>
            </div>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 bg-primary hover:bg-primary-hover text-on-primary font-semibold text-xs rounded-lg shadow-sm transition disabled:opacity-50"
            >
              {submitting ? 'Creating...' : '+ Create Account'}
            </button>
          </div>
        </form>
        </>
      )}
    </AnimatedModal>
  );
};
