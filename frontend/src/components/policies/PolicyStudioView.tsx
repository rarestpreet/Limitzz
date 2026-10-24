import React, { useState, useEffect } from 'react';
import { fetchProjects } from '../../api/projects';
import { fetchPoliciesByProject, updatePolicyStatus, deletePolicy } from '../../api/policies';
import { Project } from '../../types/project';
import { Policy, PolicyStatus } from '../../types/policy';
import { CreateProjectModal } from './CreateProjectModal';
import { PolicyBuilderModal } from './PolicyBuilderModal';
import { EditPolicyModal } from './EditPolicyModal';
import { PolicyCodeSnippetModal } from './PolicyCodeSnippetModal';
import { formatKeyStrategyLabel, KEY_STRATEGY_DETAILS } from '../../utils/keyStrategy';
import { FolderPlus, Plus, Trash2, Power, RotateCw, AlertCircle, Edit3, Code2 } from 'lucide-react';
import { SectionHead } from '../fx/SectionHead';
import { FAIL_MODE_LABEL, LIMIT_TYPE_LABEL, summarizeLimit } from '../../utils/policyFormat';

export const PolicyStudioView: React.FC = () => {
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProject, setSelectedProject] = useState<Project | null>(null);
  const [policies, setPolicies] = useState<Policy[]>([]);

  const [loadingProjects, setLoadingProjects] = useState<boolean>(true);
  const [loadingPolicies, setLoadingPolicies] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const [createProjectModalOpen, setCreateProjectModalOpen] = useState(false);
  const [createPolicyModalOpen, setCreatePolicyModalOpen] = useState(false);
  const [editingPolicy, setEditingPolicy] = useState<Policy | null>(null);
  const [selectedSnippetPolicy, setSelectedSnippetPolicy] = useState<Policy | null>(null);

  // Load projects
  const loadProjects = async () => {
    setLoadingProjects(true);
    setError(null);
    try {
      const data = await fetchProjects();
      setProjects(data);
      if (data.length > 0) {
        // preserve or select first
        setSelectedProject(prev => prev && data.some(p => p.id === prev.id) ? prev : data[0]);
      } else {
        setSelectedProject(null);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load projects');
    } finally {
      setLoadingProjects(false);
    }
  };

  useEffect(() => {
    loadProjects();
  }, []);

  // Load policies whenever selectedProject changes
  useEffect(() => {
    if (!selectedProject) {
      setPolicies([]);
      return;
    }

    const loadPolicies = async () => {
      setLoadingPolicies(true);
      setError(null);
      try {
        const data = await fetchPoliciesByProject(selectedProject.id);
        setPolicies(data);
      } catch (err: any) {
        setError(err.message || 'Failed to load policies for selected project');
      } finally {
        setLoadingPolicies(false);
      }
    };

    loadPolicies();
  }, [selectedProject]);

  const handleStatusToggle = async (policy: Policy) => {
    const nextStatus: PolicyStatus = policy.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    try {
      await updatePolicyStatus(policy.id, nextStatus);
      setPolicies(prev =>
        prev.map(p => (p.id === policy.id ? { ...p, status: nextStatus } : p))
      );
    } catch (err: any) {
      alert(`Could not toggle policy status: ${err.message}`);
    }
  };

  const handleDeletePolicy = async (policyId: string, policyName: string) => {
    if (!window.confirm(`Are you sure you want to delete policy "${policyName}"?`)) {
      return;
    }
    try {
      await deletePolicy(policyId);
      setPolicies(prev => prev.filter(p => p.id !== policyId));
    } catch (err: any) {
      alert(`Could not delete policy: ${err.message}`);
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
        <div className="p-4 border-l-2 border-[#f43f5e] bg-[#93000a]/15 text-xs text-[#ffdad6] flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-[#f43f5e] shrink-0" />
          <span>{error}</span>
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
                if (found) setSelectedProject(found);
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
            <div className="p-5">
              <dt className="field-label">Project ID</dt>
              <dd className="mt-2 text-[#f2efe9] select-all" title={selectedProject.id}>
                {selectedProject.id.slice(0, 13)}…
              </dd>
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

      {/* Policy register */}
      <div className="panel">
        <div className="px-5 py-3 border-b border-white/[0.1] flex items-center justify-between">
          <span className="field-label">Policies</span>
          <span className="font-mono text-[11px] text-[#77716c]">{policies.length} policy(ies)</span>
        </div>

        {loadingPolicies ? (
          <div className="p-12 flex items-center justify-center gap-3 text-[#8f8a85]">
            <RotateCw className="w-4 h-4 animate-spin text-[#ef233c]" />
            <span className="text-xs font-mono">Loading policies…</span>
          </div>
        ) : !selectedProject ? (
          <div className="p-12 text-sm text-[#8f8a85]">Create or select a project to manage its policies.</div>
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
          <div className="overflow-x-auto">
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
                        <span className="font-semibold text-sm text-[#f2efe9]">{policy.name}</span>
                        <code className="text-[11px] font-mono text-[#ff5a36] mt-0.5">{policy.endpoint}</code>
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
      </div>

      {/* Project & Policy Modals */}
      <CreateProjectModal
        isOpen={createProjectModalOpen}
        onClose={() => setCreateProjectModalOpen(false)}
        onProjectCreated={newProj => {
          setProjects(prev => [newProj, ...prev]);
          setSelectedProject(newProj);
        }}
      />

      {selectedProject && (
        <PolicyBuilderModal
          isOpen={createPolicyModalOpen}
          projectId={selectedProject.id}
          projectName={selectedProject.name}
          onClose={() => setCreatePolicyModalOpen(false)}
          onPolicyCreated={newPol => {
            setPolicies(prev => [newPol, ...prev]);
          }}
        />
      )}

      {selectedProject && editingPolicy && (
        <EditPolicyModal
          isOpen={!!editingPolicy}
          policy={editingPolicy}
          projectName={selectedProject.name}
          onClose={() => setEditingPolicy(null)}
          onPolicyUpdated={updated => {
            setPolicies(prev => prev.map(p => (p.id === updated.id ? updated : p)));
            setEditingPolicy(null);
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
