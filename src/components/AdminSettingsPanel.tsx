import { useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  Database,
  Mail,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Search,
  ShieldAlert,
  Sliders,
  Trash2,
  Users
} from 'lucide-react';
import { INITIAL_STAFF_DIRECTORY } from '../data/planningSeed';
import type {
  CorpsMetier,
  MailQueueItem,
  OfferRulesConfig,
  OvertimeRequest,
  PlanningConfig,
  StaffMember,
  StaffMemberSeed,
  WeekLetter
} from '../types/overtime';
import { computeRotationLineWeekHours } from '../utils/planning';
import { countActiveNoShows } from '../utils/quota';
import { CORPS_METIER_META } from '../utils/status';
import { formatPersonName, formatRelativeTimestampFr } from '../utils/time';
import { useSlidingIndicator } from '../hooks/useSlidingIndicator';
import { InfoTip } from './InfoTip';

interface AdminSettingsPanelProps {
  adminEmail: string;
  rules: OfferRulesConfig;
  planningConfig: PlanningConfig;
  staffDirectory: StaffMember[];
  requests: OvertimeRequest[];
  mailQueue: MailQueueItem[];
  onSaveRules: (nextRules: {
    maxSlotsPerMonth: number;
    weeklyMaxTotalHours: number;
    monthlyMaxOvertimeHours: number;
    engagementDeadlineHours: number;
    maxNoShowsBeforeBlock: number;
    emailWebhookUrl: string;
  }) => Promise<void>;
  onSeedDatabase: () => Promise<{ importedStaff: number }>;
  onUpsertStaff: (
    input: Omit<StaffMemberSeed, 'employeeKey'>,
    existingId?: string
  ) => Promise<string>;
  onDeleteStaff: (staffId: string) => Promise<void>;
  onForgiveNoShows: (employeeKey: string) => Promise<number>;
}

type SettingsTab = 'staff' | 'planning' | 'rules';

const WEEK_LETTERS: WeekLetter[] = ['A', 'B', 'C', 'D', 'E', 'F'];
const DAY_LABELS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
const CORPS_OPTIONS: Array<CorpsMetier | 'Autre'> = [
  'AS',
  'IDE',
  'AES',
  'AMP',
  'Educateur',
  'Autre'
];

