import { useEffect, useState } from 'react';
import { Clock3, PenTool, Sparkles } from 'lucide-react';
import type { OvertimeRequest } from '../types/overtime';
import { formatRemainingDurationFr } from '../utils/quota';
import { formatDateFr, formatPersonName } from '../utils/time';

interface EngagementBubbleProps {
  pendingEngagements: OvertimeRequest[];
  onOpenEngagement: (request: OvertimeRequest) => void;
}

export function EngagementBubble({
  pendingEngagements,
  onOpenEngagement
}: EngagementBubbleProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [minimized, setMinimized] = useState(false);

  useEffect(() => {
    if (pendingEngagements.length === 0) return;
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 15_000);
    return () => window.clearInterval(id);
  }, [pendingEngagements.length]);

  if (pendingEngagements.length === 0) {
    return null;
  }

  const primary = pendingEngagements[0];
  const deadlineMs = primary.engagement?.deadlineAt
    ? primary.engagement.deadlineAt.toMillis()
    : null;
  const remainingLabel = deadlineMs ? formatRemainingDurationFr(deadlineMs, nowMs) : '2h 00';
  const expired = deadlineMs !== null && deadlineMs <= nowMs;

  if (minimized) {
    return (
      <div className="engagement-bubble engagement-bubble-minimized">
        <button
          type="button"
          className="engagement-bubble-trigger"
          onClick={() => setMinimized(false)}
          aria-label="Afficher la bulle d'engagement à signer"
        >
          <span className="engagement-pulse-dot" aria-hidden="true" />
          <PenTool size={16} aria-hidden="true" />
          <span>Engagement ({pendingEngagements.length})</span>
          <span className={`engagement-timer-chip ${expired ? 'is-expired' : ''}`}>
            {remainingLabel}
          </span>
        </button>
      </div>
    );
  }

  return (
    <aside
      className="engagement-bubble glass-surface-strong"
      aria-label="Signature d'engagement requise"
    >
      <div className="engagement-bubble-head">
        <div className="engagement-bubble-badge">
          <Sparkles size={14} aria-hidden="true" />
          <span>
            {pendingEngagements.length > 1
              ? `${pendingEngagements.length} engagements à signer`
              : 'Engagement requis sous 2h'}
          </span>
        </div>
        <button
          type="button"
          className="engagement-minimize-btn"
          onClick={() => setMinimized(true)}
          aria-label="Réduire la bulle d'engagement"
        >
          Réduire
        </button>
      </div>

      <div className="engagement-bubble-body">
        <p className="engagement-bubble-name">
          {formatPersonName(primary.prenom, primary.nom)} · <strong>{primary.refCode}</strong>
        </p>
        <p className="engagement-bubble-slot">
          {formatDateFr(primary.plannedDate)} · {primary.plannedStartTime}–{primary.plannedEndTime}
          {primary.service ? ` (${primary.service})` : ''}
        </p>
        <p className={`engagement-bubble-countdown ${expired ? 'is-expired' : ''}`}>
          <Clock3 size={14} aria-hidden="true" />
          <span>
            {expired
              ? 'Délai 2h dépassé — contactez le responsable'
              : `Temps restant : ${remainingLabel}`}
          </span>
        </p>
        <p className="engagement-bubble-note">
          Toute heure prise et validée vous engage à l’effectuer. Pour annuler une heure validée,
          contactez impérativement votre responsable.
        </p>
      </div>

      <div className="engagement-bubble-actions">
        <button
          type="button"
          className="btn-primary engagement-sign-btn"
          disabled={expired}
          onClick={() => onOpenEngagement(primary)}
        >
          <PenTool size={15} aria-hidden="true" />
          <span>{expired ? 'Délai expiré' : 'Signer mon engagement'}</span>
        </button>
      </div>
    </aside>
  );
}
