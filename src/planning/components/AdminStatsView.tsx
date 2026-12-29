import { useMemo, useState } from 'react';
import { BarChart3, Clock, Download, ShieldCheck, Users } from 'lucide-react';
import type { OvertimeRequest } from '../../types/overtime';
import type { PlanningDataset, UnitId } from '../types/planning';
import { MOTIF_LABELS, UNIT_LABELS, UNIT_SHORT_ORDER } from '../data/defaultConfig';
import { buildAdminStatsCsv, computeAdminStats } from '../services/adminStats';
import { MONTHS_FR, MONTHS_SHORT_FR, formatHoursFR } from '../utils/dateUtils';
import { UnitBadge, VacataireBadge } from './NetVieBadges';

type MotifFilter = 'ALL' | 'am' | 'formation' | 'cp' | 'abs' | 'rcf' | 'mt' | 'efEm' | 'pv' | 'hs';

interface AdminStatsViewProps {
  dataset: PlanningDataset;
  overtimeRequests?: OvertimeRequest[];
  onSelectPro: (proId: string) => void;
}

const STAT_TILES: Array<{ key: Exclude<MotifFilter, 'ALL'>; label: string; code: string }> = [
  { key: 'am', label: 'Arrêt maladie', code: 'AM' },
  { key: 'formation', label: 'Formation', code: 'F' },
  { key: 'cp', label: 'Congés payés', code: 'CP' },
  { key: 'abs', label: 'Absent', code: 'ABS' },
  { key: 'rcf', label: 'Récup. férié', code: 'RCF' },
  { key: 'mt', label: 'Mi-temps', code: 'MT' },
  { key: 'efEm', label: 'EF / Enfant m.', code: 'EF/EM' },
  { key: 'pv', label: 'Poste vacant', code: 'PV' },
  { key: 'hs', label: 'Heures sup', code: 'HS' },
];

