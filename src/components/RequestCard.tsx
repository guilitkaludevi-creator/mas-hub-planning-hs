import {
  Archive,
  ArchiveRestore,
  Bookmark,
  BookmarkCheck,
  Check,
  CheckCheck,
  Clock,
  PenTool,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  XCircle
} from 'lucide-react';
import type { OvertimeRequest } from '../types/overtime';
import { formatRemainingDurationFr, isEngagementExpired } from '../utils/quota';
import { InfoTip } from './InfoTip';
import {
  CORPS_METIER_META,
  STATUS_META,
  getEffectiveDate,
  getEffectiveMinutes,
  getEffectiveSlotLabel
} from '../utils/status';
import {
  formatDateFr,
  formatDateLongFr,
  formatHoursDecimalFr,
  formatPersonName,
  minutesToDecimalHours,
  minutesToHHMM
} from '../utils/time';

interface RequestCardProps {
  request: OvertimeRequest;
  mode: 'employee' | 'admin';
  isTracked: boolean;
  isHighlighted: boolean;
  onToggleTrack?: (id: string) => void;
  onEmployeeRevalidate?: (req: OvertimeRequest) => void;
  onSignEngagement?: (req: OvertimeRequest) => void;
  onAdminPreApprove?: (req: OvertimeRequest) => void;
  onAdminReject?: (req: OvertimeRequest) => void;
  onAdminRevalidate?: (req: OvertimeRequest) => void;
  onAdminReportNoShow?: (req: OvertimeRequest) => void;
  onAdminReleaseExpired?: (req: OvertimeRequest) => void;
  onAdminArchive?: (req: OvertimeRequest, archived: boolean) => void;
  onAdminDelete?: (req: OvertimeRequest) => void;
}

