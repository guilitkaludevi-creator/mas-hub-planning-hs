import { useEffect, useRef, useState } from 'react';
import { CalendarPlus, Clock3, Copy, Plus, Trash2, X } from 'lucide-react';
import type { CorpsMetier, OfferCorpsMetier, OvertimeOffer } from '../types/overtime';
import {
  CORPS_METIER_META,
  deriveOfferCorpsFromSelection,
  getOfferEligibleCorps
} from '../utils/status';
import { calculateDurationMinutes, formatDateLongFr, minutesToHHMM } from '../utils/time';

interface DuplicateOfferDialogProps {
  sourceOffer: OvertimeOffer | null;
  onClose: () => void;
  onPublishDuplicate: (input: {
    title: string;
    corpsMetier: OfferCorpsMetier;
    targetCorps: CorpsMetier[];
    service: string;
    description: string;
    date: string;
    startTime: string;
    endTime: string;
    crossesMidnight: boolean;
    spotsCount: number;
  }) => Promise<{ id: string; refCode: string; mailRecipientsCount: number }>;
  onCompleted: (summary: string) => void;
}

type DuplicateMode = 'days' | 'hours';

interface TimeSlotDraft {
  id: string;
  startTime: string;
  endTime: string;
  crossesMidnight: boolean;
}

