import { useMemo, useState } from 'react';
import {
  ArrowRight,
  BriefcaseMedical,
  Calendar,
  CalendarDays,
  CalendarRange,
  CheckCircle2,
  Layers,
  Plus,
  PlusCircle,
  RefreshCw,
} from 'lucide-react';
import type { OvertimeOffer, OvertimeRequest } from '../../types/overtime';
import { getDispositifOption } from '../data/defaultConfig';
import type {
  CloudPlanningSummary,
  DispositifId,
  NetVieGroup,
  PlanningDataset,
  Professional,
  SharePointSource,
  UnitId,
} from '../types/planning';
import { PlanningSwitcher } from './PlanningSwitcher';
import { ProSearchBar, type ViewScope } from './ProSearchBar';
import { DayView } from './DayView';
import { WeekView } from './WeekView';
import { MonthView } from './MonthView';
import { normalizeText } from '../utils/dateUtils';

export interface OfferDraftPrefill {
  date: string;
  service: string;
  startTime: string;
  endTime: string;
  title: string;
  description: string;
}

interface PlanningWorkspaceProps {
  dataset: PlanningDataset;
  activeSource: SharePointSource | undefined;
  sources: SharePointSource[];
  selectedDispositif: DispositifId;
  selectedYear: number;
  cloudCatalog: CloudPlanningSummary[];
  cachedKeys: string[];
  selectedProId: string | null;
  pinnedProId: string | null;
  selectedDate: string;
  isSyncing: boolean;
  liveSyncActive: boolean;
  isAdmin: boolean;
  overtimeOffers: OvertimeOffer[];
  overtimeRequests: OvertimeRequest[];
  onSelectSlot: (dispositif: DispositifId, year: number) => void;
  onOpenSharePoint: () => void;
  onSelectPro: (proId: string) => void;
  onTogglePinPro: (proId: string) => void;
  onChangeDate: (dateKey: string) => void;
  onQuickSync: () => void;
  onGoToOffers: () => void;
  onDraftOfferFromAbsence: (draft: OfferDraftPrefill) => void;
}

type PlanningSubTab = 'day' | 'week' | 'month';

