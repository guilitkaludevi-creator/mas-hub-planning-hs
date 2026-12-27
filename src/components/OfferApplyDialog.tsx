import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarCheck2,
  CheckCircle2,
  Lock,
  ShieldAlert,
  Sparkles,
  UserCheck,
  X
} from 'lucide-react';
import { INITIAL_STAFF_DIRECTORY } from '../data/planningSeed';
import type { SavedEmployeeProfile } from '../hooks/useLocalTracker';
import type {
  CorpsMetier,
  OfferApplication,
  OfferRulesConfig,
  OvertimeOffer,
  OvertimeRequest,
  PlanningConfig,
  StaffMember
} from '../types/overtime';
import { evaluateProEligibility } from '../utils/quota';
import { CORPS_METIER_META, getOfferEligibleCorps } from '../utils/status';
import {
  formatDateLongFr,
  formatPersonName,
  minutesToHHMM,
  normalizeEmployeeKey
} from '../utils/time';
import { InfoTip } from './InfoTip';

interface OfferApplyDialogProps {
  offer: OvertimeOffer | null;
  lastProfile: SavedEmployeeProfile | null;
  requests: OvertimeRequest[];
  applications: OfferApplication[];
  rules: OfferRulesConfig;
  planningConfig: PlanningConfig;
  staffDirectory: StaffMember[];
  onClose: () => void;
  onSubmitApplication: (input: {
    offer: OvertimeOffer;
    nom: string;
    prenom: string;
    corpsMetier: CorpsMetier;
    service: string;
    comment: string;
  }) => Promise<{ applicationId: string; refCode: string }>;
  onSuccessSavedProfile: (profile: SavedEmployeeProfile) => void;
}

