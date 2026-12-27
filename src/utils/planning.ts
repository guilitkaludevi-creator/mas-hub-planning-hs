import {
  CYCLE_ANCHOR_MONDAY_ISO,
  DEFAULT_ROTATION_TEMPLATES,
  DEFAULT_SHIFT_DEFINITIONS
} from '../data/planningSeed';
import type {
  OvertimeRequest,
  PlanningConfig,
  ShiftCodeDefinition,
  WeekLetter
} from '../types/overtime';

const WEEK_LETTERS: WeekLetter[] = ['A', 'B', 'C', 'D', 'E', 'F'];

export function getDefaultPlanningConfig(): PlanningConfig {
  return {
    anchorMondayIso: CYCLE_ANCHOR_MONDAY_ISO,
    shifts: DEFAULT_SHIFT_DEFINITIONS,
    rotations: DEFAULT_ROTATION_TEMPLATES,
    updatedAt: null,
    updatedByEmail: null
  };
}

function parseIsoUtc(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return NaN;
  return Date.UTC(y, m - 1, d);
}

function formatUtcIso(ms: number): string {
  const dt = new Date(ms);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Calcule la position exacte (Semaine A..F et jour 0..6 Lundi..Dimanche)
 * dans le roulement de 6 semaines (42 jours).
 */
export function getRotationPositionForDate(
  isoDate: string,
  anchorMondayIso: string = CYCLE_ANCHOR_MONDAY_ISO
): { weekIndex: number; weekLetter: WeekLetter; dayIndex: number } | null {
  const targetMs = parseIsoUtc(isoDate);
  const anchorMs = parseIsoUtc(anchorMondayIso);
  if (Number.isNaN(targetMs) || Number.isNaN(anchorMs)) return null;
  const diffDays = Math.round((targetMs - anchorMs) / 86400000);
  const cycleDay = ((diffDays % 42) + 42) % 42;
  const weekIndex = Math.floor(cycleDay / 7);
  const dayIndex = cycleDay % 7;
  return {
    weekIndex,
    weekLetter: WEEK_LETTERS[weekIndex],
    dayIndex
  };
}

/**
 * Retourne les bornes Lundi..Dimanche (ISO YYYY-MM-DD) de la semaine contenant isoDate.
 */
export function getIsoWeekBounds(isoDate: string): {
  weekStartIso: string;
  weekEndIso: string;
  dates: string[];
} {
  const targetMs = parseIsoUtc(isoDate);
  if (Number.isNaN(targetMs)) {
    return { weekStartIso: isoDate, weekEndIso: isoDate, dates: [isoDate] };
  }
  const dt = new Date(targetMs);
  const jsDay = dt.getUTCDay(); // 0=Sun..6=Sat
  const offsetFromMonday = jsDay === 0 ? 6 : jsDay - 1;
  const mondayMs = targetMs - offsetFromMonday * 86400000;
  const dates = Array.from({ length: 7 }, (_, i) => formatUtcIso(mondayMs + i * 86400000));
  return {
    weekStartIso: dates[0],
    weekEndIso: dates[6],
    dates
  };
}

export function getScheduledShiftForDate(
  rotationLineId: string | null | undefined,
  isoDate: string,
  planningConfig: PlanningConfig
): {
  weekLetter: WeekLetter;
  dayIndex: number;
  code: string;
  shiftDef: ShiftCodeDefinition | null;
} | null {
  if (!rotationLineId) return null;
  const line = planningConfig.rotations.find((r) => r.id === rotationLineId);
  const pos = getRotationPositionForDate(isoDate, planningConfig.anchorMondayIso);
  if (!line || !pos) return null;
  const weekArr = line.weeks[pos.weekLetter] || [];
  const code = weekArr[pos.dayIndex] || 'NT';
  const shiftDef = planningConfig.shifts[code] || null;
  return {
    weekLetter: pos.weekLetter,
    dayIndex: pos.dayIndex,
    code,
    shiftDef
  };
}

export function computeRotationWeekSummary(
  rotationLineId: string | null | undefined,
  isoDate: string,
  planningConfig: PlanningConfig
): {
  weekLetter: WeekLetter | null;
  weekStartIso: string;
  weekEndIso: string;
  scheduledMinutes: number;
  scheduledHours: number;
  codes: string[];
} {
  const bounds = getIsoWeekBounds(isoDate);
  if (!rotationLineId) {
    return {
      weekLetter: null,
      ...bounds,
      scheduledMinutes: 0,
      scheduledHours: 0,
      codes: []
    };
  }
  const pos = getRotationPositionForDate(bounds.weekStartIso, planningConfig.anchorMondayIso);
  const line = planningConfig.rotations.find((r) => r.id === rotationLineId);
  if (!pos || !line) {
    return {
      weekLetter: null,
      ...bounds,
      scheduledMinutes: 0,
      scheduledHours: 0,
      codes: []
    };
  }
  const codes = line.weeks[pos.weekLetter] || [];
  const scheduledMinutes = codes.reduce((sum, code) => {
    const def = planningConfig.shifts[code];
    return sum + (def && def.countsAsWork ? def.effectiveMinutes : 0);
  }, 0);
  return {
    weekLetter: pos.weekLetter,
    ...bounds,
    scheduledMinutes,
    scheduledHours: Math.round((scheduledMinutes / 60) * 100) / 100,
    codes
  };
}

export function computeRotationLineWeekHours(
  line: PlanningConfig['rotations'][number],
  weekLetter: WeekLetter,
  shifts: Record<string, ShiftCodeDefinition>
): number {
  const codes = line.weeks[weekLetter] || [];
  const mins = codes.reduce((sum, code) => {
    const def = shifts[code];
    return sum + (def && def.countsAsWork ? def.effectiveMinutes : 0);
  }, 0);
  return Math.round((mins / 60) * 100) / 100;
}

/**
 * Somme des minutes d'heures sup déjà prises par un pro sur la semaine Lundi..Dimanche d'une date.
 */
export function sumTakenOvertimeMinutesInWeek(
  requests: OvertimeRequest[],
  employeeKey: string,
  isoDate: string
): number {
  if (!employeeKey || !isoDate) return 0;
  const { weekStartIso, weekEndIso } = getIsoWeekBounds(isoDate);
  return requests.reduce((sum, req) => {
    if (
      req.employeeKey !== employeeKey ||
      req.status === 'rejected' ||
      req.status === 'no_show'
    ) {
      return sum;
    }
    const effectiveDate = req.employeeRevalidation.confirmed
      ? req.employeeRevalidation.actualDate
      : req.plannedDate;
    if (effectiveDate >= weekStartIso && effectiveDate <= weekEndIso) {
      const mins = req.adminRevalidation.confirmed
        ? req.adminRevalidation.finalDurationMinutes
        : req.employeeRevalidation.confirmed
          ? req.employeeRevalidation.actualDurationMinutes
          : req.plannedDurationMinutes;
      return sum + mins;
    }
    return sum;
  }, 0);
}

export function sumTakenOvertimeMinutesInMonth(
  requests: OvertimeRequest[],
  employeeKey: string,
  monthKey: string
): number {
  if (!employeeKey || !monthKey) return 0;
  return requests.reduce((sum, req) => {
    if (
      req.employeeKey !== employeeKey ||
      req.status === 'rejected' ||
      req.status === 'no_show'
    ) {
      return sum;
    }
    const rMonth = req.monthKey || req.plannedDate.slice(0, 7);
    if (rMonth !== monthKey) return sum;
    const mins = req.adminRevalidation.confirmed
      ? req.adminRevalidation.finalDurationMinutes
      : req.employeeRevalidation.confirmed
        ? req.employeeRevalidation.actualDurationMinutes
        : req.plannedDurationMinutes;
    return sum + mins;
  }, 0);
}
