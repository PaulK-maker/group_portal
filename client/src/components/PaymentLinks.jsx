import { useEffect, useState } from 'react';
import { api } from '../api.js';

export default function PaymentLinks({ groupId, isAdmin }) {
  const [data, setData] = useState(null);
  const [draft, setDraft] = useState([]);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const path = `/groups/${groupId}/payment-links`;

  useEffect(() => {
    let active = true;
    setData(null);
    api(path).then((result) => {
      if (active) setData(result);
    }).catch((err) => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [path]);

  const edit = () => {
    setDraft(data.links.map(({ label, url }) => ({ label, url })));
    setError('');
    setNotice('');
    setEditing(true);
  };

  const save = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await api(path, { method: 'PUT', body: { links: draft, revision: data.revision } });
      setData(result);
      setEditing(false);
      setNotice('Payment links saved for this group.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const reload = async () => {
    setBusy(true);
    setError('');
    try {
      const result = await api(path);
      setData(result);
      setDraft(result.links.map(({ label, url }) => ({ label, url })));
      setNotice('Links reloaded. Any unsaved edits were discarded.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (!data && !error) return null;
  if (!data) return <p className="error">Unable to load payment links: {error}</p>;
  if (!isAdmin && !data.links.length) return null;

  return (
    <section className="card payment-banner" aria-labelledby="payment-links-heading">
      <h2 id="payment-links-heading">Ways to pay</h2>
      <p className="small muted">These links open external payment sites. Check the recipient before paying.</p>
      {data.links.length > 0 ? (
        <div className="actions">
          {data.links.map((link, index) => (
            <a className="payment-link" key={`${link.url}-${index}`} href={link.url} target="_blank" rel="noopener noreferrer">
              {link.label} ↗
              <span className="payment-link-host">{new URL(link.url).hostname}</span>
            </a>
          ))}
        </div>
      ) : <p className="muted small">No payment links have been shared yet.</p>}
      {notice && <p className="small muted" role="status">{notice}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {isAdmin && !editing && <button type="button" className="secondary" onClick={edit}>Manage payment links</button>}
      {isAdmin && editing && (
        <form className="stack" onSubmit={save}>
          <p className="small muted">Share up to 10 HTTPS links with this group. Don’t include passwords or private credentials.</p>
          {draft.map((link, index) => (
            <div className="payment-link-editor" key={index}>
              <label>Payment method name
                <input required maxLength={60} value={link.label} placeholder="e.g. Cash App"
                  onChange={(event) => setDraft((items) => items.map((item, i) => i === index ? { ...item, label: event.target.value } : item))} />
              </label>
              <label>HTTPS payment link
                <input required type="url" maxLength={2048} value={link.url} placeholder="https://..."
                  onChange={(event) => setDraft((items) => items.map((item, i) => i === index ? { ...item, url: event.target.value } : item))} />
              </label>
              <button type="button" className="secondary" onClick={() => setDraft((items) => items.filter((_, i) => i !== index))}>Remove</button>
            </div>
          ))}
          <div className="actions">
            <button type="button" className="secondary" disabled={busy || draft.length >= 10}
              onClick={() => setDraft((items) => [...items, { label: '', url: '' }])}>Add a link</button>
            <button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save links'}</button>
            <button type="button" className="secondary" disabled={busy} onClick={() => { setEditing(false); setError(''); }}>Cancel</button>
            <button type="button" className="link" disabled={busy} onClick={reload}>Reload saved links</button>
          </div>
        </form>
      )}
    </section>
  );
}