export function OfferApplyDialog({
  offer,
  lastProfile,
  requests,
  applications,
  rules,
  planningConfig,
  staffDirectory,
  onClose,
  onSubmitApplication,
  onSuccessSavedProfile
}: OfferApplyDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [nom, setNom] = useState('');
  const [prenom, setPrenom] = useState('');
  const [corpsMetier, setCorpsMetier] = useState<CorpsMetier>('AS');
  const [service, setService] = useState('');
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const eligibleCorps = useMemo(
    () => (offer ? getOfferEligibleCorps(offer) : (['AS'] as CorpsMetier[])),
    [offer]
  );

  const effectiveStaff = staffDirectory.length > 0 ? staffDirectory : INITIAL_STAFF_DIRECTORY;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (offer) {
      setNom(lastProfile?.nom || '');
      setPrenom(lastProfile?.prenom || '');
      setService(lastProfile?.service || offer.service || '');
      const preferred =
        lastProfile?.corpsMetier &&
        lastProfile.corpsMetier !== 'Autre' &&
        eligibleCorps.includes(lastProfile.corpsMetier as CorpsMetier)
          ? (lastProfile.corpsMetier as CorpsMetier)
          : eligibleCorps[0];
      setCorpsMetier(preferred);
      setComment('');
      setError(null);
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [offer, lastProfile, eligibleCorps]);

  const employeeKey = useMemo(() => {
    if (!nom.trim() || !prenom.trim()) return '';
    return normalizeEmployeeKey(prenom.trim(), nom.trim());
  }, [nom, prenom]);

  const matchedStaff = useMemo(() => {
    if (!employeeKey) return null;
    return effectiveStaff.find((s) => s.employeeKey === employeeKey) || null;
  }, [effectiveStaff, employeeKey]);

  const staffCorpsMismatch = useMemo(() => {
    if (!matchedStaff || matchedStaff.corpsMetier === 'Autre') return false;
    return !eligibleCorps.includes(matchedStaff.corpsMetier);
  }, [matchedStaff, eligibleCorps]);

  // Synchroniser automatiquement la catégorie depuis la fiche annuaire si éligible
  useEffect(() => {
    if (
      matchedStaff &&
      matchedStaff.corpsMetier !== 'Autre' &&
      eligibleCorps.includes(matchedStaff.corpsMetier)
    ) {
      setCorpsMetier(matchedStaff.corpsMetier);
    }
  }, [matchedStaff, eligibleCorps]);

  const eligibility = useMemo(() => {
    if (!offer) return null;
    return evaluateProEligibility({
      employeeKey,
      offer,
      requests,
      applications,
      staffMember: matchedStaff,
      planningConfig,
      rules
    });
  }, [offer, employeeKey, requests, applications, matchedStaff, planningConfig, rules]);

  if (!offer || !eligibility) {
    return <dialog ref={dialogRef} className="glass-dialog" />;
  }

  const allowedLabels = eligibleCorps.map((c) => CORPS_METIER_META[c].badge).join(' / ');
  const blocked = !eligibility.canApply || staffCorpsMismatch;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!offer || !eligibility) return;
    if (!nom.trim() || !prenom.trim()) {
      setError('Veuillez renseigner votre nom et prénom.');
      return;
    }
    if (staffCorpsMismatch && matchedStaff) {
      setError(
        `Créneau réservé aux : ${allowedLabels}. Votre fiche annuaire indique ${matchedStaff.corpsMetier}.`
      );
      return;
    }
    if (!eligibleCorps.includes(corpsMetier)) {
      setError(`Ce créneau est ouvert uniquement aux : ${allowedLabels}.`);
      return;
    }
    if (!eligibility.canApply) {
      setError(eligibility.blockReason || 'Candidature bloquée.');
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      await onSubmitApplication({
        offer,
        nom: nom.trim(),
        prenom: prenom.trim(),
        corpsMetier,
        service: service.trim(),
        comment: comment.trim()
      });
      onSuccessSavedProfile({
        nom: nom.trim().toUpperCase(),
        prenom: prenom.trim(),
        corpsMetier,
        service: service.trim() || offer.service
      });
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Impossible d’enregistrer votre candidature.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="glass-dialog"
      onCancel={(e) => {
        e.preventDefault();
        if (!submitting) onClose();
      }}
      aria-labelledby="apply-offer-title"
    >
      <form className="dialog-body" onSubmit={handleSubmit}>
        <div className="dialog-header">
          <div>
            <span className="eyebrow">Candidature · {offer.refCode} (illimitée)</span>
            <h2 id="apply-offer-title" className="dialog-title">{offer.title}</h2>
          </div>
          <button
            type="button"
            className="btn-icon"
            onClick={onClose}
            disabled={submitting}
            aria-label="Fermer la fenêtre de candidature"
          >
            <X size={18} />
          </button>
        </div>

        <div className="offer-dialog-summary">
          <div>
            <strong>{formatDateLongFr(offer.date)}</strong> · {offer.startTime}–{offer.endTime} (
            {minutesToHHMM(offer.durationMinutes)})
          </div>
          <div>
            {offer.service} · Ouvert uniquement à : <strong>{allowedLabels}</strong> ·{' '}
            {offer.spotsCount - offer.filledCount} poste(s) à pourvoir
          </div>
        </div>

        <div className="field-group">
          <span className="field-label">Catégorie autorisée pour ce créneau *</span>
          <div className="radio-pill-row">
            {eligibleCorps.map((c) => {
              const id = `apply-corps-${c}`;
              return (
                <div key={c} className="radio-pill-option">
                  <input
                    id={id}
                    type="radio"
                    name="applyCorps"
                    value={c}
                    checked={corpsMetier === c}
                    onChange={() => setCorpsMetier(c)}
                  />
                  <label htmlFor={id} className="radio-pill-label">
                    {CORPS_METIER_META[c].badge}
                  </label>
                </div>
              );
            })}
          </div>
        </div>

        <div className="form-two-col">
          <div className="field-group">
            <label htmlFor="apply-nom" className="field-label">Nom *</label>
            <input
              id="apply-nom"
              className="glass-input"
              value={nom}
              onChange={(e) => setNom(e.target.value)}
              placeholder="Ex : DUPONT"
              required
            />
          </div>
          <div className="field-group">
            <label htmlFor="apply-prenom" className="field-label">Prénom *</label>
            <input
              id="apply-prenom"
              className="glass-input"
              value={prenom}
              onChange={(e) => setPrenom(e.target.value)}
              placeholder="Ex : Camille"
              required
            />
          </div>
        </div>

        <div className="field-group">
          <label htmlFor="apply-service" className="field-label">Service / Unité</label>
          <input
            id="apply-service"
            className="glass-input"
            value={service}
            onChange={(e) => setService(e.target.value)}
            placeholder="Ex : MAS, FAM..."
          />
        </div>

        {employeeKey && (
          <div
            className={`eligibility-box ${!blocked ? 'is-ok' : 'is-blocked'}`}
            role="status"
          >
            <div className="eligibility-line">
              {!blocked ? (
                <UserCheck size={16} aria-hidden="true" />
              ) : (
                <ShieldAlert size={16} aria-hidden="true" />
              )}
              <span>
                <strong>{formatPersonName(prenom, nom)}</strong> : {eligibility.takenSlotsInMonth}/
                {rules.maxSlotsPerMonth} créneau(x) ce mois · {eligibility.noShowCount}/
                {rules.maxNoShowsBeforeBlock} non-présentation(s)
              </span>
            </div>
            {staffCorpsMismatch && matchedStaff && (
              <p className="eligibility-error">
                <Lock size={14} aria-hidden="true" /> Créneau réservé aux : {allowedLabels}. Votre
                fiche annuaire indique {matchedStaff.corpsMetier}.
              </p>
            )}
            {matchedStaff?.rotationLineId && eligibility.weekLetter && (
              <div className="eligibility-line">
                <CalendarCheck2 size={15} aria-hidden="true" />
                <span>
                  Planning 6 sem. ({matchedStaff.rotationLineId} · Semaine {eligibility.weekLetter}
                  ) : <strong>{eligibility.scheduledWeekHours}h</strong> prévues +{' '}
                  <strong>{eligibility.takenWeekHours}h</strong> sup · reste{' '}
                  <strong>{eligibility.remainingWeekHours}h</strong>/{eligibility.weeklyMaxHours}h
                  {eligibility.scheduledDayCode ? ` · Jour prévu : ${eligibility.scheduledDayCode}` : ''}
                </span>
              </div>
            )}
            {matchedStaff?.email && (
              <div className="eligibility-subnote">
                Confirmation par mail envoyée à : <code>{matchedStaff.email}</code>
              </div>
            )}
            {eligibility.blockReason && (
              <p className="eligibility-error">{eligibility.blockReason}</p>
            )}
            {!eligibility.blockReason && eligibility.warningNote && (
              <p className="eligibility-warning">{eligibility.warningNote}</p>
            )}
          </div>
        )}

        <div className="field-group">
          <label htmlFor="apply-comment" className="field-label">Message complémentaire</label>
          <textarea
            id="apply-comment"
            className="glass-input"
            rows={2}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Disponible dès 07h, habitude du secteur..."
          />
        </div>

        {error && (
          <div className="alert-banner alert-error" role="alert">
            {error}
          </div>
        )}

        <div className="dialog-actions">
          <div className="field-inline-info" style={{ marginRight: 'auto' }}>
            <Sparkles size={14} aria-hidden="true" />
            <span>Engagement {rules.engagementDeadlineHours}h</span>
            <InfoTip
              label="Information engagement après sélection"
              text={`Si votre candidature est retenue par l’Admin, vous disposerez de ${rules.engagementDeadlineHours}h pour signer votre engagement dans la bulle flottante.`}
            />
          </div>
          <button
            type="button"
            className="btn-ghost"
            onClick={onClose}
            disabled={submitting}
          >
            Annuler
          </button>
          <button
            type="submit"
            className="btn-primary"
            disabled={submitting || blocked}
          >
            <CheckCircle2 size={16} aria-hidden="true" />
            <span>{submitting ? 'Envoi…' : 'Envoyer ma candidature'}</span>
          </button>
        </div>
      </form>
    </dialog>
  );
}
