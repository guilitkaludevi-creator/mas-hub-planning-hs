import type {
  OfferApplication,
  OfferRulesConfig,
  OvertimeOffer,
  OvertimeRequest,
  PlanningConfig,
  StaffMemberSeed,
  WeekLetter
} from '../types/overtime';
import {
  computeRotationWeekSummary,
  getScheduledShiftForDate,
  sumTakenOvertimeMinutesInMonth,
  sumTakenOvertimeMinutesInWeek
} from './planning';
import { timeStringToMinutes } from './time';

export const DEFAULT_MAX_SLOTS_PER_MONTH = 3;
export const DEFAULT_WEEKLY_MAX_TOTAL_HOURS = 48;
export const DEFAULT_MONTHLY_MAX_OVERTIME_HOURS = 40;
export const DEFAULT_ENGAGEMENT_DEADLINE_HOURS = 2;
export const DEFAULT_MAX_NO_SHOWS_BEFORE_BLOCK = 2;

export function getDefaultOfferRulesConfig(): OfferRulesConfig {
  return {
    maxSlotsPerMonth: DEFAULT_MAX_SLOTS_PER_MONTH,
    weeklyMaxTotalHours: DEFAULT_WEEKLY_MAX_TOTAL_HOURS,
    monthlyMaxOvertimeHours: DEFAULT_MONTHLY_MAX_OVERTIME_HOURS,
    engagementDeadlineHours: DEFAULT_ENGAGEMENT_DEADLINE_HOURS,
    maxNoShowsBeforeBlock: DEFAULT_MAX_NO_SHOWS_BEFORE_BLOCK,
    emailWebhookUrl: '',
    updatedByEmail: null,
    updatedAt: null
  };
}

export function getRequestMonthKey(req: Pick<OvertimeRequest, 'monthKey' | 'plannedDate'>): string {
  return req.monthKey || req.plannedDate.slice(0, 7);
}

/**
 * Compte le nombre de créneaux déjà pris (attribués / non refusés / non no-show)
 * par un collaborateur donné sur un mois YYYY-MM.
 */
export function countTakenSlotsInMonth(
  requests: OvertimeRequest[],
  employeeKey: string,
  monthKey: string
): number {
  if (!employeeKey || !monthKey) return 0;
  return requests.filter(
    (req) =>
      req.employeeKey === employeeKey &&
      req.status !== 'rejected' &&
      req.status !== 'no_show' &&
      getRequestMonthKey(req) === monthKey
  ).length;
}

/**
 * Compte le nombre de non-présentations actives (non excusées par l'Admin).
 */
export function countActiveNoShows(
  requests: OvertimeRequest[],
  employeeKey: string
): number {
  if (!employeeKey) return 0;
  return requests.filter(
    (req) =>
      req.employeeKey === employeeKey &&
      req.status === 'no_show' &&
      !req.noShow?.excused
  ).length;
}

/**
 * Vérifie si ce collaborateur a déjà une candidature en attente ou retenue sur cette offre.
 */
export function getActiveApplicationForOffer(
  applications: OfferApplication[],
  offerId: string,
  employeeKey: string
): OfferApplication | undefined {
  if (!offerId || !employeeKey) return undefined;
  return applications.find(
    (app) =>
      app.offerId === offerId &&
      app.employeeKey === employeeKey &&
      (app.status === 'pending' || app.status === 'accepted')
  );
}

export function formatMonthLabelFr(monthKey: string): string {
  if (!monthKey || monthKey.length < 7) return monthKey;
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m) return monthKey;
  const dt = new Date(Date.UTC(y, m - 1, 1));
  return new Intl.DateTimeFormat('fr-FR', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC'
  }).format(dt);
}

export function isEngagementExpired(req: OvertimeRequest, nowMs: number = Date.now()): boolean {
  if (!req.engagement) return false;
  if (req.engagement.status === 'signed') return false;
  if (req.engagement.status === 'expired') return true;
  const deadlineMs = req.engagement.deadlineAt ? req.engagement.deadlineAt.toMillis() : null;
  return deadlineMs !== null && nowMs > deadlineMs;
}

