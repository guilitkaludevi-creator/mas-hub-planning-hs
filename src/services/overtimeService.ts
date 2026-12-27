import {
  Timestamp as FirestoreTimestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type FirestoreError,
  type QueryConstraint,
  type Timestamp
} from 'firebase/firestore';
import { db } from './firebase';
import {
  CYCLE_ANCHOR_MONDAY_ISO,
  DEFAULT_ROTATION_TEMPLATES,
  DEFAULT_SHIFT_DEFINITIONS,
  INITIAL_STAFF_DIRECTORY
} from '../data/planningSeed';
import type {
  ActualHoursInput,
  AppNotification,
  ArchiveRecord,
  CorpsMetier,
  EngagementRecord,
  MailQueueItem,
  NewApplicationInput,
  NewOfferInput,
  NoShowRecord,
  OfferApplication,
  OfferRulesConfig,
  OfferStatus,
  OvertimeOffer,
  OvertimeRequest,
  PlanningConfig,
  StaffMember,
  StaffMemberSeed
} from '../types/overtime';
import { getDefaultPlanningConfig } from '../utils/planning';
import {
  DEFAULT_ENGAGEMENT_DEADLINE_HOURS,
  DEFAULT_MAX_NO_SHOWS_BEFORE_BLOCK,
  DEFAULT_MAX_SLOTS_PER_MONTH,
  DEFAULT_MONTHLY_MAX_OVERTIME_HOURS,
  DEFAULT_WEEKLY_MAX_TOTAL_HOURS,
  countActiveNoShows,
  evaluateProEligibility,
  getDefaultOfferRulesConfig
} from '../utils/quota';
import {
  CORPS_METIER_META,
  deriveOfferCorpsFromSelection,
  deriveStatusFromState,
  getOfferEligibleCorps
} from '../utils/status';
import {
  calculateDurationMinutes,
  formatDateFr,
  formatPersonName,
  generateRefCode,
  minutesToDecimalHours,
  minutesToHHMM,
  normalizeEmployeeKey
} from '../utils/time';

const REQUESTS_COL = 'overtimeRequests';
const OFFERS_COL = 'overtimeOffers';
const APPLICATIONS_COL = 'offerApplications';
const NOTIFICATIONS_COL = 'notifications';
const SETTINGS_COL = 'settings';
const OFFER_RULES_DOC_ID = 'offerRules';
const STAFF_COL = 'staffDirectory';
const PLANNING_COL = 'planningConfig';
const PLANNING_DOC_ID = 'rotation2027';
const MAIL_COL = 'mail';

function toMillis(ts: Timestamp | null | undefined): number {
  return ts ? ts.toMillis() : Date.now();
}

function generateOfferRefCode(): string {
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let suffix = '';
  for (let i = 0; i < 4; i++) {
    suffix += chars[Math.floor(Math.random() * chars.length)];
  }
  return `OF-${suffix}`;
}

function parseCorps(raw: unknown): CorpsMetier | 'Autre' {
  if (
    raw === 'AS' ||
    raw === 'IDE' ||
    raw === 'AES' ||
    raw === 'AMP' ||
    raw === 'Educateur'
  ) {
    return raw;
  }
  return 'Autre';
}

function mapRequestDoc(id: string, data: Record<string, unknown>): OvertimeRequest {
  const pre = (data.preValidation as OvertimeRequest['preValidation']) || {
    status: 'pending',
    decidedAt: null,
    adminEmail: null,
    comment: ''
  };
  const emp = (data.employeeRevalidation as OvertimeRequest['employeeRevalidation']) || {
    confirmed: false,
    confirmedAt: null,
    actualDate: String(data.plannedDate || ''),
    actualStartTime: String(data.plannedStartTime || ''),
    actualEndTime: String(data.plannedEndTime || ''),
    actualCrossesMidnight: Boolean(data.plannedCrossesMidnight),
    actualDurationMinutes: Number(data.plannedDurationMinutes || 0),
    actualDurationHours: Number(data.plannedDurationHours || 0),
    comment: ''
  };
  const adm = (data.adminRevalidation as OvertimeRequest['adminRevalidation']) || {
    confirmed: false,
    confirmedAt: null,
    adminEmail: null,
    finalDurationMinutes: Number(data.plannedDurationMinutes || 0),
    finalDurationHours: Number(data.plannedDurationHours || 0),
    comment: ''
  };

  const rawEngagement = data.engagement as EngagementRecord | undefined;
  const engagement: EngagementRecord | null = rawEngagement
    ? {
        status:
          rawEngagement.status === 'signed' || rawEngagement.status === 'expired'
            ? rawEngagement.status
            : 'pending_signature',
        deadlineAt: rawEngagement.deadlineAt || null,
        signedAt: rawEngagement.signedAt || null,
        signerName: String(rawEngagement.signerName || ''),
        signatureData: String(rawEngagement.signatureData || ''),
        acceptedTerms: Boolean(rawEngagement.acceptedTerms)
      }
    : null;

  const rawNoShow = data.noShow as NoShowRecord | undefined;
  const noShow: NoShowRecord | null = rawNoShow
    ? {
        reported: Boolean(rawNoShow.reported),
        reportedAt: rawNoShow.reportedAt || null,
        reportedByEmail: rawNoShow.reportedByEmail || null,
        reason: String(rawNoShow.reason || ''),
        excused: Boolean(rawNoShow.excused),
        excusedAt: rawNoShow.excusedAt || null,
        excusedByEmail: rawNoShow.excusedByEmail || null
      }
    : null;

  const rawArchive = data.archive as ArchiveRecord | undefined;
  const archive: ArchiveRecord | null = rawArchive
    ? {
        archived: Boolean(rawArchive.archived),
        archivedAt: rawArchive.archivedAt || null,
        archivedByEmail: rawArchive.archivedByEmail || null
      }
    : null;

  return {
    id,
    refCode: String(data.refCode || 'HS-0000'),
    nom: String(data.nom || ''),
    prenom: String(data.prenom || ''),
    employeeKey: String(data.employeeKey || ''),
    corpsMetier: parseCorps(data.corpsMetier),
    origin: data.origin === 'admin_offer' ? 'admin_offer' : 'employee_request',
    offerId: typeof data.offerId === 'string' ? data.offerId : null,
    service: String(data.service || ''),
    motif: String(data.motif || ''),
    plannedDate: String(data.plannedDate || ''),
    plannedStartTime: String(data.plannedStartTime || ''),
    plannedEndTime: String(data.plannedEndTime || ''),
    plannedCrossesMidnight: Boolean(data.plannedCrossesMidnight),
    plannedDurationMinutes: Number(data.plannedDurationMinutes || 0),
    plannedDurationHours: Number(data.plannedDurationHours || 0),
    monthKey: String(data.monthKey || ''),
    status:
      data.status === 'no_show'
        ? 'no_show'
        : (data.status as OvertimeRequest['status']) ||
          deriveStatusFromState(pre.status, emp.confirmed, adm.confirmed),
    preValidation: pre,
    employeeRevalidation: emp,
    adminRevalidation: adm,
    engagement,
    noShow,
    archive,
    createdAt: (data.createdAt as Timestamp | null) || null,
    updatedAt: (data.updatedAt as Timestamp | null) || null
  };
}

function sanitizeShiftsWithoutRemovedT(
  rawShifts: unknown
): PlanningConfig['shifts'] {
  const source =
    rawShifts && typeof rawShifts === 'object'
      ? (rawShifts as PlanningConfig['shifts'])
      : DEFAULT_SHIFT_DEFINITIONS;
  const cleaned: PlanningConfig['shifts'] = {};
  Object.entries(source).forEach(([code, def]) => {
    if (code !== 'T' && def) {
      cleaned[code] = def;
    }
  });
  return Object.keys(cleaned).length > 0 ? cleaned : DEFAULT_SHIFT_DEFINITIONS;
}

