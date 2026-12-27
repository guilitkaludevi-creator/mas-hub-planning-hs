import ExcelJS from 'exceljs';
import type { OvertimeRequest } from '../types/overtime';
import {
  STATUS_META,
  formatOriginLabel,
  getEffectiveDate,
  getEffectiveMinutes
} from './status';
import { formatDateFr, minutesToDecimalHours, minutesToHHMM } from './time';

export interface OctimeExportOptions {
  requests: OvertimeRequest[];
  periodLabel: string;
  adminEmail: string;
}

function triggerBrowserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function formatTsFr(ts: { toDate: () => Date } | null): string {
  if (!ts) return '—';
  return new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  }).format(ts.toDate());
}

export async function exportOctimeExcelWorkbook({
  requests,
  periodLabel,
  adminEmail
}: OctimeExportOptions): Promise<string> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = adminEmail || 'Admin ChronoGlace';
  workbook.created = new Date();
  workbook.subject = `Extraction Heures Supplémentaires RH Octime - ${periodLabel}`;

  const detailSheet = workbook.addWorksheet('Import Octime - Détail', {
    views: [{ state: 'frozen', ySplit: 4 }]
  });

  detailSheet.mergeCells('A1:R1');
  const titleCell = detailSheet.getCell('A1');
  titleCell.value = `EXTRACTION RH OCTIME — HEURES SUPPLÉMENTAIRES (${periodLabel.toUpperCase()})`;
  titleCell.font = { name: 'Calibri', size: 13, bold: true, color: { argb: 'FF0F294A' } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2EFFB' } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  detailSheet.getRow(1).height = 28;

  detailSheet.mergeCells('A2:R2');
  const metaCell = detailSheet.getCell('A2');
  metaCell.value = `Export généré le ${new Intl.DateTimeFormat('fr-FR', {
    dateStyle: 'short',
    timeStyle: 'short'
  }).format(new Date())} par ${adminEmail || 'Administrateur'} · ${requests.length} ligne(s)`;
  metaCell.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF475569' } };
  detailSheet.getRow(2).height = 20;

  detailSheet.getRow(3).height = 8;

  const headers = [
    'Réf.',
    'Origine',
    'Corps de métier',
    'Nom',
    'Prénom',
    'Service / Pôle',
    'Date prévue',
    'Créneau prévu',
    'Prévues (h)',
    'Date effectuée',
    'Créneau effectué',
    'Heures Octime (décimal)',
    'Durée (hh:mm)',
    'Statut workflow',
    'Pré-validation Admin',
    'Confirmation Salarié',
    'Revalidation Finale Admin',
    'Motif / Commentaires'
  ];

  const headerRow = detailSheet.getRow(4);
  headerRow.values = headers;
  headerRow.height = 26;
  headerRow.eachCell((cell) => {
    cell.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF144272' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF144272' } },
      bottom: { style: 'medium', color: { argb: 'FF0A2647' } },
      left: { style: 'thin', color: { argb: 'FF2C66A3' } },
      right: { style: 'thin', color: { argb: 'FF2C66A3' } }
    };
  });

  const sorted = [...requests].sort((a, b) => {
    const dateCmp = getEffectiveDate(a).localeCompare(getEffectiveDate(b));
    if (dateCmp !== 0) return dateCmp;
    return a.nom.localeCompare(b.nom, 'fr');
  });

  const agentSummaryMap = new Map<
    string,
    { nom: string; prenom: string; corpsMetier: string; service: string; count: number; minutes: number }
  >();

  sorted.forEach((req, index) => {
    const effectiveDate = getEffectiveDate(req);
    const effectiveMinutes = getEffectiveMinutes(req);
    const effectiveDecimal = minutesToDecimalHours(effectiveMinutes);
    const plannedDecimal = minutesToDecimalHours(req.plannedDurationMinutes);

    const plannedSlot = `${req.plannedStartTime} - ${req.plannedEndTime}${
      req.plannedCrossesMidnight ? ' (+1j)' : ''
    }`;
    const actualSlot = req.employeeRevalidation.confirmed
      ? `${req.employeeRevalidation.actualStartTime} - ${req.employeeRevalidation.actualEndTime}${
          req.employeeRevalidation.actualCrossesMidnight ? ' (+1j)' : ''
        }`
      : 'Non confirmé';

    const preLabel =
      req.preValidation.status === 'approved'
        ? `Validée (${formatTsFr(req.preValidation.decidedAt)})`
        : req.preValidation.status === 'rejected'
          ? `Refusée (${formatTsFr(req.preValidation.decidedAt)})`
          : 'En attente';

    const empLabel = req.employeeRevalidation.confirmed
      ? `Oui (${formatTsFr(req.employeeRevalidation.confirmedAt)})`
      : 'En attente';

    const adminFinalLabel = req.adminRevalidation.confirmed
      ? `Oui (${formatTsFr(req.adminRevalidation.confirmedAt)})`
      : 'En attente';

    const notesParts = [req.motif];
    if (req.preValidation.comment) notesParts.push(`Pré-valid: ${req.preValidation.comment}`);
    if (req.employeeRevalidation.comment) notesParts.push(`Salarié: ${req.employeeRevalidation.comment}`);
    if (req.adminRevalidation.comment) notesParts.push(`Admin final: ${req.adminRevalidation.comment}`);

    const corps = req.corpsMetier || 'Autre';

    const row = detailSheet.addRow([
      req.refCode,
      formatOriginLabel(req.origin),
      corps,
      req.nom.toUpperCase(),
      req.prenom,
      req.service || 'Général',
      formatDateFr(req.plannedDate),
      plannedSlot,
      plannedDecimal,
      req.employeeRevalidation.confirmed ? formatDateFr(effectiveDate) : '—',
      actualSlot,
      effectiveDecimal,
      minutesToHHMM(effectiveMinutes),
      STATUS_META[req.status].label,
      preLabel,
      empLabel,
      adminFinalLabel,
      notesParts.filter(Boolean).join(' | ')
    ]);

    const isEven = index % 2 === 1;
    row.height = 22;
    row.eachCell((cell, colNumber) => {
      cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF0F172A' } };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: isEven ? 'FFF4F8FD' : 'FFFFFFFF' }
      };
      cell.alignment = {
        vertical: 'middle',
        horizontal:
          colNumber === 9 || colNumber === 12
            ? 'right'
            : colNumber === 1 || colNumber === 3 || colNumber === 7 || colNumber === 10 || colNumber === 13
              ? 'center'
              : 'left',
        wrapText: colNumber === 18
      };
      if (colNumber === 9 || colNumber === 12) {
        cell.numFmt = '0.00';
      }
      if (colNumber === 12) {
        cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0B4F6C' } };
      }
      cell.border = {
        bottom: { style: 'thin', color: { argb: 'FFD7E3F1' } },
        left: { style: 'thin', color: { argb: 'FFE7EFF8' } },
        right: { style: 'thin', color: { argb: 'FFE7EFF8' } }
      };
    });

    const summaryKey = `${req.employeeKey}::${corps}`;
    const summaryEntry = agentSummaryMap.get(summaryKey) || {
      nom: req.nom.toUpperCase(),
      prenom: req.prenom,
      corpsMetier: corps,
      service: req.service || 'Général',
      count: 0,
      minutes: 0
    };
    summaryEntry.count += 1;
    summaryEntry.minutes += effectiveMinutes;
    agentSummaryMap.set(summaryKey, summaryEntry);
  });

  if (sorted.length > 0) {
    const startDataRow = 5;
    const endDataRow = 4 + sorted.length;
    const totalRow = detailSheet.addRow([
      'TOTAL',
      '',
      '',
      '',
      '',
      `${sorted.length} demande(s)`,
      '',
      '',
      { formula: `SUM(I${startDataRow}:I${endDataRow})` },
      '',
      '',
      { formula: `SUM(L${startDataRow}:L${endDataRow})` },
      minutesToHHMM(sorted.reduce((acc, item) => acc + getEffectiveMinutes(item), 0)),
      '',
      '',
      '',
      '',
      ''
    ]);
    totalRow.height = 24;
    totalRow.eachCell((cell, colNumber) => {
      cell.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FF0F294A' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCEBFA' } };
      if (colNumber === 9 || colNumber === 12) {
        cell.numFmt = '0.00';
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
      } else if (colNumber === 13) {
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      } else {
        cell.alignment = { vertical: 'middle', horizontal: 'left' };
      }
      cell.border = {
        top: { style: 'medium', color: { argb: 'FF144272' } },
        bottom: { style: 'double', color: { argb: 'FF144272' } }
      };
    });

    detailSheet.autoFilter = {
      from: { row: 4, column: 1 },
      to: { row: endDataRow, column: 18 }
    };
  }

  detailSheet.columns = [
    { width: 11 },
    { width: 17 },
    { width: 15 },
    { width: 17 },
    { width: 15 },
    { width: 16 },
    { width: 13 },
    { width: 19 },
    { width: 13 },
    { width: 14 },
    { width: 19 },
    { width: 18 },
    { width: 13 },
    { width: 32 },
    { width: 22 },
    { width: 22 },
    { width: 22 },
    { width: 40 }
  ];

  // Feuille 2 : Synthèse par Salarié (Octime)
  const summarySheet = workbook.addWorksheet('Synthèse Octime par Agent', {
    views: [{ state: 'frozen', ySplit: 3 }]
  });

  summarySheet.mergeCells('A1:G1');
  const sumTitle = summarySheet.getCell('A1');
  sumTitle.value = `SYNTHÈSE OCTIME PAR COLLABORATEUR (${periodLabel.toUpperCase()})`;
  sumTitle.font = { name: 'Calibri', size: 13, bold: true, color: { argb: 'FF0F294A' } };
  sumTitle.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2EFFB' } };
  sumTitle.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  summarySheet.getRow(1).height = 28;
  summarySheet.getRow(2).height = 8;

  const sumHeader = summarySheet.getRow(3);
  sumHeader.values = [
    'Corps de métier',
    'Nom',
    'Prénom',
    'Service / Pôle',
    'Nb interventions',
    'Total Octime (h décimal)',
    'Total (hh:mm)'
  ];
  sumHeader.height = 25;
  sumHeader.eachCell((cell) => {
    cell.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF144272' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
  });

  const summaryRows = [...agentSummaryMap.values()].sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
  summaryRows.forEach((entry, idx) => {
    const r = summarySheet.addRow([
      entry.corpsMetier,
      entry.nom,
      entry.prenom,
      entry.service,
      entry.count,
      minutesToDecimalHours(entry.minutes),
      minutesToHHMM(entry.minutes)
    ]);
    r.height = 22;
    r.eachCell((cell, col) => {
      cell.font = { name: 'Calibri', size: 10.5, color: { argb: 'FF0F172A' } };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: idx % 2 === 1 ? 'FFF4F8FD' : 'FFFFFFFF' }
      };
      if (col === 1 || col === 5 || col === 7) {
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      }
      if (col === 6) {
        cell.numFmt = '0.00';
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
        cell.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FF0B4F6C' } };
      }
      cell.border = { bottom: { style: 'thin', color: { argb: 'FFD7E3F1' } } };
    });
  });

  if (summaryRows.length > 0) {
    const startR = 4;
    const endR = 3 + summaryRows.length;
    const totalSummaryRow = summarySheet.addRow([
      'TOTAL GÉNÉRAL',
      '',
      '',
      '',
      { formula: `SUM(E${startR}:E${endR})` },
      { formula: `SUM(F${startR}:F${endR})` },
      minutesToHHMM(summaryRows.reduce((acc, item) => acc + item.minutes, 0))
    ]);
    totalSummaryRow.height = 24;
    totalSummaryRow.eachCell((cell, col) => {
      cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF0F294A' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCEBFA' } };
      if (col === 5 || col === 7) cell.alignment = { vertical: 'middle', horizontal: 'center' };
      if (col === 6) {
        cell.numFmt = '0.00';
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
      }
      cell.border = {
        top: { style: 'medium', color: { argb: 'FF144272' } },
        bottom: { style: 'double', color: { argb: 'FF144272' } }
      };
    });
  }

  summarySheet.columns = [
    { width: 16 },
    { width: 18 },
    { width: 16 },
    { width: 18 },
    { width: 17 },
    { width: 22 },
    { width: 16 }
  ];

  const safeSlug = periodLabel.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
  const filename = `Heures_Sup_Octime_RH_${safeSlug || 'Export'}.xlsx`;
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
  triggerBrowserDownload(blob, filename);
  return filename;
}
