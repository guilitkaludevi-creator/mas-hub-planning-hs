import { useEffect, useId, useRef, useState } from 'react';
import { BellRing, CheckCheck, Trash2, Volume2, VolumeX, X } from 'lucide-react';
import { useDialogControl } from '../hooks/useDialogControl';
import type { AppNotification } from '../types/overtime';
import {
  markNotificationRead,
  markNotificationsRead,
  deleteNotifications
} from '../services/overtimeService';
import {
  canUseBrowserNotifications,
  requestBrowserNotificationPermission
} from '../utils/browserNotifications';
import { formatRelativeTimestampFr } from '../utils/time';

interface NotificationCenterDialogProps {
  open: boolean;
  isAdmin: boolean;
  adminNotifications: AppNotification[];
  employeeNotifications: AppNotification[];
  soundEnabled: boolean;
  onToggleSound: () => void;
  onClose: () => void;
  onSelectNotificationTarget: (requestId: string, role: 'admin' | 'employee') => void;
}

export function NotificationCenterDialog({
  open,
  isAdmin,
  adminNotifications,
  employeeNotifications,
  soundEnabled,
  onToggleSound,
  onClose,
  onSelectNotificationTarget
}: NotificationCenterDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [tab, setTab] = useState<'admin' | 'employee'>(isAdmin ? 'admin' : 'employee');
  const [browserPerm, setBrowserPerm] = useState<NotificationPermission | 'unsupported'>(() =>
    canUseBrowserNotifications() ? Notification.permission : 'unsupported'
  );
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    setTab(isAdmin ? 'admin' : 'employee');
  }, [isAdmin]);

  useDialogControl(dialogRef, open, onClose);

  const activeList =
    isAdmin && tab === 'admin' ? adminNotifications : employeeNotifications;
  const unreadIds = activeList.filter((n) => !n.isRead).map((n) => n.id);

  const handleEnableBrowserAlerts = async () => {
    const perm = await requestBrowserNotificationPermission();
    setBrowserPerm(perm);
  };

  const handleDeleteNotifications = async (ids: string[]) => {
    if (!ids.length) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteNotifications(ids);
    } catch {
      setDeleteError('Impossible de supprimer ces notifications. Réessayez.');
    } finally {
      setDeleting(false);
    }
  };

  const handleItemClick = async (notif: AppNotification) => {
    if (!notif.isRead) {
      markNotificationRead(notif.id).catch(() => undefined);
    }
    onSelectNotificationTarget(notif.targetRequestId, notif.recipientRole);
    dialogRef.current?.close();
  };

  return (
    <dialog
      ref={dialogRef}
      className="glass-dialog dialog-wide"
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      <div className="dialog-header">
        <div>
          <h1 id={titleId} className="dialog-title">
            Centre de notifications temps réel
          </h1>
          <p className="field-hint">
            Communication bidirectionnelle Collaborateurs ↔ Administrateur
          </p>
        </div>
        <button
          type="button"
          className="btn btn-glass btn-icon"
          onClick={() => dialogRef.current?.close()}
          aria-label="Fermer les notifications"
        >
          <X size={18} aria-hidden="true" />
        </button>
      </div>

      <div className="dialog-body">
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            marginBottom: 14
          }}
        >
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {browserPerm !== 'unsupported' && browserPerm !== 'granted' && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={handleEnableBrowserAlerts}
              >
                <BellRing size={15} aria-hidden="true" />
                Activer alertes navigateur
              </button>
            )}
            <button
              type="button"
              className="btn btn-glass btn-sm"
              aria-pressed={soundEnabled}
              onClick={onToggleSound}
            >
              {soundEnabled ? (
                <>
                  <Volume2 size={15} aria-hidden="true" />
                  Son actif
                </>
              ) : (
                <>
                  <VolumeX size={15} aria-hidden="true" />
                  Son muet
                </>
              )}
            </button>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {unreadIds.length > 0 && (
            <button
              type="button"
              className="btn btn-glass btn-sm"
              onClick={() => markNotificationsRead(unreadIds)}
            >
              <CheckCheck size={15} aria-hidden="true" />
              Tout marquer comme lu ({unreadIds.length})
            </button>
          )}
          {activeList.length > 0 && (
            <button
              type="button"
              className="btn btn-glass btn-sm"
              disabled={deleting}
              onClick={() => handleDeleteNotifications(activeList.map((item) => item.id))}
            >
              <Trash2 size={15} aria-hidden="true" />
              Tout supprimer
            </button>
          )}
          </div>
        </div>

        {deleteError && <div className="alert-banner tone-error" role="alert">{deleteError}</div>}

        {isAdmin && (
          <div className="filter-pills" role="group" aria-label="Sens des notifications">
            <button
              type="button"
              className="filter-pill"
              aria-pressed={tab === 'admin'}
              onClick={() => setTab('admin')}
            >
              Reçues par l’Admin ({adminNotifications.filter((n) => !n.isRead).length} non lues)
            </button>
            <button
              type="button"
              className="filter-pill"
              aria-pressed={tab === 'employee'}
              onClick={() => setTab('employee')}
            >
              Envoyées aux Collaborateurs ({employeeNotifications.length})
            </button>
          </div>
        )}

        {activeList.length === 0 ? (
          <div className="empty-state">
            <p style={{ margin: 0, fontWeight: 600 }}>
              Aucune notification pour le moment.
            </p>
            <p className="field-hint" style={{ marginTop: 4 }}>
              {isAdmin
                ? 'Les nouvelles candidatures et confirmations collaborateurs apparaîtront ici en direct.'
                : 'Les nouveaux créneaux à pourvoir et décisions sur vos candidatures apparaîtront ici instantanément.'}
            </p>
          </div>
        ) : (
          <ul className="notif-list">
            {activeList.slice(0, 40).map((notif) => (
              <li key={notif.id} style={{ display: 'flex', alignItems: 'stretch', gap: 6 }}>
                <button
                  type="button"
                  className={`notif-item ${!notif.isRead ? 'is-unread' : ''}`}
                  onClick={() => handleItemClick(notif)}
                >
                  <div className="notif-item-head">
                    <span style={{ fontWeight: 750, fontSize: '0.92rem' }}>
                      {notif.title}
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span className="field-hint">
                        {formatRelativeTimestampFr(notif.createdAt)}
                      </span>
                      {!notif.isRead && (
                        <span className="notif-dot" aria-label="Non lue" />
                      )}
                    </div>
                  </div>
                  <span style={{ fontSize: '0.84rem', color: 'var(--ink-secondary)' }}>
                    {notif.message}
                  </span>
                </button>
                <button
                  type="button"
                  className="btn btn-glass btn-icon"
                  aria-label={`Supprimer la notification : ${notif.title}`}
                  title="Supprimer la notification"
                  disabled={deleting}
                  onClick={() => handleDeleteNotifications([notif.id])}
                >
                  <Trash2 size={16} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </dialog>
  );
}