export function formatRemainingDurationFr(deadlineMs: number, nowMs: number = Date.now()): string {
  const diff = deadlineMs - nowMs;
  if (diff <= 0) return 'Délai expiré';
  const totalMin = Math.ceil(diff / 60000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h > 0) return `${String(h).padStart(2, '0')}h${String(m).padStart(2, '0')}`;
  return `${m} min`;
}

function intervalsOverlap(
  aStart: string,
  aEnd: string,
  aOvernight: boolean,
  bStart: string,
  bEnd: string,
  bOvernight: boolean
): boolean {
  const s1 = timeStringToMinutes(aStart);
  const e1 = timeStringToMinutes(aEnd) + (aOvernight ? 1440 : 0);
  const s2 = timeStringToMinutes(bStart);
  const e2 = timeStringToMinutes(bEnd) + (bOvernight ? 1440 : 0);
  return s1 < e2 && s2 < e1;
}

export interface ProEligibilityResult {
  canApply: boolean;
  blockReason: string | null;
  warningNote: string | null;
  duplicateApp: OfferApplication | undefined;
  noShowCount: number;
  noShowBlocked: boolean;
  takenSlotsInMonth: number;
  monthlySlotsBlocked: boolean;
  weekLetter: WeekLetter | null;
  scheduledWeekHours: number;
  takenWeekHours: number;
  weeklyMaxHours: number;
  remainingWeekHours: number;
  weeklyHoursBlocked: boolean;
  takenMonthHours: number;
  monthlyHoursBlocked: boolean;
  scheduledDayCode: string | null;
  shiftOverlapBlocked: boolean;
}

/**
 * Évaluation unifiée de l'éligibilité d'un professionnel à une offre :
 * - absence de doublon sur l'offre
 * - seuil de non-présentations (défaut 2)
 * - limite de créneaux pris dans le mois (défaut 3)
 * - quota horaire basé sur le roulement 6 semaines (plafond 48h/sem + chevauchement horaire)
 */
