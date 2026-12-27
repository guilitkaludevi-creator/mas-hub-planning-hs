import type { Timestamp } from 'firebase/firestore';

export type CorpsMetier = 'AS' | 'IDE' | 'AES' | 'AMP' | 'Educateur';
export type OfferCorpsMetier = CorpsMetier | 'AS_IDE' | 'Multi' | 'Tous';
export type RequestOrigin = 'employee_request' | 'admin_offer';

export type OvertimeStatus =
  | 'pending_prevalidation'
  | 'pre_approved'
  | 'rejected'
  | 'employee_confirmed'
  | 'admin_pre_revalidated'
  | 'validated_for_octime'
  | 'no_show';

export interface PreValidationRecord {
  status: 'pending' | 'approved' | 'rejected';
  decidedAt: Timestamp | null;
  adminEmail: string | null;
  comment: string;
}

export type EngagementStatus = 'pending_signature' | 'signed' | 'expired';

export interface EngagementRecord {
  status: EngagementStatus;
  deadlineAt: Timestamp | null;
  signedAt: Timestamp | null;
  signerName: string;
  signatureData: string;
  acceptedTerms: boolean;
}

export interface NoShowRecord {
  reported: boolean;
  reportedAt: Timestamp | null;
  reportedByEmail: string | null;
  reason: string;
  excused: boolean;
  excusedAt: Timestamp | null;
  excusedByEmail: string | null;
}

export interface ArchiveRecord {
  archived: boolean;
  archivedAt: Timestamp | null;
  archivedByEmail: string | null;
}

export interface EmployeeRevalidationRecord {
  confirmed: boolean;
  confirmedAt: Timestamp | null;
  actualDate: string;
  actualStartTime: string;
  actualEndTime: string;
  actualCrossesMidnight: boolean;
  actualDurationMinutes: number;
  actualDurationHours: number;
  comment: string;
}

export interface AdminRevalidationRecord {
  confirmed: boolean;
  confirmedAt: Timestamp | null;
  adminEmail: string | null;
  finalDurationMinutes: number;
  finalDurationHours: number;
  comment: string;
}

export interface OvertimeRequest {
  id: string;
  refCode: string;
  nom: string;
  prenom: string;
  employeeKey: string;
  corpsMetier: CorpsMetier | 'Autre';
  origin: RequestOrigin;
  offerId: string | null;
  service: string;
  motif: string;
  plannedDate: string;
  plannedStartTime: string;
  plannedEndTime: string;
  plannedCrossesMidnight: boolean;
  plannedDurationMinutes: number;
  plannedDurationHours: number;
  monthKey: string;
  status: OvertimeStatus;
  preValidation: PreValidationRecord;
  employeeRevalidation: EmployeeRevalidationRecord;
  adminRevalidation: AdminRevalidationRecord;
  engagement?: EngagementRecord | null;
  noShow?: NoShowRecord | null;
  archive?: ArchiveRecord | null;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export type OfferStatus = 'open' | 'filled' | 'closed';

export interface OvertimeOffer {
  id: string;
  refCode: string;
  title: string;
  corpsMetier: OfferCorpsMetier;
  targetCorps?: CorpsMetier[];
  service: string;
  description: string;
  date: string;
  startTime: string;
  endTime: string;
  crossesMidnight: boolean;
  durationMinutes: number;
  durationHours: number;
  spotsCount: number;
  filledCount: number;
  status: OfferStatus;
  archived?: boolean;
  createdByEmail: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export type CandidacyStatus = 'pending' | 'accepted' | 'rejected';

export interface OfferApplication {
  id: string;
  offerId: string;
  offerRefCode: string;
  nom: string;
  prenom: string;
  employeeKey: string;
  corpsMetier: CorpsMetier;
  service: string;
  comment: string;
  status: CandidacyStatus;
  createdRequestId: string | null;
  decidedByEmail: string | null;
  decidedAt: Timestamp | null;
  createdAt: Timestamp | null;
}

export type NotificationRecipientRole = 'admin' | 'employee';

export type NotificationEventType =
  | 'NEW_REQUEST'
  | 'REQUEST_PREAPPROVED'
  | 'REQUEST_REJECTED'
  | 'EMPLOYEE_CONFIRMED'
  | 'ADMIN_REVALIDATED'
  | 'NEW_OFFER_PUBLISHED'
  | 'NEW_CANDIDACY'
  | 'CANDIDACY_ACCEPTED'
  | 'CANDIDACY_REJECTED'
  | 'ENGAGEMENT_SIGNED'
  | 'ENGAGEMENT_EXPIRED'
  | 'NO_SHOW_REPORTED';

export interface AppNotification {
  id: string;
  recipientRole: NotificationRecipientRole;
  targetRequestId: string;
  targetRefCode: string;
  employeeKey: string;
  employeeDisplayName: string;
  eventType: NotificationEventType;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: Timestamp | null;
  readAt: Timestamp | null;
}

export interface OfferRulesConfig {
  maxSlotsPerMonth: number;
  weeklyMaxTotalHours: number;
  monthlyMaxOvertimeHours: number;
  engagementDeadlineHours: number;
  maxNoShowsBeforeBlock: number;
  emailWebhookUrl: string;
  updatedByEmail: string | null;
  updatedAt: Timestamp | null;
}

export type WeekLetter = 'A' | 'B' | 'C' | 'D' | 'E' | 'F';

export interface ShiftCodeDefinition {
  code: string;
  label: string;
  startTime: string;
  endTime: string;
  pauseLabel: string;
  pauseMinutes: number;
  effectiveMinutes: number;
  effectiveHours: number;
  countsAsWork: boolean;
}

export interface RotationLineTemplate {
  id: string;
  label: string;
  weeks: Record<WeekLetter, string[]>;
}

export interface PlanningConfig {
  anchorMondayIso: string;
  shifts: Record<string, ShiftCodeDefinition>;
  rotations: RotationLineTemplate[];
  updatedAt: Timestamp | null;
  updatedByEmail: string | null;
}

export interface StaffMemberSeed {
  employeeKey: string;
  nom: string;
  prenom: string;
  email: string;
  corpsMetier: CorpsMetier | 'Autre';
  fonctionRaw: string;
  service: string;
  rotationLineId: string | null;
  pauseGroup: 'A' | 'B' | null;
  active: boolean;
  note: string;
}

export interface StaffMember extends StaffMemberSeed {
  id: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface MailQueueItem {
  id: string;
  to: string[];
  message: {
    subject: string;
    text: string;
    html: string;
  };
  eventType: string;
  targetRefCode: string;
  deliveryState: string;
  createdAt: Timestamp | null;
}

export interface ActualHoursInput {
  actualDate: string;
  actualStartTime: string;
  actualEndTime: string;
  actualCrossesMidnight: boolean;
  comment: string;
}

export interface NewOfferInput {
  title: string;
  corpsMetier: OfferCorpsMetier;
  targetCorps?: CorpsMetier[];
  service: string;
  description: string;
  date: string;
  startTime: string;
  endTime: string;
  crossesMidnight: boolean;
  spotsCount: number;
}

export interface NewApplicationInput {
  nom: string;
  prenom: string;
  corpsMetier: CorpsMetier;
  service: string;
  comment: string;
}
