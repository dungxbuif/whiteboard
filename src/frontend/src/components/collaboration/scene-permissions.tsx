import { useEffect, useState } from 'react';
import api from '@/lib/api';
import { sceneHeaders, type Membership } from '@/lib/collaboration-api';

type Override = { userId: string; role: 'editor' | 'viewer' };
type OverridePage = { items: Override[]; nextCursor?: string };

export function ScenePermissions({ workspaceId, sceneId, members, busy, onChange }: {
  workspaceId: string;
  sceneId: string;
  members: Membership[];
  busy: boolean;
  onChange: (operation: () => Promise<unknown>) => Promise<boolean>;
}) {
  const [overrides, setOverrides] = useState<Record<string, Override['role']>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function load(): Promise<void> {
    const next: Record<string, Override['role']> = {};
    let cursor = '';
    do {
      const query = new URLSearchParams({ limit: '50', ...(cursor ? { cursor } : {}) });
      const response = await api.get<OverridePage>(`/scenes/${encodeURIComponent(sceneId)}/members?${query}`, sceneHeaders(workspaceId));
      for (const item of response.data.items || []) next[item.userId] = item.role;
      cursor = response.data.nextCursor || '';
    } while (cursor);
    setOverrides(next);
  }

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    void load().catch(() => { if (active) setError('Could not load scene permissions.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [workspaceId, sceneId]);

  async function change(userId: string, value: string): Promise<void> {
    setSaving(true);
    setError('');
    const path = `/scenes/${encodeURIComponent(sceneId)}/members/${encodeURIComponent(userId)}`;
    const changed = await onChange(() => value === 'inherit'
      ? api.delete(path, sceneHeaders(workspaceId))
      : api.put(path, { role: value }, sceneHeaders(workspaceId)));
    if (changed) {
      try { await load(); } catch { setError('Permission changed, but could not reload its saved state.'); }
    }
    setSaving(false);
  }

  return <section className="grid gap-3">
    <h2 className="font-semibold">Scene permissions</h2>
    <p className="text-sm text-muted-foreground">Overrides affect this scene only. Choose Inherit to use the workspace role.</p>
    {loading && <p role="status" className="text-sm">Loading scene permissions…</p>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {!loading && !error && members.filter(member => member.role !== 'owner').map(member =>
      <label key={member.userId} className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <span className="break-all">{member.userId}</span>
        <select aria-label={`Override for ${member.userId}`} className="rounded-md border bg-background p-2"
          disabled={busy || saving} value={overrides[member.userId] || 'inherit'}
          onChange={event => void change(member.userId, event.target.value)}>
          <option value="inherit">Inherit workspace role</option>
          <option value="editor">Editor</option>
          <option value="viewer">Viewer</option>
        </select>
      </label>)}
  </section>;
}
