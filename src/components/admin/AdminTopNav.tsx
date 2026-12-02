import React, { useState } from 'react';
import { Search, Bell, ChevronDown, Globe, LogOut, ShieldCheck, Sparkles, KeyRound, X } from 'lucide-react';
import { AdminAuthService, AdminUser } from '../../services/adminAuthService';

interface AdminTopNavProps {
  adminUser: AdminUser;
  onLogout: () => void;
  onSwitchToFest: () => void;
  searchQuery?: string;
  onSearchChange?: (val: string) => void;
  notificationCount?: number;
  onNotificationClick?: () => void;
}

export const AdminTopNav: React.FC<AdminTopNavProps> = ({
  adminUser,
  onLogout,
  onSwitchToFest,
  searchQuery = '',
  onSearchChange,
  notificationCount = 0,
  onNotificationClick
}) => {
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordMessage, setPasswordMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // User initial
  const initial = (adminUser.fullName || 'Admin').trim().charAt(0).toUpperCase();

  const getRoleHeader = () => {
    if (adminUser.role === 'vencorpia') {
      return {
        title: 'FESTRONIX EXECUTIVE CONSOLE',
        badge: '👑 SUPER ADMIN • CENTRAL GOVERNANCE'
      };
    }
    if (adminUser.role === 'connect_club') {
      return {
        title: 'FESTRONIX EXECUTIVE CONSOLE',
        badge: '👑 SUPER ADMIN • CENTRAL GOVERNANCE'
      };
    }
    return {
      title: 'DEAN SAC EXECUTIVE CONSOLE',
      badge: '👑 SUPER ADMIN • CENTRAL GOVERNANCE'
    };
  };

  const headerInfo = getRoleHeader();

  const handlePasswordChange = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPasswordMessage(null);
    if (newPassword.length < 12) {
      setPasswordMessage({ type: 'error', text: 'New password must be at least 12 characters.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordMessage({ type: 'error', text: 'The new password and confirmation do not match.' });
      return;
    }
    if (newPassword === currentPassword) {
      setPasswordMessage({ type: 'error', text: 'Choose a new password different from your current password.' });
      return;
    }

    setPasswordSaving(true);
    try {
      await AdminAuthService.changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordMessage({ type: 'success', text: 'Password changed. Use your new password the next time you sign in.' });
    } catch (error) {
      setPasswordMessage({
        type: 'error',
        text: error instanceof Error ? error.message : 'Unable to change your password.'
      });
    } finally {
      setPasswordSaving(false);
    }
  };

  return (
    <>
    <header className="admin-topbar">
      {/* Left: Console Title & Badges */}
      <div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <h1
            style={{
              fontFamily: "var(--font-title, 'Space Grotesk', sans-serif)",
              fontSize: '1.18rem',
              fontWeight: 800,
              color: '#FFFFFF',
              margin: 0,
              letterSpacing: '0.03em'
            }}
          >
            {headerInfo.title}
          </h1>

          <span
            style={{
              fontSize: '0.67rem',
              padding: '3px 9px',
              borderRadius: '9999px',
              background: 'rgba(245, 158, 11, 0.15)',
              border: '1px solid rgba(245, 158, 11, 0.45)',
              color: '#FBBF24',
              fontWeight: 800,
              letterSpacing: '0.04em'
            }}
          >
            {headerInfo.badge}
          </span>
        </div>

        <p style={{ fontSize: '0.76rem', color: '#94A3B8', margin: '3px 0 0' }}>
          Student Activity Council (SAC) • Vardhaman College of Engineering
        </p>
      </div>

      {/* Right: Search, Notification Bell, User Avatar */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
        {/* Search Bar */}
        <div className="admin-search-bar">
          <Search size={15} color="#64748B" />
          <input
            type="text"
            placeholder="Search anything..."
            value={searchQuery}
            onChange={e => onSearchChange && onSearchChange(e.target.value)}
            style={{
              background: 'transparent',
              border: 'none',
              outline: 'none',
              color: '#FFFFFF',
              fontSize: '0.8rem',
              width: '100%',
              fontFamily: 'inherit'
            }}
          />
          <span className="admin-kbd-badge">Ctrl K</span>
        </div>

        {/* Notification Bell with Live Count */}
        <div style={{ position: 'relative' }}>
          <button
            onClick={onNotificationClick}
            style={{
              position: 'relative',
              width: '38px',
              height: '38px',
              borderRadius: '10px',
              background: 'rgba(16, 24, 44, 0.75)',
              border: '1px solid rgba(220, 227, 232, 0.12)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: onNotificationClick ? 'pointer' : 'default',
              color: '#E2E8F0',
              transition: 'all 0.2s'
            }}
            title={notificationCount > 0 ? `${notificationCount} pending payment approvals` : 'No pending notifications'}
          >
            <Bell size={17} />
            {notificationCount > 0 && (
              <span
                style={{
                  position: 'absolute',
                  top: '-3px',
                  right: '-3px',
                  minWidth: '16px',
                  height: '16px',
                  padding: '0 4px',
                  borderRadius: '9999px',
                  background: '#EF4444',
                  color: '#FFFFFF',
                  fontSize: '0.62rem',
                  fontWeight: 800,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxShadow: '0 0 8px rgba(239, 68, 68, 0.8)'
                }}
              >
                {notificationCount}
              </span>
            )}
          </button>
        </div>

        {/* User Profile Chip */}
        <div style={{ position: 'relative' }}>
          <button
            onClick={() => setIsProfileOpen(!isProfileOpen)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              background: 'rgba(14, 21, 38, 0.85)',
              border: '1px solid rgba(220, 227, 232, 0.14)',
              borderRadius: '9999px',
              padding: '4px 12px 4px 5px',
              cursor: 'pointer',
              color: '#FFFFFF',
              transition: 'all 0.2s'
            }}
          >
            {/* Avatar Circle */}
            <div
              style={{
                width: '32px',
                height: '32px',
                borderRadius: '50%',
                background: 'linear-gradient(135deg, #2563EB 0%, #1D4ED8 100%)',
                color: '#FFFFFF',
                fontWeight: 800,
                fontSize: '0.86rem',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: '0 0 12px rgba(37, 99, 235, 0.4)'
              }}
            >
              {initial}
            </div>

            <div style={{ textAlign: 'left', lineHeight: 1.2 }}>
              <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#FFFFFF' }}>
                {adminUser.fullName}
              </div>
              <div style={{ fontSize: '0.68rem', color: '#94A3B8' }}>
                {adminUser.designation.split(',')[0]}
              </div>
            </div>

            <ChevronDown size={14} color="#94A3B8" />
          </button>

          {/* Profile Dropdown Menu */}
          {isProfileOpen && (
            <div
              style={{
                position: 'absolute',
                top: 'calc(100% + 8px)',
                right: 0,
                width: '210px',
                background: 'rgba(10, 16, 32, 0.98)',
                border: '1px solid rgba(56, 189, 248, 0.25)',
                borderRadius: '14px',
                boxShadow: '0 15px 35px rgba(0, 0, 0, 0.7), 0 0 25px rgba(56, 189, 248, 0.12)',
                backdropFilter: 'blur(20px)',
                padding: '6px',
                zIndex: 60,
                animation: 'adminModalEnter 0.2s cubic-bezier(0.16, 1, 0.3, 1)'
              }}
            >
              <div style={{ padding: '8px 10px', borderBottom: '1px solid rgba(220, 227, 232, 0.08)' }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#FFFFFF' }}>{adminUser.fullName}</div>
                <div style={{ fontSize: '0.68rem', color: '#38BDF8' }}>{adminUser.email}</div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setIsProfileOpen(false);
                  setPasswordMessage(null);
                  setIsPasswordModalOpen(true);
                }}
                className="admin-sidebar-item"
                style={{ padding: '8px 10px', marginTop: '4px' }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <KeyRound size={15} color="#38BDF8" />
                  <span>Change Password</span>
                </div>
              </button>

              <button
                onClick={() => {
                  setIsProfileOpen(false);
                  onSwitchToFest();
                }}
                className="admin-sidebar-item"
                style={{ padding: '8px 10px', marginTop: '4px' }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Globe size={15} color="#38BDF8" />
                  <span>Public Fest Portal</span>
                </div>
              </button>

              <button
                onClick={() => {
                  setIsProfileOpen(false);
                  onLogout();
                }}
                className="admin-sidebar-item"
                style={{ padding: '8px 10px', color: '#F87171' }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <LogOut size={15} color="#F87171" />
                  <span>Sign Out</span>
                </div>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
    {isPasswordModalOpen && (
      <div
        onMouseDown={event => {
          if (event.target === event.currentTarget && !passwordSaving) setIsPasswordModalOpen(false);
        }}
        style={{ position: 'fixed', inset: 0, zIndex: 1000, display: 'grid', placeItems: 'center', padding: '18px', background: 'rgba(2, 6, 23, 0.78)', backdropFilter: 'blur(8px)' }}
      >
        <section role="dialog" aria-modal="true" aria-labelledby="admin-change-password-title" style={{ width: 'min(100%, 460px)', borderRadius: '16px', padding: '22px', background: '#111B32', border: '1px solid rgba(56, 189, 248, 0.35)', boxShadow: '0 24px 80px rgba(0,0,0,.55)' }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '14px', marginBottom: '8px' }}>
            <div>
              <h2 id="admin-change-password-title" style={{ margin: 0, color: '#FFFFFF', fontSize: '1.1rem' }}>Change your password</h2>
              <p style={{ margin: '6px 0 0', color: '#94A3B8', fontSize: '0.78rem' }}>For {adminUser.email}. Your current password is required.</p>
            </div>
            <button type="button" aria-label="Close password dialog" disabled={passwordSaving} onClick={() => setIsPasswordModalOpen(false)} style={{ display: 'grid', placeItems: 'center', width: 34, height: 34, borderRadius: 8, border: '1px solid rgba(148,163,184,.25)', background: 'transparent', color: '#CBD5E1', cursor: 'pointer' }}><X size={17} /></button>
          </div>

          <form onSubmit={handlePasswordChange} style={{ display: 'grid', gap: '13px', marginTop: '18px' }}>
            {[
              { label: 'Current password', value: currentPassword, set: setCurrentPassword, autocomplete: 'current-password', placeholder: 'Enter current password' },
              { label: 'New password', value: newPassword, set: setNewPassword, autocomplete: 'new-password', placeholder: 'At least 12 characters' },
              { label: 'Confirm new password', value: confirmPassword, set: setConfirmPassword, autocomplete: 'new-password', placeholder: 'Re-enter new password' },
            ].map(field => (
              <label key={field.label} style={{ display: 'grid', gap: '6px', color: '#CBD5E1', fontSize: '0.78rem', fontWeight: 700 }}>
                {field.label}
                <input
                  type="password"
                  required
                  minLength={field.label === 'Current password' ? undefined : 12}
                  autoComplete={field.autocomplete}
                  value={field.value}
                  onChange={event => field.set(event.target.value)}
                  placeholder={field.placeholder}
                  style={{ width: '100%', boxSizing: 'border-box', padding: '11px 12px', borderRadius: 9, border: '1px solid rgba(148,163,184,.28)', background: '#0B1325', color: '#FFFFFF', font: 'inherit' }}
                />
              </label>
            ))}
            {passwordMessage && (
              <div role="status" style={{ padding: '10px 12px', borderRadius: 9, color: passwordMessage.type === 'success' ? '#6EE7B7' : '#FCA5A5', background: passwordMessage.type === 'success' ? 'rgba(16,185,129,.12)' : 'rgba(239,68,68,.12)', border: `1px solid ${passwordMessage.type === 'success' ? 'rgba(16,185,129,.3)' : 'rgba(239,68,68,.3)'}`, fontSize: '0.78rem' }}>{passwordMessage.text}</div>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 9, marginTop: 3 }}>
              <button type="button" disabled={passwordSaving} onClick={() => setIsPasswordModalOpen(false)} style={{ padding: '9px 13px', borderRadius: 8, border: '1px solid rgba(148,163,184,.25)', background: 'transparent', color: '#CBD5E1', cursor: 'pointer' }}>Cancel</button>
              <button type="submit" disabled={passwordSaving} style={{ display: 'inline-flex', alignItems: 'center', gap: 7, padding: '9px 14px', borderRadius: 8, border: '1px solid #0284C7', background: '#0369A1', color: '#FFFFFF', fontWeight: 700, cursor: passwordSaving ? 'wait' : 'pointer', opacity: passwordSaving ? 0.7 : 1 }}>
                <KeyRound size={14} />{passwordSaving ? 'Updating…' : 'Update Password'}
              </button>
            </div>
          </form>
        </section>
      </div>
    )}
    </>
  );
};