export function PlanningWorkspace({
  dataset,
  activeSource,
  sources,
  selectedDispositif,
  selectedYear,
  cloudCatalog,
  cachedKeys,
  selectedProId,
  pinnedProId,
  selectedDate,
  isSyncing,
  liveSyncActive,
  isAdmin,
  overtimeOffers,
  overtimeRequests,
  onSelectSlot,
  onOpenSharePoint,
  onSelectPro,
  onTogglePinPro,
  onChangeDate,
  onQuickSync,
  onGoToOffers,
  onDraftOfferFromAbsence,
}: PlanningWorkspaceProps) {
  const [subTab, setSubTab] = useState<PlanningSubTab>('day');
  const [viewScope, setViewScope] = useState<ViewScope>('pro');
  const [unitFilter, setUnitFilter] = useState<UnitId | 'ALL'>('ALL');
  const [netVieFilter, setNetVieFilter] = useState<NetVieGroup | 'ALL'>('ALL');

  const selectedPro: Professional | null = useMemo(
    () => dataset.professionals.find((p) => p.id === selectedProId) ?? null,
    [dataset, selectedProId]
  );

  // Passerelle 1a : offres HS ouvertes ce jour-là
  const openOffersOnDay = useMemo(
    () =>
      overtimeOffers.filter(
        (o) => !o.archived && o.status === 'open' && o.date === selectedDate
      ),
    [overtimeOffers, selectedDate]
  );

  // Passerelle 1b : heure sup prévue / confirmée / validée pour le pro sélectionné ce jour-là
  const proHsOnDay = useMemo(() => {
    if (!selectedPro) return [];
    const targetNameNorm = normalizeText(selectedPro.fullName);
    return overtimeRequests.filter((r) => {
      if (r.plannedDate !== selectedDate) return false;
      if (r.status === 'rejected' || r.status === 'no_show' || r.archive?.archived) return false;
      const rNorm = normalizeText(`${r.prenom} ${r.nom}`);
      const rRev = normalizeText(`${r.nom} ${r.prenom}`);
      return rNorm === targetNameNorm || rRev === targetNameNorm;
    });
  }, [selectedPro, overtimeRequests, selectedDate]);

  // Passerelle 2 : si le pro sélectionné est absent/malade/en formation (grisé) ce jour-là, l'admin peut proposer son poste en HS en 1 clic
  const selectedEntry = selectedPro?.entries[selectedDate];
  const canDraftFromAbsence =
    isAdmin &&
    viewScope === 'pro' &&
    Boolean(selectedEntry?.isGreyedOut) &&
    Boolean(selectedEntry?.startTime && selectedEntry?.endTime);

  const syncedTime =
    dataset.origin === 'cloud'
      ? new Date(dataset.updatedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
      : activeSource?.lastSyncedAt
      ? new Date(activeSource.lastSyncedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
      : null;

  const isLive = dataset.origin === 'cloud' || (dataset.origin === 'sharepoint' && liveSyncActive);
  const isPlanningEmpty = dataset.professionals.length === 0;
  const dispLabel = getDispositifOption(selectedDispositif).shortLabel;
  const statusText = isPlanningEmpty
    ? `${dispLabel} ${selectedYear} · Non chargé`
    : dataset.origin === 'cloud'
    ? syncedTime
      ? `Cloud Live · ${dispLabel} ${selectedYear} · MAJ ${syncedTime} · ${dataset.professionals.length} pros`
      : `Cloud Live · ${dispLabel} ${selectedYear}`
    : dataset.origin === 'sharepoint' && liveSyncActive
    ? syncedTime
      ? `Live · ${dispLabel} ${selectedYear} · MAJ ${syncedTime}`
      : `Live · ${dispLabel} ${selectedYear}`
    : dataset.origin === 'excel'
    ? `Excel · ${dispLabel} ${selectedYear}`
    : `Démo ${selectedYear}`;

  const openDayDetail = (dateKey: string) => {
    onChangeDate(dateKey);
    setSubTab('day');
    setViewScope('pro');
  };

  return (
    <div className="planning-scope">
      {/* Barre statut synchro live */}
      <div className="planning-sync-bar glass-panel">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {isLive && !isPlanningEmpty ? (
            <span className="live-dot" aria-hidden="true" />
          ) : (
            <span className={`source-dot ${dataset.origin}`} aria-hidden="true" />
          )}
          <span className="tabular-nums">{statusText}</span>
        </div>
        <button
          type="button"
          className={`icon-btn pressable pressable-hover ${isSyncing ? 'spinning' : ''}`}
          style={{ width: 32, height: 32 }}
          onClick={onQuickSync}
          aria-label="Synchroniser le planning"
          title="Synchroniser le planning"
        >
          <RefreshCw size={15} />
        </button>
      </div>

      {/* Sélecteur Multi-Dispositif & Multi-Année */}
      <PlanningSwitcher
        selectedDispositif={selectedDispositif}
        selectedYear={selectedYear}
        sources={sources}
        cloudCatalog={cloudCatalog}
        cachedKeys={cachedKeys}
        onChangeSelection={onSelectSlot}
      />

      {!isPlanningEmpty && (
        <>
          <div className="planning-subnav glass-panel" role="tablist" aria-label="Vue du planning">
            {(
              [
                { id: 'day', label: 'Jour', icon: Calendar },
                { id: 'week', label: 'Semaine', icon: CalendarRange },
                { id: 'month', label: 'Mois', icon: CalendarDays },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = subTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`planning-subnav-btn pressable ${active ? 'active' : ''}`}
                  onClick={() => setSubTab(item.id)}
                >
                  <Icon size={15} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          <ProSearchBar
            professionals={dataset.professionals}
            selectedProId={selectedProId}
            pinnedProId={pinnedProId}
            viewScope={viewScope}
            unitFilter={unitFilter}
            netVieFilter={netVieFilter}
            onSelectPro={(id) => {
              onSelectPro(id);
              setViewScope('pro');
            }}
            onTogglePinPro={onTogglePinPro}
            onChangeScope={setViewScope}
            onChangeUnitFilter={setUnitFilter}
            onChangeNetVieFilter={setNetVieFilter}
          />
        </>
      )}

      {/* Passerelle 1a : Créneaux d'heures sup ouverts ce jour-là */}
      {openOffersOnDay.length > 0 && (
        <div className="planning-bridge-card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 9, fontSize: 13, fontWeight: 700 }}>
            <BriefcaseMedical size={17} style={{ color: 'var(--accent-strong)', flexShrink: 0 }} />
            <span>
              {openOffersOnDay.length} créneau{openOffersOnDay.length > 1 ? 'x' : ''} d’heures sup à pourvoir ce jour
            </span>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-primary pressable"
            onClick={onGoToOffers}
          >
            Voir / Postuler
            <ArrowRight size={14} />
          </button>
        </div>
      )}

      {/* Passerelle 1b : Heure supplémentaire enregistrée pour ce pro ce jour-là */}
      {!isPlanningEmpty && viewScope === 'pro' && proHsOnDay.length > 0 && (
        <div className="planning-bridge-hs">
          <div style={{ display: 'flex', alignItems: 'center', gap: 9, fontSize: 13, fontWeight: 700 }}>
            <CheckCircle2 size={17} style={{ flexShrink: 0 }} />
            <span className="tabular-nums">
              Heure sup prévue : {proHsOnDay[0].plannedStartTime}–{proHsOnDay[0].plannedEndTime} ({proHsOnDay[0].refCode})
            </span>
          </div>
        </div>
      )}

      {/* Passerelle 2 (Admin) : Proposer ce poste absent en HS en 1 clic */}
      {!isPlanningEmpty && canDraftFromAbsence && selectedEntry && selectedPro && (
        <div className="planning-bridge-card" style={{ borderColor: 'rgba(245, 158, 11, 0.45)' }}>
          <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--ink-primary)' }}>
            Absence détectée ({selectedEntry.motifLabel || selectedEntry.shiftCode}) · {selectedEntry.unit} ({selectedEntry.startTime}–{selectedEntry.endTime})
          </div>
          <button
            type="button"
            className="btn btn-sm btn-primary pressable"
            onClick={() =>
              onDraftOfferFromAbsence({
                date: selectedDate,
                service:
                  selectedEntry.unit === 'U1'
                    ? 'Unité 1'
                    : selectedEntry.unit === 'U2'
                    ? 'Unité 2'
                    : selectedEntry.unit === 'U3'
                    ? 'Unité 3'
                    : getDispositifOption(selectedDispositif).label,
                startTime: selectedEntry.startTime!,
                endTime: selectedEntry.endTime!,
                title: `Remplacement ${selectedEntry.baseShiftCode || selectedEntry.shiftCode} · ${selectedEntry.unit}`,
                description: `Créneau proposé suite à ${selectedEntry.motifLabel || 'absence'} (${selectedEntry.startTime}–${selectedEntry.endTime}).`,
              })
            }
          >
            <PlusCircle size={14} />
            Proposer en HS
          </button>
        </div>
      )}

      {isPlanningEmpty ? (
        <section className="glass-card slot-empty-card">
          <Layers size={28} style={{ color: 'var(--accent)' }} aria-hidden="true" />
          <div style={{ fontSize: 16, fontWeight: 800 }}>
            {getDispositifOption(selectedDispositif).label} · {selectedYear} non encore chargé
          </div>
          <div style={{ fontSize: 13, color: 'var(--ink-secondary)', maxWidth: 420 }}>
            Liez le SharePoint correspondant (ou importez son fichier Excel `.xlsx`) dans Paramètres → SharePoint pour afficher ses professionnels et le diffuser sur tous les téléphones.
          </div>
          {isAdmin && (
            <button
              type="button"
              className="btn btn-primary pressable"
              onClick={onOpenSharePoint}
            >
              <Plus size={15} />
              Configurer ce planning
            </button>
          )}
        </section>
      ) : (
        <>
          {subTab === 'day' && (
            <DayView
              professionals={dataset.professionals}
              selectedPro={selectedPro}
              selectedDate={selectedDate}
              viewScope={viewScope}
              unitFilter={unitFilter}
              netVieFilter={netVieFilter}
              onChangeDate={onChangeDate}
              onSelectPro={(id) => {
                onSelectPro(id);
                setViewScope('pro');
              }}
            />
          )}

          {subTab === 'week' && (
            <WeekView
              professionals={dataset.professionals}
              selectedPro={selectedPro}
              selectedDate={selectedDate}
              viewScope={viewScope}
              unitFilter={unitFilter}
              netVieFilter={netVieFilter}
              onChangeDate={onChangeDate}
              onOpenDay={openDayDetail}
              onSelectPro={(id) => {
                onSelectPro(id);
                setViewScope('pro');
              }}
            />
          )}

          {subTab === 'month' && (
            <MonthView
              selectedPro={selectedPro}
              selectedDate={selectedDate}
              onChangeDate={onChangeDate}
              onOpenDay={openDayDetail}
            />
          )}
        </>
      )}
    </div>
  );
}