function mapOfferDoc(id: string, data: Record<string, unknown>): OvertimeOffer {
  const rawCorps = data.corpsMetier;
  const corpsMetier: OvertimeOffer['corpsMetier'] =
    rawCorps === 'AS' ||
    rawCorps === 'IDE' ||
    rawCorps === 'AS_IDE' ||
    rawCorps === 'AES' ||
    rawCorps === 'AMP' ||
    rawCorps === 'Educateur' ||
    rawCorps === 'Multi' ||
    rawCorps === 'Tous'
      ? rawCorps
      : 'AS_IDE';

  const validSingleCorps: CorpsMetier[] = ['AS', 'IDE', 'AES', 'AMP', 'Educateur'];
  const rawTargets = Array.isArray(data.targetCorps)
    ? data.targetCorps.filter(
        (c): c is CorpsMetier =>
          typeof c === 'string' && validSingleCorps.includes(c as CorpsMetier)
      )
    : undefined;

  return {
    id,
    refCode: String(data.refCode || 'OF-0000'),
    title: String(data.title || ''),
    corpsMetier,
    targetCorps: rawTargets && rawTargets.length > 0 ? rawTargets : undefined,
    service: String(data.service || 'Général'),
    description: String(data.description || ''),
    date: String(data.date || ''),
    startTime: String(data.startTime || ''),
    endTime: String(data.endTime || ''),
    crossesMidnight: Boolean(data.crossesMidnight),
    durationMinutes: Number(data.durationMinutes || 0),
    durationHours: Number(data.durationHours || 0),
    spotsCount: Number(data.spotsCount || 1),
    filledCount: Number(data.filledCount || 0),
    status: data.status === 'filled' || data.status === 'closed' ? data.status : 'open',
    archived: Boolean(data.archived),
    createdByEmail: String(data.createdByEmail || ''),
    createdAt: (data.createdAt as Timestamp | null) || null,
    updatedAt: (data.updatedAt as Timestamp | null) || null
  };
}

function mapApplicationDoc(id: string, data: Record<string, unknown>): OfferApplication {
  return {
    id,
    offerId: String(data.offerId || ''),
    offerRefCode: String(data.offerRefCode || ''),
    nom: String(data.nom || ''),
    prenom: String(data.prenom || ''),
    employeeKey: String(data.employeeKey || ''),
    corpsMetier:
      data.corpsMetier === 'IDE' ||
      data.corpsMetier === 'AES' ||
      data.corpsMetier === 'AMP' ||
      data.corpsMetier === 'Educateur'
        ? data.corpsMetier
        : 'AS',
    service: String(data.service || ''),
    comment: String(data.comment || ''),
    status:
      data.status === 'accepted' || data.status === 'rejected' ? data.status : 'pending',
    createdRequestId:
      typeof data.createdRequestId === 'string' ? data.createdRequestId : null,
    decidedByEmail: typeof data.decidedByEmail === 'string' ? data.decidedByEmail : null,
    decidedAt: (data.decidedAt as Timestamp | null) || null,
    createdAt: (data.createdAt as Timestamp | null) || null
  };
}

function mapRulesData(data: Record<string, unknown> | undefined): OfferRulesConfig {
  const defaults = getDefaultOfferRulesConfig();
  if (!data) return defaults;
  const maxSlots = Number(data.maxSlotsPerMonth);
  const weeklyMax = Number(data.weeklyMaxTotalHours);
  const monthlyOtMax = Number(data.monthlyMaxOvertimeHours);
  const deadlineH = Number(data.engagementDeadlineHours);
  const maxNoShows = Number(data.maxNoShowsBeforeBlock);

  return {
    maxSlotsPerMonth:
      Number.isInteger(maxSlots) && maxSlots >= 1 && maxSlots <= 31
        ? maxSlots
        : DEFAULT_MAX_SLOTS_PER_MONTH,
    weeklyMaxTotalHours:
      Number.isFinite(weeklyMax) && weeklyMax >= 20 && weeklyMax <= 80
        ? weeklyMax
        : DEFAULT_WEEKLY_MAX_TOTAL_HOURS,
    monthlyMaxOvertimeHours:
      Number.isFinite(monthlyOtMax) && monthlyOtMax >= 0 && monthlyOtMax <= 200
        ? monthlyOtMax
        : DEFAULT_MONTHLY_MAX_OVERTIME_HOURS,
    engagementDeadlineHours:
      Number.isFinite(deadlineH) && deadlineH >= 0.5 && deadlineH <= 48
        ? deadlineH
        : DEFAULT_ENGAGEMENT_DEADLINE_HOURS,
    maxNoShowsBeforeBlock:
      Number.isInteger(maxNoShows) && maxNoShows >= 1 && maxNoShows <= 20
        ? maxNoShows
        : DEFAULT_MAX_NO_SHOWS_BEFORE_BLOCK,
    emailWebhookUrl: typeof data.emailWebhookUrl === 'string' ? data.emailWebhookUrl : '',
    updatedByEmail: typeof data.updatedByEmail === 'string' ? data.updatedByEmail : null,
    updatedAt: (data.updatedAt as Timestamp | null) || null
  };
}

function mapStaffDoc(id: string, data: Record<string, unknown>): StaffMember {
  return {
    id,
    employeeKey: String(data.employeeKey || id),
    nom: String(data.nom || ''),
    prenom: String(data.prenom || ''),
    email: String(data.email || ''),
    corpsMetier: parseCorps(data.corpsMetier),
    fonctionRaw: String(data.fonctionRaw || ''),
    service: String(data.service || 'MAS'),
    rotationLineId: typeof data.rotationLineId === 'string' ? data.rotationLineId : null,
    pauseGroup: data.pauseGroup === 'A' || data.pauseGroup === 'B' ? data.pauseGroup : null,
    active: data.active !== false,
    note: String(data.note || ''),
    createdAt: (data.createdAt as Timestamp | null) || null,
    updatedAt: (data.updatedAt as Timestamp | null) || null
  };
}

function buildMailPayload(params: {
  to: string[];
  subject: string;
  text: string;
  html: string;
  eventType: string;
  targetRefCode: string;
}) {
  return {
    to: params.to,
    message: {
      subject: params.subject,
      text: params.text,
      html: params.html
    },
    eventType: params.eventType,
    targetRefCode: params.targetRefCode,
    deliveryState: 'QUEUED',
    createdAt: serverTimestamp()
  };
}

async function relayWebhookIfConfigured(
  webhookUrl: string,
  mailDocId: string,
  payload: ReturnType<typeof buildMailPayload>
): Promise<void> {
  if (!webhookUrl || !webhookUrl.startsWith('https://')) return;
  try {
    const resp = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        to: payload.to,
        subject: payload.message.subject,
        text: payload.message.text,
        html: payload.message.html,
        eventType: payload.eventType,
        targetRefCode: payload.targetRefCode
      })
    });
    if (resp.ok) {
      await updateDoc(doc(db, MAIL_COL, mailDocId), {
        deliveryState: 'SENT_WEBHOOK'
      }).catch(() => undefined);
    }
  } catch {
    // Non bloquant : l'e-mail reste en file QUEUED pour Firebase Cloud Functions / Trigger Email
  }
}

async function lookupStaffMemberByKey(employeeKey: string): Promise<StaffMemberSeed | null> {
  try {
    const snap = await getDocs(
      query(collection(db, STAFF_COL), where('employeeKey', '==', employeeKey))
    );
    if (!snap.empty) {
      return mapStaffDoc(snap.docs[0].id, snap.docs[0].data());
    }
  } catch {
    // Fallback sur les données de référence si non encore synchronisées
  }
  return INITIAL_STAFF_DIRECTORY.find((s) => s.employeeKey === employeeKey) || null;
}

async function fetchOfferRules(): Promise<OfferRulesConfig> {
  try {
    const snap = await getDoc(doc(db, SETTINGS_COL, OFFER_RULES_DOC_ID));
    return mapRulesData(snap.exists() ? snap.data() : undefined);
  } catch {
    return getDefaultOfferRulesConfig();
  }
}

async function fetchPlanningConfig(): Promise<PlanningConfig> {
  try {
    const snap = await getDoc(doc(db, PLANNING_COL, PLANNING_DOC_ID));
    if (!snap.exists()) return getDefaultPlanningConfig();
    const data = snap.data();
    return {
      anchorMondayIso: String(data.anchorMondayIso || CYCLE_ANCHOR_MONDAY_ISO),
      shifts: sanitizeShiftsWithoutRemovedT(data.shifts),
      rotations: (data.rotations as PlanningConfig['rotations']) || DEFAULT_ROTATION_TEMPLATES,
      updatedAt: (data.updatedAt as Timestamp | null) || null,
      updatedByEmail: typeof data.updatedByEmail === 'string' ? data.updatedByEmail : null
    };
  } catch {
    return getDefaultPlanningConfig();
  }
}

export function subscribeOvertimeRequests(
  onData: (items: OvertimeRequest[]) => void,
  onError: (error: FirestoreError) => void
): () => void {
  return onSnapshot(
    collection(db, REQUESTS_COL),
    (snapshot) => {
      const list = snapshot.docs.map((d) => mapRequestDoc(d.id, d.data()));
      list.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
      onData(list);
    },
    onError
  );
}

