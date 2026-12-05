import React, { useState, useEffect, useMemo, useCallback, lazy, Suspense } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth, type UserProfile } from '../../context/AuthContext';
import { AnimatedModal } from '../common/Motion';

const CreateUserModal = lazy(() =>
  import('./CreateUserModal').then((m) => ({ default: m.CreateUserModal }))
);

export const UserManagementScreen: React.FC = () => {
  const { profile: currentUserProfile, isAdmin } = useAuth();
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Filters & Search
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');

  // Modals & Action Confirmation
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [toggleConfirmTarget, setToggleConfirmTarget] = useState<UserProfile | null>(null);
  const [isToggling, setIsToggling] = useState(false);
  const [updatingRoleUserId, setUpdatingRoleUserId] = useState<string | null>(null);

  const loadUsers = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      const { data, error: err } = await supabase
        .from('profiles')
        .select('id, username, full_name, role, is_active, created_at')
        .order('created_at', { ascending: false });

      if (err) throw err;
      setUsers((data as UserProfile[]) || []);
    } catch (err: any) {
      console.error('Failed to load user directory:', err);
      setError(err.message || 'Failed to load user directory.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isAdmin) {
      loadUsers();
    }
  }, [isAdmin, loadUsers]);

  // Filter users (always declared before early returns to satisfy Rules of Hooks)
  const filteredUsers = useMemo(() => {
    return users.filter((u) => {
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchName = u.full_name.toLowerCase().includes(q);
        const matchUsername = u.username.toLowerCase().includes(q);
        if (!matchName && !matchUsername) return false;
      }

      if (statusFilter === 'active' && !u.is_active) return false;
      if (statusFilter === 'inactive' && u.is_active) return false;

      return true;
    });
  }, [users, searchQuery, statusFilter]);

  // If not admin, render access denied guard
  if (!isAdmin) {
    return (
      <div className="bg-white border border-border rounded-xl p-10 text-center space-y-3 max-w-lg mx-auto shadow-xs">
        <span className="material-symbols-outlined text-4xl text-amber-600">lock</span>
        <h2 className="text-base font-bold text-text-primary">
          Administrator Access Required
        </h2>
        <p className="text-xs text-text-muted">
          User management and credential administration is restricted to active system administrators.
        </p>
      </div>
    );
  }

  const handleRoleChange = async (targetUser: UserProfile, nextRole: 'admin' | 'partner' | 'sales_operator') => {
    if (targetUser.role === nextRole) return;
    if (targetUser.id === currentUserProfile?.id && nextRole !== 'admin') {
      setError('You cannot demote your own currently signed-in Administrator account.');
      return;
    }

    try {
      setUpdatingRoleUserId(targetUser.id);
      setError(null);

      const { error: rpcErr } = await supabase.rpc('rpc_admin_update_user_role', {
        p_target_user_id: targetUser.id,
        p_new_role: nextRole,
      });

      if (rpcErr) throw rpcErr;

      const roleLabel =
        nextRole === 'admin'
          ? 'Administrator'
          : nextRole === 'sales_operator'
          ? 'Sales Operator'
          : 'Partner / Staff';

      setSuccessMessage(`Updated "${targetUser.username}" role to ${roleLabel}.`);
      setTimeout(() => setSuccessMessage(null), 4000);
      await loadUsers();
    } catch (err: any) {
      console.error('Failed to change user role:', err);
      setError(err.message || 'Failed to update user role.');
    } finally {
      setUpdatingRoleUserId(null);
    }
  };

  // Execute Toggle User Status via rpc_admin_toggle_user_status
  const handleToggleStatus = async () => {
    if (!toggleConfirmTarget) return;

    // Guard: Prevent deactivating the currently logged in Admin if doing so would lock out the store
    if (toggleConfirmTarget.id === currentUserProfile?.id && toggleConfirmTarget.is_active) {
      const activeAdmins = users.filter((u) => u.role === 'admin' && u.is_active);
      if (activeAdmins.length <= 1) {
        setError('Cannot deactivate the sole active Administrator account. Create another active admin first.');
        setToggleConfirmTarget(null);
        return;
      }
    }

    try {
      setIsToggling(true);
      setError(null);

      const targetStatus = !toggleConfirmTarget.is_active;

      const { error: rpcErr } = await supabase.rpc('rpc_admin_toggle_user_status', {
        p_target_user_id: toggleConfirmTarget.id,
        p_is_active: targetStatus,
      });

      if (rpcErr) throw rpcErr;

      setSuccessMessage(
        `User account "${toggleConfirmTarget.username}" was successfully ${
          targetStatus ? 'activated' : 'deactivated'
        }.`
      );
      setTimeout(() => setSuccessMessage(null), 4000);
      setToggleConfirmTarget(null);
      await loadUsers();
    } catch (err: any) {
      console.error('Failed to toggle user status:', err);
      setError(err.message || 'Failed to change user status.');
    } finally {
      setIsToggling(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* 1. Header Toolbar */}
      <div className="bg-white p-4 rounded-xl border border-border shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-2xl text-primary">manage_accounts</span>
            <h1 className="text-lg font-bold text-text-primary tracking-tight">
              User Directory &amp; Staff Access
            </h1>
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-zinc-100 text-zinc-600 border border-zinc-200">
              {users.length} Users
            </span>
          </div>
          <p className="text-xs text-text-muted mt-0.5">
            Administer staff logins, roles, and active credential authorizations across the store
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={loadUsers}
            disabled={loading}
            className="p-2 text-text-muted hover:text-text-primary hover:bg-zinc-100 rounded-lg border border-border transition flex items-center justify-center"
            title="Refresh user directory"
          >
            <span className={`material-symbols-outlined text-[18px] ${loading ? 'animate-spin' : ''}`}>
              refresh
            </span>
          </button>

          <button
            onClick={() => setIsCreateModalOpen(true)}
            className="py-2 px-3.5 bg-primary hover:bg-primary-hover active:scale-95 text-white text-xs font-bold rounded-lg shadow-xs flex items-center gap-1.5 transition"
          >
            <span className="material-symbols-outlined text-[18px]">person_add</span>
            <span>Create User</span>
          </button>
        </div>
      </div>

      {/* Notifications */}
      {successMessage && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded-xl flex items-center gap-2">
          <span className="material-symbols-outlined text-[18px] text-emerald-600">check_circle</span>
          <span>{successMessage}</span>
        </div>
      )}

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-xl flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[18px]">error</span>
            <span>{error}</span>
          </div>
          <button onClick={loadUsers} className="underline font-bold hover:text-red-900">
            Dismiss
          </button>
        </div>
      )}

      {/* 2. Search & Filter Bar */}
      <div className="vm-section-enter vm-stagger-1 bg-white border border-border rounded-xl p-3.5 shadow-xs flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1">
          <span className="material-symbols-outlined absolute left-3 top-2.5 text-[18px] text-text-muted">
            search
          </span>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by staff full name or username..."
            className="w-full pl-9 pr-3 py-2 text-xs border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary focus:border-primary transition"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-2.5 text-text-muted hover:text-text-primary"
            >
              <span className="material-symbols-outlined text-[16px]">close</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 self-start sm:self-auto">
          <button
            onClick={() => setStatusFilter('all')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition ${
              statusFilter === 'all'
                ? 'bg-zinc-800 text-white border-zinc-800'
                : 'bg-white text-text-muted border-border hover:bg-zinc-50'
            }`}
          >
            All ({users.length})
          </button>
          <button
            onClick={() => setStatusFilter('active')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition ${
              statusFilter === 'active'
                ? 'bg-emerald-700 text-white border-emerald-700'
                : 'bg-white text-emerald-700 border-border hover:bg-emerald-50'
            }`}
          >
            Active ({users.filter((u) => u.is_active).length})
          </button>
          <button
            onClick={() => setStatusFilter('inactive')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition ${
              statusFilter === 'inactive'
                ? 'bg-red-700 text-white border-red-700'
                : 'bg-white text-red-700 border-border hover:bg-red-50'
            }`}
          >
            Inactive ({users.filter((u) => !u.is_active).length})
          </button>
        </div>
      </div>

      {/* 3. User Table / Mobile Cards */}
      <div className="vm-section-enter vm-stagger-2 bg-white border border-border rounded-xl shadow-xs overflow-hidden">
        {loading ? (
          <div className="py-16 text-center space-y-2">
            <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin mx-auto"></div>
            <p className="text-xs text-text-muted">Loading user accounts...</p>
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="py-16 text-center space-y-2">
            <span className="material-symbols-outlined text-4xl text-text-muted">people</span>
            <h3 className="text-sm font-bold text-text-primary">No users found</h3>
            <p className="text-xs text-text-muted max-w-xs mx-auto">
              {searchQuery || statusFilter !== 'all'
                ? 'No user matched your filter criteria.'
                : 'No users registered yet.'}
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Table View */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-light-background border-b border-border text-[11px] text-text-muted font-bold tracking-wider uppercase">
                    <th className="py-3 px-4">Full Name</th>
                    <th className="py-3 px-4">User ID / Username</th>
                    <th className="py-3 px-4">System Role</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-center">Authorization Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border text-xs">
                  {filteredUsers.map((u) => {
                    const isSelf = u.id === currentUserProfile?.id;
                    return (
                      <tr key={u.id} className="hover:bg-zinc-50/80 transition">
                        <td className="py-3 px-4 font-bold text-text-primary">
                          <div className="flex items-center gap-2">
                            <span>{u.full_name}</span>
                            {isSelf && (
                              <span className="text-[10px] px-1.5 py-0.5 bg-blue-100 text-blue-800 rounded font-semibold">
                                You
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono font-medium text-text-primary">
                          {u.username}
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2">
                            <span
                              className={`inline-block px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                                u.role === 'admin'
                                  ? 'bg-purple-100 text-purple-900 border border-purple-200'
                                  : u.role === 'sales_operator'
                                  ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                  : 'bg-blue-50 text-blue-800 border border-blue-200'
                              }`}
                            >
                              {u.role === 'admin'
                                ? 'Administrator'
                                : u.role === 'sales_operator'
                                ? 'Sales Operator'
                                : 'Partner / Staff'}
                            </span>
                            {!isSelf && (
                              <select
                                aria-label={`Change role for ${u.username}`}
                                value={u.role}
                                disabled={updatingRoleUserId === u.id}
                                onChange={(e) =>
                                  handleRoleChange(u, e.target.value as 'admin' | 'partner' | 'sales_operator')
                                }
                                className="px-2 py-1 text-[11px] border border-border rounded-md bg-light-background text-text-primary focus:bg-white focus:ring-1 focus:ring-primary disabled:opacity-50"
                              >
                                <option value="partner">Partner / Staff</option>
                                <option value="sales_operator">Sales Operator</option>
                                <option value="admin">Administrator</option>
                              </select>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                              u.is_active
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-red-50 text-red-700 border border-red-200'
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                u.is_active ? 'bg-emerald-600' : 'bg-red-600'
                              }`}
                            ></span>
                            {u.is_active ? 'Active' : 'Deactivated'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-center">
                          <button
                            onClick={() => setToggleConfirmTarget(u)}
                            className={`px-3 py-1 rounded-lg text-xs font-bold transition inline-flex items-center gap-1 ${
                              u.is_active
                                ? 'bg-red-50 text-red-700 hover:bg-red-100 border border-red-200'
                                : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200'
                            }`}
                          >
                            <span className="material-symbols-outlined text-[15px]">
                              {u.is_active ? 'person_off' : 'how_to_reg'}
                            </span>
                            <span>{u.is_active ? 'Deactivate' : 'Activate'}</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Card View */}
            <div className="md:hidden divide-y divide-border">
              {filteredUsers.map((u) => {
                const isSelf = u.id === currentUserProfile?.id;
                return (
                  <div key={u.id} className="p-3.5 space-y-2 hover:bg-zinc-50 transition">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-sm text-text-primary flex items-center gap-1.5">
                          <span>{u.full_name}</span>
                          {isSelf && (
                            <span className="text-[10px] px-1.5 py-0.2 bg-blue-100 text-blue-800 rounded font-semibold">
                              You
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-xs text-text-muted mt-0.5">
                          @{u.username}
                        </div>
                      </div>

                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          u.is_active
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-red-50 text-red-700 border border-red-200'
                        }`}
                      >
                        {u.is_active ? 'Active' : 'Inactive'}
                      </span>
                    </div>

                    <div className="flex items-center justify-between pt-1 gap-2 flex-wrap">
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-medium text-text-muted">
                          Role:{' '}
                          <strong className="text-text-primary">
                            {u.role === 'admin'
                              ? 'Administrator'
                              : u.role === 'sales_operator'
                              ? 'Sales Operator'
                              : 'Partner / Staff'}
                          </strong>
                        </span>
                        {!isSelf && (
                          <select
                            aria-label={`Change role for ${u.username}`}
                            value={u.role}
                            disabled={updatingRoleUserId === u.id}
                            onChange={(e) =>
                              handleRoleChange(u, e.target.value as 'admin' | 'partner' | 'sales_operator')
                            }
                            className="px-2 py-0.5 text-[11px] border border-border rounded-md bg-light-background text-text-primary disabled:opacity-50"
                          >
                            <option value="partner">Partner / Staff</option>
                            <option value="sales_operator">Sales Operator</option>
                            <option value="admin">Administrator</option>
                          </select>
                        )}
                      </div>

                      <button
                        onClick={() => setToggleConfirmTarget(u)}
                        className={`px-2.5 py-1 text-[11px] font-bold rounded-md transition ${
                          u.is_active
                            ? 'bg-red-50 text-red-700 border border-red-200'
                            : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        }`}
                      >
                        {u.is_active ? 'Deactivate' : 'Activate'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Confirmation Modal for Toggle */}
      {toggleConfirmTarget && (
        <AnimatedModal
          isOpen={true}
          onClose={() => setToggleConfirmTarget(null)}
          closeOnBackdrop={!isToggling}
          backdropClassName="bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          panelClassName="bg-white border border-border rounded-xl shadow-2xl max-w-sm w-full p-5 space-y-3"
        >
          {(requestClose) => (
            <>
              <div className="flex items-center gap-2 text-amber-700">
                <span className="material-symbols-outlined text-2xl">warning</span>
                <h3 className="text-sm font-bold text-text-primary">
                  Confirm Status Change
                </h3>
              </div>
              <p className="text-xs text-text-muted leading-relaxed">
                Are you sure you want to{' '}
                <strong>{toggleConfirmTarget.is_active ? 'deactivate' : 'reactivate'}</strong> the
                account for <strong>{toggleConfirmTarget.full_name}</strong> (@{toggleConfirmTarget.username})?
                {toggleConfirmTarget.is_active &&
                  ' Deactivated users are immediately blocked from logging in or conducting sales transactions.'}
              </p>
              <div className="pt-2 flex items-center justify-end gap-2 border-t border-border">
                <button
                  type="button"
                  onClick={requestClose}
                  disabled={isToggling}
                  className="px-3.5 py-1.5 border border-border text-xs font-semibold rounded-lg text-text-muted hover:text-text-primary"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleToggleStatus}
                  disabled={isToggling}
                  className={`px-3.5 py-1.5 text-xs font-bold rounded-lg text-white shadow-xs transition ${
                    toggleConfirmTarget.is_active
                      ? 'bg-red-600 hover:bg-red-700'
                      : 'bg-emerald-600 hover:bg-emerald-700'
                  }`}
                >
                  {isToggling ? 'Updating...' : toggleConfirmTarget.is_active ? 'Deactivate Account' : 'Reactivate Account'}
                </button>
              </div>
            </>
          )}
        </AnimatedModal>
      )}

      {/* Create User Modal */}
      {isCreateModalOpen && (
        <Suspense fallback={null}>
          <CreateUserModal
            isOpen={true}
            onClose={() => setIsCreateModalOpen(false)}
            onSuccess={loadUsers}
          />
        </Suspense>
      )}
    </div>
  );
};
