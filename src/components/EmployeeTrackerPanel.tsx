import { useId, useMemo, useState } from 'react';
import { ClipboardCheck, Lock, Search, Sparkles, UserCheck } from 'lucide-react';
import type { SavedEmployeeProfile } from '../hooks/useLocalTracker';
import type { OfferApplication, OvertimeRequest } from '../types/overtime';
import { formatPersonName, normalizeEmployeeKey } from '../utils/time';
import { InfoTip } from './InfoTip';
import { RequestCard } from './RequestCard';

interface EmployeeTrackerPanelProps {
  requests: OvertimeRequest[];
  loading: boolean;
  trackedIds: string[];
  trackedApplicationIds: string[];
  applications: OfferApplication[];
  lastProfile: SavedEmployeeProfile;
  highlightedRequestId: string | null;
  onToggleTrack: (id: string) => void;
  onEmployeeRevalidate: (req: OvertimeRequest) => void;
  onSignEngagement: (req: OvertimeRequest) => void;
  onIdentifyProfile: (profile: SavedEmployeeProfile) => void;
  onClearIdentity: () => void;
}

type EmployeeScope = 'mine' | 'awaiting_me' | 'archived';

export function EmployeeTrackerPanel({
  requests,
  loading,
  trackedIds,
  trackedApplicationIds,
  applications,
  lastProfile,
  highlightedRequestId,
  onToggleTrack,
  onEmployeeRevalidate,
  onSignEngagement,
  onIdentifyProfile,
  onClearIdentity
}: EmployeeTrackerPanelProps) {
  const headingId = useId();
  const [scope, setScope] = useState<EmployeeScope>('mine');
  const [lookupNom, setLookupNom] = useState('');
  const [lookupPrenom, setLookupPrenom] = useState('');
  const [lookupRef, setLookupRef] = useState('');
  const [filterText, setFilterText] = useState('');

  const trackedSet = useMemo(() => new Set(trackedIds), [trackedIds]);
  const trackedAppSet = useMemo(
    () => new Set(trackedApplicationIds),
    [trackedApplicationIds]
  );

  const acceptedReqIdsFromApps = useMemo(() => {
    const ids = new Set<string>();
    applications.forEach((a) => {
      if (trackedAppSet.has(a.id) && a.createdRequestId) {
        ids.add(a.createdRequestId);
      }
    });
    return ids;
  }, [applications, trackedAppSet]);

  const hasSavedIdentity = Boolean(lastProfile.nom.trim() && lastProfile.prenom.trim());
  const savedEmployeeKey = useMemo(
    () =>
      hasSavedIdentity
        ? normalizeEmployeeKey(lastProfile.prenom, lastProfile.nom)
        : '',
    [hasSavedIdentity, lastProfile.prenom, lastProfile.nom]
  );

  const normalizedExactRef = lookupRef.trim().toUpperCase();

  // Anonymat strict entre pros : seuls les créneaux personnels de ce collaborateur sont visibles
  const personalRequests = useMemo(() => {
    return requests.filter((req) => {
      if (trackedSet.has(req.id)) return true;
      if (acceptedReqIdsFromApps.has(req.id)) return true;
      if (savedEmployeeKey && req.employeeKey === savedEmployeeKey) return true;
      if (normalizedExactRef.length >= 5 && req.refCode.toUpperCase() === normalizedExactRef) {
        return true;
      }
      return false;
    });
  }, [requests, trackedSet, acceptedReqIdsFromApps, savedEmployeeKey, normalizedExactRef]);

  const hasPersonalAccess =
    hasSavedIdentity ||
    trackedIds.length > 0 ||
    acceptedReqIdsFromApps.size > 0 ||
    normalizedExactRef.length >= 5;

  const counts = useMemo(() => {
    const active = personalRequests.filter((r) => !r.archive?.archived);
    const archived = personalRequests.filter((r) => Boolean(r.archive?.archived)).length;
    const awaiting = active.filter(
      (r) => r.preValidation.status === 'approved' && !r.employeeRevalidation.confirmed
    ).length;
    return { mine: active.length, awaiting, archived };
  }, [personalRequests]);

  const visibleList = useMemo(() => {
    const cleanQuery = normalizeEmployeeKey(filterText, '');
    return personalRequests.filter((req) => {
      const isArchived = Boolean(req.archive?.archived);
      if (scope === 'archived') {
        if (!isArchived) return false;
      } else {
        if (isArchived) return false;
        if (
          scope === 'awaiting_me' &&
          !(req.preValidation.status === 'approved' && !req.employeeRevalidation.confirmed)
        ) {
          return false;
        }
      }
      if (!cleanQuery) return true;
      const hay = `${req.refCode.toLowerCase()} ${req.service.toLowerCase()} ${req.plannedDate}`;
      return hay.includes(cleanQuery);
    });
  }, [personalRequests, scope, filterText]);

  function handleIdentitySubmit(e: React.FormEvent) {
    e.preventDefault();
    if (lookupNom.trim().length < 2 || lookupPrenom.trim().length < 2) return;
    onIdentifyProfile({
      nom: lookupNom.trim().toUpperCase(),
      prenom: lookupPrenom.trim(),
      corpsMetier: lastProfile.corpsMetier || 'AS',
      service: lastProfile.service || ''
    });
    setLookupNom('');
    setLookupPrenom('');
  }

  return (
    <section className="glass-surface panel-pad" aria-labelledby={headingId}>
      <div className="section-header">
        <div>
          <h1 id={headingId} className="section-title title-with-info">
            <ClipboardCheck size={22} aria-hidden="true" />
            <span>Mes créneaux &amp; Revalidation</span>
            <InfoTip
              label="Confidentialité et suivi personnel"
              text="Par confidentialité, vous ne voyez que vos propres créneaux attribués. Les dossiers et candidatures des autres professionnels restent strictement anonymes."
            />
          </h1>
        </div>

        {hasSavedIdentity && (
          <div className="identity-quota-top">
            <span className="status-pill tone-sky">
              <UserCheck size={14} aria-hidden="true" />
              {formatPersonName(lastProfile.prenom, lastProfile.nom)}
            </span>
            <button
              type="button"
              className="btn-ghost btn-xs"
              onClick={() => {
                onClearIdentity();
                setLookupRef('');
              }}
            >
              Changer d’agent
            </button>
          </div>
        )}
      </div>

      {!hasSavedIdentity && (
        <form className="glass-well confidential-lookup-card" onSubmit={handleIdentitySubmit}>
          <div className="confidential-lookup-head">
            <Lock size={15} aria-hidden="true" />
            <strong>Retrouver mes créneaux (confidentiel)</strong>
          </div>
          <div className="form-two-col">
            <div className="field-group" style={{ marginBottom: 0 }}>
              <label htmlFor="tracker-nom" className="field-label">Nom</label>
              <input
                id="tracker-nom"
                className="glass-input"
                value={lookupNom}
                onChange={(e) => setLookupNom(e.target.value)}
                placeholder="Ex : DUPONT"
              />
            </div>
            <div className="field-group" style={{ marginBottom: 0 }}>
              <label htmlFor="tracker-prenom" className="field-label">Prénom</label>
              <input
                id="tracker-prenom"
                className="glass-input"
                value={lookupPrenom}
                onChange={(e) => setLookupPrenom(e.target.value)}
                placeholder="Ex : Camille"
              />
            </div>
          </div>
          <div className="confidential-lookup-footer">
            <div className="search-input-wrap">
              <Search size={14} aria-hidden="true" />
              <input
                id="tracker-ref"
                type="search"
                className="glass-input"
                value={lookupRef}
                onChange={(e) => setLookupRef(e.target.value)}
                placeholder="Ou référence exacte (ex : HS-4K9P)"
                aria-label="Référence exacte de votre dossier"
              />
            </div>
            <button
              type="submit"
              className="btn-secondary btn-sm"
              disabled={lookupNom.trim().length < 2 || lookupPrenom.trim().length < 2}
            >
              Afficher mes créneaux
            </button>
          </div>
        </form>
      )}

      {hasPersonalAccess && (
        <>
          <search>
            <div className="filter-bar">
              <div style={{ position: 'relative', flex: '1 1 240px' }}>
                <label htmlFor="employee-search" className="visually-hidden">
                  Filtrer mes créneaux par référence, date ou service
                </label>
                <Search
                  size={17}
                  aria-hidden="true"
                  style={{
                    position: 'absolute',
                    left: 13,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'var(--ink-muted)'
                  }}
                />
                <input
                  id="employee-search"
                  type="search"
                  className="glass-input"
                  style={{ paddingLeft: 40 }}
                  placeholder="Filtrer mes créneaux par réf. HS-xxxx, date ou service..."
                  value={filterText}
                  onChange={(e) => setFilterText(e.target.value)}
                />
              </div>
            </div>
          </search>

          <div className="filter-pills" role="group" aria-label="Filtrer mes créneaux">
            <button
              type="button"
              className="filter-pill"
              aria-pressed={scope === 'mine'}
              onClick={() => setScope('mine')}
            >
              Mes créneaux ({counts.mine})
            </button>
            <button
              type="button"
              className="filter-pill"
              aria-pressed={scope === 'awaiting_me'}
              onClick={() => setScope('awaiting_me')}
            >
              À revalider ({counts.awaiting})
            </button>
            {counts.archived > 0 && (
              <button
                type="button"
                className="filter-pill"
                aria-pressed={scope === 'archived'}
                onClick={() => setScope('archived')}
              >
                Archives ({counts.archived})
              </button>
            )}
          </div>
        </>
      )}

      {loading ? (
        <div className="empty-state" role="status" aria-busy="true">
          Chargement de vos créneaux...
        </div>
      ) : !hasPersonalAccess ? (
        <div className="empty-state">
          <Lock size={26} aria-hidden="true" style={{ marginBottom: 8 }} />
          <p style={{ margin: 0, fontWeight: 700 }}>
            Accès strictement personnel et confidentiel
          </p>
          <p className="field-hint" style={{ marginTop: 4 }}>
            Renseignez votre Nom et Prénom (ou votre code HS-xxxx) ci-dessus pour consulter
            uniquement vos créneaux.
          </p>
        </div>
      ) : visibleList.length === 0 ? (
        <div className="empty-state">
          <Sparkles size={26} aria-hidden="true" style={{ marginBottom: 8 }} />
          <p style={{ margin: 0, fontWeight: 700 }}>
            Aucun créneau attribué à votre nom pour ce filtre.
          </p>
        </div>
      ) : (
        <ul className="request-list" role="list">
          {visibleList.map((req) => (
            <RequestCard
              key={req.id}
              request={req}
              mode="employee"
              isTracked={trackedSet.has(req.id)}
              isHighlighted={highlightedRequestId === req.id}
              onToggleTrack={onToggleTrack}
              onEmployeeRevalidate={onEmployeeRevalidate}
              onSignEngagement={onSignEngagement}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