export function subscribeOvertimeOffers(
  onData: (items: OvertimeOffer[]) => void,
  onError: (error: FirestoreError) => void
): () => void {
  return onSnapshot(
    collection(db, OFFERS_COL),
    (snapshot) => {
      const list = snapshot.docs.map((d) => mapOfferDoc(d.id, d.data()));
      list.sort((a, b) => {
        if (a.status === 'open' && b.status !== 'open') return -1;
        if (a.status !== 'open' && b.status === 'open') return 1;
        const dateCmp = a.date.localeCompare(b.date);
        if (dateCmp !== 0) return dateCmp;
        return toMillis(b.createdAt) - toMillis(a.createdAt);
      });
      onData(list);
    },
    onError
  );
}

export function subscribeOfferApplications(
  onData: (items: OfferApplication[]) => void,
  onError: (error: FirestoreError) => void
): () => void {
  return onSnapshot(
    collection(db, APPLICATIONS_COL),
    (snapshot) => {
      const list = snapshot.docs.map((d) => mapApplicationDoc(d.id, d.data()));
      list.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
      onData(list);
    },
    onError
  );
}

export function subscribeOfferRules(
  onData: (config: OfferRulesConfig) => void,
  onError: (error: FirestoreError) => void
): () => void {
  const ref = doc(db, SETTINGS_COL, OFFER_RULES_DOC_ID);
  return onSnapshot(
    ref,
    (snapshot) => {
      onData(mapRulesData(snapshot.exists() ? snapshot.data() : undefined));
    },
    onError
  );
}

export async function updateOfferRules(
  nextRules: {
    maxSlotsPerMonth: number;
    weeklyMaxTotalHours?: number;
    monthlyMaxOvertimeHours?: number;
    engagementDeadlineHours?: number;
    maxNoShowsBeforeBlock?: number;
    emailWebhookUrl?: string;
  },
  adminEmail: string
): Promise<void> {
  const current = await fetchOfferRules();
  const cleanLimit = Math.floor(Number(nextRules.maxSlotsPerMonth));
  if (!Number.isInteger(cleanLimit) || cleanLimit < 1 || cleanLimit > 31) {
    throw new Error('La limite mensuelle doit être un entier compris entre 1 et 31.');
  }
  const weeklyMax = Number(
    nextRules.weeklyMaxTotalHours ?? current.weeklyMaxTotalHours
  );
  const monthlyOt = Number(
    nextRules.monthlyMaxOvertimeHours ?? current.monthlyMaxOvertimeHours
  );
  const deadlineH = Number(
    nextRules.engagementDeadlineHours ?? current.engagementDeadlineHours
  );
  const maxNoShows = Math.floor(
    Number(nextRules.maxNoShowsBeforeBlock ?? current.maxNoShowsBeforeBlock)
  );
  const webhook = String(
    nextRules.emailWebhookUrl !== undefined
      ? nextRules.emailWebhookUrl
      : current.emailWebhookUrl
  ).trim();

  await setDoc(doc(db, SETTINGS_COL, OFFER_RULES_DOC_ID), {
    maxSlotsPerMonth: cleanLimit,
    weeklyMaxTotalHours: Math.max(20, Math.min(80, weeklyMax)),
    monthlyMaxOvertimeHours: Math.max(0, Math.min(200, monthlyOt)),
    engagementDeadlineHours: Math.max(0.5, Math.min(48, deadlineH)),
    maxNoShowsBeforeBlock: Math.max(1, Math.min(20, maxNoShows)),
    emailWebhookUrl: webhook,
    updatedByEmail: adminEmail,
    updatedAt: serverTimestamp()
  });
}

export function subscribeStaffDirectory(
  onData: (items: StaffMember[]) => void,
  onError: (error: FirestoreError) => void
): () => void {
  return onSnapshot(
    collection(db, STAFF_COL),
    (snapshot) => {
      const list = snapshot.docs.map((d) => mapStaffDoc(d.id, d.data()));
      list.sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
      onData(list);
    },
    onError
  );
}

export function subscribePlanningConfig(
  onData: (config: PlanningConfig) => void,
  onError: (error: FirestoreError) => void
): () => void {
  return onSnapshot(
    doc(db, PLANNING_COL, PLANNING_DOC_ID),
    (snapshot) => {
      if (!snapshot.exists()) {
        onData(getDefaultPlanningConfig());
        return;
      }
      const data = snapshot.data();
      onData({
        anchorMondayIso: String(data.anchorMondayIso || CYCLE_ANCHOR_MONDAY_ISO),
        shifts: sanitizeShiftsWithoutRemovedT(data.shifts),
        rotations:
          (data.rotations as PlanningConfig['rotations']) || DEFAULT_ROTATION_TEMPLATES,
        updatedAt: (data.updatedAt as Timestamp | null) || null,
        updatedByEmail:
          typeof data.updatedByEmail === 'string' ? data.updatedByEmail : null
      });
    },
    onError
  );
}

export function subscribeMailQueue(
  onData: (items: MailQueueItem[]) => void,
  onError: (error: FirestoreError) => void
): () => void {
  return onSnapshot(
    collection(db, MAIL_COL),
    (snapshot) => {
      const list: MailQueueItem[] = snapshot.docs.map((d) => {
        const data = d.data();
        const msg = (data.message as MailQueueItem['message']) || {
          subject: '',
          text: '',
          html: ''
        };
        return {
          id: d.id,
          to: Array.isArray(data.to) ? data.to.map(String) : [],
          message: {
            subject: String(msg.subject || ''),
            text: String(msg.text || ''),
            html: String(msg.html || '')
          },
          eventType: String(data.eventType || ''),
          targetRefCode: String(data.targetRefCode || ''),
          deliveryState: String(data.deliveryState || 'QUEUED'),
          createdAt: (data.createdAt as Timestamp | null) || null
        };
      });
      list.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
      onData(list);
    },
    onError
  );
}

export async function upsertStaffMember(
  input: Omit<StaffMemberSeed, 'employeeKey'>,
  adminEmail: string,
  existingId?: string
): Promise<string> {
  const cleanNom = input.nom.trim().toUpperCase();
  const cleanPrenom = input.prenom.trim();
  const employeeKey = normalizeEmployeeKey(cleanPrenom, cleanNom);
  if (cleanNom.length < 2 || cleanPrenom.length < 2) {
    throw new Error('Nom et prénom doivent contenir au moins 2 caractères.');
  }
  const docId = existingId || employeeKey.replace(/[^a-z0-9]+/g, '_');
  const ref = doc(db, STAFF_COL, docId);
  const existing = await getDoc(ref);

  await setDoc(ref, {
    employeeKey,
    nom: cleanNom,
    prenom: cleanPrenom,
    email: input.email.trim().toLowerCase(),
    corpsMetier: input.corpsMetier,
    fonctionRaw: input.fonctionRaw.trim() || input.corpsMetier,
    service: input.service.trim() || 'MAS',
    rotationLineId: input.rotationLineId || null,
    pauseGroup: input.pauseGroup || null,
    active: input.active,
    note: input.note.trim(),
    createdAt: existing.exists()
      ? (existing.data().createdAt as Timestamp) || serverTimestamp()
      : serverTimestamp(),
    updatedAt: serverTimestamp(),
    updatedByEmail: adminEmail
  });
  return docId;
}

export async function deleteStaffMember(staffId: string): Promise<void> {
  await deleteDoc(doc(db, STAFF_COL, staffId));
}

export async function savePlanningConfig(
  config: Omit<PlanningConfig, 'updatedAt' | 'updatedByEmail'>,
  adminEmail: string
): Promise<void> {
  await setDoc(doc(db, PLANNING_COL, PLANNING_DOC_ID), {
    anchorMondayIso: config.anchorMondayIso,
    shifts: config.shifts,
    rotations: config.rotations,
    updatedByEmail: adminEmail,
    updatedAt: serverTimestamp()
  });
}

export async function seedPlanningAndStaffDatabase(
  adminEmail: string
): Promise<{ importedStaff: number }> {
  // 1. Sauvegarder la configuration du roulement 6 semaines + horaires
  await savePlanningConfig(
    {
      anchorMondayIso: CYCLE_ANCHOR_MONDAY_ISO,
      shifts: DEFAULT_SHIFT_DEFINITIONS,
      rotations: DEFAULT_ROTATION_TEMPLATES
    },
    adminEmail
  );

  // 2. Importer les pros manquants de l'annuaire NetVie NetSoins sans écraser les ajouts manuels
  const existingSnap = await getDocs(collection(db, STAFF_COL));
  const existingKeys = new Set(
    existingSnap.docs.map((d) => String(d.data().employeeKey || d.id))
  );

  const missing = INITIAL_STAFF_DIRECTORY.filter(
    (s) => !existingKeys.has(s.employeeKey)
  );

  for (let offset = 0; offset < missing.length; offset += 400) {
    const batch = writeBatch(db);
    missing.slice(offset, offset + 400).forEach((member) => {
      const docId = member.employeeKey.replace(/[^a-z0-9]+/g, '_');
      batch.set(doc(db, STAFF_COL, docId), {
        ...member,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        updatedByEmail: adminEmail
      });
    });
    await batch.commit();
  }

  return { importedStaff: missing.length };
}