export function evaluateProEligibility(params: {
  employeeKey: string;
  offer: OvertimeOffer;
  requests: OvertimeRequest[];
  applications: OfferApplication[];
  staffMember?: StaffMemberSeed | null;
  planningConfig: PlanningConfig;
  rules: OfferRulesConfig;
}): ProEligibilityResult {
  const {
    employeeKey,
    offer,
    requests,
    applications,
    staffMember,
    planningConfig,
    rules
  } = params;

  const monthKey = offer.date.slice(0, 7);
  const duplicateApp = getActiveApplicationForOffer(applications, offer.id, employeeKey);
  const noShowCount = countActiveNoShows(requests, employeeKey);
  const noShowBlocked = Boolean(employeeKey) && noShowCount >= rules.maxNoShowsBeforeBlock;
  const takenSlotsInMonth = countTakenSlotsInMonth(requests, employeeKey, monthKey);
  const monthlySlotsBlocked = Boolean(employeeKey) && takenSlotsInMonth >= rules.maxSlotsPerMonth;

  const rotationSummary = computeRotationWeekSummary(
    staffMember?.rotationLineId,
    offer.date,
    planningConfig
  );
  const dayShift = getScheduledShiftForDate(
    staffMember?.rotationLineId,
    offer.date,
    planningConfig
  );

  const takenWeekMinutes = sumTakenOvertimeMinutesInWeek(requests, employeeKey, offer.date);
  const scheduledWeekHours = rotationSummary.scheduledHours;
  const takenWeekHours = Math.round((takenWeekMinutes / 60) * 100) / 100;
  const weeklyMaxHours = rules.weeklyMaxTotalHours;
  const weeklyLimitMinutes = weeklyMaxHours * 60;
  const remainingWeekMinutes = Math.max(
    0,
    weeklyLimitMinutes - rotationSummary.scheduledMinutes - takenWeekMinutes
  );
  const remainingWeekHours = Math.round((remainingWeekMinutes / 60) * 100) / 100;

  // Vérification horaire basée sur le planning 6 semaines (seulement si le pro a un roulement assigné)
  const hasRotation = Boolean(staffMember?.rotationLineId);
  const weeklyHoursBlocked =
    hasRotation &&
    rotationSummary.scheduledMinutes + takenWeekMinutes + offer.durationMinutes >
      weeklyLimitMinutes;

  const shiftOverlapBlocked = Boolean(
    hasRotation &&
      dayShift?.shiftDef?.countsAsWork &&
      dayShift.shiftDef.startTime &&
      dayShift.shiftDef.endTime &&
      intervalsOverlap(
        offer.startTime,
        offer.endTime,
        offer.crossesMidnight,
        dayShift.shiftDef.startTime,
        dayShift.shiftDef.endTime,
        false
      )
  );

  const takenMonthMinutes = sumTakenOvertimeMinutesInMonth(requests, employeeKey, monthKey);
  const takenMonthHours = Math.round((takenMonthMinutes / 60) * 100) / 100;
  const monthlyHoursBlocked =
    Boolean(employeeKey) &&
    takenMonthMinutes + offer.durationMinutes > rules.monthlyMaxOvertimeHours * 60;

  let blockReason: string | null = null;
  if (duplicateApp) {
    blockReason =
      duplicateApp.status === 'accepted'
        ? 'Vous avez déjà une candidature retenue sur ce créneau.'
        : 'Vous avez déjà une candidature en attente sur ce créneau.';
  } else if (noShowBlocked) {
    blockReason = `Blocage : ${noShowCount} non-présentation(s) signalée(s) (seuil max : ${rules.maxNoShowsBeforeBlock}). Contactez votre responsable.`;
  } else if (monthlySlotsBlocked) {
    blockReason = `Blocage mensuel : ${takenSlotsInMonth}/${rules.maxSlotsPerMonth} créneau(x) déjà pris sur ${formatMonthLabelFr(monthKey)}.`;
  } else if (shiftOverlapBlocked && dayShift?.shiftDef) {
    blockReason = `Conflit planning : poste ${dayShift.code} (${dayShift.shiftDef.startTime}–${dayShift.shiftDef.endTime}) déjà prévu ce jour sur votre roulement (Semaine ${dayShift.weekLetter}).`;
  } else if (weeklyHoursBlocked) {
    blockReason = `Quota horaire hebdo dépassé (Semaine ${rotationSummary.weekLetter ?? '?'}) : ${scheduledWeekHours}h planning + ${takenWeekHours}h sup + ${offer.durationHours}h > ${weeklyMaxHours}h/semaine (reste ${remainingWeekHours}h disponibles).`;
  } else if (monthlyHoursBlocked) {
    blockReason = `Plafond mensuel d’heures sup dépassé : ${takenMonthHours}h + ${offer.durationHours}h > ${rules.monthlyMaxOvertimeHours}h max/mois.`;
  }

  let warningNote: string | null = null;
  if (!blockReason && hasRotation && rotationSummary.weekLetter) {
    warningNote = `Planning Semaine ${rotationSummary.weekLetter} (${dayShift?.code || 'NT'}) : ${scheduledWeekHours}h prévues · reste ${remainingWeekHours}h sup possibles cette semaine (plafond ${weeklyMaxHours}h).`;
  } else if (!blockReason && !staffMember && employeeKey) {
    warningNote = 'Professionnel hors annuaire planning : contrôle sur plafond mensuel appliqué.';
  }

  return {
    canApply: !blockReason,
    blockReason,
    warningNote,
    duplicateApp,
    noShowCount,
    noShowBlocked,
    takenSlotsInMonth,
    monthlySlotsBlocked,
    weekLetter: rotationSummary.weekLetter,
    scheduledWeekHours,
    takenWeekHours,
    weeklyMaxHours,
    remainingWeekHours,
    weeklyHoursBlocked,
    takenMonthHours,
    monthlyHoursBlocked,
    scheduledDayCode: dayShift?.code || null,
    shiftOverlapBlocked
  };
}
