import { useEffect, useState } from 'react';
import { api } from '../api.js';

const currentMonth = () => new Date().toISOString().slice(0, 7);
const emptyProject = { name: '', kind: 'monthly', startMonth: currentMonth() };

export default function ContributionProjects({ groupId, projects, members, onChange }) {
  const [form, setForm] = useState(emptyProject);
  const [projectId, setProjectId] = useState('');
  const [targets, setTargets] = useState({});
  const [version, setVersion] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const project = projects.find((item) => item._id === projectId);

  useEffect(() => {
    if (!project) { setTargets({}); setVersion(null); return; }
    setTargets(Object.fromEntries(project.targets.map((target) => [target.membership, (target.amountCents / 100).toFixed(2)])));
    setVersion(project.__v);
  }, [projectId, projects]);

  const create = async (event) => {
    event.preventDefault();
    setError(''); setNotice(''); setBusy(true);
    try {
      const { project: created } = await api(`/groups/${groupId}/contribution-projects`, { method: 'POST', body: form });
      await onChange();
      setProjectId(created._id);
      setForm(emptyProject);
      setNotice('Project created. Set each participating member’s target below.');
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  };

  const save = async () => {
    setError(''); setNotice('');
    const values = Object.entries(targets).filter(([, value]) => value.trim());
    if (values.some(([, value]) => !/^\d+(\.\d{1,2})?$/.test(value) || Number(value) <= 0 ||
      !Number.isSafeInteger(Math.round(Number(value) * 100)))) {
      setError('Enter positive amounts with at most two decimal places, or leave a target blank.');
      return;
    }
    setBusy(true);
    try {
      await api(`/groups/${groupId}/contribution-projects/${projectId}/targets`, {
        method: 'PUT',
        body: { version, targets: values.map(([membershipId, amount]) => ({ membershipId, amountCents: Math.round(Number(amount) * 100) })) },
      });
      await onChange();
      setNotice('Individual targets saved.');
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  };

  return (
    <details className="card">
      <summary>Set up projects and individual targets</summary>
      {error && <p className="error">{error}</p>}
      {notice && <p className="muted">{notice}</p>}
      <form onSubmit={create} className="stack">
        <div className="form-row">
          <label>Project or event name<input required maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
          <label>Contribution type
            <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
              <option value="monthly">Monthly</option><option value="one-time">One-time</option>
            </select>
          </label>
          {form.kind === 'monthly' && <label>Start month<input required type="month" value={form.startMonth} onChange={(e) => setForm({ ...form, startMonth: e.target.value })} /></label>}
        </div>
        <button disabled={busy}>Create project</button>
      </form>
      <label>Set individual targets
        <select value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          <option value="">Choose a project or event</option>
          {projects.map((item) => <option key={item._id} value={item._id}>{item.name}</option>)}
        </select>
      </label>
      {project && <>
        <p className="small muted">
          {project.kind === 'monthly' ? `Monthly amount per member, starting ${project.startMonth}.` : 'One-time target per member.'}
          {' '}Leave blank for members who are not participating. Assign their payments to this project from the Ledger.
          {project.kind === 'monthly' && ' Changing an amount recalculates every month from the start month.'}
        </p>
        {members === null && <p className="small muted">Loading members…</p>}
        {(members || []).map((member) => <label key={member.id}>{member.name}{member.status !== 'active' ? ' (inactive)' : ''}
          <input type="number" min="0.01" step="0.01" value={targets[member.id] || ''}
            onChange={(e) => setTargets({ ...targets, [member.id]: e.target.value })} />
        </label>)}
        <button type="button" disabled={busy || members === null} onClick={save}>Save targets</button>
      </>}
    </details>
  );
}
