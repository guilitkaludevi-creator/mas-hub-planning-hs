import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { AlertCircle, BellRing, CheckCircle2, X } from 'lucide-react';
import {
  AdminDecisionDialog,
  type AdminActionTarget
} from './components/AdminDecisionDialog';
import { AdminExcelPanel } from './components/AdminExcelPanel';
import { AdminLoginDialog } from './components/AdminLoginDialog';
import { AdminOffersPanel } from './components/AdminOffersPanel';
import { AdminPasswordDialog } from './components/AdminPasswordDialog';
import { AdminSettingsPanel } from './components/AdminSettingsPanel';
import { AdminWorkspace } from './components/AdminWorkspace';
import { PlanningWorkspace, type OfferDraftPrefill } from './planning/components/PlanningWorkspace';
import { PlanningSwitcher } from './planning/components/PlanningSwitcher';
import { AdminStatsView } from './planning/components/AdminStatsView';
import { SharePointSheet } from './planning/components/SharePointSheet';
import {
  DEFAULT_SHIFT_RULES,
  DEFAULT_SOURCES,
  DISPOSITIFS,
  buildPlanningKey,
  getCurrentYearPair,
  getDispositifOption,
  getEffectiveShiftRulesForPlanning,
  inferDispositifFromText,
} from './planning/data/defaultConfig';
import { generateDemoPlanning } from './planning/data/demoPlanning';
import { applySixWeekEquity } from './planning/services/equityEngine';
import { generateSampleWorkbook, parseWorkbookArrayBuffer } from './planning/services/excelParser';
import {
  deleteCloudPlanning,
  onFirebaseAdminChanged,
  publishDatasetToCloud,
  saveAdminSyncConfig,
  signInFirebaseAdmin,
  signOutFirebaseAdmin,
  subscribeAdminSyncConfig,
  subscribeToCloudCatalog,
  subscribeToCloudPlanning,
  type CloudSyncStatus
} from './planning/services/firebaseClient';
import {
  acquireGraphAccessToken,
  consumeSyncAfterLoginFlag,
  fetchDirectWorkbookUrl,
  fetchSharePointWorkbook,
  getActiveMsalAccount,
  handleMsalRedirect,
  resolveEffectiveDirectSyncUrl,
  signInMicrosoft365,
  signOutMicrosoft365
} from './planning/services/sharepointClient';
import {
  clearCachedDataset,
  clearCachedDatasetForKey,
  listCachedPlanningKeys,
  loadActivePlanningKey,
  loadActiveSourceId,
  loadAzureConfig,
  loadCachedDataset,
  loadCachedDatasetForKey,
  loadDismissedRolloverYear,
  loadEquityEnabled,
  loadLiveSyncEnabled,
  loadMappingConfig,
  loadPinnedProByDispositif,
  loadPowerAutomateGatewayUrl,
  loadShiftRules,
  loadSources,
  saveActivePlanningKey,
  saveActiveSourceId,
  saveAzureConfig,
  saveCachedDatasetForKey,
  saveDismissedRolloverYear,
  saveEquityEnabled,
  saveLiveSyncEnabled,
  saveMappingConfig,
  savePinnedProForDispositif,
  savePowerAutomateGatewayUrl,
  saveShiftRules,
  saveSources
} from './planning/services/storage';
import type {
  AzureAuthConfig,
  CloudPlanningSummary,
  DispositifId,
  ParserMappingConfig,
  PlanningDataset,
  SharePointSource,
  ShiftRule
} from './planning/types/planning';
import { getTodayKey, normalizeText } from './planning/utils/dateUtils';
import { EmployeeOffersPanel } from './components/EmployeeOffersPanel';
import { EmployeeTrackerPanel } from './components/EmployeeTrackerPanel';
import { EngagementBubble } from './components/EngagementBubble';
import { EngagementDialog } from './components/EngagementDialog';
import { HeaderBar, type WorkspaceView } from './components/HeaderBar';
import { InteractionPolish } from './components/InteractionPolish';
import { MobileTabBar } from './components/MobileTabBar';
import { NotificationCenterDialog } from './components/NotificationCenterDialog';
import { OfferApplyDialog } from './components/OfferApplyDialog';
import {
  RevalidationDialog,
  type RevalidationTarget
} from './components/RevalidationDialog';
import { useLocalTracker } from './hooks/useLocalTracker';
import { auth, isAuthorizedAdminEmail } from './services/firebase';
import {
  acceptOfferApplication,
  applyToOvertimeOffer,
  archiveOctimeValidatedRequests,
  archiveOvertimeOffer,
  archiveOvertimeRequest,
  deleteOvertimeOffer,
  deleteStaffMember,
  forgiveEmployeeNoShows,
  publishOvertimeOffer,
  rejectOfferApplication,
  releaseExpiredEngagementSlot,
  seedPlanningAndStaffDatabase,
  setOfferStatus,
  signOvertimeEngagement,
  submitPreValidation,
  subscribeMailQueue,
  subscribeNotifications,
  subscribeOfferApplications,
  subscribeOfferRules,
  subscribeOvertimeOffers,
  subscribeOvertimeRequests,
  subscribePlanningConfig,
  subscribeStaffDirectory,
  updateOfferRules,
  upsertStaffMember
} from './services/overtimeService';
import type {
  AppNotification,
  MailQueueItem,
  OfferApplication,
  OfferRulesConfig,
  OvertimeOffer,
  OvertimeRequest,
  PlanningConfig,
  StaffMember
} from './types/overtime';
import { getDefaultPlanningConfig } from './utils/planning';
import { getDefaultOfferRulesConfig } from './utils/quota';
import {
  playSoftGlassChime,
  sendBrowserNotification
} from './utils/browserNotifications';
import {
  normalizeEmployeeKey
} from './utils/time';

interface ToastBanner {
  id: string;
  title: string;
  body: string;
  tone: 'info' | 'success' | 'error';
}

function makeEmptyPlanningDataset(dispositif: DispositifId, year: number): PlanningDataset {
  const opt = getDispositifOption(dispositif);
  return {
    sourceId: `empty-${buildPlanningKey(dispositif, year)}`,
    year,
    dispositif,
    planningKey: buildPlanningKey(dispositif, year),
    title: `${opt.label} ${year}`,
    updatedAt: new Date().toISOString(),
    origin: 'cloud',
    professionals: [],
    availableMonths: [],
    sheetNames: [],
  };
}