function addDaysIso(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
    dt.getUTCDate()
  ).padStart(2, '0')}`;
}

export function DuplicateOfferDialog({
  sourceOffer,
  onClose,
  onPublishDuplicate,
  onCompleted
}: DuplicateOfferDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [mode, setMode] = useState<DuplicateMode>('days');

  // Mode 'days' : mêmes horaires, sélection d'un ou plusieurs autres jours
  const [selectedDates, setSelectedDates] = useState<string[]>([]);
  const [dateDraft, setDateDraft] = useState('');

  // Mode 'hours' : même jour, changement / ajout d'un ou plusieurs horaires
  const [timeSlots, setTimeSlots] = useState<TimeSlotDraft[]>([]);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (sourceOffer) {
      const nextDay = addDaysIso(sourceOffer.date, 1);
      setMode('days');
      setSelectedDates([nextDay]);
      setDateDraft(addDaysIso(nextDay, 1));
      setTimeSlots([
        {
          id: 'slot-1',
          startTime: sourceOffer.startTime,
          endTime: sourceOffer.endTime,
          crossesMidnight: sourceOffer.crossesMidnight
        }
      ]);
      setError(null);
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [sourceOffer]);

  if (!sourceOffer) {
    return <dialog ref={dialogRef} className="glass-dialog" />;
  }

  const eligibleCorps = getOfferEligibleCorps(sourceOffer);
  const corpsSummary = eligibleCorps.map((c) => CORPS_METIER_META[c].badge).join(' · ');

  function addDateToList(isoDate: string) {
    if (!isoDate) return;
    setSelectedDates((prev) => {
      if (prev.includes(isoDate)) return prev;
      return [...prev, isoDate].sort();
    });
    setDateDraft(addDaysIso(isoDate, 1));
  }

  function removeDate(isoDate: string) {
    setSelectedDates((prev) => prev.filter((d) => d !== isoDate));
  }

  function addAnotherTimeSlot() {
    setTimeSlots((prev) => [
      ...prev,
      {
        id: `slot-${Date.now()}-${prev.length + 1}`,
        startTime: sourceOffer!.startTime,
        endTime: sourceOffer!.endTime,
        crossesMidnight: sourceOffer!.crossesMidnight
      }
    ]);
  }

  function updateTimeSlot(id: string, patch: Partial<TimeSlotDraft>) {
    setTimeSlots((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  }

  function removeTimeSlot(id: string) {
    setTimeSlots((prev) => (prev.length > 1 ? prev.filter((s) => s.id !== id) : prev));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!sourceOffer) return;
    setError(null);

    const { corpsMetier, targetCorps } = deriveOfferCorpsFromSelection(eligibleCorps);

    if (mode === 'days') {
      if (selectedDates.length === 0) {
        setError('Ajoutez au moins un jour pour dupliquer cette mission.');
        return;
      }
      setSubmitting(true);
      try {
        const createdRefs: string[] = [];
        for (const day of selectedDates) {
          const res = await onPublishDuplicate({
            title: sourceOffer.title,
            corpsMetier,
            targetCorps,
            service: sourceOffer.service,
            description: sourceOffer.description,
            date: day,
            startTime: sourceOffer.startTime,
            endTime: sourceOffer.endTime,
            crossesMidnight: sourceOffer.crossesMidnight,
            spotsCount: sourceOffer.spotsCount
          });
          createdRefs.push(res.refCode);
        }
        onCompleted(
          `${createdRefs.length} mission(s) dupliquée(s) (${createdRefs.join(', ')}) sur les nouveaux jours.`
        );
        onClose();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Erreur lors de la duplication.');
      } finally {
        setSubmitting(false);
      }
    } else {
      for (const slot of timeSlots) {
        const mins = calculateDurationMinutes(
          slot.startTime,
          slot.endTime,
          slot.crossesMidnight
        );
        if (mins <= 0) {
          setError('Chaque horaire doit avoir une durée strictement positive.');
          return;
        }
      }
      setSubmitting(true);
      try {
        const createdRefs: string[] = [];
        for (const slot of timeSlots) {
          const res = await onPublishDuplicate({
            title: sourceOffer.title,
            corpsMetier,
            targetCorps,
            service: sourceOffer.service,
            description: sourceOffer.description,
            date: sourceOffer.date,
            startTime: slot.startTime,
            endTime: slot.endTime,
            crossesMidnight: slot.crossesMidnight,
            spotsCount: sourceOffer.spotsCount
          });
          createdRefs.push(res.refCode);
        }
        onCompleted(
          `${createdRefs.length} mission(s) dupliquée(s) le ${formatDateLongFr(sourceOffer.date)} (${createdRefs.join(', ')}).`
        );
        onClose();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Erreur lors de la duplication.');
      } finally {
        setSubmitting(false);
      }
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="glass-dialog duplicate-dialog"
      onCancel={(e) => {
        e.preventDefault();
        if (!submitting) onClose();
      }}
      aria-labelledby="duplicate-offer-title"
    >
      <form className="dialog-body" onSubmit={handleSubmit}>
        <div className="dialog-header">
          <div>
            <span className="eyebrow">Duplication de mission · {sourceOffer.refCode}</span>
            <h2 id="duplicate-offer-title" className="dialog-title">
              Dupliquer « {sourceOffer.title} »
            </h2>
          </div>
          <button
            type="button"
            className="btn-icon"
            onClick={onClose}
            disabled={submitting}
            aria-label="Fermer la fenêtre de duplication"
          >
            <X size={18} />
          </button>
        </div>

        <div className="offer-dialog-summary">
          <div>
            <strong>Source :</strong> {formatDateLongFr(sourceOffer.date)} ·{' '}
            {sourceOffer.startTime}–{sourceOffer.endTime} (
            {minutesToHHMM(sourceOffer.durationMinutes)})
          </div>
          <div>
            <strong>Catégories :</strong> {corpsSummary} · {sourceOffer.service} ·{' '}
            {sourceOffer.spotsCount} poste(s)
          </div>
        </div>

        <div className="field-group">
          <span className="field-label">Type de duplication</span>
          <div className="radio-pill-row" role="group" aria-label="Mode de duplication">
            <button
              type="button"
              className={`filter-pill ${mode === 'days' ? 'is-active' : ''}`}
              onClick={() => setMode('days')}
            >
              <CalendarPlus size={14} aria-hidden="true" />
              Mêmes horaires · Sélection de jours
            </button>
            <button
              type="button"
              className={`filter-pill ${mode === 'hours' ? 'is-active' : ''}`}
              onClick={() => setMode('hours')}
            >
              <Clock3 size={14} aria-hidden="true" />
              Même jour · Changer l’horaire
            </button>
          </div>
        </div>

        {mode === 'days' ? (
          <div className="field-group">
            <label htmlFor="dup-date-picker" className="field-label">
              Ajouter les jours à dupliquer (horaire conservé : {sourceOffer.startTime}–
              {sourceOffer.endTime})
            </label>
            <div className="dup-date-add-row">
              <input
                id="dup-date-picker"
                type="date"
                className="glass-input"
                value={dateDraft}
                onChange={(e) => setDateDraft(e.target.value)}
              />
              <button
                type="button"
                className="btn-secondary btn-sm"
                onClick={() => addDateToList(dateDraft)}
              >
                <Plus size={14} aria-hidden="true" /> Ajouter ce jour
              </button>
            </div>

            <div className="dup-chips-list" aria-label="Jours sélectionnés">
              {selectedDates.length === 0 ? (
                <span className="muted-tag">Aucun jour sélectionné.</span>
              ) : (
                selectedDates.map((d) => (
                  <span key={d} className="dup-date-chip">
                    <span>{formatDateLongFr(d)}</span>
                    <button
                      type="button"
                      className="dup-chip-remove"
                      onClick={() => removeDate(d)}
                      aria-label={`Retirer le ${d}`}
                    >
                      <X size={12} aria-hidden="true" />
                    </button>
                  </span>
                ))
              )}
            </div>
          </div>
        ) : (
          <div className="field-group">
            <div className="card-header-row">
              <span className="field-label">
                Horaire(s) pour le {formatDateLongFr(sourceOffer.date)}
              </span>
              <button
                type="button"
                className="btn-ghost btn-xs"
                onClick={addAnotherTimeSlot}
              >
                <Plus size={13} aria-hidden="true" /> Ajouter un créneau
              </button>
            </div>
            <div className="dup-slots-stack">
              {timeSlots.map((slot, index) => {
                const mins = calculateDurationMinutes(
                  slot.startTime,
                  slot.endTime,
                  slot.crossesMidnight
                );
                return (
                  <div key={slot.id} className="dup-slot-card">
                    <div className="form-two-col">
                      <div className="field-group">
                        <label htmlFor={`dup-start-${slot.id}`} className="field-label">
                          Début (#{index + 1})
                        </label>
                        <input
                          id={`dup-start-${slot.id}`}
                          type="time"
                          className="glass-input"
                          value={slot.startTime}
                          onChange={(e) =>
                            updateTimeSlot(slot.id, { startTime: e.target.value })
                          }
                          required
                        />
                      </div>
                      <div className="field-group">
                        <label htmlFor={`dup-end-${slot.id}`} className="field-label">
                          Fin (#{index + 1})
                        </label>
                        <input
                          id={`dup-end-${slot.id}`}
                          type="time"
                          className="glass-input"
                          value={slot.endTime}
                          onChange={(e) =>
                            updateTimeSlot(slot.id, { endTime: e.target.value })
                          }
                          required
                        />
                      </div>
                    </div>
                    <div className="checkbox-duration-row">
                      <label className="checkbox-row">
                        <input
                          type="checkbox"
                          checked={slot.crossesMidnight}
                          onChange={(e) =>
                            updateTimeSlot(slot.id, { crossesMidnight: e.target.checked })
                          }
                        />
                        <span>Passe minuit ({minutesToHHMM(mins)})</span>
                      </label>
                      {timeSlots.length > 1 && (
                        <button
                          type="button"
                          className="btn-ghost btn-xs"
                          onClick={() => removeTimeSlot(slot.id)}
                          aria-label={`Supprimer l'horaire #${index + 1}`}
                        >
                          <Trash2 size={13} aria-hidden="true" /> Retirer
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {error && (
          <div className="alert-banner alert-error" role="alert">
            {error}
          </div>
        )}

        <div className="dialog-actions">
          <button
            type="button"
            className="btn-ghost"
            onClick={onClose}
            disabled={submitting}
          >
            Annuler
          </button>
          <button type="submit" className="btn-primary" disabled={submitting}>
            <Copy size={15} aria-hidden="true" />
            <span>
              {submitting
                ? 'Duplication…'
                : mode === 'days'
                  ? `Dupliquer sur ${selectedDates.length} jour(s)`
                  : `Publier ${timeSlots.length} créneau(x)`}
            </span>
          </button>
        </div>
      </form>
    </dialog>
  );
}
