import React, { useEffect, useState } from 'react';
import { Sliders, Plus, Trash2, Play, X, Loader2, ArrowUpRight } from 'lucide-react';
import {
  getPlanLimits,
  type Folder,
  type PlanTier,
  type Rule,
  type RuleCondition,
  type RuleField,
  type RuleOperator,
  type SidebarSnapshot,
  type Subscription,
  type Tag,
} from '../../shared/types';
import { api, isPlanLimitError } from '../api';

interface RulesModalProps {
  plan: PlanTier;
  folders: Folder[];
  subscriptions: Subscription[];
  tags: Tag[];
  onRulesApplied: (sidebar: SidebarSnapshot, message: string) => void;
  onOpenPricing: () => void;
  onClose: () => void;
}

export const RulesModal: React.FC<RulesModalProps> = ({
  plan,
  folders,
  subscriptions,
  tags,
  onRulesApplied,
  onOpenPricing,
  onClose,
}) => {
  const limits = getPlanLimits(plan);
  const [rules, setRules] = useState<Rule[]>([]);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);

  // New rule form
  const [name, setName] = useState('');
  const [scopeType, setScopeType] = useState<'all' | 'folder' | 'feed'>('all');
  const [scopeId, setScopeId] = useState('');
  const [matchMode, setMatchMode] = useState<'all' | 'any'>('all');
  const [conditions, setConditions] = useState<RuleCondition[]>([
    { field: 'title', operator: 'contains', value: '' },
  ]);
  const [markRead, setMarkRead] = useState(false);
  const [star, setStar] = useState(false);
  const [mute, setMute] = useState(false);
  const [addTagId, setAddTagId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [errorIsPlanLimit, setErrorIsPlanLimit] = useState(false);
  const [saving, setSaving] = useState(false);
  const atRuleLimit = limits.maxRules !== null && rules.length >= limits.maxRules;

  useEffect(() => {
    void api.getRules().then((res) => {
      setRules(res.rules);
      setLoading(false);
    });
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const validConditions = conditions.filter((c) => c.value.trim());
    if (!name.trim() || validConditions.length === 0) {
      setError('Give the rule a name and at least one keyword condition.');
      return;
    }
    if (!markRead && !star && !mute && !addTagId) {
      setError('Choose at least one action (mark read, star, mute, or add tag).');
      return;
    }

    setSaving(true);
    setErrorIsPlanLimit(false);
    try {
      const res = await api.createRule({
        name: name.trim(),
        scopeType,
        scopeId: scopeType === 'all' ? null : scopeId || null,
        matchMode,
        conditions: validConditions,
        actions: {
          markRead,
          star,
          mute,
          addTagId: addTagId || null,
        },
      });
      if (res.rule) {
        setRules((prev) => [res.rule, ...prev]);
      }
      setName('');
      setConditions([{ field: 'title', operator: 'contains', value: '' }]);
      setMarkRead(false);
      setStar(false);
      setMute(false);
      setAddTagId('');
    } catch (err) {
      setErrorIsPlanLimit(isPlanLimitError(err));
      setError(err instanceof Error ? err.message : 'Failed to save rule.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleEnabled = async (rule: Rule) => {
    const res = await api.updateRule(rule.id, { enabled: !rule.enabled });
    if (res.rule) {
      setRules((prev) => prev.map((r) => (r.id === rule.id ? res.rule : r)));
    }
  };

  const handleDelete = async (ruleId: string) => {
    await api.deleteRule(ruleId);
    setRules((prev) => prev.filter((r) => r.id !== ruleId));
  };

  const handleRunNow = async () => {
    setRunning(true);
    try {
      const res = await api.runRules();
      const updated = await api.getRules();
      setRules(updated.rules);
      onRulesApplied(
        res.sidebar,
        `Rules checked ${res.evaluated} unread articles (${res.matched} match${res.matched === 1 ? '' : 'es'})`
      );
    } finally {
      setRunning(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[90vh] rounded-xl border flex flex-col overflow-hidden"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-strong)',
          boxShadow: 'var(--shadow-modal)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="px-5 py-3.5 border-b flex items-center justify-between"
          style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
        >
          <div className="flex items-center gap-2">
            <Sliders className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            <h2 className="text-sm font-semibold">Rules &amp; Mute Filters</h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleRunNow}
              disabled={running || rules.length === 0}
              className="touch-action-btn px-2.5 py-1.5 sm:py-1 rounded text-xs font-medium border inline-flex items-center gap-1.5 hover:bg-[var(--bg-hover)] cursor-pointer disabled:opacity-50"
              style={{ borderColor: 'var(--border-strong)' }}
            >
              {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
              Run on unread now
            </button>
            <button
              type="button"
              onClick={onClose}
              className="touch-icon-btn p-2 sm:p-1.5 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <X className="w-5 h-5 sm:w-4 sm:h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {/* Create rule form */}
          <form
            onSubmit={handleCreate}
            className="p-4 rounded-lg border space-y-3.5"
            style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold">Create new rule</div>
              <div className="flex items-center gap-2 text-[11px] tabular-nums" style={{ color: atRuleLimit ? 'var(--danger)' : 'var(--text-muted)' }}>
                <span>
                  {rules.length} / {limits.maxRules === null ? 'Unlimited' : limits.maxRules} ({limits.name})
                </span>
                {plan !== 'pro' && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenPricing();
                    }}
                    className="font-medium inline-flex items-center gap-0.5 hover:underline cursor-pointer"
                    style={{ color: 'var(--accent)' }}
                  >
                    <span>Upgrade</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Rule name (e.g. Mute sponsored posts)"
                className="sm:col-span-1 px-2.5 py-1.5 text-xs rounded border outline-none"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              />
              <select
                value={scopeType}
                onChange={(e) => {
                  setScopeType(e.target.value as 'all' | 'folder' | 'feed');
                  setScopeId('');
                }}
                className="px-2.5 py-1.5 text-xs rounded border outline-none"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              >
                <option value="all">Applies to: All feeds</option>
                <option value="folder">Applies to: Specific folder</option>
                <option value="feed">Applies to: Specific feed</option>
              </select>

              {scopeType !== 'all' ? (
                <select
                  value={scopeId}
                  onChange={(e) => setScopeId(e.target.value)}
                  className="px-2.5 py-1.5 text-xs rounded border outline-none"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <option value="">Select {scopeType}…</option>
                  {scopeType === 'folder'
                    ? folders.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name}
                        </option>
                      ))
                    : subscriptions.map((s) => (
                        <option key={s.feedId} value={s.feedId}>
                          {s.title}
                        </option>
                      ))}
                </select>
              ) : (
                <select
                  value={matchMode}
                  onChange={(e) => setMatchMode(e.target.value as 'all' | 'any')}
                  className="px-2.5 py-1.5 text-xs rounded border outline-none"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <option value="all">Match ALL conditions</option>
                  <option value="any">Match ANY condition</option>
                </select>
              )}
            </div>

            {/* Conditions */}
            <div className="space-y-2">
              {conditions.map((cond, idx) => (
                <div key={idx} className="flex flex-wrap sm:flex-nowrap gap-2 items-center">
                  <select
                    value={cond.field}
                    onChange={(e) =>
                      setConditions((prev) =>
                        prev.map((c, i) => (i === idx ? { ...c, field: e.target.value as RuleField } : c))
                      )
                    }
                    className="px-2 py-1.5 text-xs rounded border outline-none"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <option value="title">Title</option>
                    <option value="content">Content</option>
                    <option value="author">Author</option>
                    <option value="url">URL</option>
                  </select>
                  <select
                    value={cond.operator}
                    onChange={(e) =>
                      setConditions((prev) =>
                        prev.map((c, i) =>
                          i === idx ? { ...c, operator: e.target.value as RuleOperator } : c
                        )
                      )
                    }
                    className="px-2 py-1.5 text-xs rounded border outline-none"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <option value="contains">contains</option>
                    <option value="not_contains">does not contain</option>
                    <option value="equals">equals</option>
                    <option value="regex" disabled={!limits.allowRegexRules}>
                      {limits.allowRegexRules ? 'matches regex' : 'matches regex (Plus/Pro)'}
                    </option>
                  </select>
                  <input
                    type="text"
                    value={cond.value}
                    onChange={(e) =>
                      setConditions((prev) =>
                        prev.map((c, i) => (i === idx ? { ...c, value: e.target.value } : c))
                      )
                    }
                    placeholder="Keyword or pattern…"
                    className="flex-1 min-w-[140px] px-2.5 py-1.5 text-xs rounded border outline-none"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-primary)',
                    }}
                  />
                  {conditions.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setConditions((prev) => prev.filter((_, i) => i !== idx))}
                      className="touch-icon-btn p-1.5 rounded hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
              <button
                type="button"
                onClick={() =>
                  setConditions((prev) => [...prev, { field: 'title', operator: 'contains', value: '' }])
                }
                className="text-xs font-medium inline-flex items-center gap-1 hover:underline cursor-pointer"
                style={{ color: 'var(--accent)' }}
              >
                <Plus className="w-4 h-4" /> Add condition
              </button>
            </div>

            {/* Actions */}
            <div className="flex flex-wrap items-center gap-4 pt-1 text-xs">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={markRead} onChange={(e) => setMarkRead(e.target.checked)} />
                Mark as read
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={star} onChange={(e) => setStar(e.target.checked)} />
                Star article
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={mute} onChange={(e) => setMute(e.target.checked)} />
                Mute / hide
              </label>
              <select
                value={addTagId}
                onChange={(e) => setAddTagId(e.target.value)}
                className="px-2 py-1 text-xs rounded border outline-none"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              >
                <option value="">Auto-tag: None</option>
                {tags.map((t) => (
                  <option key={t.id} value={t.id}>
                    Tag: {t.name}
                  </option>
                ))}
              </select>
            </div>

            {error && (
              <div className="text-xs flex items-center justify-between gap-2" style={{ color: 'var(--danger)' }}>
                <span>{error}</span>
                {errorIsPlanLimit && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenPricing();
                    }}
                    className="font-semibold underline shrink-0 cursor-pointer"
                    style={{ color: 'var(--accent)' }}
                  >
                    View plans
                  </button>
                )}
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="px-3.5 py-1.5 rounded text-xs font-medium text-white cursor-pointer disabled:opacity-60"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                {saving ? 'Saving…' : 'Save rule'}
              </button>
            </div>
          </form>

          {/* Existing rules */}
          <div>
            <div className="text-xs font-semibold mb-2">Active rules ({rules.length})</div>
            {loading ? (
              <div className="py-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                Loading rules…
              </div>
            ) : rules.length === 0 ? (
              <div
                className="py-8 text-center text-xs rounded-lg border"
                style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
              >
                No rules configured yet. Create a rule above to auto-tag, auto-star, or mute noisy articles.
              </div>
            ) : (
              <div className="space-y-2">
                {rules.map((rule) => (
                  <div
                    key={rule.id}
                    className="p-3 rounded-lg border flex items-center justify-between gap-3"
                    style={{ borderColor: 'var(--border)', opacity: rule.enabled ? 1 : 0.55 }}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={rule.enabled}
                          onChange={() => handleToggleEnabled(rule)}
                          className="cursor-pointer"
                        />
                        <span className="text-sm font-medium truncate">{rule.name}</span>
                        <span
                          className="text-[11px] px-1.5 py-0.5 rounded tabular-nums"
                          style={{ backgroundColor: 'var(--bg-chrome)', color: 'var(--text-muted)' }}
                        >
                          {rule.matchesCount} matches
                        </span>
                      </div>
                      <div className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
                        If {rule.matchMode === 'any' ? 'any' : 'all'}:{' '}
                        {rule.conditions.map((c) => `${c.field} ${c.operator} "${c.value}"`).join(', ')} →{' '}
                        {[
                          rule.actions.mute && 'Mute',
                          rule.actions.markRead && 'Mark read',
                          rule.actions.star && 'Star',
                          rule.actions.addTagId &&
                            `Tag: ${tags.find((t) => t.id === rule.actions.addTagId)?.name || 'tag'}`,
                        ]
                          .filter(Boolean)
                          .join(', ')}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDelete(rule.id)}
                      className="p-1.5 rounded hover:bg-[var(--bg-hover)] hover:text-[var(--danger)] cursor-pointer shrink-0"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
