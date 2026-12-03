import React, { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import type { UserProfile } from '../../context/AuthContext';

export const UserManagementModal: React.FC<{ isOpen: boolean; onClose: () => void }> = ({
  isOpen,
  onClose,
}) => {
  const { isAdmin } = useAuth();
  const [users, setUsers] = useState<UserProfile[]>([
    {
      id: '1',
      username: 'admin',
      full_name: 'Sudhir (Admin)',
      role: 'admin',
      is_active: true,
    },
    {
      id: '2',
      username: 'partner_rahul',
      full_name: 'Rahul (Partner)',
      role: 'partner',
      is_active: true,
    },
  ]);

  const [newUsername, setNewUsername] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<'admin' | 'partner' | 'sales_operator'>('partner');
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  if (!isOpen) return null;

  const handleCreateUser = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    if (!isAdmin) {
      setErrorMsg('Access denied: Only active administrators can create users.');
      return;
    }

    const cleanUsername = newUsername.toLowerCase().trim();
    if (!cleanUsername.match(/^[a-z0-9_]{3,30}$/)) {
      setErrorMsg('User ID must be 3-30 lowercase characters, numbers or underscores.');
      return;
    }

    if (users.some((u) => u.username === cleanUsername)) {
      setErrorMsg('User ID already exists. Please pick another.');
      return;
    }

    if (!newPassword || newPassword.length < 8) {
      setErrorMsg('Password must be at least 8 characters.');
      return;
    }

    const newUser: UserProfile = {
      id: Date.now().toString(),
      username: cleanUsername,
      full_name: newFullName.trim() || cleanUsername,
      role: newRole,
      is_active: true,
    };

    setUsers([...users, newUser]);
    setSuccessMsg(`User ${cleanUsername} created successfully.`);
    setNewUsername('');
    setNewFullName('');
    setNewPassword('');
  };

  const handleToggleStatus = (targetId: string) => {
    if (!isAdmin) return;

    setUsers((prev) =>
      prev.map((u) => {
        if (u.id === targetId) {
          // Prevent deactivating sole active admin
          if (u.role === 'admin' && u.is_active) {
            const activeAdminCount = prev.filter((a) => a.role === 'admin' && a.is_active).length;
            if (activeAdminCount <= 1) {
              alert('Rejected: Cannot deactivate the sole active administrator.');
              return u;
            }
          }
          return { ...u, is_active: !u.is_active };
        }
        return u;
      })
    );
  };

  return (
    <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-50 flex items-center justify-center p-4">
      <div className="bg-light-surface border border-border rounded-2xl shadow-xl max-w-xl w-full p-6 space-y-5">
        <div className="flex items-center justify-between border-b border-border pb-3">
          <div>
            <h2 className="text-base font-bold text-text-primary flex items-center gap-2">
              <span className="material-symbols-outlined text-primary text-[20px]">manage_accounts</span>
              User &amp; Partner Management (Admin Only)
            </h2>
            <p className="text-xs text-text-muted">Create partners, activate or deactivate business access</p>
          </div>
          <button
            onClick={onClose}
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

        {/* Existing Users List */}
        <div className="space-y-2">
          <div className="text-xs font-semibold text-text-secondary uppercase tracking-wider">
            Active Accounts
          </div>
          <div className="divide-y divide-border border border-border rounded-xl overflow-hidden bg-light-background/40">
            {users.map((u) => (
              <div key={u.id} className="p-3 flex items-center justify-between text-xs bg-light-surface">
                <div>
                  <div className="font-semibold text-text-primary flex items-center gap-2">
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
                  onClick={() => handleToggleStatus(u.id)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-lg border transition ${
                    u.is_active
                      ? 'border-danger/30 text-danger hover:bg-danger-subtle'
                      : 'border-success/30 text-success hover:bg-success-subtle'
                  }`}
                >
                  {u.is_active ? 'Deactivate' : 'Activate'}
                </button>
              </div>
            ))}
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
                placeholder="Min 8 characters"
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
              className="px-4 py-2 bg-primary hover:bg-primary-hover text-on-primary font-semibold text-xs rounded-lg shadow-sm transition"
            >
              + Create Account
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
