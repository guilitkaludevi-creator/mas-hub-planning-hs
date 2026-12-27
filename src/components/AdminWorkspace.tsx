import { useId, useMemo, useState } from 'react';
import {
  Archive,
  FileSpreadsheet,
  Inbox,
  Search,
  ShieldCheck
} from 'lucide-react';
import type { OvertimeRequest } from '../types/overtime';
import { normalizeEmployeeKey } from '../utils/time';
import { InfoTip } from './InfoTip';
import { RequestCard } from './RequestCard';

interface AdminWorkspaceProps {
  requests: OvertimeRequest[];
  loading: boolean;
  highlightedRequestId: string | null;
  onPreApprove: (req: OvertimeRequest) => void;
  onReject: (req: OvertimeRequest) => void;
  onAdminRevalidate: (req: OvertimeRequest) => void;
  onReportNoShow: (req: OvertimeRequest) => void;
  onReleaseExpired: (req: OvertimeRequest) => void;
  onArchiveRequest: (req: OvertimeRequest, archived: boolean) => void;
  onBulkArchiveOctime: (targets: OvertimeRequest[]) => Promise<void>;
  onDelete: (req: OvertimeRequest) => void;
  onGoToExcel: () => void;
}

type AdminFilter =
  | 'pending_prevalidation'
  | 'needs_revalidation'
  | 'validated_for_octime'
  | 'no_show'
  | 'archived'
  | 'all';