export function subscribeNotifications(
  role: 'admin' | 'employee',
  onData: (items: AppNotification[]) => void,
  onError: (error: FirestoreError) => void
): () => void {
  const q = query(collection(db, NOTIFICATIONS_COL), where('recipientRole', '==', role));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: AppNotification[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          recipientRole: data.recipientRole === 'admin' ? 'admin' : 'employee',
          targetRequestId: String(data.targetRequestId || ''),
          targetRefCode: String(data.targetRefCode || ''),
          employeeKey: String(data.employeeKey || ''),
          employeeDisplayName: String(data.employeeDisplayName || ''),
          eventType: data.eventType,
          title: String(data.title || ''),
          message: String(data.message || ''),
          isRead: Boolean(data.isRead),
          createdAt: (data.createdAt as Timestamp | null) || null,
          readAt: (data.readAt as Timestamp | null) || null
        };
      });
      list.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
      onData(list);
    },
    onError
  );
}

export async function submitPreValidation(
  req: OvertimeRequest,
  approved: boolean,
  adminEmail: string,
  comment: string
): Promise<void> {
  const nextPreStatus = approved ? 'approved' : 'rejected';
  const nextStatus = deriveStatusFromState(
    nextPreStatus,
    approved ? req.employeeRevalidation.confirmed : false,
    approved ? req.adminRevalidation.confirmed : false
  );
  const displayName = formatPersonName(req.prenom, req.nom);

  const reqRef = doc(db, REQUESTS_COL, req.id);
  const notifRef = doc(collection(db, NOTIFICATIONS_COL));
  const batch = writeBatch(db);

  batch.update(reqRef, {
    status: nextStatus,
    preValidation: {
      status: nextPreStatus,
      decidedAt: serverTimestamp(),
      adminEmail,
      comment: comment.trim()
    },
    updatedAt: serverTimestamp()
  });

  batch.set(notifRef, {
    recipientRole: 'employee',
    targetRequestId: req.id,
    targetRefCode: req.refCode,
    employeeKey: req.employeeKey,
    employeeDisplayName: displayName,
    eventType: approved ? 'REQUEST_PREAPPROVED' : 'REQUEST_REJECTED',
    title: approved
      ? `Créneau validé · ${req.refCode}`
      : `Créneau non retenu · ${req.refCode}`,
    message: approved
      ? `Votre créneau du ${formatDateFr(req.plannedDate)} (${req.plannedStartTime}–${req.plannedEndTime}) est autorisé.`
      : `Créneau du ${formatDateFr(req.plannedDate)} non retenu${comment.trim() ? ` : ${comment.trim()}` : '.'}`,
    isRead: false,
    createdAt: serverTimestamp(),
    readAt: null
  });

  await batch.commit();
}

export async function signOvertimeEngagement(
  req: OvertimeRequest,
  signerName: string,
  signatureData: string
): Promise<void> {
  if (!req.engagement || req.engagement.status !== 'pending_signature') {
    throw new Error('Cet engagement n’est plus en attente de signature.');
  }
  const deadlineMs = req.engagement.deadlineAt ? req.engagement.deadlineAt.toMillis() : null;
  if (deadlineMs !== null && Date.now() > deadlineMs) {
    throw new Error(
      'Le délai de 2 heures pour signer votre engagement est expiré. Contactez l’administrateur.'
    );
  }
  const cleanSigner = signerName.trim();
  if (cleanSigner.length < 2) {
    throw new Error('Veuillez saisir votre nom et prénom.');
  }
  if (!signatureData || signatureData.trim().length < 2) {
    throw new Error('Veuillez apposer votre signature.');
  }

  const displayName = formatPersonName(req.prenom, req.nom);
  const reqRef = doc(db, REQUESTS_COL, req.id);
  const notifRef = doc(collection(db, NOTIFICATIONS_COL));
  const batch = writeBatch(db);

  batch.update(reqRef, {
    engagement: {
      status: 'signed',
      deadlineAt: req.engagement.deadlineAt,
      signedAt: serverTimestamp(),
      signerName: cleanSigner,
      signatureData: signatureData.slice(0, 24000),
      acceptedTerms: true
    },
    updatedAt: serverTimestamp()
  });

  batch.set(notifRef, {
    recipientRole: 'admin',
    targetRequestId: req.id,
    targetRefCode: req.refCode,
    employeeKey: req.employeeKey,
    employeeDisplayName: displayName,
    eventType: 'ENGAGEMENT_SIGNED',
    title: `Engagement signé · ${displayName} (${req.refCode})`,
    message: `${displayName} a signé son engagement pour le créneau du ${formatDateFr(req.plannedDate)} (${req.plannedStartTime}–${req.plannedEndTime}).`,
    isRead: false,
    createdAt: serverTimestamp(),
    readAt: null
  });

  // File d'envoi mail confirmation de signature
  const [staffMember, rules] = await Promise.all([
    lookupStaffMemberByKey(req.employeeKey),
    fetchOfferRules()
  ]);
  const recipients = staffMember?.email ? [staffMember.email] : [];
  let mailId: string | null = null;
  let mailPayload: ReturnType<typeof buildMailPayload> | null = null;

  if (recipients.length > 0) {
    const mailRef = doc(collection(db, MAIL_COL));
    mailId = mailRef.id;
    mailPayload = buildMailPayload({
      to: recipients,
      subject: `[ChronoGlace] Engagement confirmé — ${req.refCode} (${formatDateFr(req.plannedDate)})`,
      text: `Bonjour ${displayName},\n\nVotre engagement pour le créneau ${req.refCode} du ${formatDateFr(req.plannedDate)} (${req.plannedStartTime}–${req.plannedEndTime}) a bien été enregistré.\n\nRappel : toute heure prise et validée vous engage à la réaliser. En cas d'empêchement, contactez impérativement le responsable.\n\nChronoGlace`,
      html: `<p>Bonjour <strong>${displayName}</strong>,</p><p>Votre engagement pour le créneau <strong>${req.refCode}</strong> du <strong>${formatDateFr(req.plannedDate)}</strong> (${req.plannedStartTime}–${req.plannedEndTime}) a bien été enregistré.</p><p><em>Rappel : toute heure prise et validée vous engage à la réaliser. Pour toute annulation, contactez impérativement votre responsable.</em></p>`,
      eventType: 'ENGAGEMENT_SIGNED',
      targetRefCode: req.refCode
    });
    batch.set(mailRef, mailPayload);
  }

  await batch.commit();
  if (mailId && mailPayload) {
    relayWebhookIfConfigured(rules.emailWebhookUrl, mailId, mailPayload).catch(() => undefined);
  }
}

