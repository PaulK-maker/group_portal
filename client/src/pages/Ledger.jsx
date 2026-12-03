import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, money, toCents, fmtDate, METHOD_LABELS } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import ProofUpload from '../components/ProofUpload.jsx';
import ContributionImport from '../components/ContributionImport.jsx';
import MonthlyPayments from '../components/MonthlyPayments.jsx';

const today = () => new Date().toISOString().slice(0, 10);

export default function Ledger() {
  const { groupId, isFinance, membership, role } = useAuth();
  const categories = useMemo(() => membership?.group?.settings?.categories || ['Dues'], [membership]);
  const [rows, setRows] = useState([]);
  const [members, setMembers] = useState([]);
  const [projects, setProjects] = useState([]);
  const [showVoided, setShowVoided] = useState(false);
  const [error, setError] = useState('');
  const [exportCategory, setExportCategory] = useState(() =>
    categories.includes('Dues') ? 'Dues' : categories[0]
  );
  const [exportYear, setExportYear] = useState(String(new Date().getFullYear()));
  const [exportFormat, setExportFormat] = useState('monthly');
  const blank = { membershipId: '', amount: '', method: 'cashapp', category: categories[0], date: today(), reference: '', memo: '' };
  const [form, setForm] = useState(blank);
  const g = `/groups/${groupId}`;

  const load = useCallback(() => {
    api(`${g}/contributions?includeVoided=${showVoided}`).then((d) => setRows(d.contributions)).catch((e) => setError(e.message));
  }, [g, showVoided]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    let active = true;
    setMembers([]);
    if (isFinance) api(`${g}/members`).then((d) => {
      if (active) setMembers(d.members.filter((m) => m.status === 'active'));
    }).catch((e) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [g, isFinance]);
  useEffect(() => {
    let active = true;
    setProjects([]);
    if (role === 'admin') api(`${g}/contribution-projects`).then((d) => {
      if (active) setProjects(d.projects);
    }).catch((e) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [g, role]);

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const add = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await api(`${g}/contributions`, { method: 'POST', body: { ...form, amountCents: toCents(form.amount) } });
      setForm({ ...blank, method: form.method, category: form.category, date: form.date });
      load();
    } catch (err) { setError(err.message); }
  };

  const voidEntry = async (c) => {
    const reason = window.prompt(`Void ${money(c.amountCents)} from ${c.memberName}? Reason:`);
    if (!reason) return;
    try { await api(`${g}/contributions/${c._id}/void`, { method: 'POST', body: { reason } }); load(); }
    catch (err) { setError(err.message); }
  };

  const editImportedDate = async (c) => {
    const date = window.prompt('Enter the payment date (YYYY-MM-DD). The reporting month will stay the same.', c.date.slice(0, 10));
    if (date === null) return;
    setError('');
    try { await api(`${g}/contributions/${c._id}/date`, { method: 'PATCH', body: { date } }); load(); }
    catch (err) { setError(err.message); }
  };

  const editReportingWeek = async (payment) => {
    const value = window.prompt('Enter the Monday starting the reporting week (YYYY-MM-DD). Leave blank to clear it.', payment.reportingWeek || '');
    if (value === null) return;
    setError('');
    try {
      await api(`${g}/contributions/${payment._id}/reporting-week`, {
        method: 'PATCH', body: { reportingWeek: value.trim() || null },
      });
      load();
    } catch (err) { setError(err.message); }
  };

  const assignProject = async (payment, projectId) => {
    const projectName = projects.find((project) => project._id === projectId)?.name;
    const action = projectName ? `assign this payment to ${projectName}` : 'clear this project assignment';
    if (!window.confirm(`For ${payment.memberName}, ${action}? This changes project reminder balances.`)) return;
    setError('');
    try {
      await api(`${g}/contribution-projects/payments/${payment._id}`, { method: 'PUT', body: { projectId: projectId || null } });
      load();
    } catch (err) { setError(err.message); }
  };

  const exportExcel = async () => {
    try {
      if (!/^\d{4}$/.test(exportYear) || Number(exportYear) < 1000) throw new Error('Choose a valid four-digit report year.');
      const res = await api(`${g}/export?category=${encodeURIComponent(exportCategory)}&year=${exportYear}&format=${exportFormat}`, { raw: true });
      const blob = await res.blob();
      const name = res.headers.get('Content-Disposition')?.match(/filename="(.+)"/)?.[1] || 'ledger.xlsx';
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (err) { setError(err.message); }
  };

  const total = rows.filter((r) => !r.voided).reduce((s, r) => s + r.amountCents, 0);

  return (
    <div className="stack">
      {error && <p className="error">{error}</p>}

      {isFinance && (
        <form className="card" onSubmit={add}>
          <h2>Record a payment</h2>
          <div className="form-row">
            <label>Member
              <select required value={form.membershipId} onChange={set('membershipId')}>
                <option value="">Choose…</option>
                {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </label>
            <label>Amount ($)<input required type="number" min="0.01" step="0.01" value={form.amount} onChange={set('amount')} /></label>
            <label>Method
              <select value={form.method} onChange={set('method')}>
                {Object.entries(METHOD_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <label>Category
              <select value={form.category} onChange={set('category')}>
                {categories.map((c) => <option key={c}>{c}</option>)}
              </select>
            </label>
            <label>Date<input type="date" value={form.date} onChange={set('date')} /></label>
            <label>Reference #<input value={form.reference} onChange={set('reference')} /></label>
            <label>Memo<input value={form.memo} onChange={set('memo')} /></label>
          </div>
          <button>Save payment</button>
        </form>
      )}

      <ProofUpload />

      {isFinance && <MonthlyPayments key={groupId} groupId={groupId} members={members} categories={categories} onSaved={load} />}

      {isFinance && <ContributionImport key={groupId} groupId={groupId} members={members} categories={categories} onImported={load} />}

      <section className="card">
        <div className="row-between">
          <h2>{isFinance ? 'Ledger' : 'My payments'} · {money(total)}</h2>
          <div className="actions">
            {isFinance && (
              <label className="inline small">
                <input type="checkbox" checked={showVoided} onChange={(e) => setShowVoided(e.target.checked)} /> show voided
              </label>
            )}
            {isFinance && (
              <>
                <label className="inline small">
                  Report category
                  <select value={exportCategory} onChange={(e) => setExportCategory(e.target.value)}>
                    {categories.map((category) => <option key={category} value={category}>{category}</option>)}
                  </select>
                </label>
                <label className="inline small">
                  Report format
                  <select value={exportFormat} onChange={(e) => setExportFormat(e.target.value)}>
                    <option value="monthly">Monthly</option>
                    <option value="weekly">Weekly</option>
                    <option value="one-time">One-time</option>
                  </select>
                </label>
                <label className="inline small">
                  Report year
                  <input type="number" min="1000" max="9999" value={exportYear} onChange={(e) => setExportYear(e.target.value)} />
                </label>
                <button className="secondary" onClick={exportExcel}>Export to Excel</button>
              </>
            )}
          </div>
        </div>
        {isFinance && exportFormat === 'weekly' && <p className="small muted">
          Weeks run Monday to Sunday. Payments without a reporting week are listed separately in the export and excluded from weekly totals.
        </p>}
        <table>
          <thead>
            <tr><th>Date</th><th>Member</th><th>Amount</th><th>Method</th><th>Category</th><th>Ref / memo</th>{role === 'admin' && <th>Project or event</th>}{isFinance && <th />}</tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c._id} className={c.voided ? 'voided' : ''}>
                <td>{c.source === 'import' || (c.source === 'manual' && c.reportingMonth) ? c.date.slice(0, 10) : fmtDate(c.date)}{c.reportingMonth && <div className="small muted">Reporting: {c.reportingMonth}</div>}{c.reportingWeek && <div className="small muted">Week of {c.reportingWeek}</div>}</td>
                <td>{c.memberName}</td>
                <td><strong>{money(c.amountCents)}</strong></td>
                <td>{METHOD_LABELS[c.method]}{c.source === 'email' && <span className="tag">email</span>}</td>
                <td>{c.category}</td>
                <td className="small">{c.reference}{c.reference && c.memo && ' · '}{c.memo}{c.voided && ` · VOID: ${c.voidReason}`}</td>
                {role === 'admin' && <td>
                  {c.voided ? (projects.find((project) => project._id === c.project)?.name || 'Unassigned') :
                    <select aria-label={`Project for ${c.memberName}, ${money(c.amountCents)}`} value={c.project || ''} onChange={(e) => assignProject(c, e.target.value)}>
                      <option value="">Unassigned</option>
                      {projects.map((project) => <option key={project._id} value={project._id}>{project.name}</option>)}
                    </select>}
                </td>}
                {isFinance && <td>{!c.voided && <div className="actions">
                  {c.source === 'import' && <button className="link" onClick={() => editImportedDate(c)}>Edit date</button>}
                  {role === 'admin' && <button className="link" onClick={() => editReportingWeek(c)}>{c.reportingWeek ? 'Edit week' : 'Set week'}</button>}
                  <button className="link" onClick={() => voidEntry(c)}>Void</button>
                </div>}</td>}
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={6 + (role === 'admin' ? 1 : 0) + (isFinance ? 1 : 0)} className="muted">No payments yet.</td></tr>}
          </tbody>
        </table>
      </section>
    </div>
  );
}
