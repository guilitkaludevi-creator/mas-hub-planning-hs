import type { OvertimeRequest } from '../../types/overtime';
import type { PlanningDataset, Professional, UnitId } from '../types/planning';
import { MONTHS_FR } from '../utils/dateUtils';

export interface AdminStatsFilters {
  month: number | 'ALL';
  unit: UnitId | 'ALL';
  hsYear?: number | 'ALL';
}

export interface OvertimeProStatsRow {
  employeeKey: string;
  fullName: string;
  corpsMetier: string;
  service: string;
  matchedProId: string | null;
  matchedUnit: UnitId | null;
  slotsCount: number;
  totalHours: number;
  validatedHours: number;
  pendingHours: number;
  validatedSlots: number;
  pendingSlots: number;
}

export interface TitularStatsRow {
  pro: Professional;
  am: number;
  abs: number;
  formation: number;
  cp: number;
  rcf: number;
  mt: number;
  efEm: number;
  pv: number;
  hs: number;
  hsHours: number;
  hsSlots: number;
  workedDays: number;
  totalAbsences: number;
}

export interface VacataireStatsRow {
  pro: Professional;
  vacations: number;
  netHours: number;
  units: Record<string, number>;
  reasons: Record<string, number>;
}

export interface MonthlyBreakdownRow {
  month: number; // 1..12
  amDays: number;
  formationDays: number;
  otherAbsenceDays: number;
  vacationsCount: number;
  distinctVacataires: number;
  overtimeHours: number;
  overtimeSlots: number;
}

export interface AdminStatsResult {
  titularTotals: {
    am: number;
    abs: number;
    formation: number;
    cp: number;
    rcf: number;
    mt: number;
    efEm: number;
    pv: number;
    hs: number;
    hsHours: number;
    hsSlots: number;
    distinctHsPros: number;
    workedDays: number;
    distinctAmPros: number;
    distinctFormationPros: number;
    distinctAbsPros: number;
  };
  titularRows: TitularStatsRow[];
  vacatairesSolicitedCount: number;
  vacationsTotal: number;
  vacationsHours: number;
  vacationsByUnit: Record<string, number>;
  vacationsByReason: Record<string, number>;
  vacataireRows: VacataireStatsRow[];
  overtimeTotals: {
    distinctPros: number;
    totalSlots: number;
    totalHours: number;
    validatedHours: number;
    pendingHours: number;
    validatedSlots: number;
    pendingSlots: number;
  };
  overtimeRows: OvertimeProStatsRow[];
  monthlyBreakdown: MonthlyBreakdownRow[];
}

function normalizeMotifCode(motifCode?: string, shiftCode?: string): string | null {
  const raw = (motifCode || '').toUpperCase().trim();
  if (raw) return raw;
  const s = (shiftCode || '').toUpperCase();
  if (/\bM5\b/.test(s)) return 'HS';
  return null;
}