export async function reportNoShow(
  req: OvertimeRequest,
  adminEmail: string,
  reason: string
): Promise<void> {
  const displayName = formatPersonName(req.prenom, req.nom);
  const reqRef = doc(db, REQUESTS_COL, req.id);
  const notifRef = doc(collection(db, NOTIFICATIONS_COL));
  const batch = writeBatch(db);

  batch.update(reqRef, {
    status: 'no_show',
    noShow: {
      reported: true,
      reportedAt: serverTimestamp(),
      reportedByEmail: adminEmail,
      reason: reason.trim() || 'Non-présentation constatée sur le créneau attribué.',
      excused: false,
      excusedAt: null,
      excusedByEmail: null
    },
    updatedAt: serverTimestamp()
  });

  const [rules, empReqSnap, staffMember] = await Promise.all([
    fetchOfferRules(),
    getDocs(query(collection(db, REQUESTS_COL), where('employeeKey', '==', req.employeeKey))),
    lookupStaffMemberByKey(req.employeeKey)
  ]);

  const existingRequests = empReqSnap.docs.map((d) => mapRequestDoc(d.id, d.data()));
  const nextNoShowCount =
    countActiveNoShows(
      existingRequests.filter((r) => r.id !== req.id),
      req.employeeKey
    ) + 1;

  batch.set(notifRef, {
    recipientRole: 'employee',
    targetRequestId: req.id,
    targetRefCode: req.refCode,
    employeeKey: req.employeeKey,
    employeeDisplayName: displayName,
    eventType: 'NO_SHOW_REPORTED',
    title: `Non-présentation signalée · ${req.refCode}`,
    message: `Absence signalée pour ${formatDateFr(req.plannedDate)} (${req.plannedStartTime}–${req.plannedEndTime}). Total : ${nextNoShowCount}/${rules.maxNoShowsBeforeBlock} avant blocage.${nextNoShowCount >= rules.maxNoShowsBeforeBlock ? ' Vos candidatures sont désormais bloquées.' : ''}`,
    isRead: false,
    createdAt: serverTimestamp(),
    readAt: null
  });

  let mailId: string | null = null;
  let mailPayload: ReturnType<typeof buildMailPayload> | null = null;
  if (staffMember?.email) {
    const mailRef = doc(collection(db, MAIL_COL));
    mailId = mailRef.id;
    mailPayload = buildMailPayload({
      to: [staffMember.email],
      subject: `[ChronoGlace] Non-présentation signalée — ${req.refCode}`,
      text: `Bonjour ${displayName},\n\nUne non-présentation a été signalée sur votre créneau ${req.refCode} du ${formatDateFr(req.plannedDate)}.\nCompteur : ${nextNoShowCount}/${rules.maxNoShowsBeforeBlock}.${nextNoShowCount >= rules.maxNoShowsBeforeBlock ? '\nVotre accès aux candidatures d’heures sup est bloqué. Contactez votre responsable.' : ''}`,
      html: `<p>Bonjour <strong>${displayName}</strong>,</p><p>Une non-présentation a été signalée sur le créneau <strong>${req.refCode}</strong> du <strong>${formatDateFr(req.plannedDate)}</strong>.</p><p>Compteur : <strong>${nextNoShowCount}/${rules.maxNoShowsBeforeBlock}</strong>.</p>${nextNoShowCount >= rules.maxNoShowsBeforeBlock ? '<p style="color:#be123c"><strong>Seuil atteint : vos candidatures sont bloquées. Merci de contacter le responsable.</strong></p>' : ''}`,
      eventType: 'NO_SHOW_REPORTED',
      targetRefCode: req.refCode
    });
    batch.set(mailRef, mailPayload);
  }

  await batch.commit();
  if (mailId && mailPayload) {
    relayWebhookIfConfigured(rules.emailWebhookUrl, mailId, mailPayload).catch(() => undefined);
  }
}

export async function forgiveEmployeeNoShows(
  employeeKey: string,
  adminEmail: string
): Promise<number> {
  const snap = await getDocs(
    query(collection(db, REQUESTS_COL), where('employeeKey', '==', employeeKey))
  );
  const toExcuse = snap.docs.filter((d) => {
    const req = mapRequestDoc(d.id, d.data());
    return req.status === 'no_show' && !req.noShow?.excused;
  });
  if (toExcuse.length === 0) return 0;

  const batch = writeBatch(db);
  toExcuse.forEach((d) => {
    const req = mapRequestDoc(d.id, d.data());
    batch.update(d.ref, {
      noShow: {
        reported: true,
        reportedAt: req.noShow?.reportedAt || serverTimestamp(),
        reportedByEmail: req.noShow?.reportedByEmail || adminEmail,
        reason: req.noShow?.reason || '',
        excused: true,
        excusedAt: serverTimestamp(),
        excusedByEmail: adminEmail
      },
      updatedAt: serverTimestamp()
    });
  });
  await batch.commit();
  return toExcuse.length;
}

export async function releaseExpiredEngagementSlot(
  req: OvertimeRequest,
  adminEmail: string
): Promise<void> {
  const displayName = formatPersonName(req.prenom, req.nom);
  const reqRef = doc(db, REQUESTS_COL, req.id);
  const notifRef = doc(collection(db, NOTIFICATIONS_COL));

  await runTransaction(db, async (tx) => {
    const offerSnap = req.offerId
      ? await tx.get(doc(db, OFFERS_COL, req.offerId))
      : null;

    tx.update(reqRef, {
      status: 'rejected',
      engagement: {
        status: 'expired',
        deadlineAt: req.engagement?.deadlineAt || serverTimestamp(),
        signedAt: null,
        signerName: '',
        signatureData: '',
        acceptedTerms: false
      },
      preValidation: {
        ...req.preValidation,
        status: 'rejected',
        decidedAt: serverTimestamp(),
        adminEmail,
        comment: 'Engagement non signé dans le délai imparti (2h) — créneau libéré.'
      },
      updatedAt: serverTimestamp()
    });

    if (offerSnap && offerSnap.exists()) {
      const oData = offerSnap.data();
      const prevFilled = Number(oData.filledCount || 0);
      const nextFilled = Math.max(0, prevFilled - 1);
      tx.update(offerSnap.ref, {
        filledCount: nextFilled,
        status: 'open',
        updatedAt: serverTimestamp()
      });
    }

    tx.set(notifRef, {
      recipientRole: 'employee',
      targetRequestId: req.id,
      targetRefCode: req.refCode,
      employeeKey: req.employeeKey,
      employeeDisplayName: displayName,
      eventType: 'ENGAGEMENT_EXPIRED',
      title: `Délai 2h expiré · ${req.refCode}`,
      message: `L’engagement pour le créneau du ${formatDateFr(req.plannedDate)} n’ayant pas été signé dans les 2h, le créneau a été remis à disposition.`,
      isRead: false,
      createdAt: serverTimestamp(),
      readAt: null
    });
  });
}

export async function submitEmployeeRevalidation(
  req: OvertimeRequest,
  actualInput: ActualHoursInput
): Promise<void> {
  const actualDurationMinutes = calculateDurationMinutes(
    actualInput.actualStartTime,
    actualInput.actualEndTime,
    actualInput.actualCrossesMidnight
  );

  if (actualDurationMinutes <= 0) {
    throw new Error('La durée effectuée doit être strictement supérieure à 0 minute.');
  }

  const actualDurationHours = minutesToDecimalHours(actualDurationMinutes);
  const nextStatus = deriveStatusFromState('approved', true, req.adminRevalidation.confirmed);
  const displayName = formatPersonName(req.prenom, req.nom);

  const reqRef = doc(db, REQUESTS_COL, req.id);
  const notifRef = doc(collection(db, NOTIFICATIONS_COL));
  const batch = writeBatch(db);

  batch.update(reqRef, {
    monthKey: actualInput.actualDate.slice(0, 7),
    status: nextStatus,
    employeeRevalidation: {
      confirmed: true,
      confirmedAt: serverTimestamp(),
      actualDate: actualInput.actualDate,
      actualStartTime: actualInput.actualStartTime,
      actualEndTime: actualInput.actualEndTime,
      actualCrossesMidnight: actualInput.actualCrossesMidnight,
      actualDurationMinutes,
      actualDurationHours,
      comment: actualInput.comment.trim()
    },
    updatedAt: serverTimestamp()
  });

  batch.set(notifRef, {
    recipientRole: 'admin',
    targetRequestId: req.id,
    targetRefCode: req.refCode,
    employeeKey: req.employeeKey,
    employeeDisplayName: displayName,
    eventType: 'EMPLOYEE_CONFIRMED',
    title: `Heures effectuées confirmées · ${displayName}`,
    message: `${formatDateFr(actualInput.actualDate)} (${actualInput.actualStartTime}–${actualInput.actualEndTime}) · ${minutesToHHMM(actualDurationMinutes)} à revalider pour Octime (${req.refCode}).`,
    isRead: false,
    createdAt: serverTimestamp(),
    readAt: null
  });

  await batch.commit();
}

export async function submitAdminRevalidation(
  req: OvertimeRequest,
  adminEmail: string,
  finalDurationMinutes: number,
  comment: string
): Promise<void> {
  if (finalDurationMinutes <= 0) {
    throw new Error('La durée validée doit être supérieure à 0 minute.');
  }

  const finalDurationHours = minutesToDecimalHours(finalDurationMinutes);
  const nextStatus = deriveStatusFromState(
    'approved',
    req.employeeRevalidation.confirmed,
    true
  );
  const displayName = formatPersonName(req.prenom, req.nom);

  const reqRef = doc(db, REQUESTS_COL, req.id);
  const notifRef = doc(collection(db, NOTIFICATIONS_COL));
  const batch = writeBatch(db);

  batch.update(reqRef, {
    status: nextStatus,
    adminRevalidation: {
      confirmed: true,
      confirmedAt: serverTimestamp(),
      adminEmail,
      finalDurationMinutes,
      finalDurationHours,
      comment: comment.trim()
    },
    updatedAt: serverTimestamp()
  });

  batch.set(notifRef, {
    recipientRole: 'employee',
    targetRequestId: req.id,
    targetRefCode: req.refCode,
    employeeKey: req.employeeKey,
    employeeDisplayName: displayName,
    eventType: 'ADMIN_REVALIDATED',
    title: req.employeeRevalidation.confirmed
      ? `Revalidation finale validée · ${req.refCode}`
      : `Admin a revalidé · Confirmation salarié requise`,
    message: req.employeeRevalidation.confirmed
      ? `${minutesToHHMM(finalDurationMinutes)} validées par l’Admin et prêtes pour la transmission RH Octime.`
      : `L’Admin a pré-validé le bilan (${minutesToHHMM(finalDurationMinutes)}). Veuillez confirmer vos heures effectuées.`,
    isRead: false,
    createdAt: serverTimestamp(),
    readAt: null
  });

  await batch.commit();
}

