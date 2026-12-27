import type {
  CandidacyStatus,
  CorpsMetier,
  OfferCorpsMetier,
  OfferStatus,
  OvertimeOffer,
  OvertimeRequest,
  OvertimeStatus,
  RequestOrigin
} from '../types/overtime';

export interface StatusMeta {
  label: string;
  shortLabel: string;
  tone: 'amber' | 'sky' | 'rose' | 'indigo' | 'emerald';
  description: string;
}

export const STATUS_META: Record<OvertimeStatus, StatusMeta> = {
  pending_prevalidation: {
    label: 'En attente de validation Admin',
    shortLabel: 'Validation Admin',
    tone: 'amber',
    description: 'Créneau en attente de validation par l’administrateur.'
  },
  pre_approved: {
    label: 'Attribué · À confirmer après heures',
    shortLabel: 'À réaliser / confirmer',
    tone: 'sky',
    description: 'Créneau attribué. Confirmez une fois les heures effectuées.'
  },
  rejected: {
    label: 'Créneau non retenu',
    shortLabel: 'Non retenu',
    tone: 'rose',
    description: 'Le créneau n’a pas été validé par l’administrateur.'
  },
  employee_confirmed: {
    label: 'Effectuées · Attente revalidation Admin',
    shortLabel: 'Revalidation Admin',
    tone: 'indigo',
    description: 'Le salarié a confirmé la réalisation. En attente de revalidation finale Admin.'
  },
  admin_pre_revalidated: {
    label: 'Admin OK · Attente confirmation Salarié',
    shortLabel: 'Confirmation Salarié',
    tone: 'indigo',
    description: 'Revalidé côté Admin. En attente de confirmation par le salarié.'
  },
  validated_for_octime: {
    label: 'Double revalidation OK · Prêt Octime RH',
    shortLabel: 'Prêt Octime',
    tone: 'emerald',
    description: 'Heures effectuées revalidées par le salarié et l’Admin pour export Octime.'
  },
  no_show: {
    label: 'Non-présentation signalée',
    shortLabel: 'Non-présentation',
    tone: 'rose',
    description: 'Absence non justifiée sur un créneau attribué (comptabilisée dans le blocage).'
  }
};

export const CORPS_METIER_META: Record<
  CorpsMetier | OfferCorpsMetier | 'Autre',
  { badge: string; fullLabel: string; pillTone: 'cyan' | 'violet' | 'teal' | 'slate' | 'amber' | 'rose' | 'green' }
> = {
  AS: {
    badge: 'AS',
    fullLabel: 'Aide-Soignant·e (AS)',
    pillTone: 'cyan'
  },
  IDE: {
    badge: 'IDE',
    fullLabel: 'Infirmier·ère (IDE)',
    pillTone: 'violet'
  },
  AS_IDE: {
    badge: 'AS / IDE',
    fullLabel: 'Aide-Soignant·e ou IDE',
    pillTone: 'teal'
  },
  AES: {
    badge: 'AES',
    fullLabel: 'Accompagnant Éducatif et Social (AES)',
    pillTone: 'amber'
  },
  AMP: {
    badge: 'AMP',
    fullLabel: 'Aide Médico-Psychologique (AMP)',
    pillTone: 'rose'
  },
  Educateur: {
    badge: 'Éduc.',
    fullLabel: 'Éducateur·trice',
    pillTone: 'green'
  },
  Multi: {
    badge: 'Multi-métiers',
    fullLabel: 'Plusieurs corps de métier',
    pillTone: 'teal'
  },
  Tous: {
    badge: 'Tous',
    fullLabel: 'Tous corps de métier',
    pillTone: 'slate'
  },
  Autre: {
    badge: 'Autre',
    fullLabel: 'Autre fonction',
    pillTone: 'slate'
  }
};

export const OFFER_STATUS_META: Record<OfferStatus, { label: string; tone: 'sky' | 'emerald' | 'rose' }> = {
  open: { label: 'Ouverte aux candidatures', tone: 'sky' },
  filled: { label: 'Postes pourvus', tone: 'emerald' },
  closed: { label: 'Clôturée', tone: 'rose' }
};