function normalizePersonKey(v: string): string {
  return (v || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function extractUnitFromService(service: string): UnitId | 'OTHER' {
  const s = normalizePersonKey(service);
  if (/\bu1\b|\bunite\s*1\b/.test(s)) return 'U1';
  if (/\bu2\b|\bunite\s*2\b/.test(s)) return 'U2';
  if (/\bu3\b|\bunite\s*3\b/.test(s)) return 'U3';
  return 'OTHER';
}

function getRequestEffectiveHours(req: OvertimeRequest): number {
  if (req.adminRevalidation?.confirmed) {
    return (
      req.adminRevalidation.finalDurationHours ||
      (req.adminRevalidation.finalDurationMinutes ? req.adminRevalidation.finalDurationMinutes / 60 : 0) ||
      req.plannedDurationHours ||
      0
    );
  }
  if (req.employeeRevalidation?.confirmed) {
    return (
      req.employeeRevalidation.actualDurationHours ||
      (req.employeeRevalidation.actualDurationMinutes ? req.employeeRevalidation.actualDurationMinutes / 60 : 0) ||
      req.plannedDurationHours ||
      0
    );
  }
  return (
    req.plannedDurationHours ||
    (req.plannedDurationMinutes ? req.plannedDurationMinutes / 60 : 0) ||
    0
  );
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function computeAdminStats(
  dataset: PlanningDataset,
  filters: AdminStatsFilters,
  overtimeRequests: OvertimeRequest[] = []
): AdminStatsResult {
  const yearPrefix = `${dataset.year}-`;
  const monthPrefix =
    filters.month === 'ALL'
      ? yearPrefix
      : `${dataset.year}-${String(filters.month).padStart(2, '0')}-`;

  const titularTotals = {
    am: 0,
    abs: 0,
    formation: 0,
    cp: 0,
    rcf: 0,
    mt: 0,
    efEm: 0,
    pv: 0,
    hs: 0,
    hsHours: 0,
    hsSlots: 0,
    distinctHsPros: 0,
    workedDays: 0,
    distinctAmPros: 0,
    distinctFormationPros: 0,
    distinctAbsPros: 0,
  };

  const titularRows: TitularStatsRow[] = [];
  const vacataireRows: VacataireStatsRow[] = [];
  const vacationsByUnit: Record<string, number> = { U1: 0, U2: 0, U3: 0, OTHER: 0 };
  const vacationsByReason: Record<string, number> = {};
  let vacationsTotal = 0;
  let vacationsHours = 0;

  // Série mensuelle 1..12 (filtrée uniquement par unité, pas par mois, pour visualiser l'année entière)
  const monthlyVacSet = Array.from({ length: 12 }, () => new Set<string>());
  const monthlyBreakdown: MonthlyBreakdownRow[] = Array.from({ length: 12 }, (_, idx) => ({
    month: idx + 1,
    amDays: 0,
    formationDays: 0,
    otherAbsenceDays: 0,
    vacationsCount: 0,
    distinctVacataires: 0,
    overtimeHours: 0,
    overtimeSlots: 0,
  }));

  for (const pro of dataset.professionals) {
    const isVac = Boolean(pro.isVacataire) || pro.defaultUnit === 'VAC';

    if (isVac) {
      const row: VacataireStatsRow = {
        pro,
        vacations: 0,
        netHours: 0,
        units: {},
        reasons: {},
      };

      for (const [dateKey, entry] of Object.entries(pro.entries)) {
        if (!dateKey.startsWith(yearPrefix)) continue;
        if (entry.category !== 'work' || entry.isGreyedOut) continue;
        if (filters.unit !== 'ALL' && entry.unit !== filters.unit) continue;

        const mIdx = Number(dateKey.slice(5, 7)) - 1;
        if (mIdx >= 0 && mIdx < 12) {
          monthlyBreakdown[mIdx].vacationsCount += 1;
          monthlyVacSet[mIdx].add(pro.id);
        }

        if (!dateKey.startsWith(monthPrefix)) continue;

        row.vacations += 1;
        row.netHours += entry.netHours || 0;
        const uKey = entry.unit === 'U1' || entry.unit === 'U2' || entry.unit === 'U3' ? entry.unit : 'OTHER';
        row.units[uKey] = (row.units[uKey] ?? 0) + 1;
        vacationsByUnit[uKey] = (vacationsByUnit[uKey] ?? 0) + 1;

        const reasonKey = entry.motifCode ? entry.motifCode.toUpperCase() : 'REMPL';
        row.reasons[reasonKey] = (row.reasons[reasonKey] ?? 0) + 1;
        vacationsByReason[reasonKey] = (vacationsByReason[reasonKey] ?? 0) + 1;

        vacationsTotal += 1;
        vacationsHours += entry.netHours || 0;
      }

      if (row.vacations > 0 || filters.month === 'ALL') {
        row.netHours = round2(row.netHours);
        vacataireRows.push(row);
      }
      continue;
    }

    // Titulaire
    const row: TitularStatsRow = {
      pro,
      am: 0,
      abs: 0,
      formation: 0,
      cp: 0,
      rcf: 0,
      mt: 0,
      efEm: 0,
      pv: 0,
      hs: 0,
      hsHours: 0,
      hsSlots: 0,
      workedDays: 0,
      totalAbsences: 0,
    };

    for (const [dateKey, entry] of Object.entries(pro.entries)) {
      if (!dateKey.startsWith(yearPrefix)) continue;
      if (filters.unit !== 'ALL' && entry.unit !== filters.unit) continue;

      const motif = normalizeMotifCode(entry.motifCode, entry.shiftCode);
      const mIdx = Number(dateKey.slice(5, 7)) - 1;

      if (mIdx >= 0 && mIdx < 12) {
        if (motif === 'AM' || motif === 'MAL') {
          monthlyBreakdown[mIdx].amDays += 1;
        } else if (motif === 'F' || motif === 'FORM') {
          monthlyBreakdown[mIdx].formationDays += 1;
        } else if (motif === 'ABS' || motif === 'CP' || motif === 'CA' || motif === 'EF' || motif === 'EM') {
          monthlyBreakdown[mIdx].otherAbsenceDays += 1;
        }
      }

      if (!dateKey.startsWith(monthPrefix)) continue;

      if (motif === 'AM' || motif === 'MAL') {
        row.am += 1;
      } else if (motif === 'ABS') {
        row.abs += 1;
      } else if (motif === 'F' || motif === 'FORM') {
        row.formation += 1;
      } else if (motif === 'CP' || motif === 'CA' || motif === 'CT' || motif === 'RTT' || motif === 'CS' || motif === 'C') {
        row.cp += 1;
      } else if (motif === 'RCF' || motif === 'RJF' || motif === 'REC' || motif === 'RE') {
        row.rcf += 1;
      } else if (motif === 'MT') {
        row.mt += 1;
      } else if (motif === 'EF' || motif === 'EM') {
        row.efEm += 1;
      } else if (motif === 'PV') {
        row.pv += 1;
      } else if (motif === 'HS' || motif === 'M5') {
        row.hs += 1;
      }

      if (entry.category === 'work' && !entry.isGreyedOut) {
        row.workedDays += 1;
      }
    }

    row.totalAbsences = row.am + row.abs + row.formation + row.cp + row.rcf + row.efEm;
    titularTotals.am += row.am;
    titularTotals.abs += row.abs;
    titularTotals.formation += row.formation;
    titularTotals.cp += row.cp;
    titularTotals.rcf += row.rcf;
    titularTotals.mt += row.mt;
    titularTotals.efEm += row.efEm;
    titularTotals.pv += row.pv;
    titularTotals.hs += row.hs;
    titularTotals.workedDays += row.workedDays;

    if (row.am > 0) titularTotals.distinctAmPros += 1;
    if (row.formation > 0) titularTotals.distinctFormationPros += 1;
    if (row.abs > 0) titularTotals.distinctAbsPros += 1;

    titularRows.push(row);
  }

  // Table de correspondance vers les professionnels du planning pour relier les HS ChronoGlace
  const proLookup = new Map<string, Professional>();
  for (const pro of dataset.professionals) {
    const kFull = normalizePersonKey(pro.fullName);
    const kFirstLast = normalizePersonKey(`${pro.firstName} ${pro.lastName}`);
    const kLastFirst = normalizePersonKey(`${pro.lastName} ${pro.firstName}`);
    if (kFull) proLookup.set(kFull, pro);
    if (kFirstLast) proLookup.set(kFirstLast, pro);
    if (kLastFirst) proLookup.set(kLastFirst, pro);
  }
  const titularRowByProId = new Map<string, TitularStatsRow>();
  for (const tRow of titularRows) {
    titularRowByProId.set(tRow.pro.id, tRow);
  }

  // Agrégation Heures Sup ChronoGlace par pro
  const effectiveHsYear = filters.hsYear ?? dataset.year;
  const overtimeMap = new Map<string, OvertimeProStatsRow>();
  const overtimeTotals = {
    distinctPros: 0,
    totalSlots: 0,
    totalHours: 0,
    validatedHours: 0,
    pendingHours: 0,
    validatedSlots: 0,
    pendingSlots: 0,
  };

  for (const req of overtimeRequests) {
    if (req.status === 'rejected' || req.status === 'no_show') continue;

    const yearStr = req.monthKey?.slice(0, 4) || req.plannedDate?.slice(0, 4) || '';
    const monthStr = req.monthKey?.slice(5, 7) || req.plannedDate?.slice(5, 7) || '';
    const yearNum = Number(yearStr);
    const monthNum = Number(monthStr);

    if (effectiveHsYear !== 'ALL' && yearNum !== effectiveHsYear) continue;

    const keyFL = normalizePersonKey(`${req.prenom} ${req.nom}`);
    const keyLF = normalizePersonKey(`${req.nom} ${req.prenom}`);
    const matchedPro = proLookup.get(keyFL) ?? proLookup.get(keyLF) ?? null;

    const serviceUnit = extractUnitFromService(req.service || '');
    if (
      filters.unit !== 'ALL' &&
      serviceUnit !== filters.unit &&
      matchedPro?.defaultUnit !== filters.unit
    ) {
      continue;
    }

    const hours = getRequestEffectiveHours(req);
    const isValidated =
      req.status === 'validated_for_octime' || Boolean(req.adminRevalidation?.confirmed);

    if (monthNum >= 1 && monthNum <= 12) {
      monthlyBreakdown[monthNum - 1].overtimeHours += hours;
      monthlyBreakdown[monthNum - 1].overtimeSlots += 1;
    }

    if (filters.month !== 'ALL' && monthNum !== filters.month) continue;

    const aggKey = req.employeeKey || keyFL || keyLF || req.id;
    let otRow = overtimeMap.get(aggKey);
    if (!otRow) {
      const displayName = `${req.prenom || ''} ${req.nom || ''}`.trim() || matchedPro?.fullName || aggKey;
      otRow = {
        employeeKey: aggKey,
        fullName: displayName,
        corpsMetier: req.corpsMetier || matchedPro?.role || 'Autre',
        service: req.service || (matchedPro && matchedPro.defaultUnit !== 'VAC' ? matchedPro.defaultUnit : ''),
        matchedProId: matchedPro?.id ?? null,
        matchedUnit: matchedPro?.defaultUnit ?? (serviceUnit !== 'OTHER' ? serviceUnit : null),
        slotsCount: 0,
        totalHours: 0,
        validatedHours: 0,
        pendingHours: 0,
        validatedSlots: 0,
        pendingSlots: 0,
      };
      overtimeMap.set(aggKey, otRow);
    }

    otRow.slotsCount += 1;
    otRow.totalHours += hours;
    if (isValidated) {
      otRow.validatedHours += hours;
      otRow.validatedSlots += 1;
      overtimeTotals.validatedHours += hours;
      overtimeTotals.validatedSlots += 1;
    } else {
      otRow.pendingHours += hours;
      otRow.pendingSlots += 1;
      overtimeTotals.pendingHours += hours;
      overtimeTotals.pendingSlots += 1;
    }
    overtimeTotals.totalSlots += 1;
    overtimeTotals.totalHours += hours;

    if (matchedPro) {
      const tRow = titularRowByProId.get(matchedPro.id);
      if (tRow) {
        tRow.hsHours += hours;
        tRow.hsSlots += 1;
      }
    }
  }

  for (const tRow of titularRows) {
    tRow.hsHours = round2(tRow.hsHours);
    titularTotals.hsHours += tRow.hsHours;
    titularTotals.hsSlots += tRow.hsSlots;
    if (tRow.hs > 0 || tRow.hsHours > 0) titularTotals.distinctHsPros += 1;
  }
  titularTotals.hsHours = round2(titularTotals.hsHours);

  const overtimeRows = Array.from(overtimeMap.values())
    .map((r) => ({
      ...r,
      totalHours: round2(r.totalHours),
      validatedHours: round2(r.validatedHours),
      pendingHours: round2(r.pendingHours),
    }))
    .sort(
      (a, b) =>
        b.totalHours - a.totalHours ||
        b.slotsCount - a.slotsCount ||
        a.fullName.localeCompare(b.fullName)
    );

  overtimeTotals.distinctPros = overtimeRows.length;
  overtimeTotals.totalHours = round2(overtimeTotals.totalHours);
  overtimeTotals.validatedHours = round2(overtimeTotals.validatedHours);
  overtimeTotals.pendingHours = round2(overtimeTotals.pendingHours);

  for (let i = 0; i < 12; i++) {
    monthlyBreakdown[i].distinctVacataires = monthlyVacSet[i].size;
    monthlyBreakdown[i].overtimeHours = round2(monthlyBreakdown[i].overtimeHours);
  }

  titularRows.sort(
    (a, b) =>
      b.totalAbsences - a.totalAbsences ||
      b.am - a.am ||
      a.pro.fullName.localeCompare(b.pro.fullName)
  );

  vacataireRows.sort(
    (a, b) =>
      b.vacations - a.vacations ||
      a.pro.fullName.localeCompare(b.pro.fullName)
  );

  const vacatairesSolicitedCount = vacataireRows.filter((r) => r.vacations > 0).length;

  return {
    titularTotals,
    titularRows,
    vacatairesSolicitedCount,
    vacationsTotal,
    vacationsHours: round2(vacationsHours),
    vacationsByUnit,
    vacationsByReason,
    vacataireRows,
    overtimeTotals,
    overtimeRows,
    monthlyBreakdown,
  };
}

function csvEscape(v: string | number): string {
  const s = String(v ?? '');
  if (/[;"\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildAdminStatsCsv(
  stats: AdminStatsResult,
  year: number,
  periodLabel: string
): string {
  const lines: string[] = [];
  lines.push(`Bilan Admin Planning MAS ${year} - ${periodLabel}`);
  lines.push('');
  lines.push('SYNTHESE HEURES SUP (CHRONOGLACE)');
  lines.push(['Indicateur', 'Valeur'].join(';'));
  lines.push(['Pros distincts en heures sup', stats.overtimeTotals.distinctPros].join(';'));
  lines.push(['Creneaux HS totaux', stats.overtimeTotals.totalSlots].join(';'));
  lines.push(['Heures sup totales', stats.overtimeTotals.totalHours].join(';'));
  lines.push(['Heures sup validees Octime', stats.overtimeTotals.validatedHours].join(';'));
  lines.push(['Heures sup prevues/attente', stats.overtimeTotals.pendingHours].join(';'));
  lines.push('');
  lines.push('HEURES SUP PAR PRO');
  lines.push(
    [
      'Nom',
      'Corps metier',
      'Service',
      'Heures totales',
      'Heures validees Octime',
      'Heures prevues/attente',
      'Creneaux HS',
      'Creneaux valides',
    ].join(';')
  );
  for (const r of stats.overtimeRows) {
    lines.push(
      [
        csvEscape(r.fullName),
        csvEscape(r.corpsMetier),
        csvEscape(r.service),
        r.totalHours,
        r.validatedHours,
        r.pendingHours,
        r.slotsCount,
        r.validatedSlots,
      ].join(';')
    );
  }
  lines.push('');
  lines.push('SYNTHESE VACATAIRES');
  lines.push(['Indicateur', 'Valeur'].join(';'));
  lines.push(['Vacataires distincts sollicites', stats.vacatairesSolicitedCount].join(';'));
  lines.push(['Vacations realisees (jours)', stats.vacationsTotal].join(';'));
  lines.push(['Heures nettes vacataires', stats.vacationsHours].join(';'));
  lines.push('');
  lines.push('DETAIL VACATAIRES');
  lines.push(['Nom', 'Role', 'Vacations (j)', 'Heures nettes', 'U1', 'U2', 'U3'].join(';'));
  for (const r of stats.vacataireRows) {
    lines.push(
      [
        csvEscape(r.pro.fullName),
        csvEscape(r.pro.role),
        r.vacations,
        r.netHours,
        r.units.U1 ?? 0,
        r.units.U2 ?? 0,
        r.units.U3 ?? 0,
      ].join(';')
    );
  }
  lines.push('');
  lines.push('DETAIL TITULAIRES (ABSENCES, FORMATIONS & ACTIVITE)');
  lines.push(
    [
      'Nom',
      'Unite',
      'Role',
      'AM (Maladie)',
      'Formation (F)',
      'CP',
      'ABS',
      'RCF',
      'MT',
      'EF/EM',
      'PV',
      'HS',
      'Heures sup CG (h)',
      'Creneaux HS CG',
      'Jours travailles',
    ].join(';')
  );
  for (const r of stats.titularRows) {
    lines.push(
      [
        csvEscape(r.pro.fullName),
        csvEscape(r.pro.defaultUnit),
        csvEscape(r.pro.role),
        r.am,
        r.formation,
        r.cp,
        r.abs,
        r.rcf,
        r.mt,
        r.efEm,
        r.pv,
        r.hs,
        r.hsHours,
        r.hsSlots,
        r.workedDays,
      ].join(';')
    );
  }
  lines.push('');
  lines.push('EVOLUTION MENSUELLE');
  lines.push(
    [
      'Mois',
      'AM (j)',
      'Formation (j)',
      'Autres absences (j)',
      'Vacations (j)',
      'Vacataires distincts',
      'Heures sup (h)',
      'Creneaux HS',
    ].join(';')
  );
  for (const m of stats.monthlyBreakdown) {
    lines.push(
      [
        csvEscape(MONTHS_FR[m.month - 1]),
        m.amDays,
        m.formationDays,
        m.otherAbsenceDays,
        m.vacationsCount,
        m.distinctVacataires,
        m.overtimeHours,
        m.overtimeSlots,
      ].join(';')
    );
  }

  return '\uFEFF' + lines.join('\r\n');
}