export function AdminWorkspace({
  requests,
  loading,
  highlightedRequestId,
  onPreApprove,
  onReject,
  onAdminRevalidate,
  onReportNoShow,
  onReleaseExpired,
  onArchiveRequest,
  onBulkArchiveOctime,
  onDelete,
  onGoToExcel
}: AdminWorkspaceProps) {
  const headingId = useId();
  const [filter, setFilter] = useState<AdminFilter>('needs_revalidation');
  const [searchTerm, setSearchTerm] = useState('');
  const [bulkArchiving, setBulkArchiving] = useState(false);

  const counts = useMemo(() => {
    let pending = 0;
    let reval = 0;
    let ready = 0;
    let noShow = 0;
    let archived = 0;
    requests.forEach((r) => {
      if (r.archive?.archived) {
        archived += 1;
        return;
      }
      if (r.status === 'pending_prevalidation') pending += 1;
      else if (r.status === 'no_show') noShow += 1;
      else if (
        r.status === 'employee_confirmed' ||
        r.status === 'pre_approved' ||
        r.status === 'admin_pre_revalidated'
      ) {
        reval += 1;
      } else if (r.status === 'validated_for_octime') {
        ready += 1;
      }
    });
    return {
      pending,
      reval,
      ready,
      noShow,
      archived,
      all: requests.length - archived
    };
  }, [requests]);

  const filtered = useMemo(() => {
    const cleanQuery = normalizeEmployeeKey(searchTerm, '');
    return requests.filter((req) => {
      const isArchived = Boolean(req.archive?.archived);
      if (filter === 'archived') {
        if (!isArchived) return false;
      } else {
        if (isArchived) return false;
        if (filter === 'pending_prevalidation' && req.status !== 'pending_prevalidation') {
          return false;
        }
        if (filter === 'no_show' && req.status !== 'no_show') {
          return false;
        }
        if (
          filter === 'needs_revalidation' &&
          req.status !== 'employee_confirmed' &&
          req.status !== 'pre_approved' &&
          req.status !== 'admin_pre_revalidated'
        ) {
          return false;
        }
        if (filter === 'validated_for_octime' && req.status !== 'validated_for_octime') {
          return false;
        }
      }
      if (!cleanQuery) return true;
      const hay = `${req.employeeKey} ${req.corpsMetier.toLowerCase()} ${req.refCode.toLowerCase()} ${req.service.toLowerCase()} ${req.motif.toLowerCase()}`;
      return hay.includes(cleanQuery);
    });
  }, [requests, filter, searchTerm]);

  return (
    <section className="glass-surface-strong panel-pad" aria-labelledby={headingId}>
      <div className="section-header">
        <div>
          <h2 id={headingId} className="section-title title-with-info">
            <ShieldCheck size={22} aria-hidden="true" />
            <span>Revalidation des créneaux</span>
            <InfoTip
              label="Aide sur le pilotage des revalidations"
              text="Suivez les créneaux attribués aux collaborateurs, signalez d'éventuelles non-présentations et effectuez la revalidation finale avant l'export Octime."
            />
          </h2>
        </div>

        <div className="action-group">
          {counts.ready > 0 && (
            <button
              type="button"
              className="btn btn-glass btn-sm"
              disabled={bulkArchiving}
              onClick={async () => {
                setBulkArchiving(true);
                try {
                  await onBulkArchiveOctime(
                    requests.filter(
                      (r) => r.status === 'validated_for_octime' && !r.archive?.archived
                    )
                  );
                } finally {
                  setBulkArchiving(false);
                }
              }}
            >
              <Archive size={15} aria-hidden="true" />
              {bulkArchiving
                ? 'Archivage…'
                : `Tout archiver (${counts.ready})`}
            </button>
          )}
          <button type="button" className="btn btn-emerald" onClick={onGoToExcel}>
            <FileSpreadsheet size={17} aria-hidden="true" />
            Extraction Excel Octime ({counts.ready})
          </button>
        </div>
      </div>

      <search>
        <div className="filter-bar">
          <div style={{ position: 'relative', flex: '1 1 260px' }}>
            <label htmlFor="admin-search" className="visually-hidden">
              Rechercher un collaborateur, une référence ou un service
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
              id="admin-search"
              type="search"
              className="glass-input"
              style={{ paddingLeft: 40 }}
              placeholder="Rechercher par nom, prénom, réf. HS-xxxx ou service..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
        </div>
      </search>

      <div className="filter-pills" role="group" aria-label="Filtrer par étape admin">
        {counts.pending > 0 && (
          <button
            type="button"
            className="filter-pill"
            aria-pressed={filter === 'pending_prevalidation'}
            onClick={() => setFilter('pending_prevalidation')}
          >
            À valider ({counts.pending})
          </button>
        )}
        <button
          type="button"
          className="filter-pill"
          aria-pressed={filter === 'needs_revalidation'}
          onClick={() => setFilter('needs_revalidation')}
        >
          Suivi &amp; Revalidation après heures ({counts.reval})
        </button>
        <button
          type="button"
          className="filter-pill"
          aria-pressed={filter === 'validated_for_octime'}
          onClick={() => setFilter('validated_for_octime')}
        >
          Prêtes Octime ({counts.ready})
        </button>
        <button
          type="button"
          className="filter-pill"
          aria-pressed={filter === 'no_show'}
          onClick={() => setFilter('no_show')}
        >
          Non-présentations ({counts.noShow})
        </button>
        <button
          type="button"
          className="filter-pill"
          aria-pressed={filter === 'archived'}
          onClick={() => setFilter('archived')}
        >
          Archives ({counts.archived})
        </button>
        <button
          type="button"
          className="filter-pill"
          aria-pressed={filter === 'all'}
          onClick={() => setFilter('all')}
        >
          Actives ({counts.all})
        </button>
      </div>

      {loading ? (
        <div className="empty-state" role="status" aria-busy="true">
          Chargement des créneaux en temps réel...
        </div>
      ) : filtered.length === 0 ? (
        <div className="empty-state">
          <Inbox size={28} aria-hidden="true" style={{ marginBottom: 8 }} />
          <p style={{ margin: 0, fontWeight: 700 }}>
            Aucun créneau dans cette file.
          </p>
          <p className="field-hint" style={{ marginTop: 4 }}>
            Changez d’onglet ci-dessus pour consulter les autres étapes du cycle de validation.
          </p>
        </div>
      ) : (
        <ul className="request-list" role="list">
          {filtered.map((req) => (
            <RequestCard
              key={req.id}
              request={req}
              mode="admin"
              isTracked={false}
              isHighlighted={highlightedRequestId === req.id}
              onAdminPreApprove={onPreApprove}
              onAdminReject={onReject}
              onAdminRevalidate={onAdminRevalidate}
              onAdminReportNoShow={onReportNoShow}
              onAdminReleaseExpired={onReleaseExpired}
              onAdminArchive={onArchiveRequest}
              onAdminDelete={onDelete}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
