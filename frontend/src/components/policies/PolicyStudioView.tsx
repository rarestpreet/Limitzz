import React, { useState, useEffect, useCallback, useRef } from 'react';
import { fetchProjects } from '../../api/projects';
import { fetchPoliciesByProject, updatePolicyStatus, deletePolicy } from '../../api/policies';
import { Project } from '../../types/project';
import { AlgorithmType, Policy, PolicyStatus } from '../../types/policy';
import { MAX_PAGE_SIZE, PageResponse } from '../../types/pagination';
import { CreateProjectModal } from './CreateProjectModal';
import { PolicyBuilderModal } from './PolicyBuilderModal';
import { EditPolicyModal } from './EditPolicyModal';
import { PolicyCodeSnippetModal } from './PolicyCodeSnippetModal';
import { formatKeyStrategyLabel, KEY_STRATEGY_DETAILS } from '../../utils/keyStrategy';
import { FolderPlus, Plus, Trash2, Power, RotateCw, AlertCircle, Edit3, Code2, Search, X } from 'lucide-react';
import { SectionHead } from '../fx/SectionHead';
import { Pagination } from '../ui/Pagination';
import { CopyButton } from '../ui/CopyButton';
import { ProtectionSettingsPanel } from './ProtectionSettingsPanel';
import { OverridesPanel } from './OverridesPanel';
import { RedZonesPanel } from './RedZonesPanel';
import { fetchProtectionSettings, updateProtectionSettings } from '../../api/protection';
import { ProtectionSettings, UpdateProtectionRequest } from '../../types/protection';
import { SignalMode, SignalName } from '../../types/policy';
import { SENSITIVE_CATEGORY_LABEL, SIGNAL_MODE_LABEL, SIGNAL_MODE_TONE } from '../../utils/protection';
import { useDebouncedValue } from '../../hooks/useTimers';
import { FAIL_MODE_LABEL, LIMIT_TYPE_LABEL, summarizeLimit } from '../../utils/policyFormat';

const STATUS_FILTERS: { value: '' | PolicyStatus; label: string }[] = [
  { value: '', label: 'All' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'INACTIVE', label: 'Inactive' },
];

const TYPE_FILTERS: { value: '' | AlgorithmType; label: string }[] = [
  { value: '', label: 'Any type' },
  { value: 'TOKEN_BUCKET', label: LIMIT_TYPE_LABEL.TOKEN_BUCKET },
  { value: 'ANCHORED_WINDOW', label: LIMIT_TYPE_LABEL.ANCHORED_WINDOW },
];