export async function deleteOvertimeRequest(id: string): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(doc(db, REQUESTS_COL, id));
  await batch.commit();
}

export async function archiveOvertimeRequest(
  req: OvertimeRequest,
  adminEmail: string,
  archived: boolean = true
): Promise<void> {
  if (archived && req.status !== 'validated_for_octime') {
    throw new Error('Seuls les créneaux validés pour Octime peuvent être archivés.');
  }
  await updateDoc(doc(db, REQUESTS_COL, req.id), {
    archive: {
      archived,
      archivedAt: archived ? serverTimestamp() : null,
      archivedByEmail: archived ? adminEmail : null
    },
    updatedAt: serverTimestamp()
  });
}

export async function archiveOctimeValidatedRequests(
  requestsToArchive: OvertimeRequest[],
  allOffers: OvertimeOffer[],
  adminEmail: string
): Promise<{ archivedRequests: number; archivedOffers: number }> {
  const targets = requestsToArchive.filter(
    (r) => r.status === 'validated_for_octime' && !r.archive?.archived
  );
  if (targets.length === 0) {
    return { archivedRequests: 0, archivedOffers: 0 };
  }

  for (let i = 0; i < targets.length; i += 400) {
    const batch = writeBatch(db);
    targets.slice(i, i + 400).forEach((req) => {
      batch.update(doc(db, REQUESTS_COL, req.id), {
        archive: {
          archived: true,
          archivedAt: serverTimestamp(),
          archivedByEmail: adminEmail
        },
        updatedAt: serverTimestamp()
      });
    });
    await batch.commit();
  }

  // Archiver également les offres liées déjà pourvues/clôturées dont tous les créneaux viennent d'être archivés
  const archivedReqIds = new Set(targets.map((r) => r.id));
  const candidateOfferIds = Array.from(
    new Set(targets.map((r) => r.offerId).filter((id): id is string => Boolean(id)))
  );
  const offersToArchive = allOffers.filter(
    (o) =>
      candidateOfferIds.includes(o.id) &&
      !o.archived &&
      (o.status === 'filled' || o.status === 'closed') &&
      !requestsToArchive.some(
        (r) =>
          r.offerId === o.id &&
          !archivedReqIds.has(r.id) &&
          !r.archive?.archived &&
          r.status !== 'validated_for_octime'
      )
  );

  if (offersToArchive.length > 0) {
    const offerBatch = writeBatch(db);
    offersToArchive.forEach((o) => {
      offerBatch.update(doc(db, OFFERS_COL, o.id), {
        archived: true,
        updatedAt: serverTimestamp()
      });
    });
    await offerBatch.commit();
  }

  return {
    archivedRequests: targets.length,
    archivedOffers: offersToArchive.length
  };
}

// ============================================================
// CRÉNEAUX À POURVOIR & CANDIDATURES (ILLIMITÉES PAR OFFRE)
// ============================================================

export async function publishOvertimeOffer(
  input: NewOfferInput,
  adminEmail: string
): Promise<{ id: string; refCode: string; mailRecipientsCount: number }> {
  const durationMinutes = calculateDurationMinutes(
    input.startTime,
    input.endTime,
    input.crossesMidnight
  );
  if (durationMinutes <= 0) {
    throw new Error('La durée du créneau proposé doit être supérieure à 0 minute.');
  }

  const durationHours = minutesToDecimalHours(durationMinutes);
  const refCode = generateOfferRefCode();
  const offerRef = doc(collection(db, OFFERS_COL));
  const notifRef = doc(collection(db, NOTIFICATIONS_COL));
  const batch = writeBatch(db);

  const normalizedSelection =
    input.targetCorps && input.targetCorps.length > 0
      ? deriveOfferCorpsFromSelection(input.targetCorps)
      : deriveOfferCorpsFromSelection(
          getOfferEligibleCorps({ corpsMetier: input.corpsMetier })
        );

  const corpsBadge =
    normalizedSelection.corpsMetier === 'Multi'
      ? normalizedSelection.targetCorps
          .map((c) => CORPS_METIER_META[c].badge)
          .join(' / ')
      : CORPS_METIER_META[normalizedSelection.corpsMetier].badge;

  batch.set(offerRef, {
    refCode,
    title: input.title.trim(),
    corpsMetier: normalizedSelection.corpsMetier,
    targetCorps: normalizedSelection.targetCorps,
    service: input.service.trim() || 'Général',
    description: input.description.trim(),
    date: input.date,
    startTime: input.startTime,
    endTime: input.endTime,
    crossesMidnight: input.crossesMidnight,
    durationMinutes,
    durationHours,
    spotsCount: Math.max(1, Math.min(20, Math.round(input.spotsCount))),
    filledCount: 0,
    status: 'open',
    createdByEmail: adminEmail,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });

  // Notification temps réel diffusée pour TOUS les collaborateurs
  batch.set(notifRef, {
    recipientRole: 'employee',
    targetRequestId: offerRef.id,
    targetRefCode: refCode,
    employeeKey: `offer_${normalizedSelection.targetCorps.join('_').toLowerCase()}`,
    employeeDisplayName: `Offre ${corpsBadge}`,
    eventType: 'NEW_OFFER_PUBLISHED',
    title: `Nouveau créneau ${corpsBadge} à pourvoir · ${refCode}`,
    message: `${input.title.trim()} (${input.service.trim() || 'Général'}) le ${formatDateFr(input.date)} · ${input.startTime}–${input.endTime} (${minutesToHHMM(durationMinutes)}).`,
    isRead: false,
    createdAt: serverTimestamp(),
    readAt: null
  });

  // Diffusion par mail en file d'attente Firebase pour tous les pros actifs éligibles
  const [staffSnap, rules] = await Promise.all([
    getDocs(collection(db, STAFF_COL)).catch(() => null),
    fetchOfferRules()
  ]);

  const staffList: StaffMemberSeed[] =
    staffSnap && !staffSnap.empty
      ? staffSnap.docs.map((d) => mapStaffDoc(d.id, d.data()))
      : INITIAL_STAFF_DIRECTORY;

  const matchingEmails = Array.from(
    new Set(
      staffList
        .filter((s) => {
          if (!s.active || !s.email || !s.email.includes('@')) return false;
          if (normalizedSelection.corpsMetier === 'Tous') return true;
          return (
            s.corpsMetier !== 'Autre' &&
            normalizedSelection.targetCorps.includes(s.corpsMetier)
          );
        })
        .map((s) => s.email)
    )
  ).slice(0, 50);

  let mailId: string | null = null;
  let mailPayload: ReturnType<typeof buildMailPayload> | null = null;
  if (matchingEmails.length > 0) {
    const mailRef = doc(collection(db, MAIL_COL));
    mailId = mailRef.id;
    mailPayload = buildMailPayload({
      to: matchingEmails,
      subject: `[ChronoGlace] Nouveau créneau ${corpsBadge} à pourvoir — ${formatDateFr(input.date)} (${refCode})`,
      text: `Un nouveau créneau d'heures supplémentaires (${corpsBadge}) vient d'être mis à disposition :\n\n• Mission : ${input.title.trim()}\n• Service : ${input.service.trim() || 'Général'}\n• Date : ${formatDateFr(input.date)} (${input.startTime}–${input.endTime} · ${minutesToHHMM(durationMinutes)})\n\nCandidatez dès maintenant sur https://heures-sup-bce94.web.app`,
      html: `<p>Un nouveau créneau d’heures supplémentaires (<strong>${corpsBadge}</strong>) vient d’être publié :</p><ul><li><strong>Mission :</strong> ${input.title.trim()}</li><li><strong>Service :</strong> ${input.service.trim() || 'Général'}</li><li><strong>Date &amp; horaire :</strong> ${formatDateFr(input.date)} · ${input.startTime}–${input.endTime} (${minutesToHHMM(durationMinutes)})</li></ul><p><a href="https://heures-sup-bce94.web.app">Candidater sur ChronoGlace</a></p>`,
      eventType: 'NEW_OFFER_PUBLISHED',
      targetRefCode: refCode
    });
    batch.set(mailRef, mailPayload);
  }

  await batch.commit();
  if (mailId && mailPayload) {
    relayWebhookIfConfigured(rules.emailWebhookUrl, mailId, mailPayload).catch(() => undefined);
  }

  return { id: offerRef.id, refCode, mailRecipientsCount: matchingEmails.length };
}

