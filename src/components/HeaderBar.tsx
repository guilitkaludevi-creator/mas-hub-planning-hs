import {
  BarChart3,
  Bell,
  BriefcaseMedical,
  CalendarDays,
  Clock3,
  FileSpreadsheet,
  KeyRound,
  LogOut,
  Megaphone,
  Settings2,
  ShieldCheck,
  ShieldEllipsis,
  Users
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSlidingIndicator } from '../hooks/useSlidingIndicator';

export type WorkspaceView =
  | 'planning'
  | 'offers'
  | 'tracking'
  | 'admin_stats'
  | 'admin'
  | 'admin_offers'
  | 'excel'
  | 'settings';

interface HeaderBarProps {
  activeView: WorkspaceView;
  onChangeView: (view: WorkspaceView) => void;
  isAdmin: boolean;
  adminEmail: string | null;
  unreadCount: number;
  openOffersCount: number;
  pendingCandidaciesCount: number;
  onOpenNotifications: () => void;
  onOpenAdminLogin: () => void;
  onOpenAdminPassword: () => void;
  onLogoutAdmin: () => void;
}

export function HeaderBar({
  activeView,
  onChangeView,
  isAdmin,
  adminEmail,
  unreadCount,
  openOffersCount,
  pendingCandidaciesCount,
  onOpenNotifications,
  onOpenAdminLogin,
  onOpenAdminPassword,
  onLogoutAdmin
}: HeaderBarProps) {
  const [isScrolled, setIsScrolled] = useState(false);
  const { containerRef: navRef, rect: indicatorRect } = useSlidingIndicator(
    `${activeView}-${isAdmin}-${openOffersCount}-${pendingCandidaciesCount}`
  );

  useEffect(() => {
    const updateScrollState = () => setIsScrolled(window.scrollY > 18);
    updateScrollState();
    window.addEventListener('scroll', updateScrollState, { passive: true });
    return () => window.removeEventListener('scroll', updateScrollState);
  }, []);

  return (
    <header className={`top-bar-wrap${isScrolled ? ' is-scrolled' : ''}`}>
      <div className="top-bar">
        <div className="brand-group">
          <div className="brand-mark" aria-hidden="true">
            <Clock3 size={21} strokeWidth={2.3} />
          </div>
          <div className="brand-text">
            <p className="brand-title">MAS Hub</p>
            <p className="brand-sub">Planning Live &amp; Heures Sup</p>
          </div>
        </div>

        <nav className="segmented-nav desktop-only" aria-label="Espaces de travail">
          <div ref={navRef} className="segmented-track">
            {indicatorRect.visible && (
              <span
                className="seg-indicator"
                aria-hidden="true"
                style={{
                  width: `${indicatorRect.width}px`,
                  transform: `translate3d(${indicatorRect.left}px, 0, 0)`
                }}
              />
            )}
            <button
              type="button"
              className="seg-btn"
              aria-current={activeView === 'planning' ? 'page' : undefined}
              onClick={() => onChangeView('planning')}
            >
              <CalendarDays size={16} aria-hidden="true" />
              <span>Planning</span>
            </button>

            <button
              type="button"
              className="seg-btn"
              aria-current={activeView === 'offers' ? 'page' : undefined}
              onClick={() => onChangeView('offers')}
            >
              <BriefcaseMedical size={16} aria-hidden="true" />
              <span>Créneaux HS</span>
              {openOffersCount > 0 && (
                <span className="count-chip">{openOffersCount}</span>
              )}
            </button>

            <button
              type="button"
              className="seg-btn"
              aria-current={activeView === 'tracking' ? 'page' : undefined}
              onClick={() => onChangeView('tracking')}
            >
              <Users size={16} aria-hidden="true" />
              <span>Suivi HS</span>
            </button>

            {isAdmin && (
              <>
                <span className="seg-divider" aria-hidden="true" />
                <button
                  type="button"
                  className="seg-btn"
                  aria-current={activeView === 'admin_stats' ? 'page' : undefined}
                  onClick={() => onChangeView('admin_stats')}
                >
                  <BarChart3 size={16} aria-hidden="true" />
                  <span>Bilan RH</span>
                </button>
                <button
                  type="button"
                  className="seg-btn"
                  aria-current={activeView === 'admin_offers' ? 'page' : undefined}
                  onClick={() => onChangeView('admin_offers')}
                >
                  <Megaphone size={16} aria-hidden="true" />
                  <span>Offres HS</span>
                  {pendingCandidaciesCount > 0 && (
                    <span className="count-chip">{pendingCandidaciesCount}</span>
                  )}
                </button>
                <button
                  type="button"
                  className="seg-btn"
                  aria-current={activeView === 'admin' ? 'page' : undefined}
                  onClick={() => onChangeView('admin')}
                >
                  <ShieldCheck size={16} aria-hidden="true" />
                  <span>Revalidations</span>
                </button>
                <button
                  type="button"
                  className="seg-btn"
                  aria-current={activeView === 'excel' ? 'page' : undefined}
                  onClick={() => onChangeView('excel')}
                >
                  <FileSpreadsheet size={16} aria-hidden="true" />
                  <span>Octime</span>
                </button>
                <button
                  type="button"
                  className="seg-btn"
                  aria-current={activeView === 'settings' ? 'page' : undefined}
                  onClick={() => onChangeView('settings')}
                >
                  <Settings2 size={16} aria-hidden="true" />
                  <span>Paramétrage</span>
                </button>
              </>
            )}
          </div>
        </nav>

        <div className="header-actions">
          <button
            type="button"
            className="btn btn-glass btn-icon"
            onClick={onOpenNotifications}
            aria-label={
              unreadCount > 0
                ? `Centre de notifications (${unreadCount} non lue${unreadCount > 1 ? 's' : ''})`
                : 'Centre de notifications'
            }
          >
            <Bell size={19} aria-hidden="true" />
            {unreadCount > 0 && (
              <span className="notif-badge" aria-hidden="true">
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </button>

          {isAdmin ? (
            <>
              <button
                type="button"
                className="btn btn-glass btn-icon"
                onClick={onOpenAdminPassword}
                aria-label="Changer le mot de passe administrateur"
              >
                <KeyRound size={17} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="btn btn-glass btn-sm"
                onClick={onLogoutAdmin}
                aria-label={`Déconnecter l'administrateur ${adminEmail ?? ''}`}
              >
                <LogOut size={16} aria-hidden="true" />
                <span className="desktop-only-label">Quitter Admin</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              data-magnetic
              onClick={onOpenAdminLogin}
            >
              <ShieldEllipsis size={16} aria-hidden="true" />
              <span>
                <span className="desktop-only-label">Accès </span>Admin
              </span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
