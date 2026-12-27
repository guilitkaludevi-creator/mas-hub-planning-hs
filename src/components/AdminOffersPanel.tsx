import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  CalendarClock,
  Check,
  Clock3,
  Copy,
  Lock,
  PlusCircle,
  Send,
  Settings2,
  ShieldAlert,
  Trash2,
  Unlock,
  Users,
  X
} from 'lucide-react';
import { INITIAL_STAFF_DIRECTORY } from '../data/planningSeed';
import type {
  CorpsMetier,
  OfferApplication,
  OfferCorpsMetier,
  OfferRulesConfig,
  OfferStatus,
  OvertimeOffer,
  OvertimeRequest,
  PlanningConfig,
  StaffMember
} from '../types/overtime';
import { evaluateProEligibility } from '../utils/quota';
import {
  CORPS_METIER_META,
  OFFER_STATUS_META,
  deriveOfferCorpsFromSelection,
  getOfferEligibleCorps
} from '../utils/status';
import {
  calculateDurationMinutes,
  formatDateLongFr,
  formatPersonName,
  formatRelativeTimestampFr,
  getTodayIsoDate,
  minutesToHHMM
} from '../utils/time';
import { DuplicateOfferDialog } from './DuplicateOfferDialog';
import { InfoTip } from './InfoTip';

import type { OfferDraftPrefill } from '../planning/components/PlanningWorkspace';

interface AdminOffersPanelProps {
  adminEmail: string;
  offers: OvertimeOffer[];
  applications: OfferApplication[];
  requests: OvertimeRequest[];
  rules: OfferRulesConfig;
  planningConfig: PlanningConfig;
  staffDirectory: StaffMember[];
  prefillDraft?: OfferDraftPrefill | null;
  onClearPrefillDraft?: () => void;
  onPublishOffer: (input: {
    title: string;
    corpsMetier: OfferCorpsMetier;
    targetCorps?: CorpsMetier[];
    service: string;
    description: string;
    date: string;
    startTime: string;
    endTime: string;
    crossesMidnight: boolean;
    spotsCount: number;
  }) => Promise<{ id: string; refCode: string; mailRecipientsCount: number }>;
  onAcceptApplication: (
    offer: OvertimeOffer,
    application: OfferApplication
  ) => Promise<{ requestId: string; refCode: string; autoRejectedCount: number }>;
  onRejectApplication: (offer: OvertimeOffer, application: OfferApplication) => Promise<void>;
  onSetOfferStatus: (offerId: string, status: OfferStatus) => Promise<void>;
  onArchiveOffer: (offerId: string, archived: boolean) => Promise<void>;
  onDeleteOffer: (offerId: string) => Promise<void>;
  onUpdateMonthlyLimit: (nextLimit: number) => Promise<void>;
  onOpenSettings: () => void;
}

const ALL_CORPS_OPTIONS: Array<{ value: CorpsMetier; label: string }> = [
  { value: 'AS', label: 'AS' },
  { value: 'IDE', label: 'IDE' },
  { value: 'AES', label: 'AES' },
  { value: 'AMP', label: 'AMP' },
  { value: 'Educateur', label: 'Éducateur' }
];

