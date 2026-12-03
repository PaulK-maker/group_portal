import { useCallback, useEffect, useState } from 'react';
import { api, fmtDate } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import ContributionProjects from '../components/ContributionProjects.jsx';

const AUDIENCE_LABELS = {
  behind: 'Members with a balance left on their pledge',
  'project-due': 'Members owing for a project or event',
  'project-current': 'Members up to date for a project or event',
  all: 'All active members',
};
const blank = { audience: 'behind', projectId: '', throughMonth: new Date().toISOString().slice(0, 7), subject: '', body: '' };

// Treasurer and admin email reminders to members. Members who turned reminders off are skipped.
export default function Reminders() {
  const { groupId, role } = useAuth();
  const [form, setForm] = useState(blank);
  const [count, setCount] = useState(null);
  const [snapshot, setSnapshot] = useState('');
  const [history, setHistory] = useState([]);
  const [projects, setProjects] = useState([]);
  const [members, setMembers] = useState(null);
  const [emailReady, setEmailReady] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const g = `/groups/${groupId}`;
  const projectAudience = form.audience.startsWith('project-');
  const project = projects.find((item) => item._id === form.projectId);

  const loadProjects = useCallback(async () => {
    const data = await api(`${g}/contribution-projects`);
    setProjects(data.projects);
  }, [g]);

  const load = useCallback(() => {
    api(`${g}/reminders`)
      .then((d) => { setHistory(d.reminders); setEmailReady(d.emailConfigured); })
      .catch((e) => setError(e.message));
  }, [g]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    let active = true;
    loadProjects().catch((e) => setError(e.message));
    setMembers(null);
    if (role === 'admin') api(`${g}/members`).then((d) => {
      if (active) setMembers(d.members);
    }).catch((e) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [g, role, loadProjects]);
  useEffect(() => {
    let active = true;
    setCount(null);
    setSnapshot('');
    if (projectAudience && (!project || (project.kind === 'monthly' && !form.throughMonth))) return () => { active = false; };
    const params = new URLSearchParams({ audience: form.audience });
    if (projectAudience) {
      params.set('projectId', form.projectId);
      if (project.kind === 'monthly') params.set('throughMonth', form.throughMonth);
    }
    api(`${g}/reminders/preview?${params}`)
      .then((d) => { if (active) { setCount(d.count); setSnapshot(d.snapshot || ''); } })
      .catch((e) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [g, form.audience, form.projectId, form.throughMonth, projectAudience, project, projects]);

  const set = (k) => (e) => {
    if (['audience', 'projectId', 'throughMonth'].includes(k)) { setCount(null); setSnapshot(''); setError(''); }
    setForm((f) => ({ ...f, [k]: e.target.value }));
  };

  const send = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!window.confirm(`Email ${count} member${count === 1 ? '' : 's'} now? This can't be undone.`)) return;
    setBusy(true);
    try {
      const { reminder, dryRun } = await api(`${g}/reminders`, {
        method: 'POST', body: { ...form, throughMonth: projectAudience && project?.kind !== 'monthly' ? '' : form.throughMonth, snapshot },
      });
      setNotice(dryRun
        ? `Logged ${reminder.sent} email${reminder.sent === 1 ? '' : 's'} to the server console. No email provider is connected yet.`
        : `Sent ${reminder.sent}${reminder.failed ? `, ${reminder.failed} failed` : ''}.`);
      setForm((f) => ({ ...blank, audience: f.audience, projectId: f.projectId, throughMonth: f.throughMonth }));
      load();
    } catch (err) {
      setError(err.message);
      if (projectAudience) { setCount(null); setSnapshot(''); loadProjects().catch((e) => setError(e.message)); }
    }
    finally { setBusy(false); }
  };

  return (
    <div className="stack">
      {error && <p className="error">{error}</p>}
      {notice && <p className="muted">{notice}</p>}
      {!emailReady && <p className="muted small">No email provider is connected yet, so reminders are only logged to the server console.</p>}
      {emailReady && <p className="muted small">Email delivery is not implemented yet; reminders cannot be sent even when a provider is configured.</p>}

      {role === 'admin' && <ContributionProjects groupId={groupId} projects={projects} members={members} onChange={loadProjects} />}

      <form className="card" onSubmit={send}>
        <h2>Send a reminder</h2>
        <label>Who gets it
          <select value={form.audience} onChange={set('audience')}>
            {Object.entries(AUDIENCE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        {projectAudience && <>
          <label>Project or event
            <select required value={form.projectId} onChange={set('projectId')}>
              <option value="">Choose a project or event</option>
              {projects.map((item) => <option key={item._id} value={item._id}>{item.name}</option>)}
            </select>
          </label>
          {project?.kind === 'monthly' && <label>Balance through month
            <input required type="month" min={project.startMonth} value={form.throughMonth} onChange={set('throughMonth')} />
          </label>}
          <p className="small muted">Only members with a target are considered. Payments assigned to this project count, including advance payments; unassigned payments do not count.</p>
        </>}
        <p className="small muted">
          {count === null ? (projectAudience && !project ? 'Choose a project to see the count.' : 'Counting…') : `${count} member${count === 1 ? '' : 's'} will get this. Members without email or who turned reminders off are skipped.`}
        </p>
        <label>Subject<input required value={form.subject} onChange={set('subject')} /></label>
        <label>Message<textarea required rows={5} value={form.body} onChange={set('body')} /></label>
        <p className="small muted">
          Use {'{name}'}, {'{balance}'}, {'{pledge}'}, {'{paid}'}, {'{project}'} or {'{group}'}. For a project, pledge means the target due through the selected month (or the one-time target).
        </p>
        <div className="actions">
          <button disabled={busy || !count}>{busy ? 'Sending…' : 'Send'}</button>
        </div>
      </form>

      <section className="card">
        <h2>Sent reminders</h2>
        <table>
          <thead>
            <tr><th>Date</th><th>Who</th><th>Subject</th><th>Sent</th><th>By</th></tr>
          </thead>
          <tbody>
            {history.map((r) => (
              <tr key={r._id}>
                <td>{fmtDate(r.createdAt)}</td>
                <td>{AUDIENCE_LABELS[r.audience] || r.audience}{r.project?.name && ` · ${r.project.name}`}{r.throughMonth && ` · ${r.throughMonth}`}</td>
                <td>{r.subject}</td>
                <td>{r.sent}{r.failed > 0 && <span className="tag warn">{r.failed} failed</span>}</td>
                <td>{r.sentBy?.name}</td>
              </tr>
            ))}
            {!history.length && <tr><td colSpan="5" className="muted">Nothing sent yet.</td></tr>}
          </tbody>
        </table>
      </section>
    </div>
  );
}
