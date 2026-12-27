import { useMemo, useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  Clock3,
  Lock,
  ShieldAlert,
  Sparkles,
  UserCheck,
  Users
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
import {
  countActiveNoShows,
  countTakenSlotsInMonth,
  evaluateProEligibility,
  formatMonthLabelFr
} from '../utils/quota';
import {
  CORPS_METIER_META,
  OFFER_STATUS_META,
  getOfferEligibleCorps
} from '../utils/status';
import {
  formatDateLongFr,
  formatPersonName,
  minutesToHHMM,
  normalizeEmployeeKey
} from '../utils/time';
import { InfoTip } from './InfoTip';

import type { Professional } from '../planning/types/planning';

interface EmployeeOffersPanelProps {
  offers: OvertimeOffer[];
  requests: OvertimeRequest[];
  applications: OfferApplication[];
  lastProfile: SavedEmployeeProfile | null;
  rules: OfferRulesConfig;
  planningConfig: PlanningConfig;
  staffDirectory: StaffMember[];
  planningPro?: Professional | null;
  onSelectOffer: (offer: OvertimeOffer) => void;
  onClearIdentity: () => void;
}

const CORPS_FILTERS: Array<{ value: 'ALL' | CorpsMetier; label: string }> = [
  { value: 'ALL', label: 'Tous' },
  { value: 'AS', label: 'AS' },
  { value: 'IDE', label: 'IDE' },
  { value: 'AES', label: 'AES' },
  { value: 'AMP', label: 'AMP' },
  { value: 'Educateur', label: 'Éduc.' }
];

export function EmployeeOffersPanel({
  offers,
  requests,
  applications,
  lastProfile,
  rules,
  planningConfig,
  staffDirectory,
  planningPro,
  onSelectOffer,
  onClearIdentity
}: EmployeeOffersPanelProps) {
  const [corpsFilter, setCorpsFilter] = useState<'ALL' | CorpsMetier>('ALL');

  const currentMonthKey = new Date().toISOString().slice(0, 7);
  const hasIdentity = Boolean(lastProfile?.nom.trim() && lastProfile?.prenom.trim());
  const employeeKey =
    hasIdentity && lastProfile
      ? normalizeEmployeeKey(lastProfile.prenom, lastProfile.nom)
      : '';
  const effectiveStaff = staffDirectory.length > 0 ? staffDirectory : INITIAL_STAFF_DIRECTORY;
  const matchedStaff = useMemo(
    () => (employeeKey ? effectiveStaff.find((s) => s.employeeKey === employeeKey) || null : null),
    [effectiveStaff, employeeKey]
  );

  // Catégorie effective du professionnel (fiche annuaire, profil local, ou filtre sélectionné)
  const activeProCorps: CorpsMetier | null = useMemo(() => {
    if (matchedStaff && matchedStaff.corpsMetier !== 'Autre') {
      return matchedStaff.corpsMetier;
    }
    if (hasIdentity && lastProfile && lastProfile.corpsMetier !== 'Autre') {
      return lastProfile.corpsMetier;
    }
    return corpsFilter !== 'ALL' ? corpsFilter : null;
  }, [matchedStaff, hasIdentity, lastProfile, corpsFilter]);

  const takenThisMonth = employeeKey
    ? countTakenSlotsInMonth(requests, employeeKey, currentMonthKey)
    : 0;
  const noShowCount = employeeKey ? countActiveNoShows(requests, employeeKey) : 0;

  const filteredOffers = useMemo(() => {
    return offers.filter((offer) => {
      if (offer.status === 'closed' || offer.archived) return false;
      if (corpsFilter === 'ALL') return true;
      return getOfferEligibleCorps(offer).includes(corpsFilter);
    });
  }, [offers, corpsFilter]);

  return (
    <section className="offers-employee-view" aria-label="Créneaux d'heures sup disponibles">
      <div className="glass-panel offers-banner" data-tilt>
        <div className="offers-banner-main">
          <span className="eyebrow">
            {formatMonthLabelFr(currentMonthKey)} · Candidatures illimitées
          </span>
          <h1 className="panel-title title-with-info">
            <span>Créneaux d’heures sup disponibles</span>
            <InfoTip
              label="Règles de candidature"
              text={`Chaque catégorie ne peut postuler qu’aux créneaux qui lui sont ouverts. Après attribution, vous avez ${rules.engagementDeadlineHours}h pour signer votre engagement. Plafond hebdo : ${rules.weeklyMaxTotalHours}h/sem.`}
            />
          </h1>
        </div>

        <div className="offers-banner-side">
          {hasIdentity && lastProfile ? (
            <div className="identity-quota-card" data-tilt>
              <div className="identity-quota-top">
                <span className="corps-badge tone-primary">
                  {activeProCorps ? CORPS_METIER_META[activeProCorps].badge : lastProfile.corpsMetier}
                </span>
                <strong>{formatPersonName(lastProfile.prenom, lastProfile.nom)}</strong>
                <button
                  type="button"
                  className="btn-ghost btn-xs"
                  onClick={onClearIdentity}
                >
                  Changer d’agent
                </button>
              </div>
              <div className="identity-quota-metrics">
                <span
                  className={`status-pill ${takenThisMonth >= rules.maxSlotsPerMonth ? 'tone-danger' : 'tone-primary'}`}
                >
                  {takenThisMonth}/{rules.maxSlotsPerMonth} créneaux ce mois
                </span>
                <span
                  className={`status-pill ${noShowCount >= rules.maxNoShowsBeforeBlock ? 'tone-danger' : 'tone-neutral'}`}
                >
                  {noShowCount}/{rules.maxNoShowsBeforeBlock} non-prés.
                </span>
                {matchedStaff?.rotationLineId && (
                  <span className="status-pill tone-success">
                    Roulement {matchedStaff.rotationLineId}
                  </span>
                )}
              </div>
            </div>
          ) : (
            <div className="identity-quota-card is-guest" data-tilt>
              <UserCheck size={16} aria-hidden="true" />
              <span>Accès sans connexion</span>
              <InfoTip
                align="right"
                label="Comment candidater sans connexion"
                text="Filtrez votre catégorie ci-dessous ou cliquez sur « Candidater » sur un créneau compatible pour saisir votre nom et vérifier vos quotas."
              />
            </div>
          )}
        </div>
      </div>

      <div className="filter-pills-row" role="group" aria-label="Filtrer par corps de métier">
        {CORPS_FILTERS.map((f) => (
          <button
            key={f.value}
            type="button"
            className={`filter-pill ${corpsFilter === f.value ? 'is-active' : ''}`}
            onClick={() => setCorpsFilter(f.value)}
          >
            {f.label}
          </button>
        ))}
      </div>

      {filteredOffers.length === 0 ? (
        <div className="glass-panel empty-state">
          <Sparkles size={24} aria-hidden="true" />
          <h3>Aucun créneau publié pour ce filtre</h3>
          <p>Dès qu’un administrateur publie un créneau pour votre catégorie, il apparaît ici.</p>
        </div>
      ) : (
        <div className="offers-grid">
          {filteredOffers.map((offer) => {
            const allowedCorps = getOfferEligibleCorps(offer);
            const allowedBadges = allowedCorps
              .map((c) => CORPS_METIER_META[c].badge)
              .join(' / ');
            const statusMeta = OFFER_STATUS_META[offer.status];
            const spotsLeft = Math.max(0, offer.spotsCount - offer.filledCount);
            const offerAppsCount = applications.filter(
              (a) => a.offerId === offer.id && a.status === 'pending'
            ).length;

            const corpsMismatch = Boolean(
              activeProCorps && !allowedCorps.includes(activeProCorps)
            );

            const eligibility = evaluateProEligibility({
              employeeKey,
              offer,
              requests,
              applications,
              staffMember: matchedStaff,
              planningConfig,
              rules
            });

            return (
              <article
                key={offer.id}
                id={`offer-card-${offer.id}`}
                className="glass-panel offer-card"
                data-tilt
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
                  </div>
                  <span className={`status-pill tone-${statusMeta.tone}`}>{statusMeta.label}</span>
                </div>

                <h3 className="offer-card-title">{offer.title}</h3>
                {offer.description && <p className="offer-card-desc">{offer.description}</p>}

                <div className="offer-meta-list">
                  <div>
                    <CalendarClock size={14} aria-hidden="true" />
                    <span>{formatDateLongFr(offer.date)}</span>
                  </div>
                  <div>
                    <Clock3 size={14} aria-hidden="true" />
                    <span>
                      {offer.startTime}–{offer.endTime} ({minutesToHHMM(offer.durationMinutes)})
                    </span>
                  </div>
                  <div>
                    <Users size={14} aria-hidden="true" />
                    <span>
                      {spotsLeft} poste(s) libre(s) · {offerAppsCount} candidature(s) (illimité)
                    </span>
                  </div>
                </div>

                {planningPro && (() => {
                  const pEntry = planningPro.entries[offer.date];
                  const isBusy = pEntry && !pEntry.isGreyedOut && (pEntry.category === 'work' || pEntry.category === 'training');
                  return (
                    <div
                      className={`alert-banner ${isBusy ? '' : 'alert-success'}`}
                      role="status"
                      style={{ marginTop: 6 }}
                    >
                      <CheckCircle2 size={14} aria-hidden="true" />
                      <span>
                        {isBusy
                          ? `Votre planning : ${pEntry.shiftCode} (${pEntry.startTime ?? ''}–${pEntry.endTime ?? ''}) · ${pEntry.unit}`
                          : pEntry?.isGreyedOut
                            ? `Votre planning : ${pEntry.motifLabel || pEntry.shiftCode} (libre / remplacé)`
                            : `Votre planning (${planningPro.firstName}) : Repos / Dispo ce jour ✓`}
                      </span>
                    </div>
                  );
                })()}

                {corpsMismatch && activeProCorps && (
                  <div className="alert-banner alert-error" role="status">
                    <Lock size={15} aria-hidden="true" />
                    <span>
                      Réservé aux : <strong>{allowedBadges}</strong> (votre catégorie :{' '}
                      {CORPS_METIER_META[activeProCorps].badge}).
                    </span>
                  </div>
                )}

                {!corpsMismatch && employeeKey && eligibility.duplicateApp && (
                  <div
                    className={`alert-banner ${eligibility.duplicateApp.status === 'accepted' ? 'alert-success' : ''}`}
                    role="status"
                  >
                    <CheckCircle2 size={15} aria-hidden="true" />
                    <span>
                      {eligibility.duplicateApp.status === 'accepted'
                        ? 'Vous êtes retenu(e) sur ce créneau ! Vérifiez la bulle d’engagement.'
                        : 'Votre candidature est enregistrée (en attente de choix Admin).'}
                    </span>
                  </div>
                )}

                {!corpsMismatch && employeeKey && !eligibility.duplicateApp && eligibility.blockReason && (
                  <div className="alert-banner alert-error" role="status">
                    <ShieldAlert size={15} aria-hidden="true" />
                    <span>{eligibility.blockReason}</span>
                  </div>
                )}

                <div className="offer-card-actions">
                  {offer.status === 'open' ? (
                    <button
                      type="button"
                      className="btn-primary"
                      data-magnetic
                      disabled={
                        corpsMismatch || Boolean(employeeKey && !eligibility.canApply)
                      }
                      onClick={() => onSelectOffer(offer)}
                    >
                      {corpsMismatch
                        ? `Réservé (${allowedBadges})`
                        : eligibility.duplicateApp
                          ? 'Déjà candidaté(e)'
                          : 'Candidater sur ce créneau'}
                    </button>
                  ) : (
                    <span className="muted-tag">Créneau pourvu</span>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
