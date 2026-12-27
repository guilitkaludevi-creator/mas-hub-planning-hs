import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock3, Eraser, PenTool, X } from 'lucide-react';
import type { OvertimeRequest } from '../types/overtime';
import { formatRemainingDurationFr } from '../utils/quota';
import { formatDateLongFr, formatPersonName, minutesToHHMM } from '../utils/time';

interface EngagementDialogProps {
  request: OvertimeRequest | null;
  onClose: () => void;
  onConfirmSign: (
    request: OvertimeRequest,
    signerName: string,
    signatureData: string
  ) => Promise<void>;
}

export function EngagementDialog({
  request,
  onClose,
  onConfirmSign
}: EngagementDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);

  const [signerName, setSignerName] = useState('');
  const [typedSignature, setTypedSignature] = useState('');
  const [hasStroke, setHasStroke] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (request) {
      setSignerName(formatPersonName(request.prenom, request.nom));
      setTypedSignature('');
      setHasStroke(false);
      setAcceptedTerms(false);
      setError(null);
      setNowMs(Date.now());
      if (!dialog.open) dialog.showModal();
      window.setTimeout(() => {
        clearCanvas();
      }, 30);
    } else if (dialog.open) {
      dialog.close();
    }
  }, [request]);

  useEffect(() => {
    if (!request) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 10_000);
    return () => window.clearInterval(id);
  }, [request]);

  function clearCanvas() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasStroke(false);
  }

  function getCanvasCoords(e: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height
    };
  }

  function handlePointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    canvas.setPointerCapture(e.pointerId);
    const { x, y } = getCanvasCoords(e);
    ctx.strokeStyle = '#0f2744';
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    drawingRef.current = true;
    setHasStroke(true);
  }

  function handlePointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawingRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { x, y } = getCanvasCoords(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  }

  function handlePointerUp(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    const canvas = canvasRef.current;
    if (canvas && canvas.hasPointerCapture(e.pointerId)) {
      canvas.releasePointerCapture(e.pointerId);
    }
  }

  if (!request) {
    return <dialog ref={dialogRef} className="glass-dialog" />;
  }

  const deadlineMs = request.engagement?.deadlineAt
    ? request.engagement.deadlineAt.toMillis()
    : null;
  const expired = deadlineMs !== null && deadlineMs <= nowMs;
  const remaining = deadlineMs ? formatRemainingDurationFr(deadlineMs, nowMs) : '2h 00';

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!request) return;
    if (expired) {
      setError('Le délai de 2 heures est expiré. Contactez l’administrateur.');
      return;
    }
    if (signerName.trim().length < 2) {
      setError('Veuillez confirmer votre nom et prénom.');
      return;
    }
    if (!acceptedTerms) {
      setError('Vous devez accepter la charte d’engagement avant de signer.');
      return;
    }

    let sigData = '';
    if (hasStroke && canvasRef.current) {
      sigData = canvasRef.current.toDataURL('image/png');
    } else if (typedSignature.trim().length >= 2) {
      sigData = `TYPED:${typedSignature.trim()}`;
    } else {
      setError('Veuillez dessiner votre signature dans le cadre ou saisir votre paraphe.');
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      await onConfirmSign(request, signerName.trim(), sigData);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Impossible d’enregistrer votre signature pour le moment.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="glass-dialog engagement-dialog"
      onCancel={(e) => {
        e.preventDefault();
        if (!submitting) onClose();
      }}
      aria-labelledby="engagement-dialog-title"
    >
      <form className="dialog-body" onSubmit={handleSubmit}>
        <div className="dialog-header">
          <div>
            <span className="eyebrow">Signature d’engagement · {request.refCode}</span>
            <h2 id="engagement-dialog-title" className="dialog-title">
              Confirmer votre engagement sur le créneau
            </h2>
          </div>
          <button
            type="button"
            className="btn-icon"
            onClick={onClose}
            disabled={submitting}
            aria-label="Fermer la fenêtre d'engagement"
          >
            <X size={18} />
          </button>
        </div>

        <div className="engagement-summary-box">
          <div>
            <strong>{formatPersonName(request.prenom, request.nom)}</strong> ({request.corpsMetier})
            {request.service ? ` · ${request.service}` : ''}
          </div>
          <div>
            {formatDateLongFr(request.plannedDate)} · {request.plannedStartTime}–
            {request.plannedEndTime} ({minutesToHHMM(request.plannedDurationMinutes)})
          </div>
          <div className={`engagement-deadline-line ${expired ? 'is-expired' : ''}`}>
            <Clock3 size={14} aria-hidden="true" />
            <span>
              {expired
                ? 'Délai de signature expiré'
                : `Délai restant pour valider votre engagement : ${remaining}`}
            </span>
          </div>
        </div>

        <div className="engagement-legal-callout" role="note">
          <AlertTriangle size={18} aria-hidden="true" />
          <div>
            <strong>Engagement obligatoire :</strong> toute heure prise et validée vous engage
            fermement à réaliser la vacation. En cas d’empêchement exceptionnel après validation,
            vous devez <strong>contacter immédiatement le responsable</strong> pour annuler le
            créneau. Après 2 non-présentations, vos candidatures seront bloquées.
          </div>
        </div>

        <div className="field-group">
          <label htmlFor="eng-signer-name" className="field-label">
            Nom et prénom du signataire *
          </label>
          <input
            id="eng-signer-name"
            className="glass-input"
            value={signerName}
            onChange={(e) => setSignerName(e.target.value)}
            required
          />
        </div>

        <div className="field-group">
          <div className="signature-pad-header">
            <span className="field-label">
              <PenTool size={14} aria-hidden="true" /> Signature manuscrite (souris ou doigt)
            </span>
            <button
              type="button"
              className="btn-ghost btn-xs"
              onClick={clearCanvas}
            >
              <Eraser size={13} aria-hidden="true" /> Effacer
            </button>
          </div>
          <canvas
            ref={canvasRef}
            width={460}
            height={130}
            className="signature-pad-canvas"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
          />
          <label htmlFor="eng-typed-sig" className="field-hint">
            Ou saisissez votre paraphe / nom complet en secours :
          </label>
          <input
            id="eng-typed-sig"
            className="glass-input"
            placeholder="Ex : Lu et approuvé — M. Dupont"
            value={typedSignature}
            onChange={(e) => setTypedSignature(e.target.value)}
          />
        </div>

        <label className="checkbox-row engagement-checkbox">
          <input
            type="checkbox"
            checked={acceptedTerms}
            onChange={(e) => setAcceptedTerms(e.target.checked)}
          />
          <span>
            Je reconnais que toute heure prise et validée m’engage à l’effectuer, et je m’engage à
            contacter le responsable en cas d’imprévu majeur pour annuler.
          </span>
        </label>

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
            Fermer
          </button>
          <button
            type="submit"
            className="btn-primary"
            disabled={submitting || expired}
          >
            <CheckCircle2 size={16} aria-hidden="true" />
            <span>{submitting ? 'Enregistrement…' : 'Signer et confirmer mon engagement'}</span>
          </button>
        </div>
      </form>
    </dialog>
  );
}
