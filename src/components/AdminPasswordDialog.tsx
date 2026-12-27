import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import {
  EmailAuthProvider,
  reauthenticateWithCredential,
  updatePassword
} from 'firebase/auth';
import { AlertCircle, CheckCircle2, Eye, EyeOff, KeyRound, X } from 'lucide-react';
import { useDialogControl } from '../hooks/useDialogControl';
import { auth } from '../services/firebase';

interface AdminPasswordDialogProps {
  open: boolean;
  adminEmail: string | null;
  onClose: () => void;
  onUpdated: (message: string) => void;
}

export function AdminPasswordDialog({
  open,
  adminEmail,
  onClose,
  onUpdated
}: AdminPasswordDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useDialogControl(dialogRef, open, onClose);

  useEffect(() => {
    if (open) {
      setCurrentPassword('');
      setNewPassword('');
      setErrorMsg(null);
    }
  }, [open]);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorMsg(null);
    const user = auth.currentUser;
    if (!user || !user.email) {
      setErrorMsg('Session administrateur expirée. Veuillez vous reconnecter.');
      return;
    }
    if (newPassword.length < 8) {
      setErrorMsg('Le nouveau mot de passe doit contenir au moins 8 caractères.');
      return;
    }

    setSaving(true);
    try {
      const cred = EmailAuthProvider.credential(user.email, currentPassword);
      await reauthenticateWithCredential(user, cred);
      await updatePassword(user, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      onUpdated('Votre mot de passe administrateur a bien été mis à jour.');
      dialogRef.current?.close();
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
        setErrorMsg('Le mot de passe actuel saisi est incorrect.');
      } else if (code === 'auth/weak-password') {
        setErrorMsg('Mot de passe trop faible : choisissez au moins 8 caractères.');
      } else {
        setErrorMsg('Impossible de modifier le mot de passe pour le moment.');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="glass-dialog"
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      <div className="dialog-header">
        <h1 id={titleId} className="dialog-title">
          Changer le mot de passe Admin
        </h1>
        <button
          type="button"
          className="btn btn-glass btn-icon"
          onClick={() => dialogRef.current?.close()}
          aria-label="Fermer"
        >
          <X size={18} aria-hidden="true" />
        </button>
      </div>

      <div className="dialog-body">
        <p className="field-hint" style={{ marginBottom: 14 }}>
          Compte : <strong>{adminEmail}</strong>. Modifiez votre mot de passe directement sans attendre d’e-mail.
        </p>

        {errorMsg && (
          <div className="alert-banner tone-error" role="alert">
            <AlertCircle size={18} aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div className="field">
            <label htmlFor="pwd-current" className="field-label">
              Mot de passe actuel
            </label>
            <div className="password-wrap">
              <input
                id="pwd-current"
                name="currentPassword"
                type={showCurrent ? 'text' : 'password'}
                className="glass-input"
                required
                autoFocus
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
              />
              <button
                type="button"
                className="password-toggle"
                aria-pressed={showCurrent}
                aria-label={
                  showCurrent
                    ? 'Masquer le mot de passe actuel'
                    : 'Afficher le mot de passe actuel'
                }
                onClick={() => setShowCurrent((prev) => !prev)}
              >
                {showCurrent ? (
                  <EyeOff size={18} aria-hidden="true" />
                ) : (
                  <Eye size={18} aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          <div className="field">
            <label htmlFor="pwd-new" className="field-label">
              Nouveau mot de passe
            </label>
            <span id="pwd-new-hint" className="field-hint">
              Minimum 8 caractères.
            </span>
            <div className="password-wrap">
              <input
                id="pwd-new"
                name="newPassword"
                type={showNew ? 'text' : 'password'}
                className="glass-input"
                required
                minLength={8}
                aria-describedby="pwd-new-hint"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
              <button
                type="button"
                className="password-toggle"
                aria-pressed={showNew}
                aria-label={
                  showNew
                    ? 'Masquer le nouveau mot de passe'
                    : 'Afficher le nouveau mot de passe'
                }
                onClick={() => setShowNew((prev) => !prev)}
              >
                {showNew ? (
                  <EyeOff size={18} aria-hidden="true" />
                ) : (
                  <Eye size={18} aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          <div className="dialog-footer">
            <button
              type="button"
              className="btn btn-glass"
              onClick={() => dialogRef.current?.close()}
            >
              Annuler
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? (
                <>
                  <KeyRound size={16} aria-hidden="true" />
                  Enregistrement...
                </>
              ) : (
                <>
                  <CheckCircle2 size={16} aria-hidden="true" />
                  Enregistrer le nouveau mot de passe
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