export function RequestCard({
  request,
  mode,
  isTracked,
  isHighlighted,
  onToggleTrack,
  onEmployeeRevalidate,
  onSignEngagement,
  onAdminPreApprove,
  onAdminReject,
  onAdminRevalidate,
  onAdminReportNoShow,
  onAdminReleaseExpired,
  onAdminArchive,
  onAdminDelete
}: RequestCardProps) {
  const statusMeta = STATUS_META[request.status];
  const fullName = formatPersonName(request.prenom, request.nom);
  const isArchived = Boolean(request.archive?.archived);
  const isRejected = request.preValidation.status === 'rejected' || request.status === 'no_show';
  const isPreApproved = request.preValidation.status === 'approved' && request.status !== 'no_show';
  const empOk = request.employeeRevalidation.confirmed;
  const admOk = request.adminRevalidation.confirmed;
  const effectiveMinutes = getEffectiveMinutes(request);
  const effectiveHours = minutesToDecimalHours(effectiveMinutes);
  const eng = request.engagement || null;
  const engExpired = isEngagementExpired(request);
  const engDeadlineMs = eng?.deadlineAt ? eng.deadlineAt.toMillis() : null;
  const needsEngagementSignature =
    isPreApproved && eng?.status === 'pending_signature' && !engExpired;

  const canEmployeeConfirm = isPreApproved && !empOk;
  const canAdminPreDecide =
    mode === 'admin' && request.preValidation.status === 'pending';
  const canAdminRevalidate =
    mode === 'admin' && isPreApproved && !admOk;
  const canAdminReportNoShow =
    mode === 'admin' &&
    isPreApproved &&
    request.status !== 'validated_for_octime';

  return (
    <li
      id={`req-card-${request.id}`}
      className={`request-card ${isHighlighted ? 'is-highlighted' : ''}`}
    >
      <div className="card-head">
        <div className="card-identity">
          <h3 className="card-name">{fullName}</h3>
          <div className="card-meta-row">
            <span className="ref-badge">{request.refCode}</span>
            <span
              className={`corps-badge tone-${
                CORPS_METIER_META[request.corpsMetier || 'Autre'].pillTone
              }`}
            >
              {CORPS_METIER_META[request.corpsMetier || 'Autre'].badge}
            </span>
            <span className="origin-badge">
              {request.origin === 'admin_offer' ? 'Créneau attribué' : 'Archive'}
            </span>
            <span>{request.service || 'Général'}</span>
            <span aria-hidden="true">·</span>
            <span>{formatDateLongFr(request.plannedDate)}</span>
          </div>
        </div>

        <span className={`status-pill tone-${statusMeta.tone}`}>
          {request.status === 'validated_for_octime' ? (
            <CheckCheck size={14} aria-hidden="true" />
          ) : isRejected ? (
            <XCircle size={14} aria-hidden="true" />
          ) : (
            <Clock size={14} aria-hidden="true" />
          )}
          {statusMeta.shortLabel}
        </span>
      </div>

      {/* Comparaison créneau prévu vs créneau effectué */}
      <div className="slot-comparison">
        <div className="slot-box">
          <span className="slot-box-label">Créneau prévu</span>
          <div className="slot-box-value">
            {formatDateFr(request.plannedDate)} · {request.plannedStartTime} – {request.plannedEndTime}
            {request.plannedCrossesMidnight ? ' (+1j)' : ''}
          </div>
          <div className="field-hint">
            {minutesToHHMM(request.plannedDurationMinutes)} ({formatHoursDecimalFr(request.plannedDurationHours)})
          </div>
        </div>

        <div className={`slot-box ${empOk && admOk ? 'is-confirmed' : ''}`}>
          <span className="slot-box-label">
            {admOk ? 'Validé pour Octime RH' : empOk ? 'Effectué (Salarié OK)' : 'Bilan après réalisation'}
          </span>
          <div className="slot-box-value">
            {empOk || admOk ? (
              <>
                {formatDateFr(getEffectiveDate(request))} · {getEffectiveSlotLabel(request)}
              </>
            ) : (
              'En attente de réalisation'
            )}
          </div>
          <div className="field-hint">
            {empOk || admOk
              ? `${minutesToHHMM(effectiveMinutes)} (${formatHoursDecimalFr(effectiveHours)})`
              : 'Revalidation salarié + admin requise'}
          </div>
        </div>
      </div>

      <p className="motif-text">
        <strong>Motif :</strong> {request.motif}
        {request.preValidation.comment && (
          <>
            <br />
            <strong>Note pré-validation Admin :</strong> {request.preValidation.comment}
          </>
        )}
        {request.employeeRevalidation.comment && (
          <>
            <br />
            <strong>Retour salarié :</strong> {request.employeeRevalidation.comment}
          </>
        )}
        {request.adminRevalidation.comment && (
          <>
            <br />
            <strong>Note finale Admin :</strong> {request.adminRevalidation.comment}
          </>
        )}
      </p>

      {/* Stepper 4 étapes */}
      <div className="stepper" aria-label="Progression de validation">
        <div className="step-node is-done">
          <span>1. Candidature</span>
          <span>Retenue</span>
        </div>

        <div
          className={`step-node ${
            isRejected
              ? 'is-rejected'
              : isPreApproved
                ? 'is-done'
                : 'is-active'
          }`}
        >
          <span>2. Attribution</span>
          <span>
            {isRejected ? 'Refusée' : isPreApproved ? 'Confirmée' : 'En attente'}
          </span>
        </div>

        <div
          className={`step-node ${
            isRejected
              ? ''
              : empOk
                ? 'is-done'
                : isPreApproved
                  ? 'is-active'
                  : ''
          }`}
        >
          <span>3. Revalid. Salarié</span>
          <span>{empOk ? 'Confirmée' : isPreApproved ? 'À confirmer' : '—'}</span>
        </div>

        <div
          className={`step-node ${
            isRejected
              ? ''
              : admOk && empOk
                ? 'is-done'
                : empOk && !admOk
                  ? 'is-active'
                  : admOk
                    ? 'is-active'
                    : ''
          }`}
        >
          <span>4. Revalid. Admin</span>
          <span>
            {admOk && empOk
              ? 'Prêt Octime'
              : admOk
                ? 'Admin OK'
                : empOk
                  ? 'À revalider'
                  : '—'}
          </span>
        </div>
      </div>

      <div className="card-actions">
        <div className="card-status-stack">
          <div className="status-info-row">
            <span className="muted-tag">Statut</span>
            <InfoTip label="Détail du statut" text={statusMeta.description} />
          </div>
          {eng && (
            <div className="engagement-inline-meta">
              {eng.status === 'signed' ? (
                <span className="status-pill tone-emerald">
                  <PenTool size={12} aria-hidden="true" />
                  Engagement signé ({eng.signerName})
                </span>
              ) : engExpired ? (
                <span className="status-pill tone-rose">
                  <Clock size={12} aria-hidden="true" />
                  Délai 2h expiré — contacter responsable
                </span>
              ) : (
                <span className="status-pill tone-amber">
                  <PenTool size={12} aria-hidden="true" />
                  Engagement à signer :{' '}
                  {engDeadlineMs ? formatRemainingDurationFr(engDeadlineMs) : '2h 00'}
                </span>
              )}
            </div>
          )}
          {request.status === 'no_show' && request.noShow && (
            <div className="engagement-inline-meta">
              <span
                className={`status-pill ${request.noShow.excused ? 'tone-sky' : 'tone-rose'}`}
              >
                <ShieldAlert size={12} aria-hidden="true" />
                {request.noShow.excused
                  ? 'Non-présentation excusée par Admin'
                  : `Non-présentation active : ${request.noShow.reason || 'Absence'}`}
              </span>
            </div>
          )}
          {isArchived && (
            <div className="engagement-inline-meta">
              <span className="status-pill tone-indigo">
                <Archive size={12} aria-hidden="true" />
                Archivé après validation Octime
              </span>
            </div>
          )}
        </div>

        <div className="action-group">
          {mode === 'employee' && onToggleTrack && (
            <button
              type="button"
              className="btn btn-glass btn-sm"
              onClick={() => onToggleTrack(request.id)}
              aria-pressed={isTracked}
            >
              {isTracked ? (
                <>
                  <BookmarkCheck size={15} aria-hidden="true" />
                  Suivie
                </>
              ) : (
                <>
                  <Bookmark size={15} aria-hidden="true" />
                  Suivre
                </>
              )}
            </button>
          )}

          {needsEngagementSignature && onSignEngagement && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => onSignEngagement(request)}
            >
              <PenTool size={15} aria-hidden="true" />
              Signer l’engagement
            </button>
          )}

          {canEmployeeConfirm && onEmployeeRevalidate && (
            <button
              type="button"
              className="btn btn-emerald btn-sm"
              onClick={() => onEmployeeRevalidate(request)}
            >
              <UserCheck size={16} aria-hidden="true" />
              Confirmer heures effectuées
            </button>
          )}

          {canAdminPreDecide && onAdminReject && (
            <button
              type="button"
              className="btn btn-danger-soft btn-sm"
              onClick={() => onAdminReject(request)}
            >
              <ShieldAlert size={15} aria-hidden="true" />
              Refuser
            </button>
          )}

          {canAdminPreDecide && onAdminPreApprove && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => onAdminPreApprove(request)}
            >
              <Check size={16} aria-hidden="true" />
              Pré-valider
            </button>
          )}

          {canAdminRevalidate && onAdminRevalidate && (
            <button
              type="button"
              className="btn btn-emerald btn-sm"
              onClick={() => onAdminRevalidate(request)}
            >
              <ShieldCheck size={16} aria-hidden="true" />
              {empOk ? 'Revalider pour Octime' : 'Revalider côté Admin'}
            </button>
          )}

          {mode === 'admin' &&
            eng?.status === 'pending_signature' &&
            engExpired &&
            onAdminReleaseExpired && (
              <button
                type="button"
                className="btn btn-glass btn-sm"
                onClick={() => onAdminReleaseExpired(request)}
              >
                <RotateCcw size={14} aria-hidden="true" />
                Libérer créneau (2h expirées)
              </button>
            )}

          {canAdminReportNoShow && onAdminReportNoShow && (
            <button
              type="button"
              className="btn btn-danger-soft btn-sm"
              onClick={() => onAdminReportNoShow(request)}
            >
              <ShieldAlert size={15} aria-hidden="true" />
              Non-présentation
            </button>
          )}

          {mode === 'admin' &&
            request.status === 'validated_for_octime' &&
            onAdminArchive && (
              <button
                type="button"
                className="btn btn-glass btn-sm"
                onClick={() => onAdminArchive(request, !isArchived)}
              >
                {isArchived ? (
                  <>
                    <ArchiveRestore size={14} aria-hidden="true" />
                    Désarchiver
                  </>
                ) : (
                  <>
                    <Archive size={14} aria-hidden="true" />
                    Archiver
                  </>
                )}
              </button>
            )}

          {mode === 'admin' && onAdminDelete && (
            <button
              type="button"
              className="btn btn-glass btn-sm"
              onClick={() => onAdminDelete(request)}
              aria-label={`Supprimer la fiche ${request.refCode}`}
            >
              <Trash2 size={15} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </li>
  );
}