function shiftDateToYear(dateKey: string, targetYear: number): string {
  const m = Number(dateKey.slice(5, 7));
  const d = Number(dateKey.slice(8, 10));
  if (!Number.isFinite(m) || !Number.isFinite(d) || m < 1 || m > 12) {
    return `${targetYear}-01-01`;
  }
  const maxDay = new Date(targetYear, m, 0).getDate();
  return `${targetYear}-${String(m).padStart(2, '0')}-${String(Math.min(d, maxDay)).padStart(2, '0')}`;
}

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [activeView, setActiveView] = useState<WorkspaceView>('planning');
  const [settingsSubTab, setSettingsSubTab] = useState<'sharepoint' | 'hs'>('sharepoint');
  const [offerDraftPrefill, setOfferDraftPrefill] = useState<OfferDraftPrefill | null>(null);

  // État Planning MAS (Multi-SharePoint par Dispositif & Année + Cloud Live planning-mas-sjd)
  const [planningSelectedDate, setPlanningSelectedDate] = useState<string>(() => getTodayKey());
  const [planningSources, setPlanningSources] = useState<SharePointSource[]>(() => loadSources());
  const [activePlanningSourceId, setActivePlanningSourceId] = useState<string>(() => loadActiveSourceId());

  const initialPlanningSlot = useMemo(() => {
    const key = loadActivePlanningKey();
    const savedSources = loadSources();
    const savedSrc =
      savedSources.find((s) => buildPlanningKey(s.dispositif, s.year) === key) ??
      savedSources[0] ??
      DEFAULT_SOURCES[0];
    return {
      dispositif: savedSrc.dispositif || 'AS_JOUR',
      year: savedSrc.year || 2027,
    };
  }, []);

  const [selectedDispositif, setSelectedDispositif] = useState<DispositifId>(initialPlanningSlot.dispositif);
  const [selectedPlanningYear, setSelectedPlanningYear] = useState<number>(initialPlanningSlot.year);
  const [planningCloudCatalog, setPlanningCloudCatalog] = useState<CloudPlanningSummary[]>([]);
  const [cachedPlanningKeys, setCachedPlanningKeys] = useState<string[]>(() => listCachedPlanningKeys());
  const preferredPlanningProNameRef = useRef<string | null>(null);

  const [azureConfig, setAzureConfig] = useState<AzureAuthConfig>(() => loadAzureConfig());
  const [msalAccountName, setMsalAccountName] = useState<string | null>(null);
  const [shiftRules, setShiftRules] = useState<ShiftRule[]>(() => loadShiftRules());
  const [mappingConfig, setMappingConfig] = useState<ParserMappingConfig>(() => loadMappingConfig());
  const [liveSyncEnabled, setLiveSyncEnabled] = useState<boolean>(() => loadLiveSyncEnabled());
  const [equityEnabled, setEquityEnabled] = useState<boolean>(() => loadEquityEnabled());
  const [planningCloudStatus, setPlanningCloudStatus] = useState<CloudSyncStatus>('connecting');
  const [planningCloudAdminEmail, setPlanningCloudAdminEmail] = useState<string | null>(null);
  const [powerAutomateGatewayUrl, setPowerAutomateGatewayUrl] = useState<string>(() =>
    loadPowerAutomateGatewayUrl()
  );
  const adminSyncSavingRef = useRef(false);
  const lastAllBgSyncRef = useRef<number>(0);
  const [dismissedRolloverYear, setDismissedRolloverYear] = useState<number | null>(() =>
    loadDismissedRolloverYear()
  );
  const [currentYear, nextYear] = useMemo(() => getCurrentYearPair(), []);
  const hasAnyCurrentYearPlanning = useMemo(
    () =>
      planningSources.some((s) => s.year === currentYear) ||
      planningCloudCatalog.some((c) => c.year === currentYear),
    [planningSources, planningCloudCatalog, currentYear]
  );
  const missingNextYearCount = useMemo(
    () =>
      DISPOSITIFS.filter(
        (d) =>
          !planningSources.some((s) => s.dispositif === d.id && s.year === nextYear) &&
          !planningCloudCatalog.some((c) => c.dispositif === d.id && c.year === nextYear)
      ).length,
    [planningSources, planningCloudCatalog, nextYear]
  );
  const [planningSyncing, setPlanningSyncing] = useState(false);
  const lastAutoSyncRef = useRef<number>(0);

  const [planningDataset, setPlanningDataset] = useState<PlanningDataset>(() => {
    const key = buildPlanningKey(initialPlanningSlot.dispositif, initialPlanningSlot.year);
    const cached = loadCachedDatasetForKey(key);
    if (cached) return cached;
    if (initialPlanningSlot.dispositif === 'AS_JOUR' && initialPlanningSlot.year === 2027) {
      const legacy = loadCachedDataset();
      if (legacy) return legacy;
      return generateDemoPlanning(2027, loadShiftRules());
    }
    return makeEmptyPlanningDataset(initialPlanningSlot.dispositif, initialPlanningSlot.year);
  });

  const [pinnedByDispositif, setPinnedByDispositif] = useState<Record<string, string | null>>(() =>
    loadPinnedProByDispositif()
  );
  const pinnedProId = pinnedByDispositif[selectedDispositif] ?? null;

  const [selectedProId, setSelectedProId] = useState<string | null>(() => {
    const map = loadPinnedProByDispositif();
    const pinned = map[initialPlanningSlot.dispositif] ?? null;
    if (pinned) return pinned;
    const key = buildPlanningKey(initialPlanningSlot.dispositif, initialPlanningSlot.year);
    const cached =
      loadCachedDatasetForKey(key) ??
      (initialPlanningSlot.dispositif === 'AS_JOUR' ? loadCachedDataset() : null);
    return cached?.professionals[0]?.id ?? null;
  });

  const selectedPlanningKey = useMemo(
    () => buildPlanningKey(selectedDispositif, selectedPlanningYear),
    [selectedDispositif, selectedPlanningYear]
  );

  const resolvedPlanningCloudKey = useMemo(() => {
    const match = planningCloudCatalog.find(
      (c) => c.dispositif === selectedDispositif && c.year === selectedPlanningYear
    );
    return match ? match.planningKey : selectedPlanningKey;
  }, [planningCloudCatalog, selectedDispositif, selectedPlanningYear, selectedPlanningKey]);

  const [requests, setRequests] = useState<OvertimeRequest[]>([]);
  const [offers, setOffers] = useState<OvertimeOffer[]>([]);
  const [applications, setApplications] = useState<OfferApplication[]>([]);
  const [rules, setRules] = useState<OfferRulesConfig>(() => getDefaultOfferRulesConfig());
  const [planningConfig, setPlanningConfig] = useState<PlanningConfig>(() =>
    getDefaultPlanningConfig()
  );
  const [staffDirectory, setStaffDirectory] = useState<StaffMember[]>([]);
  const [mailQueue, setMailQueue] = useState<MailQueueItem[]>([]);

  const [loadingRequests, setLoadingRequests] = useState(true);
  const [firebaseError, setFirebaseError] = useState<string | null>(null);

  const [employeeNotifs, setEmployeeNotifs] = useState<AppNotification[]>([]);
  const [adminNotifs, setAdminNotifs] = useState<AppNotification[]>([]);

  const [notifOpen, setNotifOpen] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);

  const [applyTargetOffer, setApplyTargetOffer] = useState<OvertimeOffer | null>(null);
  const [engagementTarget, setEngagementTarget] = useState<OvertimeRequest | null>(null);
  const [revalTarget, setRevalTarget] = useState<RevalidationTarget | null>(null);
  const [adminActionTarget, setAdminActionTarget] =
    useState<AdminActionTarget | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastBanner[]>([]);

  const seenNotifIdsRef = useRef<Set<string>>(new Set());
  const initialEmpLoadedRef = useRef(false);
  const initialAdmLoadedRef = useRef(false);

  const {
    trackedIds,
    trackedApplicationIds,
    lastProfile,
    pinTrackedId,
    unpinTrackedId,
    pinTrackedApplicationId,
    saveEmployeeProfile,
    clearEmployeeProfile
  } = useLocalTracker();

  const isAdmin = Boolean(user && isAuthorizedAdminEmail(user.email));
  const adminEmail = isAdmin ? user?.email ?? null : null;
  const hasAnyAdmin = isAdmin || Boolean(planningCloudAdminEmail);

  const pushToast = useCallback(
    (title: string, body: string, tone: ToastBanner['tone'] = 'info') => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [{ id, title, body, tone }, ...prev].slice(0, 4));
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, 6500);
    },
    []
  );

  // Authentification Admin Firebase (optionnelle, uniquement pour les responsables)
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      if (nextUser && !isAuthorizedAdminEmail(nextUser.email)) {
        pushToast(
          'Compte non autorisé',
          'Cette adresse n’est pas déclarée comme administrateur ChronoGlace.',
          'error'
        );
        signOut(auth).catch(() => undefined);
      } else if (!nextUser) {
        setActiveView((prev) =>
          prev === 'planning' || prev === 'offers' || prev === 'tracking' ? prev : 'planning'
        );
        setAdminNotifs([]);
        setMailQueue([]);
        initialAdmLoadedRef.current = false;
      }
    });
    return unsubscribe;
  }, [pushToast]);

  // Garder un pro planning valide sélectionné (avec ré-appariement par nom lors d'un changement d'année)
  useEffect(() => {
    if (planningDataset.professionals.length === 0) {
      setSelectedProId(null);
      return;
    }
    if (preferredPlanningProNameRef.current) {
      const norm = normalizeText(preferredPlanningProNameRef.current);
      const matched = planningDataset.professionals.find((p) => normalizeText(p.fullName) === norm);
      if (matched) {
        preferredPlanningProNameRef.current = null;
        setSelectedProId(matched.id);
        return;
      }
      preferredPlanningProNameRef.current = null;
    }
    const exists = planningDataset.professionals.some((p) => p.id === selectedProId);
    if (!exists) {
      const pinnedExists = pinnedProId && planningDataset.professionals.some((p) => p.id === pinnedProId);
      setSelectedProId(pinnedExists ? pinnedProId : planningDataset.professionals[0].id);
    }
  }, [planningDataset, selectedProId, pinnedProId]);

  // Admin Firebase Planning (planning-mas-sjd)
  useEffect(() => {
    return onFirebaseAdminChanged((pUser) => {
      setPlanningCloudAdminEmail(pUser?.email ?? null);
    });
  }, []);

  // Synchro temps réel admin_config/sync (passerelle Power Automate + sources SharePoint entre PC/mobile/2 apps)
  useEffect(() => {
    if (!planningCloudAdminEmail) return;
    return subscribeAdminSyncConfig((cfg) => {
      if (adminSyncSavingRef.current || !cfg) return;
      if (cfg.gatewayUrl) {
        setPowerAutomateGatewayUrl(cfg.gatewayUrl);
        savePowerAutomateGatewayUrl(cfg.gatewayUrl);
      }
      if (Array.isArray(cfg.sources) && cfg.sources.length > 0) {
        setPlanningSources((prev) => {
          const mergedMap = new Map<string, SharePointSource>();
          for (const s of prev) mergedMap.set(`${s.dispositif}__${s.year}`, s);
          for (const rs of cfg.sources) mergedMap.set(`${rs.dispositif}__${rs.year}`, rs);
          const merged = Array.from(mergedMap.values()).sort(
            (a, b) => a.dispositif.localeCompare(b.dispositif) || a.year - b.year
          );
          saveSources(merged);
          return merged;
        });
      }
    });
  }, [planningCloudAdminEmail]);

  const persistAdminSyncConfig = useCallback(
    (nextGateway: string, nextSources: SharePointSource[]) => {
      if (!planningCloudAdminEmail) return;
      adminSyncSavingRef.current = true;
      void saveAdminSyncConfig(
        { gatewayUrl: nextGateway, sources: nextSources },
        planningCloudAdminEmail
      )
        .catch(() => {
          // non bloquant
        })
        .finally(() => {
          window.setTimeout(() => {
            adminSyncSavingRef.current = false;
          }, 800);
        });
    },
    [planningCloudAdminEmail]
  );

  // Catalogue global de tous les dispositifs/années publiés
  useEffect(() => {
    return subscribeToCloudCatalog((items) => {
      setPlanningCloudCatalog(items);
    });
  }, []);

  // Écoute temps réel Planning MAS depuis Firestore (planning-mas-sjd) pour le slot actif
  useEffect(() => {
    const slotKey = selectedPlanningKey;
    return subscribeToCloudPlanning(
      resolvedPlanningCloudKey,
      (cloudDataset) => {
        const normalized: PlanningDataset = {
          ...cloudDataset,
          dispositif: selectedDispositif,
          planningKey: slotKey,
        };
        const effectiveRules = getEffectiveShiftRulesForPlanning(
          shiftRules,
          selectedDispositif,
          selectedPlanningYear
        );
        const withEquity = applySixWeekEquity(normalized, effectiveRules, equityEnabled);
        setPlanningDataset(withEquity);
        saveCachedDatasetForKey(slotKey, withEquity);
        setCachedPlanningKeys(listCachedPlanningKeys());
      },
      (status) => {
        setPlanningCloudStatus(status);
        if (status === 'empty') {
          const cached = loadCachedDatasetForKey(slotKey);
          if (cached) {
            setPlanningDataset(cached);
          } else if (selectedDispositif === 'AS_JOUR' && selectedPlanningYear === 2027) {
            setPlanningDataset(generateDemoPlanning(2027, shiftRules));
          } else {
            setPlanningDataset(makeEmptyPlanningDataset(selectedDispositif, selectedPlanningYear));
          }
        }
      }
    );
  }, [resolvedPlanningCloudKey, selectedPlanningKey, selectedDispositif, selectedPlanningYear, shiftRules, equityEnabled]);

  const activePlanningSource = useMemo(
    () =>
      planningSources.find(
        (s) => s.dispositif === selectedDispositif && s.year === selectedPlanningYear
      ) ??
      planningSources.find((s) => s.id === activePlanningSourceId) ??
      planningSources[0],
    [planningSources, selectedDispositif, selectedPlanningYear, activePlanningSourceId]
  );

  const handleSelectPlanningSlot = useCallback(
    (dispositif: DispositifId, year: number) => {
      if (dispositif === selectedDispositif && selectedProId) {
        const cur = planningDataset.professionals.find((p) => p.id === selectedProId);
        preferredPlanningProNameRef.current = cur ? cur.fullName : null;
      } else {
        preferredPlanningProNameRef.current = null;
      }
      if (year !== selectedPlanningYear) {
        setPlanningSelectedDate((prev) => shiftDateToYear(prev, year));
      }
      setSelectedDispositif(dispositif);
      setSelectedPlanningYear(year);
      const nextKey = buildPlanningKey(dispositif, year);
      saveActivePlanningKey(nextKey);
      const matchSrc = planningSources.find((s) => s.dispositif === dispositif && s.year === year);
      if (matchSrc) {
        setActivePlanningSourceId(matchSrc.id);
        saveActiveSourceId(matchSrc.id);
      }
      const cached = loadCachedDatasetForKey(nextKey);
      setPlanningDataset(cached ?? makeEmptyPlanningDataset(dispositif, year));
    },
    [selectedDispositif, selectedPlanningYear, selectedProId, planningDataset.professionals, planningSources]
  );

  const selectedPlanningPro = useMemo(
    () => planningDataset.professionals.find((p) => p.id === selectedProId) ?? null,
    [planningDataset, selectedProId]
  );

  const handleSyncPlanningSource = useCallback(
    async (source: SharePointSource, options?: { silent?: boolean; activateSlot?: boolean }) => {
      const silent = Boolean(options?.silent);
      const targetKey = buildPlanningKey(source.dispositif, source.year);
      const shouldDisplay =
        Boolean(options?.activateSlot) ||
        (source.dispositif === selectedDispositif && source.year === selectedPlanningYear);

      const applyBuffer = async (buffer: ArrayBuffer, fileName: string) => {
        const parsed = parseWorkbookArrayBuffer(buffer, {
          sourceId: source.id,
          title: `${source.label} (${fileName})`,
          origin: 'sharepoint',
          year: source.year,
          dispositif: source.dispositif,
          planningKey: targetKey,
          rules: shiftRules,
          mapping: mappingConfig,
          equityEnabled
        });
        saveCachedDatasetForKey(targetKey, parsed);
        setCachedPlanningKeys(listCachedPlanningKeys());
        if (shouldDisplay) {
          setPlanningDataset(parsed);
          setSelectedDispositif(source.dispositif);
          setSelectedPlanningYear(source.year);
          saveActivePlanningKey(targetKey);
        }
        const syncedAt = new Date().toISOString();
        lastAutoSyncRef.current = Date.now();
        setPlanningSources((prev) => {
          const updated = prev.map((s) => (s.id === source.id ? { ...s, lastSyncedAt: syncedAt } : s));
          saveSources(updated);
          return updated;
        });
        setActivePlanningSourceId(source.id);
        saveActiveSourceId(source.id);
        if (planningCloudAdminEmail) {
          try {
            await publishDatasetToCloud(parsed, planningCloudAdminEmail);
          } catch {
            // non bloquant
          }
        }
        return parsed;
      };

      const effectiveDirectUrl = resolveEffectiveDirectSyncUrl(source, powerAutomateGatewayUrl);
      if (effectiveDirectUrl) {
        if (!silent) setPlanningSyncing(true);
        try {
          const { buffer, fileName } = await fetchDirectWorkbookUrl(effectiveDirectUrl);
          const parsed = await applyBuffer(buffer, fileName);
          if (!silent) {
            pushToast(
              'Planning synchronisé',
              `${source.label} : ${parsed.professionals.length} pros (${parsed.availableMonths.length} mois).`,
              'success'
            );
          }
        } catch (err) {
          if (!silent) {
            pushToast('Sync Planning impossible', err instanceof Error ? err.message : 'Erreur réseau.', 'error');
          }
        } finally {
          if (!silent) setPlanningSyncing(false);
        }
        return;
      }
      if (!azureConfig.clientId.trim()) {
        if (!silent) {
          pushToast('Configuration requise', 'Renseignez une URL Power Automate ou un Client ID dans Paramètres → SharePoint.', 'info');
        }
        return;
      }
      if (!silent) setPlanningSyncing(true);
      try {
        const token = await acquireGraphAccessToken(azureConfig, { syncSourceIdOnReturn: source.id });
        if (token === 'redirect') return;
        const { buffer, fileName } = await fetchSharePointWorkbook(source.url, token);
        const parsed = await applyBuffer(buffer, fileName);
        if (!silent) {
          pushToast('Planning synchronisé', `${source.label} : ${parsed.professionals.length} pros chargés.`, 'success');
        }
      } catch (err) {
        if (!silent) {
          pushToast('Sync Planning impossible', err instanceof Error ? err.message : 'Erreur SharePoint.', 'error');
        }
      } finally {
        if (!silent) setPlanningSyncing(false);
      }
    },
    [
      selectedDispositif,
      selectedPlanningYear,
      azureConfig,
      powerAutomateGatewayUrl,
      shiftRules,
      mappingConfig,
      equityEnabled,
      planningCloudAdminEmail,
      pushToast
    ]
  );

  const handleSyncAllPlanningSources = useCallback(async () => {
    const targets = planningSources.filter(
      (s) =>
        Boolean(resolveEffectiveDirectSyncUrl(s, powerAutomateGatewayUrl)) ||
        Boolean(msalAccountName && azureConfig.clientId.trim())
    );
    if (targets.length === 0) {
      pushToast('Aucune source prête', 'Ajoutez une URL directe Power Automate ou connectez Microsoft 365.', 'info');
      return;
    }
    setPlanningSyncing(true);
    let ok = 0;
    let err = 0;
    try {
      for (const src of targets) {
        try {
          await handleSyncPlanningSource(src, { silent: true });
          ok += 1;
        } catch {
          err += 1;
        }
      }
      pushToast(
        'Synchronisation groupée',
        err > 0 ? `${ok} planning(s) synchronisé(s), ${err} en erreur.` : `${ok} planning(s) synchronisé(s).`,
        err > 0 ? 'info' : 'success'
      );
    } finally {
      setPlanningSyncing(false);
    }
  }, [planningSources, powerAutomateGatewayUrl, msalAccountName, azureConfig.clientId, handleSyncPlanningSource, pushToast]);

  // Retour redirection MSAL + session existante
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!azureConfig.clientId.trim()) {
        setMsalAccountName(null);
        return;
      }
      try {
        const red = await handleMsalRedirect(azureConfig);
        if (cancelled) return;
        if (red?.account) {
          setMsalAccountName(red.account.username || red.account.name || 'Connecté');
          const pending = consumeSyncAfterLoginFlag();
          if (pending) {
            const target = planningSources.find((s) => s.id === pending) ?? activePlanningSource;
            if (target) await handleSyncPlanningSource(target);
          }
          return;
        }
        const acc = await getActiveMsalAccount(azureConfig);
        if (!cancelled) setMsalAccountName(acc?.username ?? acc?.name ?? null);
      } catch {
        // ignore
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [azureConfig.clientId, azureConfig.tenantId]);

  // Live Auto-Sync SharePoint / Power Automate (60 s + retour onglet + autres sources toutes les 5 min côté Admin)
  useEffect(() => {
    if (!liveSyncEnabled || !activePlanningSource) return;
    const activeEffectiveUrl = resolveEffectiveDirectSyncUrl(activePlanningSource, powerAutomateGatewayUrl);
    const canSilent = Boolean(activeEffectiveUrl) || Boolean(msalAccountName && azureConfig.clientId.trim());
    if (!canSilent) return;
    const run = (cooldown: number) => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (Date.now() - lastAutoSyncRef.current >= cooldown) {
        void handleSyncPlanningSource(activePlanningSource, { silent: true });
      }
      if (planningCloudAdminEmail && Date.now() - lastAllBgSyncRef.current >= 300_000) {
        lastAllBgSyncRef.current = Date.now();
        const others = planningSources.filter(
          (s) =>
            s.id !== activePlanningSource.id &&
            Boolean(resolveEffectiveDirectSyncUrl(s, powerAutomateGatewayUrl))
        );
        for (const other of others) {
          void handleSyncPlanningSource(other, { silent: true });
        }
      }
    };
    run(5_000);
    const id = window.setInterval(() => run(55_000), 60_000);
    const onVis = () => {
      if (document.visibilityState === 'visible') run(30_000);
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [liveSyncEnabled, activePlanningSource, powerAutomateGatewayUrl, planningSources, planningCloudAdminEmail, msalAccountName, azureConfig.clientId, handleSyncPlanningSource]);

  // Flux temps réel des dossiers d'heures sup
  useEffect(() => {
    const unsubscribe = subscribeOvertimeRequests(
      (list) => {
        setRequests(list);
        setLoadingRequests(false);
        setFirebaseError(null);
      },
      (err) => {
        setLoadingRequests(false);
        setFirebaseError(
          `Connexion Firestore interrompue (${err.code}). Vérifiez vos droits ou votre connexion.`
        );
      }
    );
    return unsubscribe;
  }, []);

  // Flux temps réel des créneaux, candidatures, règles, planning 6 sem. et annuaire pros
  useEffect(() => {
    const unsubOffers = subscribeOvertimeOffers(
      (list) => setOffers(list),
      () => undefined
    );
    const unsubApps = subscribeOfferApplications(
      (list) => setApplications(list),
      () => undefined
    );
    const unsubRules = subscribeOfferRules(
      (config) => setRules(config),
      () => undefined
    );
    const unsubPlanning = subscribePlanningConfig(
      (cfg) => setPlanningConfig(cfg),
      () => undefined
    );
    const unsubStaff = subscribeStaffDirectory(
      (list) => setStaffDirectory(list),
      () => undefined
    );
    return () => {
      unsubOffers();
      unsubApps();
      unsubRules();
      unsubPlanning();
      unsubStaff();
    };
  }, []);

  // File d'attente e-mails Firebase (Admin uniquement)
  useEffect(() => {
    if (!isAdmin) return;
    const unsub = subscribeMailQueue(
      (list) => setMailQueue(list),
      () => undefined
    );
    return unsub;
  }, [isAdmin]);

  // Flux notifications Admin -> Collaborateur (sans connexion)
  const trackedSet = useMemo(() => new Set(trackedIds), [trackedIds]);
  const trackedAppSet = useMemo(
    () => new Set(trackedApplicationIds),
    [trackedApplicationIds]
  );
  const lastEmployeeKey = useMemo(
    () =>
      lastProfile.nom && lastProfile.prenom
        ? normalizeEmployeeKey(lastProfile.prenom, lastProfile.nom)
        : '',
    [lastProfile]
  );

  // Engagements 2h en attente de signature pour le collaborateur courant
  const acceptedReqIdsFromApps = useMemo(() => {
    const ids = new Set<string>();
    applications.forEach((a) => {
      if (trackedAppSet.has(a.id) && a.createdRequestId) {
        ids.add(a.createdRequestId);
      }
    });
    return ids;
  }, [applications, trackedAppSet]);

  const pendingEngagements = useMemo(() => {
    return requests.filter((r) => {
      if (r.status !== 'pre_approved') return false;
      if (r.engagement?.status !== 'pending_signature') return false;
      if (lastEmployeeKey && r.employeeKey === lastEmployeeKey) return true;
      if (trackedSet.has(r.id)) return true;
      if (acceptedReqIdsFromApps.has(r.id)) return true;
      return false;
    });
  }, [requests, acceptedReqIdsFromApps, trackedSet, lastEmployeeKey]);

  // Anonymat pro : un collaborateur ne reçoit jamais les notifications nominatives d'un autre pro
  const relevantEmployeeNotifs = useMemo(() => {
    return employeeNotifs.filter(
      (n) =>
        n.eventType === 'NEW_OFFER_PUBLISHED' ||
        trackedSet.has(n.targetRequestId) ||
        acceptedReqIdsFromApps.has(n.targetRequestId) ||
        trackedAppSet.has(n.targetRequestId) ||
        Boolean(lastEmployeeKey && n.employeeKey === lastEmployeeKey)
    );
  }, [employeeNotifs, trackedSet, acceptedReqIdsFromApps, trackedAppSet, lastEmployeeKey]);

  useEffect(() => {
    const unsubscribe = subscribeNotifications(
      'employee',
      (list) => {
        setEmployeeNotifs(list);

        if (!initialEmpLoadedRef.current) {
          list.forEach((n) => seenNotifIdsRef.current.add(n.id));
          initialEmpLoadedRef.current = true;
          return;
        }

        const fresh = list.filter(
          (n) =>
            !seenNotifIdsRef.current.has(n.id) &&
            !n.isRead &&
            (n.eventType === 'NEW_OFFER_PUBLISHED' ||
              trackedSet.has(n.targetRequestId) ||
              acceptedReqIdsFromApps.has(n.targetRequestId) ||
              trackedAppSet.has(n.targetRequestId) ||
              Boolean(lastEmployeeKey && n.employeeKey === lastEmployeeKey))
        );

        list.forEach((n) => seenNotifIdsRef.current.add(n.id));

        if (!isAdmin && fresh.length > 0) {
          const newest = fresh[0];
          pushToast(newest.title, newest.message, 'info');
          sendBrowserNotification(newest.title, newest.message, newest.id);
          if (soundEnabled) playSoftGlassChime();
        }
      },
      () => undefined
    );
    return unsubscribe;
  }, [trackedSet, acceptedReqIdsFromApps, trackedAppSet, lastEmployeeKey, isAdmin, soundEnabled, pushToast]);

  // Flux notifications Collaborateur -> Admin (Admin connecté uniquement)
  useEffect(() => {
    if (!isAdmin) return;
    const unsubscribe = subscribeNotifications(
      'admin',
      (list) => {
        setAdminNotifs(list);

        if (!initialAdmLoadedRef.current) {
          list.forEach((n) => seenNotifIdsRef.current.add(n.id));
          initialAdmLoadedRef.current = true;
          return;
        }

        const fresh = list.filter(
          (n) => !seenNotifIdsRef.current.has(n.id) && !n.isRead
        );
        list.forEach((n) => seenNotifIdsRef.current.add(n.id));

        if (fresh.length > 0) {
          const newest = fresh[0];
          pushToast(newest.title, newest.message, 'info');
          sendBrowserNotification(newest.title, newest.message, newest.id);
          if (soundEnabled) playSoftGlassChime();
        }
      },
      () => undefined
    );
    return unsubscribe;
  }, [isAdmin, soundEnabled, pushToast]);

  const unreadBadgeCount = useMemo(() => {
    if (isAdmin) {
      return adminNotifs.filter((n) => !n.isRead).length;
    }
    return relevantEmployeeNotifs.filter((n) => !n.isRead).length;
  }, [isAdmin, adminNotifs, relevantEmployeeNotifs]);

  const openOffersCount = useMemo(
    () => offers.filter((o) => o.status === 'open' && !o.archived).length,
    [offers]
  );

  const pendingCandidaciesCount = useMemo(
    () => applications.filter((a) => a.status === 'pending').length,
    [applications]
  );

  const jumpToRequest = useCallback(
    (targetId: string, targetRole: 'admin' | 'employee') => {
      const matchedNotif = [...adminNotifs, ...employeeNotifs].find(
        (n) => n.targetRequestId === targetId
      );
      const isOfferEvent =
        matchedNotif?.eventType === 'NEW_OFFER_PUBLISHED' ||
        matchedNotif?.eventType === 'NEW_CANDIDACY' ||
        matchedNotif?.eventType === 'CANDIDACY_REJECTED';

      if (isOfferEvent) {
        setActiveView(targetRole === 'admin' && isAdmin ? 'admin_offers' : 'offers');
        setHighlightedId(targetId);
        window.setTimeout(() => {
          const el =
            document.getElementById(`admin-offer-${targetId}`) ||
            document.getElementById(`offer-card-${targetId}`);
          el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 140);
      } else {
        if (targetRole === 'admin' && isAdmin) {
          setActiveView('admin');
        } else {
          setActiveView('tracking');
        }
        setHighlightedId(targetId);
        window.setTimeout(() => {
          document
            .getElementById(`req-card-${targetId}`)
            ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 140);
      }

      window.setTimeout(() => {
        setHighlightedId((curr) => (curr === targetId ? null : curr));
      }, 4500);
    },
    [isAdmin, adminNotifs, employeeNotifs]
  );

  const handleAdminQuickPreApprove = async (req: OvertimeRequest) => {
    try {
      await submitPreValidation(req, true, adminEmail || 'admin', '');
      pushToast(
        'Pré-validation enregistrée',
        `Demande ${req.refCode} autorisée · Collaborateur notifié.`,
        'success'
      );
    } catch (err) {
      pushToast(
        'Erreur pré-validation',
        err instanceof Error ? err.message : 'Opération impossible.',
        'error'
      );
    }
  };

  const handleAdminReleaseExpired = async (req: OvertimeRequest) => {
    try {
      await releaseExpiredEngagementSlot(req, adminEmail || 'admin');
      pushToast(
        'Créneau libéré',
        `Dossier ${req.refCode} annulé pour délai 2h dépassé · Offre rouverte.`,
        'info'
      );
    } catch (err) {
      pushToast(
        'Libération impossible',
        err instanceof Error ? err.message : 'Opération impossible.',
        'error'
      );
    }
  };

  const handleToggleTrack = (id: string) => {
    if (trackedSet.has(id)) {
      unpinTrackedId(id);
    } else {
      pinTrackedId(id);
    }
  };

  const handleLogoutAdmin = async () => {
    await signOut(auth);
    setActiveView('offers');
    pushToast('Session Admin fermée', 'Retour à l’espace Collaborateur.', 'info');
  };

  return (
    <>
      <a href="#main-content" className="skip-link visually-hidden">
        Aller au contenu principal
      </a>

      {/* Pile de toasts temps réel */}
      <div className="toast-stack" aria-live="polite" aria-atomic="true">
        {toasts.map((toast) => (
          <div key={toast.id} className="toast-card" role="status">
            {toast.tone === 'error' ? (
              <AlertCircle size={19} color="#be123c" aria-hidden="true" />
            ) : toast.tone === 'success' ? (
              <CheckCircle2 size={19} color="#047857" aria-hidden="true" />
            ) : (
              <BellRing size={19} color="#0b63ce" aria-hidden="true" />
            )}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 750, fontSize: '0.88rem' }}>{toast.title}</div>
              <div style={{ fontSize: '0.8rem', color: 'var(--ink-secondary)' }}>
                {toast.body}
              </div>
            </div>
            <button
              type="button"
              className="password-toggle"
              style={{ position: 'static', width: 28, height: 28 }}
              onClick={() =>
                setToasts((prev) => prev.filter((item) => item.id !== toast.id))
              }
              aria-label="Fermer la notification"
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>

      <div className="app-shell">
        <InteractionPolish />
        <HeaderBar
          activeView={activeView}
          onChangeView={(view) => {
            if (
              (view === 'admin' ||
                view === 'admin_offers' ||
                view === 'admin_stats' ||
                view === 'excel' ||
                view === 'settings') &&
              !hasAnyAdmin
            ) {
              setLoginOpen(true);
              return;
            }
            setActiveView(view);
          }}
          isAdmin={hasAnyAdmin}
          adminEmail={adminEmail || planningCloudAdminEmail}
          unreadCount={unreadBadgeCount}
          openOffersCount={openOffersCount}
          pendingCandidaciesCount={pendingCandidaciesCount}
          onOpenNotifications={() => setNotifOpen(true)}
          onOpenAdminLogin={() => setLoginOpen(true)}
          onOpenAdminPassword={() => setPasswordModalOpen(true)}
          onLogoutAdmin={handleLogoutAdmin}
        />

        <main id="main-content" tabIndex={-1}>
          {firebaseError && (
            <div className="alert-banner tone-error" role="alert">
              <AlertCircle size={18} aria-hidden="true" />
              <span>{firebaseError}</span>
            </div>
          )}

          <div key={activeView} className="view-stage">

          {activeView === 'planning' && (
            <>
            {hasAnyAdmin && hasAnyCurrentYearPlanning && missingNextYearCount > 0 && dismissedRolloverYear !== nextYear && (
              <div className="planning-scope" style={{ marginBottom: 12 }}>
                <div className="rollover-banner" role="status">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                    <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--ink-primary)' }}>
                      Année {currentYear} en cours : pensez à lier vos SharePoint <strong>{nextYear}</strong> ({missingNextYearCount} dispositif{missingNextYearCount > 1 ? 's' : ''} restant{missingNextYearCount > 1 ? 's' : ''}).
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-sm btn-primary pressable"
                        onClick={() => {
                          setSettingsSubTab('sharepoint');
                          setActiveView('settings');
                        }}
                      >
                        Ajouter {nextYear}
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-glass pressable"
                        onClick={() => {
                          saveDismissedRolloverYear(nextYear);
                          setDismissedRolloverYear(nextYear);
                        }}
                      >
                        Plus tard
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}
            <PlanningWorkspace
              dataset={planningDataset}
              activeSource={activePlanningSource}
              sources={planningSources}
              selectedDispositif={selectedDispositif}
              selectedYear={selectedPlanningYear}
              cloudCatalog={planningCloudCatalog}
              cachedKeys={cachedPlanningKeys}
              selectedProId={selectedProId}
              pinnedProId={pinnedProId}
              selectedDate={planningSelectedDate}
              isSyncing={planningSyncing}
              liveSyncActive={
                liveSyncEnabled &&
                Boolean(
                  (activePlanningSource &&
                    resolveEffectiveDirectSyncUrl(activePlanningSource, powerAutomateGatewayUrl)) ||
                    msalAccountName
                )
              }
              isAdmin={hasAnyAdmin}
              overtimeOffers={offers}
              overtimeRequests={requests}
              onSelectSlot={handleSelectPlanningSlot}
              onOpenSharePoint={() => {
                setSettingsSubTab('sharepoint');
                setActiveView('settings');
              }}
              onSelectPro={(id) => setSelectedProId(id)}
              onTogglePinPro={(id) => {
                const next = pinnedProId === id ? null : id;
                savePinnedProForDispositif(selectedDispositif, next);
                setPinnedByDispositif((prev) => ({ ...prev, [selectedDispositif]: next }));
                if (next) {
                  setSelectedProId(next);
                  pushToast('Favori mis à jour', 'Épinglé comme « Mon planning ».', 'success');
                }
              }}
              onChangeDate={setPlanningSelectedDate}
              onQuickSync={() => {
                const match = planningSources.find(
                  (s) => s.dispositif === selectedDispositif && s.year === selectedPlanningYear
                );
                if (match) void handleSyncPlanningSource(match);
                else {
                  setSettingsSubTab('sharepoint');
                  setActiveView('settings');
                }
              }}
              onGoToOffers={() => setActiveView('offers')}
              onDraftOfferFromAbsence={(draft) => {
                setOfferDraftPrefill(draft);
                setActiveView('admin_offers');
              }}
            />
            </>
          )}

          {activeView === 'admin_stats' && hasAnyAdmin && (
            <div className="planning-scope">
              <PlanningSwitcher
                selectedDispositif={selectedDispositif}
                selectedYear={selectedPlanningYear}
                sources={planningSources}
                cloudCatalog={planningCloudCatalog}
                cachedKeys={cachedPlanningKeys}
                onChangeSelection={handleSelectPlanningSlot}
                compact
              />
              <AdminStatsView
                dataset={planningDataset}
                overtimeRequests={requests}
                onSelectPro={(id) => {
                  setSelectedProId(id);
                  setActiveView('planning');
                }}
              />
            </div>
          )}

          {activeView === 'tracking' && (
            <EmployeeTrackerPanel
              requests={requests}
              loading={loadingRequests}
              trackedIds={trackedIds}
              trackedApplicationIds={trackedApplicationIds}
              applications={applications}
              lastProfile={lastProfile}
              highlightedRequestId={highlightedId}
              onToggleTrack={handleToggleTrack}
              onEmployeeRevalidate={(req) =>
                setRevalTarget({ request: req, role: 'employee' })
              }
              onSignEngagement={(req) => setEngagementTarget(req)}
              onIdentifyProfile={saveEmployeeProfile}
              onClearIdentity={clearEmployeeProfile}
            />
          )}

          {activeView === 'offers' && (
            <EmployeeOffersPanel
              offers={offers}
              requests={requests}
              applications={applications}
              lastProfile={lastProfile}
              rules={rules}
              planningConfig={planningConfig}
              staffDirectory={staffDirectory}
              planningPro={selectedPlanningPro}
              onSelectOffer={(offer) => setApplyTargetOffer(offer)}
              onClearIdentity={clearEmployeeProfile}
            />
          )}

          {activeView === 'admin' && isAdmin && (
            <AdminWorkspace
              requests={requests}
              loading={loadingRequests}
              highlightedRequestId={highlightedId}
              onPreApprove={handleAdminQuickPreApprove}
              onReject={(req) => setAdminActionTarget({ request: req, kind: 'reject' })}
              onAdminRevalidate={(req) =>
                setRevalTarget({ request: req, role: 'admin' })
              }
              onReportNoShow={(req) => setAdminActionTarget({ request: req, kind: 'no_show' })}
              onReleaseExpired={handleAdminReleaseExpired}
              onArchiveRequest={async (req, archived) => {
                try {
                  await archiveOvertimeRequest(req, adminEmail || 'admin', archived);
                  pushToast(
                    archived ? 'Créneau archivé' : 'Créneau restauré',
                    `${req.refCode} ${archived ? 'déplacé vers les archives.' : 'remis dans les dossiers actifs.'}`,
                    'success'
                  );
                } catch (err) {
                  pushToast(
                    'Action impossible',
                    err instanceof Error ? err.message : 'Archivage impossible.',
                    'error'
                  );
                }
              }}
              onBulkArchiveOctime={async (targets) => {
                const res = await archiveOctimeValidatedRequests(
                  targets,
                  offers,
                  adminEmail || 'admin'
                );
                pushToast(
                  'Archivage Octime effectué',
                  `${res.archivedRequests} dossier(s) validé(s) et ${res.archivedOffers} offre(s) archivé(s).`,
                  'success'
                );
              }}
              onDelete={(req) => setAdminActionTarget({ request: req, kind: 'delete' })}
              onGoToExcel={() => setActiveView('excel')}
            />
          )}

          {activeView === 'admin_offers' && isAdmin && adminEmail && (
            <AdminOffersPanel
              adminEmail={adminEmail}
              offers={offers}
              applications={applications}
              requests={requests}
              rules={rules}
              planningConfig={planningConfig}
              staffDirectory={staffDirectory}
              prefillDraft={offerDraftPrefill}
              onClearPrefillDraft={() => setOfferDraftPrefill(null)}
              onPublishOffer={(input) => publishOvertimeOffer(input, adminEmail)}
              onAcceptApplication={async (offer, app) => {
                const res = await acceptOfferApplication(offer, app, adminEmail);
                return {
                  requestId: res.createdRequestId,
                  refCode: res.refCode,
                  autoRejectedCount: res.autoRejectedCount
                };
              }}
              onRejectApplication={(offer, app) => rejectOfferApplication(offer, app, adminEmail)}
              onSetOfferStatus={(offerId, status) => setOfferStatus(offerId, status)}
              onArchiveOffer={(offerId, archived) => archiveOvertimeOffer(offerId, archived)}
              onDeleteOffer={(offerId) => deleteOvertimeOffer(offerId)}
              onUpdateMonthlyLimit={(nextLimit) =>
                updateOfferRules({ maxSlotsPerMonth: nextLimit }, adminEmail)
              }
              onOpenSettings={() => setActiveView('settings')}
            />
          )}

          {/* Extraction Excel STRICTEMENT visible et rendue uniquement pour l'Admin */}
          {activeView === 'excel' && isAdmin && adminEmail && (
            <AdminExcelPanel
              allRequests={requests}
              adminEmail={adminEmail}
              onExportSuccess={(msg) => pushToast('Export Octime réussi', msg, 'success')}
              onExportError={(msg) => pushToast('Export impossible', msg, 'error')}
              onArchiveValidated={async (targets) => {
                const res = await archiveOctimeValidatedRequests(
                  targets,
                  offers,
                  adminEmail
                );
                pushToast(
                  'Créneaux archivés',
                  `${res.archivedRequests} créneau(x) validé(s) Octime archivé(s)${res.archivedOffers > 0 ? ` · ${res.archivedOffers} offre(s) archivée(s)` : ''}.`,
                  'success'
                );
              }}
            />
          )}

          {activeView === 'settings' && hasAnyAdmin && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div className="filter-pills-row" role="tablist" aria-label="Sections paramètres">
                <button
                  type="button"
                  role="tab"
                  aria-selected={settingsSubTab === 'sharepoint'}
                  className={`filter-pill ${settingsSubTab === 'sharepoint' ? 'is-active' : ''}`}
                  onClick={() => setSettingsSubTab('sharepoint')}
                >
                  SharePoint &amp; Cloud Live
                </button>
                {isAdmin && adminEmail && (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={settingsSubTab === 'hs'}
                    className={`filter-pill ${settingsSubTab === 'hs' ? 'is-active' : ''}`}
                    onClick={() => setSettingsSubTab('hs')}
                  >
                    Règles Heures Sup &amp; Annuaire
                  </button>
                )}
              </div>

              {settingsSubTab === 'sharepoint' && (
                <div className="planning-scope">
                  <SharePointSheet
                    sources={planningSources}
                    activeSourceId={activePlanningSourceId}
                    selectedDispositif={selectedDispositif}
                    selectedYear={selectedPlanningYear}
                    cloudCatalog={planningCloudCatalog}
                    dataset={planningDataset}
                    azureConfig={azureConfig}
                    msalAccountName={msalAccountName}
                    shiftRules={shiftRules}
                    mappingConfig={mappingConfig}
                    isSyncing={planningSyncing}
                    liveSyncEnabled={liveSyncEnabled}
                    equityEnabled={equityEnabled}
                    cloudStatus={planningCloudStatus}
                    cloudAdminEmail={planningCloudAdminEmail}
                    powerAutomateGatewayUrl={powerAutomateGatewayUrl}
                    onSavePowerAutomateGatewayUrl={(url) => {
                      const trimmed = url.trim();
                      setPowerAutomateGatewayUrl(trimmed);
                      savePowerAutomateGatewayUrl(trimmed);
                      persistAdminSyncConfig(trimmed, planningSources);
                      pushToast(
                        trimmed ? 'Passerelle enregistrée' : 'Passerelle retirée',
                        trimmed
                          ? 'Auto-connexion Power Automate & Firestore activée.'
                          : 'Passerelle désactivée.',
                        trimmed ? 'success' : 'info'
                      );
                    }}
                    onToggleLiveSync={(en) => {
                      setLiveSyncEnabled(en);
                      saveLiveSyncEnabled(en);
                    }}
                    onToggleEquity={(en) => {
                      setEquityEnabled(en);
                      saveEquityEnabled(en);
                      const effectiveRules = getEffectiveShiftRulesForPlanning(
                        shiftRules,
                        selectedDispositif,
                        selectedPlanningYear
                      );
                      setPlanningDataset((prev) => applySixWeekEquity(prev, effectiveRules, en));
                    }}
                    dismissedRolloverYear={dismissedRolloverYear}
                    onDismissRolloverYear={(yr) => {
                      saveDismissedRolloverYear(yr);
                      setDismissedRolloverYear(yr);
                    }}
                    onCloudSignIn={async () => {
                      try {
                        const res = await signInFirebaseAdmin();
                        if (res !== 'redirect') {
                          setPlanningCloudAdminEmail(res.email ?? 'Connecté');
                          pushToast('Admin Planning connecté', res.email ?? 'OK', 'success');
                        }
                      } catch (err) {
                        pushToast('Erreur Admin Planning', err instanceof Error ? err.message : 'Erreur', 'error');
                      }
                    }}
                    onCloudSignOut={async () => {
                      await signOutFirebaseAdmin();
                      setPlanningCloudAdminEmail(null);
                    }}
                    onCloudPublish={async () => {
                      if (!planningCloudAdminEmail || planningDataset.professionals.length === 0) return;
                      setPlanningSyncing(true);
                      try {
                        const res = await publishDatasetToCloud(
                          {
                            ...planningDataset,
                            dispositif: selectedDispositif,
                            year: selectedPlanningYear,
                            planningKey: selectedPlanningKey,
                          },
                          planningCloudAdminEmail
                        );
                        pushToast(
                          'Planning publié Cloud',
                          `${getDispositifOption(selectedDispositif).shortLabel} ${selectedPlanningYear} : ${res.proCount} pros (${res.monthCount} mois).`,
                          'success'
                        );
                      } catch (err) {
                        pushToast('Erreur publication Cloud', err instanceof Error ? err.message : 'Erreur', 'error');
                      } finally {
                        setPlanningSyncing(false);
                      }
                    }}
                    onOpenAdmin={() => setActiveView('admin_stats')}
                    onAddSource={(input) => {
                      const created: SharePointSource = {
                        ...input,
                        id: `sp-${buildPlanningKey(input.dispositif, input.year)}-${Date.now()}`,
                      };
                      const next = [...planningSources, created].sort(
                        (a, b) => a.dispositif.localeCompare(b.dispositif) || a.year - b.year
                      );
                      setPlanningSources(next);
                      saveSources(next);
                      persistAdminSyncConfig(powerAutomateGatewayUrl, next);
                      setActivePlanningSourceId(created.id);
                      saveActiveSourceId(created.id);
                      handleSelectPlanningSlot(created.dispositif, created.year);
                      if (resolveEffectiveDirectSyncUrl(created, powerAutomateGatewayUrl)) {
                        pushToast('Connexion auto…', `${created.label} · synchro Power Automate & Firestore.`, 'info');
                        void handleSyncPlanningSource(created, { activateSlot: true });
                      } else {
                        pushToast('Source ajoutée', `${created.label} (${created.year})`, 'success');
                      }
                    }}
                    onUpdateSource={(sourceId, patch) => {
                      let updatedItem: SharePointSource | null = null;
                      const next = planningSources.map((s) => {
                        if (s.id !== sourceId) return s;
                        updatedItem = { ...s, ...patch };
                        return updatedItem;
                      });
                      setPlanningSources(next);
                      saveSources(next);
                      persistAdminSyncConfig(powerAutomateGatewayUrl, next);
                      if (updatedItem && resolveEffectiveDirectSyncUrl(updatedItem, powerAutomateGatewayUrl)) {
                        pushToast('Synchro auto…', 'Lecture Power Automate & publication Firestore.', 'info');
                        void handleSyncPlanningSource(updatedItem, { activateSlot: true });
                      } else {
                        pushToast('Source mise à jour', 'Lien SharePoint sauvegardé.', 'success');
                      }
                    }}
                    onSelectSource={(id) => {
                      const src = planningSources.find((s) => s.id === id);
                      if (!src) return;
                      setActivePlanningSourceId(src.id);
                      saveActiveSourceId(src.id);
                      handleSelectPlanningSlot(src.dispositif, src.year);
                    }}
                    onSelectSlot={(disp, yr) => {
                      handleSelectPlanningSlot(disp, yr);
                      setActiveView('planning');
                    }}
                    onDeleteSource={(id) => {
                      const next = planningSources.filter((s) => s.id !== id);
                      if (next.length === 0) return;
                      setPlanningSources(next);
                      saveSources(next);
                      persistAdminSyncConfig(powerAutomateGatewayUrl, next);
                    }}
                    onUpdateSourceDirectUrl={(sourceId, directSyncUrl) => {
                      const next = planningSources.map((s) =>
                        s.id === sourceId ? { ...s, directSyncUrl: directSyncUrl.trim() || undefined } : s
                      );
                      setPlanningSources(next);
                      saveSources(next);
                      pushToast('Lien direct mis à jour', 'Sauvegardé en local.', 'success');
                    }}
                    onDeleteCloudPlanning={async (planningKey) => {
                      try {
                        await deleteCloudPlanning(planningKey);
                        clearCachedDatasetForKey(planningKey);
                        setCachedPlanningKeys(listCachedPlanningKeys());
                        pushToast('Planning supprimé', 'Retiré du Cloud.', 'info');
                      } catch (err) {
                        pushToast('Suppression impossible', err instanceof Error ? err.message : 'Erreur', 'error');
                      }
                    }}
                    onSaveAzureConfig={(cfg) => {
                      setAzureConfig(cfg);
                      saveAzureConfig(cfg);
                    }}
                    onSignIn={async (cfg) => {
                      const res = await signInMicrosoft365(cfg ?? azureConfig);
                      if (res !== 'redirect') {
                        setMsalAccountName(res.account.username || res.account.name || 'Connecté');
                      }
                    }}
                    onSignOut={async () => {
                      await signOutMicrosoft365(azureConfig);
                      setMsalAccountName(null);
                    }}
                    onSyncSource={(src) => handleSyncPlanningSource(src, { activateSlot: true })}
                    onSyncAllSources={handleSyncAllPlanningSources}
                    onImportExcelFile={async (file, target) => {
                      setPlanningSyncing(true);
                      try {
                        const buf = await file.arrayBuffer();
                        const ym = file.name.match(/\b(20\d{2})\b/);
                        const targetYear = target?.year ?? (ym ? Number(ym[1]) : selectedPlanningYear);
                        const targetDisp =
                          target?.dispositif ?? inferDispositifFromText(file.name) ?? selectedDispositif;
                        const targetKey = buildPlanningKey(targetDisp, targetYear);
                        const parsed = parseWorkbookArrayBuffer(buf, {
                          sourceId: `excel-${targetKey}-${Date.now()}`,
                          title: file.name,
                          origin: 'excel',
                          year: targetYear,
                          dispositif: targetDisp,
                          planningKey: targetKey,
                          rules: shiftRules,
                          mapping: mappingConfig,
                          equityEnabled
                        });
                        setSelectedDispositif(targetDisp);
                        setSelectedPlanningYear(targetYear);
                        saveActivePlanningKey(targetKey);
                        setPlanningDataset(parsed);
                        saveCachedDatasetForKey(targetKey, parsed);
                        setCachedPlanningKeys(listCachedPlanningKeys());
                        if (targetYear !== selectedPlanningYear) {
                          setPlanningSelectedDate((prev) => shiftDateToYear(prev, targetYear));
                        }
                        if (planningCloudAdminEmail) {
                          try {
                            await publishDatasetToCloud(parsed, planningCloudAdminEmail);
                          } catch {
                            // non bloquant
                          }
                        }
                        setActiveView('planning');
                        pushToast(
                          'Excel importé',
                          `${getDispositifOption(targetDisp).shortLabel} ${targetYear} : ${parsed.professionals.length} pros.`,
                          'success'
                        );
                      } catch (err) {
                        pushToast('Import impossible', err instanceof Error ? err.message : 'Erreur Excel.', 'error');
                      } finally {
                        setPlanningSyncing(false);
                      }
                    }}
                    onDownloadSampleExcel={() => {
                      const blob = generateSampleWorkbook(planningDataset);
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `Modele_${buildPlanningKey(selectedDispositif, selectedPlanningYear)}.xlsx`;
                      document.body.appendChild(a);
                      a.click();
                      a.remove();
                      URL.revokeObjectURL(url);
                    }}
                    onResetDemo={() => {
                      clearCachedDataset();
                      clearCachedDatasetForKey('as_jour_2027');
                      setCachedPlanningKeys(listCachedPlanningKeys());
                      setSelectedDispositif('AS_JOUR');
                      setSelectedPlanningYear(2027);
                      saveActivePlanningKey('as_jour_2027');
                      setPlanningDataset({
                        ...generateDemoPlanning(2027, shiftRules),
                        dispositif: 'AS_JOUR',
                        planningKey: 'as_jour_2027',
                      });
                    }}
                    onUpdateShiftRules={(r) => {
                      setShiftRules(r);
                      saveShiftRules(r);
                    }}
                    onResetShiftRules={() => {
                      setShiftRules(DEFAULT_SHIFT_RULES);
                      saveShiftRules(DEFAULT_SHIFT_RULES);
                    }}
                    onUpdateMapping={(m) => {
                      setMappingConfig(m);
                      saveMappingConfig(m);
                    }}
                  />
                </div>
              )}

              {settingsSubTab === 'hs' && isAdmin && adminEmail && (
                <AdminSettingsPanel
                  adminEmail={adminEmail}
                  rules={rules}
                  planningConfig={planningConfig}
                  staffDirectory={staffDirectory}
                  requests={requests}
                  mailQueue={mailQueue}
                  onSaveRules={(nextRules) => updateOfferRules(nextRules, adminEmail)}
                  onSeedDatabase={() => seedPlanningAndStaffDatabase(adminEmail)}
                  onUpsertStaff={(input, existingId) =>
                    upsertStaffMember(input, adminEmail, existingId)
                  }
                  onDeleteStaff={(staffId) => deleteStaffMember(staffId)}
                  onForgiveNoShows={(employeeKey) =>
                    forgiveEmployeeNoShows(employeeKey, adminEmail)
                  }
                />
              )}
            </div>
          )}
          </div>
        </main>
      </div>

      {/* Bulle flottante d'engagement (2h après validation admin, côté Collaborateur) */}
      {!isAdmin && (
        <EngagementBubble
          pendingEngagements={pendingEngagements}
          onOpenEngagement={(req) => setEngagementTarget(req)}
        />
      )}

      {/* Navigation mobile flottante Liquid Glass */}
      <MobileTabBar
        activeView={activeView}
        isAdmin={hasAnyAdmin}
        openOffersCount={openOffersCount}
        pendingCandidaciesCount={pendingCandidaciesCount}
        onSelectPlanning={() => setActiveView('planning')}
        onSelectTracking={() => setActiveView('tracking')}
        onSelectOffers={() => setActiveView('offers')}
        onSelectAdminStats={() => {
          if (hasAnyAdmin) setActiveView('admin_stats');
        }}
        onSelectAdminOrLogin={() => {
          if (hasAnyAdmin) setActiveView('admin');
          else setLoginOpen(true);
        }}
        onSelectAdminOffers={() => {
          if (hasAnyAdmin) setActiveView('admin_offers');
        }}
        onSelectSettings={() => {
          if (hasAnyAdmin) setActiveView('settings');
        }}
      />

      {/* Modales natives accessibles (<dialog>) */}
      <OfferApplyDialog
        offer={applyTargetOffer}
        lastProfile={lastProfile}
        requests={requests}
        applications={applications}
        rules={rules}
        planningConfig={planningConfig}
        staffDirectory={staffDirectory}
        onClose={() => setApplyTargetOffer(null)}
        onSubmitApplication={async (input) => {
          const res = await applyToOvertimeOffer(input.offer, {
            nom: input.nom,
            prenom: input.prenom,
            corpsMetier: input.corpsMetier,
            service: input.service,
            comment: input.comment
          });
          pinTrackedApplicationId(res.id);
          pushToast(
            `Candidature envoyée (${input.corpsMetier})`,
            `Votre candidature pour « ${input.offer.title} » (${input.offer.refCode}) a bien été transmise à l’Admin.`,
            'success'
          );
          return { applicationId: res.id, refCode: input.offer.refCode };
        }}
        onSuccessSavedProfile={(profile) => saveEmployeeProfile(profile)}
      />

      <EngagementDialog
        request={engagementTarget}
        onClose={() => setEngagementTarget(null)}
        onConfirmSign={async (req, signerName, sigData) => {
          await signOvertimeEngagement(req, signerName, sigData);
          pinTrackedId(req.id);
          pushToast(
            'Engagement signé',
            `Votre signature pour le créneau ${req.refCode} a été enregistrée.`,
            'success'
          );
        }}
      />

      <RevalidationDialog
        target={revalTarget}
        adminEmail={adminEmail}
        onClose={() => setRevalTarget(null)}
        onSuccess={(msg) => pushToast('Revalidation enregistrée', msg, 'success')}
      />

      <AdminDecisionDialog
        target={adminActionTarget}
        adminEmail={adminEmail}
        onClose={() => setAdminActionTarget(null)}
        onCompleted={(msg) => pushToast('Décision enregistrée', msg, 'info')}
      />

      <AdminLoginDialog
        open={loginOpen}
        onClose={() => setLoginOpen(false)}
        onAuthenticated={() => {
          setActiveView('admin_offers');
          pushToast(
            'Espace Admin déverrouillé',
            'Vous pouvez déposer des créneaux, retenir des candidats, revalider les heures, paramétrer l’annuaire et exporter vers Octime.',
            'success'
          );
        }}
      />

      <AdminPasswordDialog
        open={passwordModalOpen}
        adminEmail={adminEmail}
        onClose={() => setPasswordModalOpen(false)}
        onUpdated={(msg) => pushToast('Mot de passe mis à jour', msg, 'success')}
      />

      <NotificationCenterDialog
        open={notifOpen}
        isAdmin={isAdmin}
        adminNotifications={adminNotifs}
        employeeNotifications={relevantEmployeeNotifs}
        soundEnabled={soundEnabled}
        onToggleSound={() => setSoundEnabled((prev) => !prev)}
        onClose={() => setNotifOpen(false)}
        onSelectNotificationTarget={jumpToRequest}
      />
    </>
  );
}

export default App;