export const CANDIDACY_STATUS_META: Record<
  CandidacyStatus,
  { label: string; tone: 'amber' | 'emerald' | 'rose' }
> = {
  pending: { label: 'Candidature en attente', tone: 'amber' },
  accepted: { label: 'Retenu(e) · Pré-validé', tone: 'emerald' },
  rejected: { label: 'Non retenu(e)', tone: 'rose' }
};

export function formatOriginLabel(origin: RequestOrigin): string {
  return origin === 'admin_offer' ? 'Créneau à pourvoir' : 'Créneau direct';
}

export function deriveStatusFromState(
  preStatus: 'pending' | 'approved' | 'rejected',
  employeeConfirmed: boolean,
  adminConfirmed: boolean
): OvertimeStatus {
  if (preStatus === 'rejected') return 'rejected';
  if (preStatus === 'pending') return 'pending_prevalidation';
  if (employeeConfirmed && adminConfirmed) return 'validated_for_octime';
  if (employeeConfirmed && !adminConfirmed) return 'employee_confirmed';
  if (!employeeConfirmed && adminConfirmed) return 'admin_pre_revalidated';
  return 'pre_approved';
}

export function getEffectiveMinutes(req: OvertimeRequest): number {
  if (req.adminRevalidation.confirmed && req.adminRevalidation.finalDurationMinutes > 0) {
    return req.adminRevalidation.finalDurationMinutes;
  }
  if (req.employeeRevalidation.confirmed && req.employeeRevalidation.actualDurationMinutes > 0) {
    return req.employeeRevalidation.actualDurationMinutes;
  }
  return req.plannedDurationMinutes;
}

export function getEffectiveDate(req: OvertimeRequest): string {
  if (req.employeeRevalidation.confirmed && req.employeeRevalidation.actualDate) {
    return req.employeeRevalidation.actualDate;
  }
  return req.plannedDate;
}

export function getEffectiveSlotLabel(req: OvertimeRequest): string {
  const start = req.employeeRevalidation.confirmed
    ? req.employeeRevalidation.actualStartTime
    : req.plannedStartTime;
  const end = req.employeeRevalidation.confirmed
    ? req.employeeRevalidation.actualEndTime
    : req.plannedEndTime;
  const overnight = req.employeeRevalidation.confirmed
    ? req.employeeRevalidation.actualCrossesMidnight
    : req.plannedCrossesMidnight;
  return `${start} – ${end}${overnight ? ' (+1j)' : ''}`;
}

export function getEligibleEmployeeCorps(offerCorps: OfferCorpsMetier): CorpsMetier[] {
  if (offerCorps === 'Tous' || offerCorps === 'Multi') {
    return ['AS', 'IDE', 'AES', 'AMP', 'Educateur'];
  }
  if (offerCorps === 'AS_IDE') {
    return ['AS', 'IDE'];
  }
  return [offerCorps];
}

export function getOfferEligibleCorps(
  offer: Pick<OvertimeOffer, 'corpsMetier' | 'targetCorps'>
): CorpsMetier[] {
  if (offer.targetCorps && offer.targetCorps.length > 0) {
    return offer.targetCorps;
  }
  return getEligibleEmployeeCorps(offer.corpsMetier);
}

export function deriveOfferCorpsFromSelection(selected: CorpsMetier[]): {
  corpsMetier: OfferCorpsMetier;
  targetCorps: CorpsMetier[];
} {
  const allCorps: CorpsMetier[] = ['AS', 'IDE', 'AES', 'AMP', 'Educateur'];
  const unique = allCorps.filter((c) => selected.includes(c));
  if (unique.length === 0 || unique.length === allCorps.length) {
    return { corpsMetier: 'Tous', targetCorps: allCorps };
  }
  if (unique.length === 1) {
    return { corpsMetier: unique[0], targetCorps: unique };
  }
  if (unique.length === 2 && unique.includes('AS') && unique.includes('IDE')) {
    return { corpsMetier: 'AS_IDE', targetCorps: unique };
  }
  return { corpsMetier: 'Multi', targetCorps: unique };
}

export function formatOfferCorpsBadges(
  offer: Pick<OvertimeOffer, 'corpsMetier' | 'targetCorps'>
): CorpsMetier[] {
  return getOfferEligibleCorps(offer);
}