export const PolicyStudioView: React.FC = () => {
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProject, setSelectedProject] = useState<Project | null>(null);

  const [pageData, setPageData] = useState<PageResponse<Policy> | null>(null);
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(5);
  const [endpointInput, setEndpointInput] = useState('');
  const [statusFilter, setStatusFilter] = useState<'' | PolicyStatus>('');
  const [typeFilter, setTypeFilter] = useState<'' | AlgorithmType>('');
  const endpointSearch = useDebouncedValue(endpointInput.trim(), 300);

  const [loadingProjects, setLoadingProjects] = useState<boolean>(true);
  const [loadingPolicies, setLoadingPolicies] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const [createProjectModalOpen, setCreateProjectModalOpen] = useState(false);
  const [createPolicyModalOpen, setCreatePolicyModalOpen] = useState(false);
  const [editingPolicy, setEditingPolicy] = useState<Policy | null>(null);
  const [selectedSnippetPolicy, setSelectedSnippetPolicy] = useState<Policy | null>(null);

  const [protection, setProtection] = useState<ProtectionSettings | null>(null);
  const [protectionLoading, setProtectionLoading] = useState(true);
  const [protectionSaving, setProtectionSaving] = useState(false);
  const [protectionError, setProtectionError] = useState<string | null>(null);
  const [controlsTab, setControlsTab] = useState<'overrides' | 'zones'>('overrides');

  const policies = pageData?.content ?? [];
  const filtering = Boolean(endpointSearch || statusFilter || typeFilter);
  const requestId = useRef(0);

  // Projects feed the picker, so load them all at once (deleted projects are hidden)
  const loadProjects = useCallback(async () => {
    setLoadingProjects(true);
    setError(null);
    try {
      const data = await fetchProjects({ size: MAX_PAGE_SIZE, sort: 'name,asc' });
      const visible = data.content.filter(p => p.status !== 'TERMINATED');
      setProjects(visible);
      setSelectedProject(prev => {
        const kept = prev && visible.find(p => p.id === prev.id);
        return kept || visible[0] || null;
      });
    } catch (err: any) {
      setError(err.message || 'Failed to load projects');
    } finally {
      setLoadingProjects(false);
    }
  }, []);

  useEffect(() => {
    loadProjects();
  }, [loadProjects]);

  const loadProtection = useCallback(async () => {
    setProtectionLoading(true);
    setProtectionError(null);
    try {
      setProtection(await fetchProtectionSettings());
    } catch (err: any) {
      setProtectionError(err.message || 'Failed to load protection settings');
    } finally {
      setProtectionLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProtection();
  }, [loadProtection]);

  /** The PUT replaces all settings: always send every signal mode and the device-signals opt-in. */
  const saveProtection = async (patch: Partial<UpdateProtectionRequest>) => {
    setProtectionSaving(true);
    setProtectionError(null);
    try {
      setProtection(
        await updateProtectionSettings({
          signalModes: patch.signalModes ?? protection?.signalModes ?? {},
          deviceSignals: patch.deviceSignals ?? protection?.deviceSignals ?? false,
          autoCreatePolicies: patch.autoCreatePolicies ?? protection?.autoCreatePolicies ?? false,
          defaultPolicyTemplate:
            patch.defaultPolicyTemplate !== undefined ? patch.defaultPolicyTemplate : protection?.defaultPolicyTemplate ?? null,
        })
      );
    } catch (err: any) {
      setProtectionError(err.message || 'Failed to update protection settings');
    } finally {
      setProtectionSaving(false);
    }
  };

  const changeAccountMode = (signal: SignalName, mode: SignalMode | null) => {
    const signalModes = { ...(protection?.signalModes ?? {}) };
    delete signalModes[signal];
    if (mode) signalModes[signal] = mode;
    return saveProtection({ signalModes });
  };

  /** Mode in effect for one policy: its own setting, else the account / global one. */
  const guardModeFor = (policy: Policy): SignalMode | undefined =>
    policy.protection?.signalModes?.SENSITIVE_ROUTE_GUARD ?? protection?.effectiveModes?.SENSITIVE_ROUTE_GUARD;

  const loadPolicies = useCallback(async () => {
    if (!selectedProject) {
      setPageData(null);
      return;
    }
    const id = ++requestId.current;
    setLoadingPolicies(true);
    setError(null);
    try {
      const data = await fetchPoliciesByProject(selectedProject.id, {
        page,
        size,
        endpoint: endpointSearch || undefined,
        status: statusFilter || undefined,
        algorithmType: typeFilter || undefined,
      });
      if (id !== requestId.current) return; // superseded by a newer request
      // A delete can empty the last page; step back instead of showing an empty table
      if (data.content.length === 0 && page > 0) {
        setPage(page - 1);
        return;
      }
      setPageData(data);
    } catch (err: any) {
      setError(err.message || 'Failed to load policies for selected project');
    } finally {
      if (id === requestId.current) setLoadingPolicies(false);
    }
  }, [selectedProject, page, size, endpointSearch, statusFilter, typeFilter]);

  useEffect(() => {
    loadPolicies();
  }, [loadPolicies]);

  // A new endpoint search starts from the first page (other filters reset it directly)
  useEffect(() => {
    setPage(0);
  }, [endpointSearch]);

  const resetTo = <T,>(setter: (v: T) => void) => (value: T) => {
    setter(value);
    setPage(0);
  };
  const changeStatusFilter = resetTo(setStatusFilter);
  const changeTypeFilter = resetTo(setTypeFilter);
  const changeSize = resetTo(setSize);
  const changeProject = resetTo(setSelectedProject);

  const clearFilters = () => {
    setEndpointInput('');
    setStatusFilter('');
    setTypeFilter('');
    setPage(0);
  };

  /** After a create/update/delete: refresh the table and the project's policy count. */
  const refreshAfterChange = () => {
    loadPolicies();
    loadProjects();
  };

  const handleStatusToggle = async (policy: Policy) => {
    const nextStatus: PolicyStatus = policy.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    setError(null);
    try {
      await updatePolicyStatus(policy.id, nextStatus);
      loadPolicies();
    } catch (err: any) {
      setError(`Could not ${nextStatus === 'ACTIVE' ? 'activate' : 'deactivate'} “${policy.name}”: ${err.message}`);
    }
  };

  const handleDeletePolicy = async (policyId: string, policyName: string) => {
    if (!window.confirm(`Are you sure you want to delete policy "${policyName}"?`)) {
      return;
    }
    setError(null);
    try {
      await deletePolicy(policyId);
      refreshAfterChange();
    } catch (err: any) {
      setError(`Could not delete “${policyName}”: ${err.message}`);
    }
  };

  const btnPrimary =
    'flex items-center gap-2 px-4 py-2.5 bg-[#ef233c] hover:bg-[#ff3b52] press text-[#060505] font-[family-name:var(--font-display)] font-bold uppercase tracking-[0.06em] text-xs disabled:opacity-40 disabled:cursor-not-allowed';
  const btnSecondary =
    'flex items-center gap-2 px-4 py-2.5 border border-white/[0.14] hover:border-white/30 text-[#e5e1e4] font-[family-name:var(--font-display)] font-semibold uppercase tracking-[0.06em] text-xs transition-colors';
  const iconBtn = 'p-2 border border-white/[0.1] text-[#8f8a85] hover:text-[#f2efe9] hover:border-white/30 transition-colors';

  return (
    <div className="w-full py-12 px-4 sm:px-6 lg:px-8 max-w-site mx-auto flex flex-col gap-8">
      <SectionHead
        index="P"
        label="Policy studio"
        jp="規則"
        title="Projects & policies"
        aside={
          <div className="flex items-center gap-3">
            <button onClick={() => setCreateProjectModalOpen(true)} className={btnSecondary}>
              <FolderPlus className="w-4 h-4" />
              Project
            </button>
            <button disabled={!selectedProject} onClick={() => setCreatePolicyModalOpen(true)} className={btnPrimary}>
              <Plus className="w-4 h-4" />
              Policy
            </button>
          </div>
        }
      />

      <p className="-mt-3 text-sm text-[#8f8a85] max-w-2xl">
        A policy says how often an endpoint may be called, and per what (IP, user, or both). Group policies by project, one
        project per app or environment.
      </p>

      <div className="md:hidden flex gap-3 -mt-2">
        <button onClick={() => setCreateProjectModalOpen(true)} className={btnSecondary}>
          <FolderPlus className="w-4 h-4" /> Project
        </button>
        <button disabled={!selectedProject} onClick={() => setCreatePolicyModalOpen(true)} className={btnPrimary}>
          <Plus className="w-4 h-4" /> Policy
        </button>
      </div>

      {error && (
        <div className="p-4 border-l-2 border-[#f43f5e] bg-[#93000a]/15 text-xs text-[#ffdad6] flex items-center gap-2" role="alert">
          <AlertCircle className="w-4 h-4 text-[#f43f5e] shrink-0" />
          <span className="flex-1">{error}</span>
          <button
            onClick={() => (projects.length > 0 ? loadPolicies() : loadProjects())}
            className="inline-flex items-center gap-1 px-2 py-1 border border-[#f43f5e]/40 text-[#ffdad6] hover:bg-[#f43f5e]/10"
          >
            <RotateCw className="w-3 h-3" />
            Retry
          </button>
          <button onClick={() => setError(null)} className="text-[#f43f5e] hover:opacity-80" aria-label="Dismiss">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Project rail */}
      <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_auto] border border-white/[0.1]">
        <div className="flex flex-col gap-2 p-5 md:border-r border-white/[0.1]">
          <span className="field-label">Project</span>
          {loadingProjects ? (
            <span className="text-xs text-[#77716c] font-mono">Loading projects…</span>
          ) : projects.length === 0 ? (
            <span className="text-sm text-[#8f8a85]">No projects yet. Create one to add policies.</span>
          ) : (
            <select
              value={selectedProject?.id || ''}
              onChange={e => {
                const found = projects.find(p => p.id === e.target.value);
                if (found) changeProject(found);
              }}
              className="field font-semibold max-w-md"
            >
              {projects.map(p => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.policyCount ?? 0} policies)
                </option>
              ))}
            </select>
          )}
        </div>

        {selectedProject && (
          <dl className="grid grid-cols-2 divide-x divide-white/[0.1] border-t md:border-t-0 border-white/[0.1] font-mono text-xs">
            <div className="p-5 min-w-0">
              <dt className="field-label">Project ID</dt>
              <dd className="mt-2 flex items-start gap-2">
                <code className="text-[#f2efe9] select-all break-all leading-relaxed">{selectedProject.id}</code>
                <CopyButton value={selectedProject.id} label="Copy project ID" showText />
              </dd>
              <p className="mt-2 text-[11px] font-sans text-[#77716c] leading-snug">
                Send as <span className="font-mono text-[#c9c4bd]">projectId</span> when the same endpoint is limited in several projects.
              </p>
            </div>
            <div className="p-5">
              <dt className="field-label">Status</dt>
              <dd className="mt-2">
                <span className={`stamp ${selectedProject.status === 'ACTIVE' ? 'text-[#4edea3]' : 'text-[#ff5a36]'}`}>{selectedProject.status}</span>
              </dd>
            </div>
          </dl>
        )}
      </div>

      <ProtectionSettingsPanel
        settings={protection}
        loading={protectionLoading}
        saving={protectionSaving}
        error={protectionError}
        onChangeMode={changeAccountMode}
        onChangeDeviceSignals={enabled => saveProtection({ deviceSignals: enabled })}
        onChangeAutoCreate={(enabled, template) => saveProtection({ autoCreatePolicies: enabled, defaultPolicyTemplate: template })}
        onRetry={loadProtection}
      />

      {/* Policy register */}
      <div className="panel">
        <div className="px-5 py-3 border-b border-white/[0.1] flex flex-wrap items-center justify-between gap-3">
          <span className="field-label">Policies</span>
          {selectedProject && (
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[#77716c] pointer-events-none" />
                <input
                  type="search"
                  value={endpointInput}
                  onChange={e => setEndpointInput(e.target.value)}
                  placeholder="Search endpoint"
                  aria-label="Search policies by endpoint"
                  className="field !py-1.5 !pl-8 !w-52 font-mono text-xs"
                />
              </div>
              <select
                value={typeFilter}
                onChange={e => changeTypeFilter(e.target.value as '' | AlgorithmType)}
                aria-label="Filter by limit type"
                className="field !py-1.5 !w-auto font-mono text-xs"
              >
                {TYPE_FILTERS.map(f => (
                  <option key={f.label} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>
              <div className="flex border-t border-l border-white/[0.12]" role="radiogroup" aria-label="Filter by status">
                {STATUS_FILTERS.map(f => (
                  <button
                    key={f.label}
                    role="radio"
                    aria-checked={statusFilter === f.value}
                    onClick={() => changeStatusFilter(f.value)}
                    className={`px-2.5 py-1.5 border-r border-b border-white/[0.12] font-mono text-[11px] transition-colors ${
                      statusFilter === f.value ? 'bg-white/[0.08] text-[#f2efe9] shadow-[inset_0_-2px_0_0_#ef233c]' : 'text-[#8f8a85] hover:text-[#f2efe9]'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {loadingPolicies && !pageData ? (
          <div className="p-12 flex items-center justify-center gap-3 text-[#8f8a85]">
            <RotateCw className="w-4 h-4 animate-spin text-[#ef233c]" />
            <span className="text-xs font-mono">Loading policies…</span>
          </div>
        ) : !selectedProject ? (
          <div className="p-12 text-sm text-[#8f8a85]">Create or select a project to manage its policies.</div>
        ) : policies.length === 0 && filtering ? (
          <div className="p-12 text-sm text-[#8f8a85]">
            No policies match these filters.{' '}
            <button className="text-[#ff5a36] underline underline-offset-2" onClick={clearFilters}>
              Clear filters
            </button>
          </div>
        ) : policies.length === 0 ? (
          <div className="p-12 flex flex-col items-start gap-4 max-w-md">
            <span className="font-[family-name:var(--font-jp)] text-4xl text-[#ef233c]">空</span>
            <div>
              <p className="font-[family-name:var(--font-display)] uppercase text-xl font-bold text-[#f2efe9]">No policies yet</p>
              <p className="mt-1 text-sm text-[#8f8a85]">Add a policy for an endpoint, e.g. 100 requests per minute per user on /api/orders.</p>
            </div>
            <button onClick={() => setCreatePolicyModalOpen(true)} className={btnPrimary}>
              <Plus className="w-3.5 h-3.5" />
              Create first policy
            </button>
          </div>
        ) : (
          <div className={`overflow-x-auto transition-opacity ${loadingPolicies ? 'opacity-50' : ''}`} aria-busy={loadingPolicies}>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-white/[0.1] field-label">
                  <th className="py-3 px-5 font-normal">Policy / endpoint</th>
                  <th className="py-3 px-5 font-normal">Limit</th>
                  <th className="py-3 px-5 font-normal">Counted per</th>
                  <th className="py-3 px-5 font-normal">If unavailable</th>
                  <th className="py-3 px-5 font-normal">Status</th>
                  <th className="py-3 px-5 font-normal text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="text-[#e5e1e4]">
                {policies.map(policy => (
                  <tr key={policy.id} className="border-b border-white/[0.06] last:border-b-0 hover:bg-white/[0.02] transition-colors">
                    <td className="py-4 px-5">
                      <div className="flex flex-col">
                        <span className="font-semibold text-sm text-[#f2efe9]">
                          {policy.name}
                          {policy.createdVia === 'AUTO' && (
                            <span
                              className="ml-2 stamp text-[#ff5a36] align-middle"
                              title={`Created on first use by ${policy.createdBy ?? 'an API key'} (createIfNotExist). Review and adjust its limits.`}
                            >
                              Auto-created
                            </span>
                          )}
                          {policy.createdVia === 'API' && (
                            <span className="ml-2 stamp text-[#8f8a85] align-middle" title={`Created with ${policy.createdBy ?? 'an API key'}`}>
                              API
                            </span>
                          )}
                        </span>
                        <code className="text-[11px] font-mono text-[#ff5a36] mt-0.5">{policy.endpoint}</code>
                        {policy.sensitiveCategory && (() => {
                          const mode = guardModeFor(policy);
                          return (
                            <span
                              className="mt-1.5 inline-flex w-fit items-center gap-1.5 px-1.5 py-0.5 border border-white/[0.12] text-[10px] font-mono text-[#c9c4bd]"
                              title={`Sensitive route: an extra per-user limit applies${policy.protection?.signalModes?.SENSITIVE_ROUTE_GUARD ? ' (mode set on this policy)' : ' (mode follows the account setting)'}`}
                            >
                              Sensitive: {SENSITIVE_CATEGORY_LABEL[policy.sensitiveCategory]}
                              {mode && <span className={SIGNAL_MODE_TONE[mode]}>· {SIGNAL_MODE_LABEL[mode]}</span>}
                            </span>
                          );
                        })()}
                      </div>
                    </td>

                    <td className="py-4 px-5">
                      <div className="flex flex-col gap-0.5">
                        <span className="font-mono text-[#f2efe9]">{summarizeLimit(policy)}</span>
                        <span className="text-[11px] text-[#77716c]">{LIMIT_TYPE_LABEL[policy.algorithmType]}</span>
                      </div>
                    </td>

                    <td className="py-4 px-5">
                      <span
                        className="font-mono text-[11px] text-[#e5e1e4] border-b border-dotted border-white/30 cursor-help"
                        title={
                          policy.keyStrategy?.type === 'CUSTOM' || policy.keyStrategy?.type === 'COMPOSITE'
                            ? `Counted per combination of: ${(policy.keyStrategy.fields || policy.keyStrategy.custom || ['USER_ID', 'IP']).join(' + ')}`
                            : KEY_STRATEGY_DETAILS[policy.keyStrategy?.type as 'IP' | 'USER_ID' | 'ENDPOINT']?.shortDesc || ''
                        }
                      >
                        {formatKeyStrategyLabel(policy.keyStrategy)}
                      </span>
                    </td>

                    <td className="py-4 px-5">
                      <span className={`font-mono text-[11px] ${policy.failMode === 'FAIL_OPEN' ? 'text-[#4edea3]' : 'text-[#f43f5e]'}`}>
                        {FAIL_MODE_LABEL[policy.failMode]}
                      </span>
                    </td>

                    <td className="py-4 px-5">
                      <span className={`stamp ${policy.status === 'ACTIVE' ? 'text-[#4edea3]' : 'text-[#ff5a36]'}`}>{policy.status}</span>
                    </td>

                    <td className="py-4 px-5">
                      <div className="flex items-center justify-end gap-1">
                        <button onClick={() => setSelectedSnippetPolicy(policy)} title="Integration code" className={iconBtn}>
                          <Code2 className="w-3.5 h-3.5" />
                        </button>
                        <button onClick={() => setEditingPolicy(policy)} title="Edit policy" className={iconBtn}>
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleStatusToggle(policy)}
                          title={policy.status === 'ACTIVE' ? 'Deactivate policy' : 'Activate policy'}
                          className={iconBtn}
                        >
                          <Power className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleDeletePolicy(policy.id, policy.name)}
                          title="Delete policy"
                          className="p-2 border border-white/[0.1] text-[#8f8a85] hover:text-[#f43f5e] hover:border-[#f43f5e]/50 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {selectedProject && pageData && pageData.totalElements > 0 && (
          <Pagination
            page={pageData.pageNumber}
            size={size}
            totalPages={pageData.totalPages}
            totalElements={pageData.totalElements}
            onPageChange={setPage}
            onSizeChange={changeSize}
            disabled={loadingPolicies}
          />
        )}
      </div>

      {/* Account-wide traffic controls: overrides (I4) and red zones (A7) */}
      <div className="panel">
        <div className="px-5 py-3 border-b border-white/[0.1] flex flex-wrap items-center justify-between gap-3">
          <span className="field-label">Traffic controls</span>
          <div className="flex border-t border-l border-white/[0.12]" role="tablist" aria-label="Traffic controls">
            {([
              ['overrides', 'Overrides'],
              ['zones', 'Red zones'],
            ] as const).map(([value, label]) => (
              <button
                key={value}
                role="tab"
                aria-selected={controlsTab === value}
                onClick={() => setControlsTab(value)}
                className={`px-2.5 py-1.5 border-r border-b border-white/[0.12] font-mono text-[11px] ${
                  controlsTab === value
                    ? 'bg-white/[0.08] text-[#f2efe9] shadow-[inset_0_-2px_0_0_#ef233c]'
                    : 'text-[#8f8a85] hover:text-[#f2efe9]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        {controlsTab === 'overrides' ? <OverridesPanel deviceSignals={Boolean(protection?.deviceSignals)} /> : <RedZonesPanel />}
      </div>

      {/* Project & Policy Modals */}
      <CreateProjectModal
        isOpen={createProjectModalOpen}
        onClose={() => setCreateProjectModalOpen(false)}
        onProjectCreated={newProj => {
          setProjects(prev => [newProj, ...prev]);
          changeProject(newProj);
        }}
      />

      {selectedProject && (
        <PolicyBuilderModal
          isOpen={createPolicyModalOpen}
          projectId={selectedProject.id}
          projectName={selectedProject.name}
          onClose={() => setCreatePolicyModalOpen(false)}
          onPolicyCreated={() => refreshAfterChange()}
          protectionSettings={protection}
        />
      )}

      {selectedProject && editingPolicy && (
        <EditPolicyModal
          isOpen={!!editingPolicy}
          policy={editingPolicy}
          projectName={selectedProject.name}
          protectionSettings={protection}
          onClose={() => setEditingPolicy(null)}
          onPolicyUpdated={() => {
            setEditingPolicy(null);
            loadPolicies();
          }}
        />
      )}

      {selectedProject && selectedSnippetPolicy && (
        <PolicyCodeSnippetModal
          isOpen={!!selectedSnippetPolicy}
          policy={selectedSnippetPolicy}
          projectName={selectedProject.name}
          onClose={() => setSelectedSnippetPolicy(null)}
        />
      )}
    </div>
  );
};