export async function setOfferStatus(offerId: string, status: OfferStatus): Promise<void> {
  await updateDoc(doc(db, OFFERS_COL, offerId), {
    status,
    updatedAt: serverTimestamp()
  });
}

export async function archiveOvertimeOffer(offerId: string, archived: boolean): Promise<void> {
  await updateDoc(doc(db, OFFERS_COL, offerId), {
    archived,
    updatedAt: serverTimestamp()
  });
}

export async function deleteOvertimeOffer(offerId: string): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(doc(db, OFFERS_COL, offerId));
  await batch.commit();
}

export async function applyToOvertimeOffer(
  offer: OvertimeOffer,
  input: NewApplicationInput
): Promise<{ id: string }> {
  if (offer.status !== 'open') {
    throw new Error('Cette offre n’accepte plus de candidatures.');
  }
  const allowedCorps = getOfferEligibleCorps(offer);
  if (!allowedCorps.includes(input.corpsMetier)) {
    throw new Error(
      `Ce créneau est réservé aux catégories : ${allowedCorps.map((c) => CORPS_METIER_META[c].badge).join(', ')}.`
    );
  }

  const cleanNom = input.nom.trim().toUpperCase();
  const cleanPrenom = input.prenom.trim();
  const displayName = formatPersonName(cleanPrenom, cleanNom);
  const employeeKey = normalizeEmployeeKey(cleanPrenom, cleanNom);

  const [rules, planningConfig, staffMember, empReqsSnap, existingAppsSnap] =
    await Promise.all([
      fetchOfferRules(),
      fetchPlanningConfig(),
      lookupStaffMemberByKey(employeeKey),
      getDocs(query(collection(db, REQUESTS_COL), where('employeeKey', '==', employeeKey))),
      getDocs(query(collection(db, APPLICATIONS_COL), where('offerId', '==', offer.id)))
    ]);

  if (
    staffMember &&
    staffMember.corpsMetier !== 'Autre' &&
    !allowedCorps.includes(staffMember.corpsMetier)
  ) {
    throw new Error(
      `Candidature impossible : votre fiche annuaire (${staffMember.corpsMetier}) ne correspond pas aux catégories ouvertes (${allowedCorps.map((c) => CORPS_METIER_META[c].badge).join(', ')}).`
    );
  }

  const empRequests = empReqsSnap.docs.map((d) => mapRequestDoc(d.id, d.data()));
  const offerApps = existingAppsSnap.docs.map((d) => mapApplicationDoc(d.id, d.data()));

  const eligibility = evaluateProEligibility({
    employeeKey,
    offer,
    requests: empRequests,
    applications: offerApps,
    staffMember,
    planningConfig,
    rules
  });

  if (!eligibility.canApply && eligibility.blockReason) {
    throw new Error(eligibility.blockReason);
  }

  const appRef = doc(collection(db, APPLICATIONS_COL));
  const notifRef = doc(collection(db, NOTIFICATIONS_COL));
  const batch = writeBatch(db);

  batch.set(appRef, {
    offerId: offer.id,
    offerRefCode: offer.refCode,
    nom: cleanNom,
    prenom: cleanPrenom,
    employeeKey,
    corpsMetier: input.corpsMetier,
    service: input.service.trim() || offer.service,
    comment: input.comment.trim(),
    status: 'pending',
    createdRequestId: null,
    decidedByEmail: null,
    decidedAt: null,
    createdAt: serverTimestamp()
  });

  batch.set(notifRef, {
    recipientRole: 'admin',
    targetRequestId: offer.id,
    targetRefCode: offer.refCode,
    employeeKey,
    employeeDisplayName: displayName,
    eventType: 'NEW_CANDIDACY',
    title: `Candidature ${input.corpsMetier} · ${displayName}`,
    message: `Postule pour ${offer.refCode} (${offer.title}) le ${formatDateFr(offer.date)} (${offer.startTime}–${offer.endTime}).`,
    isRead: false,
    createdAt: serverTimestamp(),
    readAt: null
  });

  await batch.commit();
  return { id: appRef.id };
}