export function AdminSettingsPanel({
  rules,
  planningConfig,
  staffDirectory,
  requests,
  mailQueue,
  onSaveRules,
  onSeedDatabase,
  onUpsertStaff,
  onDeleteStaff,
  onForgiveNoShows
}: AdminSettingsPanelProps) {
  const [tab, setTab] = useState<SettingsTab>('staff');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const { containerRef: subtabsRef, rect: subtabIndicator } = useSlidingIndicator(
    `${tab}-${staffDirectory.length}-${mailQueue.length}`
  );

  // --- Onglet Pros & Équipes ---
  const [searchQuery, setSearchQuery] = useState('');
  const [corpsFilter, setCorpsFilter] = useState<string>('ALL');
  const [seeding, setSeeding] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [nom, setNom] = useState('');
  const [prenom, setPrenom] = useState('');
  const [email, setEmail] = useState('');
  const [corpsMetier, setCorpsMetier] = useState<CorpsMetier | 'Autre'>('AS');
  const [fonctionRaw, setFonctionRaw] = useState('Aide soignant');
  const [service, setService] = useState('MAS');
  const [rotationLineId, setRotationLineId] = useState<string>('');
  const [pauseGroup, setPauseGroup] = useState<'A' | 'B' | ''>('');
  const [active, setActive] = useState(true);
  const [note, setNote] = useState('');
  const [savingStaff, setSavingStaff] = useState(false);

  // --- Onglet Règles & Mail ---
  const [maxSlotsPerMonth, setMaxSlotsPerMonth] = useState(rules.maxSlotsPerMonth);
  const [weeklyMaxTotalHours, setWeeklyMaxTotalHours] = useState(rules.weeklyMaxTotalHours);
  const [monthlyMaxOvertimeHours, setMonthlyMaxOvertimeHours] = useState(
    rules.monthlyMaxOvertimeHours
  );
  const [engagementDeadlineHours, setEngagementDeadlineHours] = useState(
    rules.engagementDeadlineHours
  );
  const [maxNoShowsBeforeBlock, setMaxNoShowsBeforeBlock] = useState(
    rules.maxNoShowsBeforeBlock
  );
  const [emailWebhookUrl, setEmailWebhookUrl] = useState(rules.emailWebhookUrl);
  const [savingRules, setSavingRules] = useState(false);

  useEffect(() => {
    setMaxSlotsPerMonth(rules.maxSlotsPerMonth);
    setWeeklyMaxTotalHours(rules.weeklyMaxTotalHours);
    setMonthlyMaxOvertimeHours(rules.monthlyMaxOvertimeHours);
    setEngagementDeadlineHours(rules.engagementDeadlineHours);
    setMaxNoShowsBeforeBlock(rules.maxNoShowsBeforeBlock);
    setEmailWebhookUrl(rules.emailWebhookUrl);
  }, [rules]);

  const effectiveStaff: Array<StaffMemberSeed & { id?: string; synced: boolean }> = useMemo(() => {
    if (staffDirectory.length > 0) {
      return staffDirectory.map((s) => ({ ...s, synced: true }));
    }
    return INITIAL_STAFF_DIRECTORY.map((s) => ({ ...s, synced: false }));
  }, [staffDirectory]);

  const filteredStaff = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return effectiveStaff.filter((s) => {
      if (corpsFilter !== 'ALL' && s.corpsMetier !== corpsFilter) return false;
      if (!q) return true;
      const haystack = `${s.nom} ${s.prenom} ${s.email} ${s.fonctionRaw} ${s.service} ${s.rotationLineId || ''}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [effectiveStaff, searchQuery, corpsFilter]);

  function resetStaffForm() {
    setEditingId(undefined);
    setNom('');
    setPrenom('');
    setEmail('');
    setCorpsMetier('AS');
    setFonctionRaw('Aide soignant');
    setService('MAS');
    setRotationLineId('');
    setPauseGroup('');
    setActive(true);
    setNote('');
  }

  function startEditStaff(member: StaffMemberSeed & { id?: string }) {
    setEditingId(member.id);
    setNom(member.nom);
    setPrenom(member.prenom);
    setEmail(member.email);
    setCorpsMetier(member.corpsMetier);
    setFonctionRaw(member.fonctionRaw || member.corpsMetier);
    setService(member.service || 'MAS');
    setRotationLineId(member.rotationLineId || '');
    setPauseGroup(member.pauseGroup || '');
    setActive(member.active);
    setNote(member.note || '');
    setFeedback(null);
  }

  async function handleSeed() {
    setSeeding(true);
    setFeedback(null);
    try {
      const res = await onSeedDatabase();
      setFeedback({
        type: 'ok',
        text:
          res.importedStaff > 0
            ? `Base synchronisée : ${res.importedStaff} professionnels importés et planning 6 semaines enregistré dans Firebase.`
            : 'Planning 6 semaines actualisé dans Firebase (tous les professionnels NetSoins sont déjà présents).'
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erreur lors de la synchronisation.'
      });
    } finally {
      setSeeding(false);
    }
  }

  async function handleSaveStaff(e: React.FormEvent) {
    e.preventDefault();
    setSavingStaff(true);
    setFeedback(null);
    try {
      await onUpsertStaff(
        {
          nom,
          prenom,
          email,
          corpsMetier,
          fonctionRaw: fonctionRaw.trim() || corpsMetier,
          service: service.trim() || 'MAS',
          rotationLineId: rotationLineId || null,
          pauseGroup: pauseGroup || null,
          active,
          note
        },
        editingId
      );
      setFeedback({
        type: 'ok',
        text: editingId
          ? `Fiche de ${formatPersonName(prenom, nom)} mise à jour.`
          : `${formatPersonName(prenom, nom)} ajouté(e) à la base de données.`
      });
      resetStaffForm();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Impossible d’enregistrer cette fiche.'
      });
    } finally {
      setSavingStaff(false);
    }
  }

  async function handleSaveRulesSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSavingRules(true);
    setFeedback(null);
    try {
      await onSaveRules({
        maxSlotsPerMonth: Number(maxSlotsPerMonth),
        weeklyMaxTotalHours: Number(weeklyMaxTotalHours),
        monthlyMaxOvertimeHours: Number(monthlyMaxOvertimeHours),
        engagementDeadlineHours: Number(engagementDeadlineHours),
        maxNoShowsBeforeBlock: Number(maxNoShowsBeforeBlock),
        emailWebhookUrl: emailWebhookUrl.trim()
      });
      setFeedback({
        type: 'ok',
        text: 'Règles de quota, délai d’engagement, non-présentations et messagerie enregistrés.'
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erreur lors de la sauvegarde des règles.'
      });
    } finally {
      setSavingRules(false);
    }
  }

  return (
    <section className="settings-workspace" aria-label="Paramétrage ChronoGlace">
      <div className="glass-panel settings-hero">
        <div className="settings-hero-top">
          <div>
            <span className="eyebrow">Administration</span>
            <h2 className="panel-title title-with-info">
              <span>Paramétrage</span>
              <InfoTip
                label="Aide sur le paramétrage"
                text="Gérez l’annuaire NetSoins pour les e-mails Firebase, consultez le roulement 6 semaines 2027 et ajustez les seuils (délai 2h, 2 non-présentations, 48h/semaine)."
              />
            </h2>
          </div>
          <button
            type="button"
            className="btn-secondary"
            disabled={seeding}
            onClick={handleSeed}
          >
            <Database size={16} aria-hidden="true" />
            <span>
              {seeding
                ? 'Synchronisation…'
                : staffDirectory.length > 0
                  ? `Resynchroniser NetSoins (${INITIAL_STAFF_DIRECTORY.length})`
                  : `Initialiser la base (${INITIAL_STAFF_DIRECTORY.length} pros + 6 sem.)`}
            </span>
          </button>
        </div>

        <div
          ref={subtabsRef}
          className="settings-subtabs is-sliding"
          role="tablist"
          aria-label="Sections du paramétrage"
        >
          {subtabIndicator.visible && (
            <span
              className="subtab-indicator"
              aria-hidden="true"
              style={{
                width: `${subtabIndicator.width}px`,
                transform: `translate3d(${subtabIndicator.left}px, 0, 0)`
              }}
            />
          )}
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'staff'}
            className={`subtab-btn ${tab === 'staff' ? 'is-active' : ''}`}
            onClick={() => setTab('staff')}
          >
            <Users size={15} aria-hidden="true" />
            <span>Équipes & Pros ({effectiveStaff.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'planning'}
            className={`subtab-btn ${tab === 'planning' ? 'is-active' : ''}`}
            onClick={() => setTab('planning')}
          >
            <CalendarClock size={15} aria-hidden="true" />
            <span>Horaires & Roulement 6 sem.</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'rules'}
            className={`subtab-btn ${tab === 'rules' ? 'is-active' : ''}`}
            onClick={() => setTab('rules')}
          >
            <Sliders size={15} aria-hidden="true" />
            <span>Règles & E-mails Firebase ({mailQueue.length})</span>
          </button>
        </div>

        {feedback && (
          <div
            className={`alert-banner ${feedback.type === 'ok' ? 'alert-success' : 'alert-error'}`}
            role="status"
          >
            {feedback.text}
          </div>
        )}
      </div>

      {tab === 'staff' && (
        <div className="settings-staff-grid">
          <form className="glass-panel settings-staff-form" onSubmit={handleSaveStaff}>
            <div className="card-header-row">
              <h3 className="card-heading">
                {editingId ? 'Modifier un professionnel' : 'Ajouter un nouveau pro'}
              </h3>
              {editingId && (
                <button type="button" className="btn-ghost btn-xs" onClick={resetStaffForm}>
                  Nouveau
                </button>
              )}
            </div>

            <div className="form-two-col">
              <div className="field-group">
                <label htmlFor="staff-nom" className="field-label">Nom *</label>
                <input
                  id="staff-nom"
                  className="glass-input"
                  value={nom}
                  onChange={(e) => setNom(e.target.value)}
                  placeholder="DUPONT"
                  required
                />
              </div>
              <div className="field-group">
                <label htmlFor="staff-prenom" className="field-label">Prénom *</label>
                <input
                  id="staff-prenom"
                  className="glass-input"
                  value={prenom}
                  onChange={(e) => setPrenom(e.target.value)}
                  placeholder="Marie"
                  required
                />
              </div>
            </div>

            <div className="field-group">
              <label htmlFor="staff-email" className="field-label">
                Adresse e-mail professionnelle (confirmation & alertes)
              </label>
              <input
                id="staff-email"
                type="email"
                className="glass-input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="m.dupont@fondation-sjd.fr"
              />
            </div>

            <div className="form-two-col">
              <div className="field-group">
                <label htmlFor="staff-corps" className="field-label">Corps de métier</label>
                <select
                  id="staff-corps"
                  className="glass-input"
                  value={corpsMetier}
                  onChange={(e) => setCorpsMetier(e.target.value as CorpsMetier | 'Autre')}
                >
                  {CORPS_OPTIONS.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div className="field-group">
                <label htmlFor="staff-service" className="field-label">Service / Unité</label>
                <input
                  id="staff-service"
                  className="glass-input"
                  value={service}
                  onChange={(e) => setService(e.target.value)}
                  placeholder="MAS"
                />
              </div>
            </div>

            <div className="form-two-col">
              <div className="field-group">
                <label htmlFor="staff-rotation" className="field-label">
                  Ligne roulement 6 semaines
                </label>
                <select
                  id="staff-rotation"
                  className="glass-input"
                  value={rotationLineId}
                  onChange={(e) => setRotationLineId(e.target.value)}
                >
                  <option value="">Hors roulement AS Jour</option>
                  {planningConfig.rotations.map((r) => (
                    <option key={r.id} value={r.id}>{r.label}</option>
                  ))}
                </select>
              </div>
              <div className="field-group">
                <label htmlFor="staff-pause" className="field-label">Groupe pause</label>
                <select
                  id="staff-pause"
                  className="glass-input"
                  value={pauseGroup}
                  onChange={(e) => setPauseGroup(e.target.value as 'A' | 'B' | '')}
                >
                  <option value="">Non défini</option>
                  <option value="A">Groupe A</option>
                  <option value="B">Groupe B</option>
                </select>
              </div>
            </div>

            <div className="field-group">
              <label htmlFor="staff-fonction" className="field-label">Fonction NetSoins</label>
              <input
                id="staff-fonction"
                className="glass-input"
                value={fonctionRaw}
                onChange={(e) => setFonctionRaw(e.target.value)}
                placeholder="Aide soignant / Infirmier(ère)..."
              />
            </div>

            <div className="field-group">
              <label htmlFor="staff-note" className="field-label">Note interne (optionnel)</label>
              <input
                id="staff-note"
                className="glass-input"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Arrivée, contrat, disponibilité..."
              />
            </div>

            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={active}
                onChange={(e) => setActive(e.target.checked)}
              />
              <span>Collaborateur actif (destinataire des mails d’offres)</span>
            </label>

            <button type="submit" className="btn-primary" disabled={savingStaff}>
              {editingId ? <Save size={15} /> : <Plus size={15} />}
              <span>
                {savingStaff
                  ? 'Enregistrement…'
                  : editingId
                    ? 'Mettre à jour la fiche'
                    : 'Ajouter à la base Firebase'}
              </span>
            </button>
          </form>

          <div className="glass-panel settings-staff-list">
            <div className="staff-toolbar">
              <div className="search-input-wrap">
                <Search size={15} aria-hidden="true" />
                <input
                  type="search"
                  className="glass-input"
                  placeholder="Rechercher un nom, e-mail, roulement (L1…L6)…"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>
              <select
                className="glass-input"
                aria-label="Filtrer par corps de métier"
                value={corpsFilter}
                onChange={(e) => setCorpsFilter(e.target.value)}
              >
                <option value="ALL">Tous métiers ({effectiveStaff.length})</option>
                {CORPS_OPTIONS.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>

            {staffDirectory.length === 0 && (
              <div className="alert-banner" role="status">
                Aperçu local des {INITIAL_STAFF_DIRECTORY.length} professionnels extraits des fichiers
                NetSoins & Planning 2027. Cliquez sur « Initialiser la base » pour les enregistrer
                dans Firestore.
              </div>
            )}

            <div className="staff-table-wrap">
              <table className="staff-table">
                <thead>
                  <tr>
                    <th>Collaborateur</th>
                    <th>Métier</th>
                    <th>E-mail fondation</th>
                    <th>Roulement</th>
                    <th>Absences</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredStaff.map((member) => {
                    const noShows = countActiveNoShows(requests, member.employeeKey);
                    const blocked = noShows >= rules.maxNoShowsBeforeBlock;
                    const corpsMeta =
                      member.corpsMetier !== 'Autre'
                        ? CORPS_METIER_META[member.corpsMetier]
                        : null;
                    return (
                      <tr key={member.employeeKey} className={!member.active ? 'is-inactive' : ''}>
                        <td>
                          <strong>{formatPersonName(member.prenom, member.nom)}</strong>
                          <div className="table-subline">
                            {member.fonctionRaw} · {member.service}
                          </div>
                        </td>
                        <td>
                          <span className={`corps-badge tone-${corpsMeta?.pillTone || 'slate'}`}>
                            {member.corpsMetier}
                          </span>
                        </td>
                        <td className="table-email-cell">
                          {member.email || <span className="muted-tag">Sans mail</span>}
                        </td>
                        <td>
                          {member.rotationLineId ? (
                            <span className="status-pill tone-primary">
                              {member.rotationLineId}
                              {member.pauseGroup ? ` · P.${member.pauseGroup}` : ''}
                            </span>
                          ) : (
                            <span className="muted-tag">—</span>
                          )}
                        </td>
                        <td>
                          {noShows > 0 ? (
                            <div className="noshow-cell">
                              <span className={`status-pill ${blocked ? 'tone-danger' : 'tone-warning'}`}>
                                <ShieldAlert size={12} aria-hidden="true" />
                                {noShows}/{rules.maxNoShowsBeforeBlock}
                              </span>
                              <button
                                type="button"
                                className="btn-ghost btn-xs"
                                title="Réinitialiser / excuser les non-présentations"
                                onClick={async () => {
                                  const count = await onForgiveNoShows(member.employeeKey);
                                  setFeedback({
                                    type: 'ok',
                                    text: `${count} non-présentation(s) levée(s) pour ${formatPersonName(member.prenom, member.nom)}.`
                                  });
                                }}
                              >
                                <RotateCcw size={12} aria-hidden="true" /> Lever
                              </button>
                            </div>
                          ) : (
                            <span className="muted-tag">0</span>
                          )}
                        </td>
                        <td>
                          <div className="table-actions">
                            <button
                              type="button"
                              className="btn-ghost btn-xs"
                              onClick={() => startEditStaff(member)}
                              aria-label={`Modifier ${member.prenom} ${member.nom}`}
                            >
                              <Pencil size={13} />
                            </button>
                            {member.id && (
                              <button
                                type="button"
                                className="btn-ghost btn-xs"
                                onClick={async () => {
                                  await onDeleteStaff(member.id!);
                                  setFeedback({
                                    type: 'ok',
                                    text: `${formatPersonName(member.prenom, member.nom)} retiré(e) de l’annuaire.`
                                  });
                                }}
                                aria-label={`Supprimer ${member.prenom} ${member.nom}`}
                              >
                                <Trash2 size={13} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'planning' && (
        <div className="settings-planning-stack">
          <div className="glass-panel">
            <h3 className="card-heading title-with-info">
              <span>Référentiel des horaires (PLANNING AS JOUR 2027)</span>
              <InfoTip
                label="Fonctionnement du cycle 6 semaines"
                text={`Cycle de 6 semaines (Semaine A à Semaine F) ancré sur le lundi ${planningConfig.anchorMondayIso}. Calcule automatiquement le quota hebdomadaire disponible de chaque professionnel.`}
              />
            </h3>
            <div className="shift-cards-grid">
              {Object.values(planningConfig.shifts).map((s) => (
                <div key={s.code} className="shift-def-card">
                  <div className="shift-def-top">
                    <span className="status-pill tone-primary">{s.code}</span>
                    <strong>{s.effectiveHours}h eff.</strong>
                  </div>
                  <div className="shift-def-label">{s.label}</div>
                  {s.countsAsWork ? (
                    <div className="shift-def-meta">
                      {s.startTime} → {s.endTime} · {s.pauseLabel}
                    </div>
                  ) : (
                    <div className="shift-def-meta">Repos / non travaillé</div>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="glass-panel">
            <h3 className="card-heading">
              Matrice du roulement 6 semaines ({planningConfig.rotations.length} lignes)
            </h3>
            <div className="staff-table-wrap">
              <table className="planning-matrix-table">
                <thead>
                  <tr>
                    <th>Ligne</th>
                    {WEEK_LETTERS.map((w) => (
                      <th key={w}>Semaine {w} ({DAY_LABELS.join('·')})</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {planningConfig.rotations.map((line) => (
                    <tr key={line.id}>
                      <td>
                        <strong>{line.id}</strong>
                        <div className="table-subline">{line.label}</div>
                      </td>
                      {WEEK_LETTERS.map((w) => {
                        const codes = line.weeks[w] || [];
                        const hours = computeRotationLineWeekHours(line, w, planningConfig.shifts);
                        const margin = Math.max(
                          0,
                          Math.round((rules.weeklyMaxTotalHours - hours) * 100) / 100
                        );
                        return (
                          <td key={w}>
                            <div className="matrix-week-codes">
                              {codes.map((c, idx) => (
                                <span
                                  key={`${line.id}-${w}-${idx}`}
                                  className={`mini-code ${c === 'RH' || c === 'NT' ? 'is-off' : 'is-work'}`}
                                >
                                  {c}
                                </span>
                              ))}
                            </div>
                            <div className="matrix-week-hours">
                              <strong>{hours}h</strong> · reste {margin}h/{rules.weeklyMaxTotalHours}h
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'rules' && (
        <div className="settings-rules-grid">
          <form className="glass-panel settings-rules-form" onSubmit={handleSaveRulesSubmit}>
            <h3 className="card-heading">Plafonds, engagement & non-présentations</h3>

            <div className="form-two-col">
              <div className="field-group">
                <label htmlFor="rule-slots" className="field-label">
                  Créneaux max / pro / mois
                </label>
                <input
                  id="rule-slots"
                  type="number"
                  min={1}
                  max={31}
                  className="glass-input"
                  value={maxSlotsPerMonth}
                  onChange={(e) => setMaxSlotsPerMonth(Number(e.target.value))}
                />
              </div>
              <div className="field-group">
                <label htmlFor="rule-weekly" className="field-label">
                  Plafond hebdo (planning + sup) h
                </label>
                <input
                  id="rule-weekly"
                  type="number"
                  min={20}
                  max={80}
                  step={0.5}
                  className="glass-input"
                  value={weeklyMaxTotalHours}
                  onChange={(e) => setWeeklyMaxTotalHours(Number(e.target.value))}
                />
              </div>
            </div>

            <div className="form-two-col">
              <div className="field-group">
                <label htmlFor="rule-deadline" className="field-label">
                  Délai signature engagement (heures)
                </label>
                <input
                  id="rule-deadline"
                  type="number"
                  min={0.5}
                  max={48}
                  step={0.5}
                  className="glass-input"
                  value={engagementDeadlineHours}
                  onChange={(e) => setEngagementDeadlineHours(Number(e.target.value))}
                />
              </div>
              <div className="field-group">
                <label htmlFor="rule-noshow" className="field-label">
                  Non-présentations avant blocage
                </label>
                <input
                  id="rule-noshow"
                  type="number"
                  min={1}
                  max={20}
                  className="glass-input"
                  value={maxNoShowsBeforeBlock}
                  onChange={(e) => setMaxNoShowsBeforeBlock(Number(e.target.value))}
                />
              </div>
            </div>

            <div className="form-two-col">
              <div className="field-group">
                <label htmlFor="rule-monthly-ot" className="field-label">
                  Plafond heures sup / mois (0 = désactivé)
                </label>
                <input
                  id="rule-monthly-ot"
                  type="number"
                  min={0}
                  max={200}
                  className="glass-input"
                  value={monthlyMaxOvertimeHours}
                  onChange={(e) => setMonthlyMaxOvertimeHours(Number(e.target.value))}
                />
              </div>
              <div className="field-group">
                <label htmlFor="rule-webhook" className="field-label">
                  Relais e-mail HTTPS Webhook (optionnel)
                </label>
                <input
                  id="rule-webhook"
                  type="url"
                  className="glass-input"
                  value={emailWebhookUrl}
                  onChange={(e) => setEmailWebhookUrl(e.target.value)}
                  placeholder="https://hook.eu2.make.com/..."
                />
              </div>
            </div>

            <div className="field-inline-info">
              <Mail size={15} aria-hidden="true" />
              <span>File e-mail Firebase active</span>
              <InfoTip
                label="Fonctionnement de l'envoi d'e-mails Firebase"
                text="Les e-mails (offres, attributions, signatures, absences) sont écrits dans Firestore (collection mail, schéma Trigger Email & Cloud Function sendQueuedMail). Sans plan Blaze, renseignez un webhook HTTPS ci-dessus pour un envoi SMTP immédiat."
              />
            </div>

            <button type="submit" className="btn-primary" disabled={savingRules}>
              <CheckCircle2 size={15} aria-hidden="true" />
              <span>{savingRules ? 'Enregistrement…' : 'Enregistrer les paramètres'}</span>
            </button>
          </form>

          <div className="glass-panel settings-mail-log">
            <h3 className="card-heading">File d’envoi des e-mails Firebase ({mailQueue.length})</h3>
            {mailQueue.length === 0 ? (
              <p className="empty-inline">
                Aucun e-mail mis en file d’attente pour le moment. Publiez une offre ou attribuez
                une candidature pour générer un e-mail.
              </p>
            ) : (
              <div className="mail-queue-list">
                {mailQueue.map((item) => (
                  <article key={item.id} className="mail-queue-card">
                    <div className="mail-queue-top">
                      <span className="status-pill tone-primary">{item.deliveryState}</span>
                      <span className="muted-tag">{item.targetRefCode}</span>
                      <span className="muted-tag">{formatRelativeTimestampFr(item.createdAt)}</span>
                    </div>
                    <strong className="mail-queue-subject">{item.message.subject}</strong>
                    <div className="table-subline">
                      À : {item.to.slice(0, 3).join(', ')}
                      {item.to.length > 3 ? ` (+${item.to.length - 3})` : ''}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