export function AdminStatsView({
  dataset,
  overtimeRequests = [],
  onSelectPro,
}: AdminStatsViewProps) {
  const [monthFilter, setMonthFilter] = useState<number | 'ALL'>('ALL');
  const [unitFilter, setUnitFilter] = useState<UnitId | 'ALL'>('ALL');
  const [motifFilter, setMotifFilter] = useState<MotifFilter>('ALL');
  const [hsYearMode, setHsYearMode] = useState<'AUTO' | 'ALL' | number>('AUTO');

  const availableHsYears = useMemo(() => {
    const years = new Set<number>();
    for (const req of overtimeRequests) {
      if (req.status === 'rejected' || req.status === 'no_show') continue;
      const y = Number(req.monthKey?.slice(0, 4) || req.plannedDate?.slice(0, 4));
      if (Number.isFinite(y) && y >= 2020) years.add(y);
    }
    return Array.from(years).sort((a, b) => b - a);
  }, [overtimeRequests]);

  const effectiveHsYear: number | 'ALL' = useMemo(() => {
    if (hsYearMode !== 'AUTO') return hsYearMode;
    return availableHsYears.includes(dataset.year) ? dataset.year : 'ALL';
  }, [hsYearMode, availableHsYears, dataset.year]);

  const availableUnits = useMemo(() => {
    const set = new Set<string>();
    for (const p of dataset.professionals) {
      if (!p.isVacataire && p.defaultUnit && p.defaultUnit !== 'VAC') {
        set.add(p.defaultUnit);
      }
      for (const e of Object.values(p.entries)) {
        if (e.unit && e.unit !== 'VAC') set.add(e.unit);
      }
    }
    const order = (u: string) => {
      const idx = UNIT_SHORT_ORDER.indexOf(u);
      return idx >= 0 ? idx : 99;
    };
    return Array.from(set).sort((a, b) => order(a) - order(b) || a.localeCompare(b));
  }, [dataset.professionals]);

  const stats = useMemo(
    () =>
      computeAdminStats(
        dataset,
        { month: monthFilter, unit: unitFilter, hsYear: effectiveHsYear },
        overtimeRequests
      ),
    [dataset, monthFilter, unitFilter, effectiveHsYear, overtimeRequests]
  );

  const periodLabel = monthFilter === 'ALL' ? `Année ${dataset.year}` : `${MONTHS_FR[monthFilter - 1]} ${dataset.year}`;
  const hsScopeLabel =
    effectiveHsYear === 'ALL' ? 'ChronoGlace · Toutes années' : `ChronoGlace · ${effectiveHsYear}`;

  const visibleTitularRows = useMemo(() => {
    if (motifFilter === 'ALL') return stats.titularRows;
    if (motifFilter === 'hs') {
      return stats.titularRows
        .filter((r) => r.hs > 0 || r.hsHours > 0)
        .sort(
          (a, b) =>
            b.hsHours - a.hsHours ||
            b.hs - a.hs ||
            a.pro.fullName.localeCompare(b.pro.fullName)
        );
    }
    return stats.titularRows
      .filter((r) => r[motifFilter] > 0)
      .sort((a, b) => b[motifFilter] - a[motifFilter] || a.pro.fullName.localeCompare(b.pro.fullName));
  }, [stats.titularRows, motifFilter]);

  const maxMonthlyVal = useMemo(() => {
    let m = 1;
    for (const row of stats.monthlyBreakdown) {
      m = Math.max(m, row.vacationsCount, row.amDays);
    }
    return m;
  }, [stats.monthlyBreakdown]);

  const handleExportCsv = () => {
    const csv = buildAdminStatsCsv(stats, dataset.year, periodLabel);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Bilan_Admin_MAS_${dataset.year}_${monthFilter === 'ALL' ? 'Annee' : MONTHS_FR[monthFilter - 1]}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="view-stack">
      {/* En-tête Admin */}
      <section className="glass-card-strong section-card">
        <div className="section-header" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
              <h2 className="section-title" style={{ fontSize: 16 }}>
                <ShieldCheck size={17} />
                Tableau de bord Admin
              </h2>
              <span className="admin-badge">MAJ auto</span>
            </div>
            <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink-secondary)', marginTop: 2 }}>
              {periodLabel} · {unitFilter === 'ALL' ? 'Toutes les unités' : UNIT_LABELS[unitFilter] ?? unitFilter}
            </div>
          </div>
          <button type="button" className="btn btn-sm btn-glass pressable" onClick={handleExportCsv}>
            <Download size={14} />
            CSV
          </button>
        </div>

        {/* Filtres période & unité */}
        <div className="form-row-2" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <label className="field-label">
            Période
            <select
              className="glass-input field-input"
              value={monthFilter}
              onChange={(e) => setMonthFilter(e.target.value === 'ALL' ? 'ALL' : Number(e.target.value))}
            >
              <option value="ALL">Toute l’année {dataset.year}</option>
              {MONTHS_FR.map((label, i) => (
                <option key={label} value={i + 1}>
                  {label} {dataset.year}
                </option>
              ))}
            </select>
          </label>
          <label className="field-label">
            Unité
            <select
              className="glass-input field-input"
              value={unitFilter}
              onChange={(e) => setUnitFilter(e.target.value as UnitId | 'ALL')}
            >
              <option value="ALL">Toutes les unités</option>
              {availableUnits.map((u) => (
                <option key={u} value={u}>
                  {UNIT_LABELS[u] ?? u}
                </option>
              ))}
            </select>
          </label>
        </div>
      </section>

      {/* Section 1 : Heures sup par pro (ChronoGlace) */}
      <section className="glass-card section-card">
        <div className="section-header" style={{ flexWrap: 'wrap', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
            <h3 className="section-title">
              <Clock size={15} />
              Heures sup par pro
            </h3>
            <span className="admin-count-pill hs">{hsScopeLabel}</span>
          </div>
          {availableHsYears.length > 0 && (
            <select
              aria-label="Année des heures supplémentaires"
              className="glass-input"
              style={{ width: 'auto', minHeight: 30, padding: '4px 10px', fontSize: 12, fontWeight: 700 }}
              value={effectiveHsYear}
              onChange={(e) => setHsYearMode(e.target.value === 'ALL' ? 'ALL' : Number(e.target.value))}
            >
              <option value="ALL">Toutes années</option>
              {availableHsYears.map((y) => (
                <option key={y} value={y}>
                  HS {y}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="admin-kpi-3">
          <div className="glass-card kpi-tile" style={{ padding: '12px 6px' }}>
            <span className="kpi-value tabular-nums">{stats.overtimeTotals.distinctPros}</span>
            <span className="kpi-label">Pros en HS</span>
          </div>
          <div className="glass-card kpi-tile" style={{ padding: '12px 6px' }}>
            <span className="kpi-value tabular-nums">{formatHoursFR(stats.overtimeTotals.totalHours)}</span>
            <span className="kpi-label">Heures sup totales</span>
          </div>
          <div className="glass-card kpi-tile" style={{ padding: '12px 6px' }}>
            <span className="kpi-value tabular-nums">{stats.overtimeTotals.totalSlots}</span>
            <span className="kpi-label">Créneaux HS</span>
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          <span className="admin-count-pill ok tabular-nums">
            Validées Octime : {formatHoursFR(stats.overtimeTotals.validatedHours)} ({stats.overtimeTotals.validatedSlots})
          </span>
          <span className="admin-count-pill hs tabular-nums">
            Prévues / en attente : {formatHoursFR(stats.overtimeTotals.pendingHours)} ({stats.overtimeTotals.pendingSlots})
          </span>
        </div>

        {stats.overtimeRows.length === 0 ? (
          <div style={{ fontSize: 12.5, color: 'var(--ink-muted)', textAlign: 'center', padding: '10px 0' }}>
            Aucune heure supplémentaire enregistrée sur cette période.
          </div>
        ) : (
          <div className="mate-list">
            {stats.overtimeRows.map((r) => {
              const inner = (
                <>
                  <div className="mate-info">
                    <div className="mate-name-line">
                      <span className="mate-name">{r.fullName}</span>
                      {r.matchedUnit && r.matchedUnit !== 'VAC' && <UnitBadge unit={r.matchedUnit} />}
                    </div>
                    <span className="mate-role">
                      {r.corpsMetier}
                      {r.service ? ` · ${r.service}` : ''}
                      {!r.matchedProId ? ' · Hors planning AS' : ''}
                    </span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
                    <div className="mate-right tabular-nums">
                      <span className="mate-time">{formatHoursFR(r.totalHours)}</span>
                      <span className="mate-pause">
                        {r.slotsCount} créneau{r.slotsCount > 1 ? 'x' : ''}
                      </span>
                    </div>
                    <div className="admin-pill-row tabular-nums">
                      {r.validatedHours > 0 && (
                        <span className="admin-count-pill ok">
                          Octime {formatHoursFR(r.validatedHours)}
                        </span>
                      )}
                      {r.pendingHours > 0 && (
                        <span className="admin-count-pill hs">
                          Att. {formatHoursFR(r.pendingHours)}
                        </span>
                      )}
                    </div>
                  </div>
                </>
              );

              if (r.matchedProId) {
                const proId = r.matchedProId;
                return (
                  <button
                    key={r.employeeKey}
                    type="button"
                    className="admin-row pressable pressable-hover"
                    onClick={() => onSelectPro(proId)}
                  >
                    {inner}
                  </button>
                );
              }

              return (
                <div key={r.employeeKey} className="admin-row" style={{ cursor: 'default' }}>
                  {inner}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Section 2 : Vacataires sollicités */}
      <section className="glass-card section-card">
        <div className="section-header">
          <h3 className="section-title">
            <Users size={15} />
            Vacataires sollicités
          </h3>
          <VacataireBadge />
        </div>

        <div className="admin-kpi-3">
          <div className="glass-card kpi-tile" style={{ padding: '12px 6px' }}>
            <span className="kpi-value tabular-nums">{stats.vacatairesSolicitedCount}</span>
            <span className="kpi-label">Vacataires distincts</span>
          </div>
          <div className="glass-card kpi-tile" style={{ padding: '12px 6px' }}>
            <span className="kpi-value tabular-nums">{stats.vacationsTotal}</span>
            <span className="kpi-label">Vacations (j)</span>
          </div>
          <div className="glass-card kpi-tile" style={{ padding: '12px 6px' }}>
            <span className="kpi-value tabular-nums">{formatHoursFR(stats.vacationsHours)}</span>
            <span className="kpi-label">Heures nettes</span>
          </div>
        </div>

        {/* Répartition unités & motifs remplacés */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {(['U1', 'U2', 'U3'] as const).map((u) => (
            <span key={u} className="glass-pill tabular-nums" style={{ padding: '4px 10px', fontSize: 11.5, fontWeight: 700 }}>
              {u} : {stats.vacationsByUnit[u] ?? 0} vac.
            </span>
          ))}
          {Object.entries(stats.vacationsByReason)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 5)
            .map(([code, count]) => (
              <span key={code} className="replacement-reason-pill tabular-nums">
                {code === 'REMPL' ? 'Rempl.' : MOTIF_LABELS[code] ?? code} : {count}
              </span>
            ))}
        </div>

        {stats.vacataireRows.filter((r) => r.vacations > 0).length === 0 ? (
          <div style={{ fontSize: 12.5, color: 'var(--ink-muted)', textAlign: 'center', padding: '10px 0' }}>
            Aucun vacataire sollicité sur cette période.
          </div>
        ) : (
          <div className="mate-list">
            {stats.vacataireRows
              .filter((r) => r.vacations > 0)
              .map((r) => (
                <button
                  key={r.pro.id}
                  type="button"
                  className="admin-row pressable pressable-hover"
                  onClick={() => onSelectPro(r.pro.id)}
                >
                  <div className="mate-info">
                    <span className="mate-name">{r.pro.fullName}</span>
                    <span className="mate-role tabular-nums">
                      {(['U1', 'U2', 'U3'] as const)
                        .filter((u) => (r.units[u] ?? 0) > 0)
                        .map((u) => `${u}: ${r.units[u]}`)
                        .join(' · ') || 'Vacataire'}
                    </span>
                  </div>
                  <div className="mate-right tabular-nums">
                    <span className="mate-time">{r.vacations} vac.</span>
                    <span className="mate-pause">{formatHoursFR(r.netHours)}</span>
                  </div>
                </button>
              ))}
          </div>
        )}
      </section>

      {/* Section 3 : Compteurs Titulaires (cliquables pour filtrer) */}
      <section className="glass-card section-card">
        <div className="section-header">
          <h3 className="section-title">Compteurs Titulaires (jours &amp; HS)</h3>
          {motifFilter !== 'ALL' && (
            <button
              type="button"
              className="period-today-link pressable"
              onClick={() => setMotifFilter('ALL')}
            >
              Afficher tous
            </button>
          )}
        </div>

        <div className="admin-stat-grid">
          {STAT_TILES.map((tile) => {
            const val =
              tile.key === 'hs' && stats.titularTotals.hsHours > 0
                ? formatHoursFR(stats.titularTotals.hsHours)
                : stats.titularTotals[tile.key];
            const isActive = motifFilter === tile.key;
            const sub =
              tile.key === 'am'
                ? `${stats.titularTotals.distinctAmPros} pro(s)`
                : tile.key === 'formation'
                ? `${stats.titularTotals.distinctFormationPros} pro(s)`
                : tile.key === 'abs'
                ? `${stats.titularTotals.distinctAbsPros} pro(s)`
                : tile.key === 'hs'
                ? `${stats.titularTotals.distinctHsPros} pro(s)`
                : tile.code;
            return (
              <button
                key={tile.key}
                type="button"
                className={`admin-stat-tile pressable ${isActive ? 'active' : ''}`}
                onClick={() => setMotifFilter(isActive ? 'ALL' : tile.key)}
              >
                <span className="admin-stat-num tabular-nums">{val}</span>
                <span className="admin-stat-label">{tile.label}</span>
                <span className="admin-stat-sub tabular-nums">{sub}</span>
              </button>
            );
          })}
        </div>

        <div className="section-header" style={{ marginTop: 4 }}>
          <span style={{ fontSize: 12.5, fontWeight: 800, color: 'var(--ink-secondary)' }}>
            Détail par titulaire
          </span>
          <span className="section-count tabular-nums">{visibleTitularRows.length} pro(s)</span>
        </div>

        {visibleTitularRows.length === 0 ? (
          <div style={{ fontSize: 12.5, color: 'var(--ink-muted)', textAlign: 'center', padding: '10px 0' }}>
            Aucun titulaire concerné pour ce filtre.
          </div>
        ) : (
          <div className="mate-list">
            {visibleTitularRows.map((r) => (
              <button
                key={r.pro.id}
                type="button"
                className="admin-row pressable pressable-hover"
                onClick={() => onSelectPro(r.pro.id)}
              >
                <div className="mate-info">
                  <div className="mate-name-line">
                    <span className="mate-name">{r.pro.fullName}</span>
                    <UnitBadge unit={r.pro.defaultUnit} />
                  </div>
                  <span className="mate-role tabular-nums">
                    {r.pro.role} · {r.workedDays} j travaillés
                  </span>
                </div>
                <div className="admin-pill-row tabular-nums">
                  {r.am > 0 && <span className="admin-count-pill am">AM {r.am}</span>}
                  {r.formation > 0 && <span className="admin-count-pill f">F {r.formation}</span>}
                  {r.cp > 0 && <span className="admin-count-pill cp">CP {r.cp}</span>}
                  {r.abs > 0 && <span className="admin-count-pill am">ABS {r.abs}</span>}
                  {r.rcf > 0 && <span className="admin-count-pill rcf">RCF {r.rcf}</span>}
                  {r.mt > 0 && <span className="admin-count-pill neutral">MT {r.mt}</span>}
                  {r.efEm > 0 && <span className="admin-count-pill cp">EF/EM {r.efEm}</span>}
                  {r.pv > 0 && <span className="admin-count-pill neutral">PV {r.pv}</span>}
                  {r.hsHours > 0 && (
                    <span className="admin-count-pill hs">HS {formatHoursFR(r.hsHours)}</span>
                  )}
                  {r.hs > 0 && <span className="admin-count-pill rcf">M5 {r.hs}j</span>}
                  {r.totalAbsences === 0 && r.mt === 0 && r.pv === 0 && r.hs === 0 && r.hsHours === 0 && (
                    <span className="admin-count-pill neutral">0 abs.</span>
                  )}
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Section 4 : Évolution mensuelle (cliquer sur un mois pour filtrer) */}
      <section className="glass-card section-card">
        <div className="section-header">
          <h3 className="section-title">
            <BarChart3 size={15} />
            Évolution mensuelle {dataset.year}
          </h3>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 10.5, fontWeight: 700 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <span style={{ width: 8, height: 8, borderRadius: 99, background: '#db2777' }} />
              Vacations
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <span style={{ width: 8, height: 8, borderRadius: 99, background: '#dc2626' }} />
              AM
            </span>
          </div>
        </div>

        <div className="mini-bars-grid">
          {stats.monthlyBreakdown.map((m) => {
            const vacPct = Math.round((m.vacationsCount / maxMonthlyVal) * 100);
            const amPct = Math.round((m.amDays / maxMonthlyVal) * 100);
            const isSel = monthFilter === m.month;
            const hsTitle = m.overtimeHours > 0 ? `, ${formatHoursFR(m.overtimeHours)} HS` : '';
            return (
              <button
                key={m.month}
                type="button"
                className={`mini-bar-col pressable ${isSel ? 'active' : ''}`}
                onClick={() => setMonthFilter(isSel ? 'ALL' : m.month)}
                title={`${MONTHS_FR[m.month - 1]} : ${m.vacationsCount} vac., ${m.amDays} j AM, ${m.formationDays} j F${hsTitle}`}
              >
                <div className="mini-bar-pair">
                  <div className="mini-bar vac" style={{ height: `${Math.max(m.vacationsCount > 0 ? 8 : 2, vacPct)}%` }} />
                  <div className="mini-bar am" style={{ height: `${Math.max(m.amDays > 0 ? 8 : 2, amPct)}%` }} />
                </div>
                <span className="mini-bar-lbl">{MONTHS_SHORT_FR[m.month - 1].charAt(0).toUpperCase()}</span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