export async function acceptOfferApplication(
  offer: OvertimeOffer,
  application: OfferApplication,
  adminEmail: string
): Promise<{
  createdRequestId: string;
  refCode: string;
  autoRejectedCount: number;
  emailQueued: boolean;
}> {
  const refCode = generateRefCode();
  const reqRef = doc(collection(db, REQUESTS_COL));
  const offerRef = doc(db, OFFERS_COL, offer.id);
  const appRef = doc(db, APPLICATIONS_COL, application.id);
  const notifRef = doc(collection(db, NOTIFICATIONS_COL));
  const displayName = formatPersonName(application.prenom, application.nom);

  const [rules, planningConfig, staffMember, empReqsSnap, siblingSnap] = await Promise.all([
    fetchOfferRules(),
    fetchPlanningConfig(),
    lookupStaffMemberByKey(application.employeeKey),
    getDocs(
      query(
        collection(db, REQUESTS_COL),
        where('employeeKey', '==', application.employeeKey)
      )
    ),
    getDocs(query(collection(db, APPLICATIONS_COL), where('offerId', '==', offer.id)))
  ]);

  const empRequests = empReqsSnap.docs.map((d) => mapRequestDoc(d.id, d.data()));
  const offerApps = siblingSnap.docs.map((d) => mapApplicationDoc(d.id, d.data()));

  // Vérification complète côté Admin (sauf doublon car c'est la candidature en cours)
  const eligibility = evaluateProEligibility({
    employeeKey: application.employeeKey,
    offer,
    requests: empRequests,
    applications: offerApps.filter((a) => a.id !== application.id),
    staffMember,
    planningConfig,
    rules
  });

  if (!eligibility.canApply && eligibility.blockReason) {
    throw new Error(`${displayName} : ${eligibility.blockReason}`);
  }

  const pendingSiblingIds = siblingSnap.docs
    .filter((d) => d.id !== application.id && d.data().status === 'pending')
    .map((d) => d.id);

  const deadlineMs =
    Date.now() + Math.round(rules.engagementDeadlineHours * 3600 * 1000);
  const deadlineTs = FirestoreTimestamp.fromMillis(deadlineMs);
  const deadlineTimeLabel = new Intl.DateTimeFormat('fr-FR', {
    hour: '2-digit',
    minute: '2-digit'
  }).format(new Date(deadlineMs));

  let autoRejectedCount = 0;
  let mailId: string | null = null;
  let mailPayload: ReturnType<typeof buildMailPayload> | null = null;

  await runTransaction(db, async (tx) => {
    const offerSnap = await tx.get(offerRef);
    const appSnap = await tx.get(appRef);
    if (!offerSnap.exists() || !appSnap.exists()) {
      throw new Error('Offre ou candidature introuvable.');
    }
    const appData = appSnap.data();
    if (appData.status !== 'pending') {
      throw new Error('Cette candidature a déjà été traitée.');
    }

    const offerData = offerSnap.data();
    const prevFilled = Number(offerData.filledCount || 0);
    const spots = Number(offerData.spotsCount || 1);
    if (prevFilled >= spots) {
      throw new Error('Tous les postes de ce créneau sont déjà pourvus.');
    }

    const nextFilled = prevFilled + 1;
    const nextOfferStatus: OfferStatus =
      nextFilled >= spots ? 'filled' : (offerData.status as OfferStatus) || 'open';

    const siblingSnaps =
      nextOfferStatus === 'filled' && pendingSiblingIds.length > 0
        ? await Promise.all(
            pendingSiblingIds.map((sibId) => tx.get(doc(db, APPLICATIONS_COL, sibId)))
          )
        : [];

    tx.update(appRef, {
      status: 'accepted',
      createdRequestId: reqRef.id,
      decidedByEmail: adminEmail,
      decidedAt: serverTimestamp()
    });

    tx.update(offerRef, {
      filledCount: nextFilled,
      status: nextOfferStatus,
      updatedAt: serverTimestamp()
    });

    tx.set(reqRef, {
      refCode,
      nom: application.nom,
      prenom: application.prenom,
      employeeKey: application.employeeKey,
      corpsMetier: application.corpsMetier,
      origin: 'admin_offer',
      offerId: offer.id,
      service: application.service || offer.service,
      motif: `Créneau pourvu (${offer.refCode}) : ${offer.title}${offer.description ? ` — ${offer.description}` : ''}`,
      plannedDate: offer.date,
      plannedStartTime: offer.startTime,
      plannedEndTime: offer.endTime,
      plannedCrossesMidnight: offer.crossesMidnight,
      plannedDurationMinutes: offer.durationMinutes,
      plannedDurationHours: offer.durationHours,
      monthKey: offer.date.slice(0, 7),
      status: 'pre_approved',
      preValidation: {
        status: 'approved',
        decidedAt: serverTimestamp(),
        adminEmail,
        comment: `Candidature ${application.corpsMetier} retenue sur l’offre ${offer.refCode}`
      },
      employeeRevalidation: {
        confirmed: false,
        confirmedAt: null,
        actualDate: offer.date,
        actualStartTime: offer.startTime,
        actualEndTime: offer.endTime,
        actualCrossesMidnight: offer.crossesMidnight,
        actualDurationMinutes: offer.durationMinutes,
        actualDurationHours: offer.durationHours,
        comment: ''
      },
      adminRevalidation: {
        confirmed: false,
        confirmedAt: null,
        adminEmail: null,
        finalDurationMinutes: offer.durationMinutes,
        finalDurationHours: offer.durationHours,
        comment: ''
      },
      engagement: {
        status: 'pending_signature',
        deadlineAt: deadlineTs,
        signedAt: null,
        signerName: '',
        signatureData: '',
        acceptedTerms: false
      },
      noShow: {
        reported: false,
        reportedAt: null,
        reportedByEmail: null,
        reason: '',
        excused: false,
        excusedAt: null,
        excusedByEmail: null
      },
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });

    tx.set(notifRef, {
      recipientRole: 'employee',
      targetRequestId: reqRef.id,
      targetRefCode: refCode,
      employeeKey: application.employeeKey,
      employeeDisplayName: displayName,
      eventType: 'CANDIDACY_ACCEPTED',
      title: `Candidature retenue · Signez sous ${rules.engagementDeadlineHours}h (${refCode})`,
      message: `${displayName} (${application.corpsMetier}), vous êtes retenu(e) pour « ${offer.title} » le ${formatDateFr(offer.date)} (${offer.startTime}–${offer.endTime}). Signez votre engagement avant ${deadlineTimeLabel} dans la bulle flottante !`,
      isRead: false,
      createdAt: serverTimestamp(),
      readAt: null
    });

    if (staffMember?.email) {
      const mailRef = doc(collection(db, MAIL_COL));
      mailId = mailRef.id;
      mailPayload = buildMailPayload({
        to: [staffMember.email],
        subject: `[ChronoGlace] Créneau attribué ${refCode} — Signature d'engagement sous ${rules.engagementDeadlineHours}h`,
        text: `Bonjour ${displayName},\n\nVotre candidature (${application.corpsMetier}) a été retenue pour la mission :\n• Référence : ${refCode} (${offer.refCode})\n• Intitulé : ${offer.title} (${offer.service})\n• Date : ${formatDateFr(offer.date)} de ${offer.startTime} à ${offer.endTime} (${minutesToHHMM(offer.durationMinutes)})\n\nIMPORTANT : Vous disposez de ${rules.engagementDeadlineHours} heure(s) (jusqu'à ${deadlineTimeLabel}) pour signer votre engagement sur https://heures-sup-bce94.web.app.\nToute heure prise et validée vous engage à l'effectuer ; pour toute annulation, contactez impérativement le responsable.`,
        html: `<p>Bonjour <strong>${displayName}</strong>,</p><p>Votre candidature (<strong>${application.corpsMetier}</strong>) a été retenue pour :</p><ul><li><strong>Mission :</strong> ${offer.title} (${offer.service})</li><li><strong>Date :</strong> ${formatDateFr(offer.date)} de ${offer.startTime} à ${offer.endTime} (${minutesToHHMM(offer.durationMinutes)})</li><li><strong>Référence :</strong> ${refCode}</li></ul><p><strong>Action requise sous ${rules.engagementDeadlineHours}h (avant ${deadlineTimeLabel}) :</strong> connectez-vous à <a href="https://heures-sup-bce94.web.app">ChronoGlace</a> et signez votre engagement dans la bulle flottante.</p><p><em>Toute heure prise et validée vous engage à la réaliser. Pour annuler une heure validée, contactez impérativement le responsable.</em></p>`,
        eventType: 'CANDIDACY_ACCEPTED',
        targetRefCode: refCode
      });
      tx.set(mailRef, mailPayload);
    }

    siblingSnaps.forEach((sibSnap) => {
      if (!sibSnap.exists()) return;
      const sibData = sibSnap.data();
      if (sibData.status !== 'pending') return;
      autoRejectedCount += 1;
      const sibName = formatPersonName(
        String(sibData.prenom || ''),
        String(sibData.nom || '')
      );
      tx.update(sibSnap.ref, {
        status: 'rejected',
        decidedByEmail: adminEmail,
        decidedAt: serverTimestamp()
      });
      const sibNotifRef = doc(collection(db, NOTIFICATIONS_COL));
      tx.set(sibNotifRef, {
        recipientRole: 'employee',
        targetRequestId: offer.id,
        targetRefCode: offer.refCode,
        employeeKey: String(sibData.employeeKey || ''),
        employeeDisplayName: sibName || 'Collaborateur',
        eventType: 'CANDIDACY_REJECTED',
        title: `Créneau pourvu · ${offer.refCode}`,
        message: `Le créneau « ${offer.title} » du ${formatDateFr(offer.date)} a été attribué à un autre collaborateur.`,
        isRead: false,
        createdAt: serverTimestamp(),
        readAt: null
      });
    });
  });

  if (mailId && mailPayload) {
    relayWebhookIfConfigured(rules.emailWebhookUrl, mailId, mailPayload).catch(() => undefined);
  }

  return {
    createdRequestId: reqRef.id,
    refCode,
    autoRejectedCount,
    emailQueued: Boolean(mailId)
  };
}

export async function rejectOfferApplication(
  offer: OvertimeOffer,
  application: OfferApplication,
  adminEmail: string
): Promise<void> {
  const displayName = formatPersonName(application.prenom, application.nom);
  const batch = writeBatch(db);
  const appRef = doc(db, APPLICATIONS_COL, application.id);
  const notifRef = doc(collection(db, NOTIFICATIONS_COL));

  batch.update(appRef, {
    status: 'rejected',
    decidedByEmail: adminEmail,
    decidedAt: serverTimestamp()
  });

  batch.set(notifRef, {
    recipientRole: 'employee',
    targetRequestId: offer.id,
    targetRefCode: offer.refCode,
    employeeKey: application.employeeKey,
    employeeDisplayName: displayName,
    eventType: 'CANDIDACY_REJECTED',
    title: `Candidature non retenue · ${offer.refCode}`,
    message: `Votre candidature (${application.corpsMetier}) pour « ${offer.title} » du ${formatDateFr(offer.date)} n’a pas été retenue cette fois.`,
    isRead: false,
    createdAt: serverTimestamp(),
    readAt: null
  });

  await batch.commit();
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, NOTIFICATIONS_COL, notificationId), {
    isRead: true,
    readAt: serverTimestamp()
  });
  await batch.commit();
}

export async function markNotificationsRead(notificationIds: string[]): Promise<void> {
  if (notificationIds.length === 0) return;
  const batch = writeBatch(db);
  notificationIds.forEach((id) => {
    batch.update(doc(db, NOTIFICATIONS_COL, id), {
      isRead: true,
      readAt: serverTimestamp()
    });
  });
  await batch.commit();
}

export async function deleteNotifications(notificationIds: string[]): Promise<void> {
  if (notificationIds.length === 0) return;
  for (let offset = 0; offset < notificationIds.length; offset += 450) {
    const batch = writeBatch(db);
    notificationIds.slice(offset, offset + 450).forEach((id) => {
      batch.delete(doc(db, NOTIFICATIONS_COL, id));
    });
    await batch.commit();
  }
}

export async function fetchOctimeExtractPipeline(
  monthKey: string,
  statusFilter: 'validated_for_octime' | 'approved_all' | 'all'
): Promise<OvertimeRequest[]> {
  const constraints: QueryConstraint[] = [];

  if (monthKey !== 'all') {
    constraints.push(where('monthKey', '==', monthKey));
  }
  if (statusFilter === 'validated_for_octime') {
    constraints.push(where('status', '==', 'validated_for_octime'));
  } else if (statusFilter === 'approved_all') {
    constraints.push(where('preValidation.status', '==', 'approved'));
  }

  constraints.push(orderBy('plannedDate', 'desc'));
  constraints.push(limit(500));

  const q = query(collection(db, REQUESTS_COL), ...constraints);
  const snap = await getDocs(q);
  const rows = snap.docs.map((d) => mapRequestDoc(d.id, d.data()));
  if (statusFilter === 'approved_all') {
    return rows.filter((r) => r.status !== 'no_show');
  }
  return rows;
}
