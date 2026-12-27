import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';
import { useDialogControl } from '../hooks/useDialogControl';
import type { OvertimeRequest } from '../types/overtime';
import {
  submitAdminRevalidation,
  submitEmployeeRevalidation
} from '../services/overtimeService';
import {
  calculateDurationMinutes,
  formatDateFr,
  formatPersonName,
  minutesToDecimalHours,
  minutesToHHMM
} from '../utils/time';

export interface RevalidationTarget {
  request: OvertimeRequest;
  role: 'employee' | 'admin';
}

interface RevalidationDialogProps {
  target: RevalidationTarget | null;
  adminEmail: string | null;
  onClose: () => void;
  onSuccess: (msg: string) => void;
}

export function RevalidationDialog({
  target,
  adminEmail,
  onClose,
  onSuccess
}: RevalidationDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [actualDate, setActualDate] = useState('');
  const [actualStartTime, setActualStartTime] = useState('');
  const [actualEndTime, setActualEndTime] = useState('');
  const [crossesMidnight, setCrossesMidnight] = useState(false);
  const [comment, setComment] = useState('');
  const [adminMinutes, setAdminMinutes] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useDialogControl(dialogRef, Boolean(target), onClose);

  useEffect(() => {
    if (!target) return;
    const req = target.request;
    const emp = req.employeeRevalidation;
    const baseDate = emp.confirmed ? emp.actualDate : req.plannedDate;
    const baseStart = emp.confirmed ? emp.actualStartTime : req.plannedStartTime;
    const baseEnd = emp.confirmed ? emp.actualEndTime : req.plannedEndTime;
    const baseMidnight = emp.confirmed
      ? emp.actualCrossesMidnight
      : req.plannedCrossesMidnight;
    const baseMinutes = emp.confirmed
      ? emp.actualDurationMinutes
      : req.plannedDurationMinutes;

    setActualDate(baseDate);
    setActualStartTime(baseStart);
    setActualEndTime(baseEnd);
    setCrossesMidnight(baseMidnight);
    setAdminMinutes(baseMinutes);
    setComment('');
    setErrorMsg(null);
  }, [target]);

  const computedEmpMinutes = calculateDurationMinutes(
    actualStartTime,
    actualEndTime,
    crossesMidnight
  );
  const displayedMinutes =
    target?.role === 'admin' ? adminMinutes : computedEmpMinutes;

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!target) return;
    setErrorMsg(null);

    if (displayedMinutes <= 0 || displayedMinutes > 18 * 60) {
      setErrorMsg('La durée effectuée doit être comprise entre 1 minute et 18 heures.');
      return;
    }

    setSubmitting(true);
    try {
      if (target.role === 'employee') {
        await submitEmployeeRevalidation(target.request, {
          actualDate,
          actualStartTime,
          actualEndTime,
          actualCrossesMidnight: crossesMidnight,
          comment
        });
        onSuccess(
          `Réalisation confirmée pour ${target.request.refCode} · L’administrateur est notifié.`
        );
      } else {
        await submitAdminRevalidation(
          target.request,
          adminEmail || 'admin',
          adminMinutes,
          comment
        );
        onSuccess(
          `Revalidation Admin enregistrée pour ${target.request.refCode} · Salarié notifié.`
        );
      }
      dialogRef.current?.close();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur lors de la revalidation.');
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
          {target?.role === 'admin'
            ? 'Revalidation finale Admin (Octime)'
            : 'Confirmer mes heures effectuées'}
        </h1>
        <button
          type="button"
          className="btn btn-glass btn-icon"
          onClick={() => dialogRef.current?.close()}
          aria-label="Fermer la fenêtre"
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
              Prévu : {formatDateFr(target.request.plannedDate)} ·{' '}
              {target.request.plannedStartTime} – {target.request.plannedEndTime} (
              {minutesToHHMM(target.request.plannedDurationMinutes)})
            </div>
          </div>

          {target.role === 'admin' && !target.request.employeeRevalidation.confirmed && (
            <div className="alert-banner tone-info" role="status">
              <span>
                Attention : le salarié n’a pas encore cliqué sur « Confirmer heures effectuées ». La fiche passera au statut prêt Octime une fois les deux validations complètes.
              </span>
            </div>
          )}

          {errorMsg && (
            <div className="alert-banner tone-error" role="alert">
              <AlertCircle size={18} aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
          )}

          <form onSubmit={handleSubmit}>
            {target.role === 'employee' ? (
              <>
                <p className="field-hint" style={{ marginBottom: 12 }}>
                  Vérifiez ou ajustez le créneau réellement effectué puis confirmez pour prévenir l’administrateur.
                </p>
                <div className="field">
                  <label htmlFor="reval-date" className="field-label">
                    Date réelle effectuée
                  </label>
                  <input
                    id="reval-date"
                    type="date"
                    className="glass-input"
                    required
                    autoFocus
                    value={actualDate}
                    onChange={(e) => setActualDate(e.target.value)}
                  />
                </div>
                <div className="field-grid-2">
                  <div className="field">
                    <label htmlFor="reval-start" className="field-label">
                      Début réel
                    </label>
                    <input
                      id="reval-start"
                      type="time"
                      className="glass-input"
                      required
                      value={actualStartTime}
                      onChange={(e) => setActualStartTime(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="reval-end" className="field-label">
                      Fin réelle
                    </label>
                    <input
                      id="reval-end"
                      type="time"
                      className="glass-input"
                      required
                      value={actualEndTime}
                      onChange={(e) => {
                        const val = e.target.value;
                        setActualEndTime(val);
                        if (actualStartTime && val < actualStartTime) {
                          setCrossesMidnight(true);
                        }
                      }}
                    />
                  </div>
                </div>

                <div className="check-row">
                  <input
                    id="reval-midnight"
                    type="checkbox"
                    checked={crossesMidnight}
                    onChange={(e) => setCrossesMidnight(e.target.checked)}
                  />
                  <label htmlFor="reval-midnight">Passage après minuit (+1j)</label>
                </div>
              </>
            ) : (
              <>
                {target.request.employeeRevalidation.confirmed && (
                  <div className="slot-box is-confirmed" style={{ marginBottom: 14 }}>
                    <span className="slot-box-label">Déclaré effectué par le salarié</span>
                    <div className="slot-box-value">
                      {formatDateFr(target.request.employeeRevalidation.actualDate)} ·{' '}
                      {target.request.employeeRevalidation.actualStartTime} –{' '}
                      {target.request.employeeRevalidation.actualEndTime} (
                      {minutesToHHMM(target.request.employeeRevalidation.actualDurationMinutes)})
                    </div>
                  </div>
                )}

                <div className="field">
                  <label htmlFor="reval-admin-minutes" className="field-label">
                    Durée finale retenue pour Octime RH (en minutes)
                  </label>
                  <input
                    id="reval-admin-minutes"
                    type="number"
                    min={15}
                    max={1080}
                    step={5}
                    className="glass-input"
                    required
                    autoFocus
                    value={adminMinutes}
                    onChange={(e) => setAdminMinutes(Math.max(0, Number(e.target.value)))}
                  />
                </div>
              </>
            )}

            <div className={`duration-banner ${displayedMinutes <= 0 ? 'is-invalid' : ''}`}>
              <div>
                <span className="field-hint">Volume retenu après réalisation</span>
                <div className="duration-metrics">
                  <span className="duration-main">{minutesToHHMM(displayedMinutes)}</span>
                  <span className="duration-decimal">
                    ({minutesToDecimalHours(displayedMinutes).toLocaleString('fr-FR', {
                      minimumFractionDigits: 2
                    })}{' '}
                    h Octime)
                  </span>
                </div>
              </div>
            </div>

            <div className="field">
              <label htmlFor="reval-comment" className="field-label">
                Commentaire (optionnel)
              </label>
              <textarea
                id="reval-comment"
                className="glass-input"
                maxLength={240}
                placeholder={
                  target.role === 'employee'
                    ? 'Ex. Travail terminé à l’heure / 15 min supplémentaires pour clôture...'
                    : 'Ex. Bon pour transmission paie Octime...'
                }
                value={comment}
                onChange={(e) => setComment(e.target.value)}
              />
            </div>

            <div className="dialog-footer">
              <button
                type="button"
                className="btn btn-glass"
                onClick={() => dialogRef.current?.close()}
              >
                Annuler
              </button>
              <button
                type="submit"
                className="btn btn-emerald"
                disabled={submitting}
              >
                <CheckCircle2 size={17} aria-hidden="true" />
                {submitting
                  ? 'Validation...'
                  : target.role === 'admin'
                    ? 'Valider pour Octime'
                    : 'Confirmer ma réalisation'}
              </button>
            </div>
          </form>
        </div>
      )}
    </dialog>
  );
}
