import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { sendPasswordResetEmail, signInWithEmailAndPassword } from 'firebase/auth';
import { AlertCircle, CheckCircle2, Eye, EyeOff, Lock, X } from 'lucide-react';
import { useDialogControl } from '../hooks/useDialogControl';
import { auth, isAuthorizedAdminEmail } from '../services/firebase';

interface AdminLoginDialogProps {
  open: boolean;
  onClose: () => void;
  onAuthenticated: () => void;
}

export function AdminLoginDialog({
  open,
  onClose,
  onAuthenticated
}: AdminLoginDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [email, setEmail] = useState('guilit.kaludevi@gmail.com');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  useDialogControl(dialogRef, open, onClose);

  useEffect(() => {
    if (open) {
      setErrorMsg(null);
      setInfoMsg(null);
    }
  }, [open]);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    if (!isAuthorizedAdminEmail(email)) {
      setErrorMsg(
        'Cet e-mail n’est pas autorisé à accéder à l’administration et à l’export Octime.'
      );
      return;
    }

    setLoading(true);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
      setPassword('');
      onAuthenticated();
      dialogRef.current?.close();
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
        setErrorMsg('Identifiants invalides. Vérifiez l’e-mail ou le mot de passe.');
      } else if (code === 'auth/too-many-requests') {
        setErrorMsg('Trop de tentatives. Patientez quelques instants avant de réessayer.');
      } else {
        setErrorMsg('Connexion impossible. Vérifiez votre accès réseau ou Firebase Auth.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    if (!email.trim()) {
      setErrorMsg('Saisissez d’abord votre adresse e-mail administrateur.');
      return;
    }
    try {
      await sendPasswordResetEmail(auth, email.trim(), {
        url: window.location.origin
      });
      setInfoMsg(
        `Lien envoyé à ${email.trim()}. Pensez aussi à vérifier vos spams / Courrier indésirable (expéditeur noreply@heures-sup-bce94.firebaseapp.com).`
      );
    } catch (err) {
      const code = (err as { code?: string }).code;
      setErrorMsg(
        code === 'auth/user-not-found'
          ? 'Aucun compte administrateur trouvé pour cette adresse dans Firebase Auth.'
          : 'Impossible d’envoyer l’e-mail de réinitialisation pour cette adresse.'
      );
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
          Connexion Administrateur
        </h1>
        <button
          type="button"
          className="btn btn-glass btn-icon"
          onClick={() => dialogRef.current?.close()}
          aria-label="Fermer la fenêtre de connexion"
        >
          <X size={18} aria-hidden="true" />
        </button>
      </div>

      <div className="dialog-body">
        <p className="field-hint" style={{ marginBottom: 14 }}>
          Seul l’administrateur authentifié accède à la validation des demandes, à la revalidation finale et à l’extraction Excel Octime RH.
        </p>

        {errorMsg && (
          <div className="alert-banner tone-error" role="alert">
            <AlertCircle size={18} aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        )}

        {infoMsg && (
          <div className="alert-banner tone-info" role="status" aria-live="polite">
            <CheckCircle2 size={18} aria-hidden="true" />
            <span>{infoMsg}</span>
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div className="field">
            <label htmlFor="admin-login-email" className="field-label">
              Adresse e-mail Admin
            </label>
            <input
              id="admin-login-email"
              name="email"
              type="email"
              className="glass-input"
              required
              autoComplete="username"
              spellCheck={false}
              autoFocus
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="admin-login-password" className="field-label">
              Mot de passe
            </label>
            <div className="password-wrap">
              <input
                id="admin-login-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                className="glass-input"
                required
                minLength={6}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button
                type="button"
                className="password-toggle"
                aria-pressed={showPassword}
                aria-label={
                  showPassword
                    ? 'Masquer le mot de passe'
                    : 'Afficher le mot de passe'
                }
                onClick={() => setShowPassword((prev) => !prev)}
              >
                {showPassword ? (
                  <EyeOff size={18} aria-hidden="true" />
                ) : (
                  <Eye size={18} aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              marginTop: 18
            }}
          >
            <button
              type="button"
              className="btn btn-glass btn-sm"
              onClick={handleResetPassword}
            >
              Définir / oublier mot de passe ?
            </button>

            <button type="submit" className="btn btn-primary" disabled={loading}>
              <Lock size={16} aria-hidden="true" />
              {loading ? 'Connexion...' : 'Se connecter'}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
