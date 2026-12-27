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
import { AdminStatsView } from './planning/components/AdminStatsView';
import { SharePointSheet } from './planning/components/SharePointSheet';
import { DEFAULT_SHIFT_RULES } from './planning/data/defaultConfig';
import { generateDemoPlanning } from './planning/data/demoPlanning';
import { applySixWeekEquity } from './planning/services/equityEngine';
import { generateSampleWorkbook, parseWorkbookArrayBuffer } from './planning/services/excelParser';
import {
  onFirebaseAdminChanged,
  publishDatasetToCloud,
  signInFirebaseAdmin,
  signOutFirebaseAdmin,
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
  signInMicrosoft365,
  signOutMicrosoft365
} from './planning/services/sharepointClient';
import {
  clearCachedDataset,
  loadActiveSourceId,
  loadAzureConfig,
  loadCachedDataset,
  loadEquityEnabled,
  loadLiveSyncEnabled,
  loadMappingConfig,
  loadPinnedProId,
  loadShiftRules,
  loadSources,
  saveActiveSourceId,
  saveAzureConfig,
  saveCachedDataset,
  saveEquityEnabled,
  saveLiveSyncEnabled,
  saveMappingConfig,
  savePinnedProId,
  saveShiftRules,
  saveSources
} from './planning/services/storage';
import type {
  AzureAuthConfig,
  ParserMappingConfig,
  PlanningDataset,
  SharePointSource,
  ShiftRule
} from './planning/types/planning';
import { getTodayKey } from './planning/utils/dateUtils';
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

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [activeView, setActiveView] = useState<WorkspaceView>('planning');
  const [settingsSubTab, setSettingsSubTab] = useState<'sharepoint' | 'hs'>('sharepoint');
  const [offerDraftPrefill, setOfferDraftPrefill] = useState<OfferDraftPrefill | null>(null);

  // État Planning MAS (SharePoint + Cloud Live planning-mas-sjd)
  const [planningSelectedDate, setPlanningSelectedDate] = useState<string>(() => getTodayKey());
  const [planningSources, setPlanningSources] = useState<SharePointSource[]>(() => loadSources());
  const [activePlanningSourceId, setActivePlanningSourceId] = useState<string>(() => loadActiveSourceId());
  const [azureConfig, setAzureConfig] = useState<AzureAuthConfig>(() => loadAzureConfig());
  const [msalAccountName, setMsalAccountName] = useState<string | null>(null);
  const [shiftRules, setShiftRules] = useState<ShiftRule[]>(() => loadShiftRules());
  const [mappingConfig, setMappingConfig] = useState<ParserMappingConfig>(() => loadMappingConfig());
  const [liveSyncEnabled, setLiveSyncEnabled] = useState<boolean>(() => loadLiveSyncEnabled());
  const [equityEnabled, setEquityEnabled] = useState<boolean>(() => loadEquityEnabled());
  const [planningCloudStatus, setPlanningCloudStatus] = useState<CloudSyncStatus>('connecting');
  const [planningCloudAdminEmail, setPlanningCloudAdminEmail] = useState<string | null>(null);
  const [planningSyncing, setPlanningSyncing] = useState(false);
  const lastAutoSyncRef = useRef<number>(0);

  const [planningDataset, setPlanningDataset] = useState<PlanningDataset>(() => {
    const cached = loadCachedDataset();
    if (cached) return cached;
    return generateDemoPlanning(2027, loadShiftRules());
  });
  const [pinnedProId, setPinnedProId] = useState<string | null>(() => loadPinnedProId());
  const [selectedProId, setSelectedProId] = useState<string | null>(() => {
    const pinned = loadPinnedProId();
    if (pinned) return pinned;
    const cached = loadCachedDataset();
    return cached?.professionals[0]?.id ?? null;
  });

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

  // Garder un pro planning valide sélectionné
  useEffect(() => {
    if (planningDataset.professionals.length === 0) {
      setSelectedProId(null);
      return;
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

  // Écoute temps réel Planning MAS depuis Firestore (planning-mas-sjd)
  useEffect(() => {
    return subscribeToCloudPlanning(
      (cloudDataset) => {
        const withEquity = applySixWeekEquity(cloudDataset, shiftRules, equityEnabled);
        setPlanningDataset(withEquity);
        saveCachedDataset(withEquity);
      },
      (status) => setPlanningCloudStatus(status)
    );
  }, [shiftRules, equityEnabled]);

  const activePlanningSource = useMemo(
    () => planningSources.find((s) => s.id === activePlanningSourceId) ?? planningSources[0],
    [planningSources, activePlanningSourceId]
  );

  const selectedPlanningPro = useMemo(
    () => planningDataset.professionals.find((p) => p.id === selectedProId) ?? null,
    [planningDataset, selectedProId]
  );

  const handleSyncPlanningSource = useCallback(
    async (source: SharePointSource, options?: { silent?: boolean }) => {
      const silent = Boolean(options?.silent);
      if (source.directSyncUrl?.trim()) {
        if (!silent) setPlanningSyncing(true);
        try {
          const { buffer, fileName } = await fetchDirectWorkbookUrl(source.directSyncUrl);
          const parsed = parseWorkbookArrayBuffer(buffer, {
            sourceId: source.id,
            title: `${source.label} (${fileName})`,
            origin: 'sharepoint',
            year: source.year,
            rules: shiftRules,
            mapping: mappingConfig,
            equityEnabled
          });
          setPlanningDataset(parsed);
          saveCachedDataset(parsed);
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
          if (!silent) {
            pushToast(
              'Planning synchronisé',
              `${parsed.professionals.length} pros (${parsed.availableMonths.length} mois).`,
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
        const parsed = parseWorkbookArrayBuffer(buffer, {
          sourceId: source.id,
          title: `${source.label} (${fileName})`,
          origin: 'sharepoint',
          year: source.year,
          rules: shiftRules,
          mapping: mappingConfig,
          equityEnabled
        });
        setPlanningDataset(parsed);
        saveCachedDataset(parsed);
        lastAutoSyncRef.current = Date.now();
        if (planningCloudAdminEmail) {
          try {
            await publishDatasetToCloud(parsed, planningCloudAdminEmail);
          } catch {
            // non bloquant
          }
        }
        if (!silent) {
          pushToast('Planning synchronisé', `${parsed.professionals.length} pros chargés.`, 'success');
        }
      } catch (err) {
        if (!silent) {
          pushToast('Sync Planning impossible', err instanceof Error ? err.message : 'Erreur SharePoint.', 'error');
        }
      } finally {
        if (!silent) setPlanningSyncing(false);
      }
    },
    [azureConfig, shiftRules, mappingConfig, equityEnabled, planningCloudAdminEmail, pushToast]
  );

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

  // Live Auto-Sync SharePoint / Power Automate (60 s + retour onglet)
  useEffect(() => {
    if (!liveSyncEnabled || !activePlanningSource) return;
    const canSilent = Boolean(activePlanningSource.directSyncUrl?.trim()) || Boolean(msalAccountName && azureConfig.clientId.trim());
    if (!canSilent) return;
    const run = (cooldown: number) => {
      if (Date.now() - lastAutoSyncRef.current < cooldown) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void handleSyncPlanningSource(activePlanningSource, { silent: true });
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
  }, [liveSyncEnabled, activePlanningSource, msalAccountName, azureConfig.clientId, handleSyncPlanningSource]);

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
            <PlanningWorkspace
              dataset={planningDataset}
              activeSource={activePlanningSource}
              selectedProId={selectedProId}
              pinnedProId={pinnedProId}
              selectedDate={planningSelectedDate}
              isSyncing={planningSyncing}
              liveSyncActive={liveSyncEnabled && Boolean(activePlanningSource?.directSyncUrl || msalAccountName)}
              isAdmin={hasAnyAdmin}
              overtimeOffers={offers}
              overtimeRequests={requests}
              onSelectPro={(id) => setSelectedProId(id)}
              onTogglePinPro={(id) => {
                const next = pinnedProId === id ? null : id;
                setPinnedProId(next);
                savePinnedProId(next);
                if (next) {
                  setSelectedProId(next);
                  pushToast('Favori mis à jour', 'Épinglé comme « Mon planning ».', 'success');
                }
              }}
              onChangeDate={setPlanningSelectedDate}
              onQuickSync={() => activePlanningSource && handleSyncPlanningSource(activePlanningSource)}
              onGoToOffers={() => setActiveView('offers')}
              onDraftOfferFromAbsence={(draft) => {
                setOfferDraftPrefill(draft);
                setActiveView('admin_offers');
              }}
            />
          )}

          {activeView === 'admin_stats' && hasAnyAdmin && (
            <div className="planning-scope">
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
                    onToggleLiveSync={(en) => {
                      setLiveSyncEnabled(en);
                      saveLiveSyncEnabled(en);
                    }}
                    onToggleEquity={(en) => {
                      setEquityEnabled(en);
                      saveEquityEnabled(en);
                      setPlanningDataset((prev) => applySixWeekEquity(prev, shiftRules, en));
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
                      if (!planningCloudAdminEmail) return;
                      setPlanningSyncing(true);
                      try {
                        const res = await publishDatasetToCloud(planningDataset, planningCloudAdminEmail);
                        pushToast('Planning publié Cloud', `${res.proCount} pros (${res.monthCount} mois).`, 'success');
                      } catch (err) {
                        pushToast('Erreur publication Cloud', err instanceof Error ? err.message : 'Erreur', 'error');
                      } finally {
                        setPlanningSyncing(false);
                      }
                    }}
                    onOpenAdmin={() => setActiveView('admin_stats')}
                    onAddSource={(input) => {
                      const created: SharePointSource = { ...input, id: `sp-${input.year}-${Date.now()}` };
                      const next = [...planningSources, created].sort((a, b) => b.year - a.year);
                      setPlanningSources(next);
                      saveSources(next);
                      setActivePlanningSourceId(created.id);
                      saveActiveSourceId(created.id);
                      pushToast('Source ajoutée', `${created.label} (${created.year})`, 'success');
                    }}
                    onSelectSource={(id) => {
                      setActivePlanningSourceId(id);
                      saveActiveSourceId(id);
                    }}
                    onDeleteSource={(id) => {
                      const next = planningSources.filter((s) => s.id !== id);
                      if (next.length === 0) return;
                      setPlanningSources(next);
                      saveSources(next);
                    }}
                    onUpdateSourceDirectUrl={(sourceId, directSyncUrl) => {
                      const next = planningSources.map((s) =>
                        s.id === sourceId ? { ...s, directSyncUrl: directSyncUrl.trim() || undefined } : s
                      );
                      setPlanningSources(next);
                      saveSources(next);
                      pushToast('Lien direct mis à jour', 'Sauvegardé en local.', 'success');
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
                    onSyncSource={(src) => handleSyncPlanningSource(src)}
                    onImportExcelFile={async (file) => {
                      setPlanningSyncing(true);
                      try {
                        const buf = await file.arrayBuffer();
                        const parsed = parseWorkbookArrayBuffer(buf, {
                          sourceId: `excel-${Date.now()}`,
                          title: file.name,
                          origin: 'excel',
                          year: activePlanningSource?.year ?? 2027,
                          rules: shiftRules,
                          mapping: mappingConfig,
                          equityEnabled
                        });
                        setPlanningDataset(parsed);
                        saveCachedDataset(parsed);
                        setActiveView('planning');
                        pushToast('Excel importé', `${parsed.professionals.length} pros chargés.`, 'success');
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
                      a.download = `Modele_Planning_MAS_${planningDataset.year}.xlsx`;
                      document.body.appendChild(a);
                      a.click();
                      a.remove();
                      URL.revokeObjectURL(url);
                    }}
                    onResetDemo={() => {
                      clearCachedDataset();
                      setPlanningDataset(generateDemoPlanning(2027, shiftRules));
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