export function AdminOffersPanel({
  offers,
  applications,
  requests,
  rules,
  planningConfig,
  staffDirectory,
  prefillDraft,
  onClearPrefillDraft,
  onPublishOffer,
  onAcceptApplication,
  onRejectApplication,
  onSetOfferStatus,
  onArchiveOffer,
  onDeleteOffer,
  onUpdateMonthlyLimit,
  onOpenSettings
}: AdminOffersPanelProps) {
  const [title, setTitle] = useState('');
  const [offerViewScope, setOfferViewScope] = useState<'active' | 'archived'>('active');
  const [selectedCorps, setSelectedCorps] = useState<CorpsMetier[]>(['AS']);
  const [service, setService] = useState('MAS');
  const [description, setDescription] = useState('');
  const [date, setDate] = useState(getTodayIsoDate());
  const [startTime, setStartTime] = useState('08:00');
  const [endTime, setEndTime] = useState('20:00');
  const [crossesMidnight, setCrossesMidnight] = useState(false);
  const [spotsCount, setSpotsCount] = useState(1);
  const [publishing, setPublishing] = useState(false);

  const [duplicateSource, setDuplicateSource] = useState<OvertimeOffer | null>(null);
  const [limitDraft, setLimitDraft] = useState(rules.maxSlotsPerMonth);
  const [savingLimit, setSavingLimit] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setLimitDraft(rules.maxSlotsPerMonth);
  }, [rules.maxSlotsPerMonth]);

  useEffect(() => {
    if (!prefillDraft) return;
    setDate(prefillDraft.date);
    setService(prefillDraft.service);
    setStartTime(prefillDraft.startTime);
    setEndTime(prefillDraft.endTime);
    setTitle(prefillDraft.title);
    setDescription(prefillDraft.description);
    setFeedback({
      type: 'ok',
      text: `Créneau pré-rempli depuis le planning (${prefillDraft.date}). Vérifiez et publiez !`,
    });
    onClearPrefillDraft?.();
  }, [prefillDraft, onClearPrefillDraft]);

  const effectiveStaff = staffDirectory.length > 0 ? staffDirectory : INITIAL_STAFF_DIRECTORY;
  const staffMap = useMemo(() => {
    const m = new Map(effectiveStaff.map((s) => [s.employeeKey, s]));
    return m;
  }, [effectiveStaff]);

  const activeOffers = useMemo(() => offers.filter((o) => !o.archived), [offers]);
  const archivedOffers = useMemo(() => offers.filter((o) => Boolean(o.archived)), [offers]);
  const visibleOffers = offerViewScope === 'archived' ? archivedOffers : activeOffers;

  const previewMinutes = calculateDurationMinutes(startTime, endTime, crossesMidnight);
  const allSelected = selectedCorps.length === ALL_CORPS_OPTIONS.length;

  function toggleCorps(c: CorpsMetier) {
    setSelectedCorps((prev) => {
      if (prev.includes(c)) {
        return prev.length > 1 ? prev.filter((item) => item !== c) : prev;
      }
      return [...prev, c];
    });
  }

  function toggleAllCorps() {
    if (allSelected) {
      setSelectedCorps(['AS']);
    } else {
      setSelectedCorps(ALL_CORPS_OPTIONS.map((o) => o.value));
    }
  }

  async function handlePublish(e: React.FormEvent) {
    e.preventDefault();
    if (title.trim().length < 3) {
      setFeedback({ type: 'err', text: 'Le titre du créneau doit contenir au moins 3 caractères.' });
      return;
    }
    if (selectedCorps.length === 0) {
      setFeedback({ type: 'err', text: 'Sélectionnez au moins une catégorie de métier.' });
      return;
    }
    setPublishing(true);
    setFeedback(null);
    try {
      const derived = deriveOfferCorpsFromSelection(selectedCorps);
      const res = await onPublishOffer({
        title: title.trim(),
        corpsMetier: derived.corpsMetier,
        targetCorps: derived.targetCorps,
        service: service.trim() || 'Général',
        description: description.trim(),
        date,
        startTime,
        endTime,
        crossesMidnight,
        spotsCount
      });
      setTitle('');
      setDescription('');
      setFeedback({
        type: 'ok',
        text: `Offre ${res.refCode} publiée pour tous les collaborateurs (${res.mailRecipientsCount} destinataire(s) mis en file e-mail Firebase).`
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erreur lors de la publication.'
      });
    } finally {
      setPublishing(false);
    }
  }

  async function handleSaveLimit(e: React.FormEvent) {
    e.preventDefault();
    setSavingLimit(true);
    setFeedback(null);
    try {
      await onUpdateMonthlyLimit(limitDraft);
      setFeedback({
        type: 'ok',
        text: `Limite mensuelle enregistrée : ${limitDraft} créneau(x) max / personne / mois.`
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Impossible de sauvegarder la limite.'
      });
    } finally {
      setSavingLimit(false);
    }
  }

  return (
    <section className="admin-offers-layout" aria-label="Gestion des créneaux proposés">
      <div className="admin-offers-left">
        <form className="glass-panel offer-publish-form" onSubmit={handlePublish}>
          <span className="eyebrow">Mise à disposition</span>
          <h2 className="panel-title title-with-info">
            <span>Publier un créneau</span>
            <InfoTip
              label="Fonctionnement de la publication"
              text="Cochez une ou plusieurs catégories autorisées. Tous les agents éligibles sont notifiés en direct et les e-mails sont mis en file Firebase."
            />
          </h2>

          <div className="field-group">
            <label htmlFor="offer-title" className="field-label">Intitulé du créneau *</label>
            <input
              id="offer-title"
              className="glass-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex : Renfort journée MAS Secteur A"
              required
            />
          </div>

          <div className="field-group">
            <div className="card-header-row" style={{ marginBottom: 4 }}>
              <span className="field-label">Catégorie(s) de métier ouvertes *</span>
              <button
                type="button"
                className="btn-ghost btn-xs"
                onClick={toggleAllCorps}
              >
                {allSelected ? 'Limiter à 1' : 'Tout sélectionner'}
              </button>
            </div>
            <div className="corps-multi-grid" role="group" aria-label="Catégories de métier">
              {ALL_CORPS_OPTIONS.map((opt) => {
                const checked = selectedCorps.includes(opt.value);
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={checked}
                    className={`filter-pill ${checked ? 'is-active' : ''}`}
                    onClick={() => toggleCorps(opt.value)}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="field-group">
            <label htmlFor="offer-service" className="field-label">Service / Unité</label>
            <input
              id="offer-service"
              className="glass-input"
              value={service}
              onChange={(e) => setService(e.target.value)}
              placeholder="MAS, FAM..."
            />
          </div>

          <div className="form-two-col">
            <div className="field-group">
              <label htmlFor="offer-date" className="field-label">Date *</label>
              <input
                id="offer-date"
                type="date"
                className="glass-input"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                required
              />
            </div>
            <div className="field-group">
              <label htmlFor="offer-spots" className="field-label">Postes à pourvoir</label>
              <input
                id="offer-spots"
                type="number"
                min={1}
                max={20}
                className="glass-input"
                value={spotsCount}
                onChange={(e) => setSpotsCount(Number(e.target.value))}
              />
            </div>
          </div>

          <div className="form-two-col">
            <div className="field-group">
              <label htmlFor="offer-start" className="field-label">Heure début *</label>
              <input
                id="offer-start"
                type="time"
                className="glass-input"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                required
              />
            </div>
            <div className="field-group">
              <label htmlFor="offer-end" className="field-label">Heure fin *</label>
              <input
                id="offer-end"
                type="time"
                className="glass-input"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="checkbox-duration-row">
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={crossesMidnight}
                onChange={(e) => setCrossesMidnight(e.target.checked)}
              />
              <span>Service de nuit (passe minuit)</span>
            </label>
            <span className="status-pill tone-primary">
              Durée : {minutesToHHMM(previewMinutes)}
            </span>
          </div>

          <div className="field-group">
            <label htmlFor="offer-desc" className="field-label">Précisions / Consignes</label>
            <textarea
              id="offer-desc"
              className="glass-input"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Secteur, pause, remplacements..."
            />
          </div>

          <button type="submit" className="btn-primary" disabled={publishing}>
            <Send size={15} aria-hidden="true" />
            <span>{publishing ? 'Publication…' : 'Publier et notifier tous les agents'}</span>
          </button>
        </form>
      </div>

      <div className="admin-offers-right">
        <div className="glass-panel quota-config-card">
          <div className="quota-config-row">
            <div>
              <h3 className="card-heading title-with-info">
                <span>Règles d’attribution</span>
                <InfoTip
                  label="Détail des règles d'attribution"
                  text={`Signature d'engagement sous ${rules.engagementDeadlineHours}h, blocage automatique après ${rules.maxNoShowsBeforeBlock} non-présentations, plafond hebdo planning à ${rules.weeklyMaxTotalHours}h et candidatures illimitées.`}
                />
              </h3>
              <p className="panel-subtitle">
                {rules.engagementDeadlineHours}h d’engagement · {rules.maxNoShowsBeforeBlock} abs. max · {rules.weeklyMaxTotalHours}h/sem
              </p>
            </div>
            <button type="button" className="btn-secondary btn-sm" onClick={onOpenSettings}>
              <Settings2 size={14} aria-hidden="true" />
              <span>Paramétrage</span>
            </button>
          </div>

          <form className="inline-limit-form" onSubmit={handleSaveLimit}>
            <label htmlFor="monthly-limit-input" className="field-label">
              Limite mensuelle (créneaux / pro) :
            </label>
            <input
              id="monthly-limit-input"
              type="number"
              min={1}
              max={31}
              className="glass-input limit-number-input"
              value={limitDraft}
              onChange={(e) => setLimitDraft(Number(e.target.value))}
            />
            <button type="submit" className="btn-primary btn-sm" disabled={savingLimit}>
              {savingLimit ? '…' : 'Appliquer'}
            </button>
          </form>

          {feedback && (
            <div
              className={`alert-banner ${feedback.type === 'ok' ? 'alert-success' : 'alert-error'}`}
              role="status"
            >
              {feedback.text}
            </div>
          )}
        </div>

        <div className="filter-pills-row" role="group" aria-label="Filtrer les offres">
          <button
            type="button"
            className={`filter-pill ${offerViewScope === 'active' ? 'is-active' : ''}`}
            onClick={() => setOfferViewScope('active')}
          >
            Offres actives ({activeOffers.length})
          </button>
          <button
            type="button"
            className={`filter-pill ${offerViewScope === 'archived' ? 'is-active' : ''}`}
            onClick={() => setOfferViewScope('archived')}
          >
            Offres archivées ({archivedOffers.length})
          </button>
        </div>

        {visibleOffers.length === 0 ? (
          <div className="glass-panel empty-state">
            <PlusCircle size={24} aria-hidden="true" />
            <h3>
              {offerViewScope === 'archived'
                ? 'Aucune offre archivée'
                : 'Aucun créneau publié'}
            </h3>
            <p>
              {offerViewScope === 'archived'
                ? 'Les offres pourvues ou clôturées archivées apparaîtront ici.'
                : 'Publiez votre premier créneau via le formulaire à gauche.'}
            </p>
          </div>
        ) : (
          <div className="admin-offers-list">
            {visibleOffers.map((offer) => {
              const allowedCorps = getOfferEligibleCorps(offer);
              const statusMeta = OFFER_STATUS_META[offer.status];
              const offerApps = applications.filter((a) => a.offerId === offer.id);
              const pendingApps = offerApps.filter((a) => a.status === 'pending');

              return (
                <article
                  key={offer.id}
                  id={`admin-offer-${offer.id}`}
                  className="glass-panel admin-offer-card"
                >
                  <div className="offer-card-top">
                    <div className="offer-badges">
                      {allowedCorps.map((c) => (
                        <span
                          key={c}
                          className={`corps-badge tone-${CORPS_METIER_META[c].pillTone}`}
                        >
                          {CORPS_METIER_META[c].badge}
                        </span>
                      ))}
                      <span className="ref-chip">{offer.refCode}</span>
                      <span className={`status-pill tone-${statusMeta.tone}`}>
                        {statusMeta.label} ({offer.filledCount}/{offer.spotsCount})
                      </span>
                    </div>
                    <div className="offer-admin-controls">
                      <button
                        type="button"
                        className="btn-ghost btn-xs"
                        onClick={() => setDuplicateSource(offer)}
                        aria-label={`Dupliquer l'offre ${offer.refCode}`}
                      >
                        <Copy size={13} aria-hidden="true" /> Dupliquer
                      </button>
                      {offer.status !== 'closed' ? (
                        <button
                          type="button"
                          className="btn-ghost btn-xs"
                          disabled={busyId === offer.id}
                          onClick={() => onSetOfferStatus(offer.id, 'closed')}
                        >
                          <Lock size={13} aria-hidden="true" /> Clôturer
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn-ghost btn-xs"
                          disabled={busyId === offer.id}
                          onClick={() => onSetOfferStatus(offer.id, 'open')}
                        >
                          <Unlock size={13} aria-hidden="true" /> Rouvrir
                        </button>
                      )}
                      {(offer.status === 'filled' || offer.status === 'closed' || offer.archived) && (
                        <button
                          type="button"
                          className="btn-ghost btn-xs"
                          disabled={busyId === offer.id}
                          onClick={async () => {
                            setBusyId(offer.id);
                            try {
                              await onArchiveOffer(offer.id, !offer.archived);
                            } finally {
                              setBusyId(null);
                            }
                          }}
                        >
                          {offer.archived ? (
                            <>
                              <ArchiveRestore size={13} aria-hidden="true" /> Désarchiver
                            </>
                          ) : (
                            <>
                              <Archive size={13} aria-hidden="true" /> Archiver
                            </>
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn-ghost btn-xs"
                        disabled={busyId === offer.id}
                        onClick={async () => {
                          setBusyId(offer.id);
                          try {
                            await onDeleteOffer(offer.id);
                          } finally {
                            setBusyId(null);
                          }
                        }}
                        aria-label={`Supprimer l'offre ${offer.refCode}`}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>

                  <h3 className="offer-card-title">{offer.title}</h3>
                  <div className="offer-meta-inline">
                    <span>
                      <CalendarClock size={14} aria-hidden="true" /> {formatDateLongFr(offer.date)}
                    </span>
                    <span>
                      <Clock3 size={14} aria-hidden="true" /> {offer.startTime}–{offer.endTime} (
                      {minutesToHHMM(offer.durationMinutes)})
                    </span>
                    <span>
                      <Users size={14} aria-hidden="true" /> {offerApps.length} candidature(s) (
                      {pendingApps.length} en attente · illimité)
                    </span>
                  </div>

                  {offerApps.length === 0 ? (
                    <p className="empty-inline">En attente de candidatures…</p>
                  ) : (
                    <div className="candidacy-list">
                      {offerApps.map((app) => {
                        const staffMember = staffMap.get(app.employeeKey) || null;
                        const elig = evaluateProEligibility({
                          employeeKey: app.employeeKey,
                          offer,
                          requests,
                          applications: applications.filter((x) => x.id !== app.id),
                          staffMember,
                          planningConfig,
                          rules
                        });
                        const isBusy = busyId === app.id;

                        return (
                          <div key={app.id} className="candidacy-row">
                            <div className="candidacy-info">
                              <div className="candidacy-name-line">
                                <span
                                  className={`corps-badge tone-${CORPS_METIER_META[app.corpsMetier].pillTone}`}
                                >
                                  {app.corpsMetier}
                                </span>
                                <strong>{formatPersonName(app.prenom, app.nom)}</strong>
                                {app.service && (
                                  <span className="muted-tag">· {app.service}</span>
                                )}
                                <span className="muted-tag">
                                  · {formatRelativeTimestampFr(app.createdAt)}
                                </span>
                              </div>
                              <div className="candidacy-quota-line">
                                <span
                                  className={`status-pill ${elig.monthlySlotsBlocked ? 'tone-danger' : 'tone-neutral'}`}
                                >
                                  {elig.takenSlotsInMonth}/{rules.maxSlotsPerMonth} mois
                                </span>
                                {staffMember?.rotationLineId && elig.weekLetter && (
                                  <span
                                    className={`status-pill ${elig.weeklyHoursBlocked ? 'tone-danger' : 'tone-primary'}`}
                                  >
                                    {staffMember.rotationLineId} Sem.{elig.weekLetter} :{' '}
                                    {elig.scheduledWeekHours}h+{elig.takenWeekHours}h /{' '}
                                    {elig.weeklyMaxHours}h
                                  </span>
                                )}
                                {elig.noShowCount > 0 && (
                                  <span
                                    className={`status-pill ${elig.noShowBlocked ? 'tone-danger' : 'tone-warning'}`}
                                  >
                                    <ShieldAlert size={12} aria-hidden="true" />
                                    {elig.noShowCount}/{rules.maxNoShowsBeforeBlock} abs.
                                  </span>
                                )}
                              </div>
                              {app.comment && (
                                <p className="candidacy-comment">« {app.comment} »</p>
                              )}
                              {app.status === 'pending' && elig.blockReason && (
                                <p className="candidacy-block-warn">
                                  <AlertTriangle size={13} aria-hidden="true" /> {elig.blockReason}
                                </p>
                              )}
                            </div>

                            <div className="candidacy-actions">
                              {app.status === 'pending' ? (
                                <>
                                  <button
                                    type="button"
                                    className="btn-primary btn-xs"
                                    disabled={
                                      isBusy || offer.filledCount >= offer.spotsCount || !elig.canApply
                                    }
                                    onClick={async () => {
                                      setBusyId(app.id);
                                      setFeedback(null);
                                      try {
                                        const res = await onAcceptApplication(offer, app);
                                        setFeedback({
                                          type: 'ok',
                                          text: `Créneau attribué à ${formatPersonName(app.prenom, app.nom)} (${res.refCode}). Engagement sous ${rules.engagementDeadlineHours}h déclenché.${res.autoRejectedCount > 0 ? ` ${res.autoRejectedCount} autre(s) candidature(s) clôturée(s).` : ''}`
                                        });
                                      } catch (err) {
                                        setFeedback({
                                          type: 'err',
                                          text:
                                            err instanceof Error
                                              ? err.message
                                              : 'Attribution impossible.'
                                        });
                                      } finally {
                                        setBusyId(null);
                                      }
                                    }}
                                  >
                                    <Check size={13} aria-hidden="true" /> Retenir
                                  </button>
                                  <button
                                    type="button"
                                    className="btn-ghost btn-xs"
                                    disabled={isBusy}
                                    onClick={async () => {
                                      setBusyId(app.id);
                                      try {
                                        await onRejectApplication(offer, app);
                                      } finally {
                                        setBusyId(null);
                                      }
                                    }}
                                  >
                                    <X size={13} aria-hidden="true" /> Refuser
                                  </button>
                                </>
                              ) : (
                                <span
                                  className={`status-pill ${app.status === 'accepted' ? 'tone-success' : 'tone-danger'}`}
                                >
                                  {app.status === 'accepted' ? 'Retenu(e)' : 'Non retenu(e)'}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>

      <DuplicateOfferDialog
        sourceOffer={duplicateSource}
        onClose={() => setDuplicateSource(null)}
        onPublishDuplicate={onPublishOffer}
        onCompleted={(summary) => setFeedback({ type: 'ok', text: summary })}
      />
    </section>
  );
}
