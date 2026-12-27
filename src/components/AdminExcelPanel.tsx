import { useEffect, useId, useMemo, useState } from 'react';
import {
  Archive,
  CheckCheck,
  Download,
  FileSpreadsheet,
  RefreshCw,
  ShieldCheck
} from 'lucide-react';
import type { OvertimeRequest } from '../types/overtime';
import { fetchOctimeExtractPipeline } from '../services/overtimeService';
import {
  CORPS_METIER_META,
  STATUS_META,
  getEffectiveDate,
  getEffectiveMinutes
} from '../utils/status';
import {
  formatDateFr,
  formatHoursDecimalFr,
  formatPersonName,
  minutesToDecimalHours,
  minutesToHHMM
} from '../utils/time';
import { InfoTip } from './InfoTip';

interface AdminExcelPanelProps {
  allRequests: OvertimeRequest[];
  adminEmail: string;
  onExportSuccess: (filename: string) => void;
  onExportError: (message: string) => void;
  onArchiveValidated?: (targets: OvertimeRequest[]) => Promise<void>;
}

type ExportScope = 'validated_for_octime' | 'approved_all' | 'all';

export function AdminExcelPanel({
  allRequests,
  adminEmail,
  onExportSuccess,
  onExportError,
  onArchiveValidated
}: AdminExcelPanelProps) {
  const headingId = useId();
  const [selectedMonth, setSelectedMonth] = useState<string>('all');
  const [scope, setScope] = useState<ExportScope>('validated_for_octime');
  const [includeArchived, setIncludeArchived] = useState(false);
  const [pipelineRows, setPipelineRows] = useState<OvertimeRequest[] | null>(null);
  const [loadingPipeline, setLoadingPipeline] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [archiving, setArchiving] = useState(false);

  const availableMonths = useMemo(() => {
    const months = new Set<string>();
    allRequests.forEach((r) => {
      if (r.monthKey) months.add(r.monthKey);
    });
    return [...months].sort((a, b) => b.localeCompare(a));
  }, [allRequests]);

  const runServerPipelineQuery = async (month: string, nextScope: ExportScope) => {
    setLoadingPipeline(true);
    try {
      const result = await fetchOctimeExtractPipeline(month, nextScope);
      setPipelineRows(result);
    } catch {
      // Fallback sécurisé sur l'instantané temps réel si la requête pipeline échoue
      setPipelineRows(null);
    } finally {
      setLoadingPipeline(false);
    }
  };

  useEffect(() => {
    runServerPipelineQuery(selectedMonth, scope).catch(() => undefined);
  }, [selectedMonth, scope, allRequests.length]);

  const filteredRequests = useMemo(() => {
    const base =
      pipelineRows !== null
        ? pipelineRows
        : allRequests.filter((r) => {
            if (selectedMonth !== 'all' && r.monthKey !== selectedMonth) return false;
            if (scope === 'validated_for_octime') return r.status === 'validated_for_octime';
            if (scope === 'approved_all') {
              return r.preValidation.status === 'approved' && r.status !== 'no_show';
            }
            return true;
          });
    return includeArchived ? base : base.filter((r) => !r.archive?.archived);
  }, [pipelineRows, allRequests, selectedMonth, scope, includeArchived]);

  const archivableRequests = useMemo(
    () =>
      filteredRequests.filter(
        (r) => r.status === 'validated_for_octime' && !r.archive?.archived
      ),
    [filteredRequests]
  );

  const totalMinutes = useMemo(
    () => filteredRequests.reduce((acc, r) => acc + getEffectiveMinutes(r), 0),
    [filteredRequests]
  );

  const uniqueAgentsCount = useMemo(() => {
    return new Set(filteredRequests.map((r) => r.employeeKey)).size;
  }, [filteredRequests]);

  const handleDownloadExcel = async () => {
    if (filteredRequests.length === 0) {
      onExportError('Aucune ligne à exporter pour cette sélection.');
      return;
    }
    setExporting(true);
    try {
      const { exportOctimeExcelWorkbook } = await import('../utils/excelExport');
      const periodLabel =
        selectedMonth === 'all' ? 'Toutes_periodes' : selectedMonth;
      const filename = await exportOctimeExcelWorkbook({
        requests: filteredRequests,
        periodLabel,
        adminEmail
      });
      onExportSuccess(`Fichier RH généré : ${filename}`);
    } catch (err) {
      onExportError(
        err instanceof Error ? err.message : 'Erreur lors de la création du fichier Excel.'
      );
    } finally {
      setExporting(false);
    }
  };

  return (
    <section className="glass-surface-strong panel-pad" aria-labelledby={headingId}>
      <div className="section-header">
        <div>
          <h2 id={headingId} className="section-title title-with-info">
            <FileSpreadsheet size={22} aria-hidden="true" />
            <span>Extraction Excel RH · Import Octime</span>
            <InfoTip
              label="Aide sur l'export Octime"
              text={`Espace réservé à l’administrateur (${adminEmail}). Génère un fichier .xlsx sur 2 onglets prêt pour l’import dans Octime.`}
            />
          </h2>
        </div>

        <div className="action-group">
          <button
            type="button"
            className="btn btn-glass btn-sm"
            onClick={() => runServerPipelineQuery(selectedMonth, scope)}
            disabled={loadingPipeline}
          >
            <RefreshCw size={15} aria-hidden="true" />
            {loadingPipeline ? 'Actualisation...' : 'Actualiser Pipeline'}
          </button>

          {onArchiveValidated && archivableRequests.length > 0 && (
            <button
              type="button"
              className="btn btn-glass btn-sm"
              disabled={archiving}
              onClick={async () => {
                setArchiving(true);
                try {
                  await onArchiveValidated(archivableRequests);
                } finally {
                  setArchiving(false);
                }
              }}
            >
              <Archive size={15} aria-hidden="true" />
              {archiving
                ? 'Archivage…'
                : `Archiver validés (${archivableRequests.length})`}
            </button>
          )}

          <button
            type="button"
            className="btn btn-emerald"
            onClick={handleDownloadExcel}
            disabled={exporting || filteredRequests.length === 0}
          >
            <Download size={17} aria-hidden="true" />
            {exporting ? 'Création .xlsx...' : 'Télécharger Excel Octime (.xlsx)'}
          </button>
        </div>
      </div>

      {/* Filtres Admin */}
      <div className="field-grid-2" style={{ marginBottom: 12 }}>
        <div className="field" style={{ marginBottom: 0 }}>
          <label htmlFor="excel-month-select" className="field-label">
            Période (Mois de réalisation)
          </label>
          <select
            id="excel-month-select"
            className="glass-input"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
          >
            <option value="all">Toutes les périodes</option>
            {availableMonths.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>

        <div className="field" style={{ marginBottom: 0 }}>
          <label htmlFor="excel-scope-select" className="field-label">
            Périmètre d’extraction
          </label>
          <select
            id="excel-scope-select"
            className="glass-input"
            value={scope}
            onChange={(e) => setScope(e.target.value as ExportScope)}
          >
            <option value="validated_for_octime">
              Double revalidation OK uniquement (Recommandé Octime)
            </option>
            <option value="approved_all">
              Tous les créneaux attribués / validés
            </option>
            <option value="all">Tous les dossiers (historique complet)</option>
          </select>
        </div>
      </div>

      <label className="checkbox-row" style={{ marginBottom: 16 }}>
        <input
          type="checkbox"
          checked={includeArchived}
          onChange={(e) => setIncludeArchived(e.target.checked)}
        />
        <span>Inclure les créneaux déjà archivés</span>
      </label>

      {/* KPIs */}
      <div className="kpi-cluster" style={{ marginBottom: 18 }}>
        <div className="kpi-tile">
          <span className="kpi-label">Fiches incluses</span>
          <span className="kpi-value">{filteredRequests.length}</span>
        </div>
        <div className="kpi-tile">
          <span className="kpi-label">Collaborateurs</span>
          <span className="kpi-value">{uniqueAgentsCount}</span>
        </div>
        <div className="kpi-tile">
          <span className="kpi-label">Total Octime (décimal)</span>
          <span className="kpi-value">
            {formatHoursDecimalFr(minutesToDecimalHours(totalMinutes))}
          </span>
        </div>
        <div className="kpi-tile">
          <span className="kpi-label">Total (hh:mm)</span>
          <span className="kpi-value">{minutesToHHMM(totalMinutes)}</span>
        </div>
      </div>

      {/* Aperçu tableau */}
      {filteredRequests.length === 0 ? (
        <div className="empty-state">
          <ShieldCheck size={28} aria-hidden="true" style={{ marginBottom: 8 }} />
          <p style={{ margin: 0, fontWeight: 700 }}>
            Aucune fiche correspondante pour ce filtre.
          </p>
          <p className="field-hint" style={{ marginTop: 4 }}>
            Astuce : une fois que le salarié puis l’Admin ont tous deux revalidé les heures effectuées, les lignes apparaissent ici prêtes pour Octime.
          </p>
        </div>
      ) : (
        <div className="excel-table-wrap">
          <table className="excel-table">
            <caption className="visually-hidden">
              Aperçu des heures supplémentaires prêtes pour l’export Excel Octime RH
            </caption>
            <thead>
              <tr>
                <th scope="col">Réf.</th>
                <th scope="col">Corps</th>
                <th scope="col">Collaborateur</th>
                <th scope="col">Service</th>
                <th scope="col">Date eff.</th>
                <th scope="col">Créneau</th>
                <th scope="col">Octime (h)</th>
                <th scope="col">hh:mm</th>
                <th scope="col">Statut</th>
              </tr>
            </thead>
            <tbody>
              {filteredRequests.map((req) => {
                const effMin = getEffectiveMinutes(req);
                const effHour = minutesToDecimalHours(effMin);
                const meta = STATUS_META[req.status];
                const corpsMeta = CORPS_METIER_META[req.corpsMetier || 'Autre'];
                return (
                  <tr key={req.id}>
                    <td>
                      <span className="ref-badge">{req.refCode}</span>
                    </td>
                    <td>
                      <span className={`corps-badge tone-${corpsMeta.pillTone}`}>
                        {corpsMeta.badge}
                      </span>
                    </td>
                    <td>
                      <strong>{formatPersonName(req.prenom, req.nom)}</strong>
                    </td>
                    <td>{req.service || 'Général'}</td>
                    <td>{formatDateFr(getEffectiveDate(req))}</td>
                    <td>
                      {req.employeeRevalidation.confirmed
                        ? `${req.employeeRevalidation.actualStartTime}–${req.employeeRevalidation.actualEndTime}`
                        : `${req.plannedStartTime}–${req.plannedEndTime}`}
                    </td>
                    <td className="num">
                      {effHour.toLocaleString('fr-FR', { minimumFractionDigits: 2 })}
                    </td>
                    <td>{minutesToHHMM(effMin)}</td>
                    <td>
                      <span className={`status-pill tone-${meta.tone}`}>
                        {req.status === 'validated_for_octime' && (
                          <CheckCheck size={13} aria-hidden="true" />
                        )}
                        {meta.shortLabel}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
