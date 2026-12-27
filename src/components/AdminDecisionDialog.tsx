import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { AlertTriangle, X, XCircle } from 'lucide-react';
import { useDialogControl } from '../hooks/useDialogControl';
import type { OvertimeRequest } from '../types/overtime';
import {
  deleteOvertimeRequest,
  reportNoShow,
  submitPreValidation
} from '../services/overtimeService';
import { formatDateFr, formatPersonName, minutesToHHMM } from '../utils/time';

export interface AdminActionTarget {
  request: OvertimeRequest;
  kind: 'reject' | 'delete' | 'no_show';
}

interface AdminDecisionDialogProps {
  target: AdminActionTarget | null;
  adminEmail: string | null;
  onClose: () => void;
  onCompleted: (message: string) => void;
}

export function AdminDecisionDialog({
  target,
  adminEmail,
  onClose,
  onCompleted
}: AdminDecisionDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useDialogControl(dialogRef, Boolean(target), onClose);

  useEffect(() => {
    if (target) {
      setComment('');
      setErrorMsg(null);
    }
  }, [target]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!target) return;
    setErrorMsg(null);
    setSubmitting(true);
    try {
      if (target.kind === 'reject') {
        await submitPreValidation(
          target.request,
          false,
          adminEmail || 'admin',
          comment
        );
        onCompleted(`Demande ${target.request.refCode} refusée · Collaborateur notifié.`);
      } else if (target.kind === 'no_show') {
        await reportNoShow(
          target.request,
          adminEmail || 'admin',
          comment
        );
        onCompleted(`Non-présentation signalée sur ${target.request.refCode} · Compteur pro mis à jour.`);
      } else {
        await deleteOvertimeRequest(target.request.id);
        onCompleted(`Demande ${target.request.refCode} supprimée.`);
      }
      dialogRef.current?.close();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Action impossible.');
    } finally {
      setSubmitting(false);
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
          {target?.kind === 'delete'
            ? 'Supprimer cette fiche ?'
            : target?.kind === 'no_show'
              ? 'Signaler une non-présentation'
              : 'Refuser ce créneau'}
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

      {target && (
        <div className="dialog-body">
          <div className="slot-box" style={{ marginBottom: 14 }}>
            <span className="slot-box-label">
              {target.request.refCode} · {formatPersonName(target.request.prenom, target.request.nom)}
            </span>
            <div className="slot-box-value">
              {formatDateFr(target.request.plannedDate)} · {target.request.plannedStartTime} –{' '}
              {target.request.plannedEndTime} ({minutesToHHMM(target.request.plannedDurationMinutes)})
            </div>
          </div>

          {errorMsg && (
            <div className="alert-banner tone-error" role="alert">
              <span>{errorMsg}</span>
            </div>
          )}

          <form onSubmit={handleSubmit}>
            {target.kind === 'reject' || target.kind === 'no_show' ? (
              <div className="field">
                <label htmlFor="reject-reason" className="field-label">
                  {target.kind === 'no_show'
                    ? 'Précision sur la non-présentation (optionnel — comptabilisée au seuil de blocage)'
                    : 'Motif du refus (visible dans la notification salarié)'}{' '}
                  {target.kind === 'reject' && <span aria-hidden="true">*</span>}
                </label>
                <textarea
                  id="reject-reason"
                  className="glass-input"
                  required={target.kind === 'reject'}
                  minLength={target.kind === 'reject' ? 3 : 0}
                  maxLength={240}
                  autoFocus
                  placeholder={
                    target.kind === 'no_show'
                      ? 'Ex. Absence non prévenue sur la vacation de journée...'
                      : 'Ex. Créneau déjà couvert par l’équipe d’après-midi...'
                  }
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                />
              </div>
            ) : (
              <div className="alert-banner tone-error" role="status">
                <AlertTriangle size={18} aria-hidden="true" />
                <span>
                  Cette action supprime définitivement la fiche de Firestore. À réserver aux doublons ou erreurs de saisie.
                </span>
              </div>
            )}

            <div className="dialog-footer">
              <button
                type="button"
                className="btn btn-glass"
                autoFocus={target.kind === 'delete'}
                onClick={() => dialogRef.current?.close()}
              >
                Annuler
              </button>
              <button
                type="submit"
                className="btn btn-danger-soft"
                disabled={submitting}
              >
                <XCircle size={16} aria-hidden="true" />
                {submitting
                  ? 'Traitement...'
                  : target.kind === 'delete'
                    ? 'Confirmer la suppression'
                    : target.kind === 'no_show'
                      ? 'Confirmer la non-présentation'
                      : 'Confirmer le refus'}
              </button>
            </div>
          </form>
        </div>
      )}
    </dialog>
  );
}
