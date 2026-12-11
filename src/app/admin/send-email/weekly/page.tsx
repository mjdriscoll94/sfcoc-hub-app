'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/lib/auth/AuthContext';

type Mode = 'off' | 'pilot' | 'live';
type Preview = { friday: string; sections: { title: string; items: { text: string; link: string }[] }[] };
const endpoint = '/api/admin/weekly-email';
const modes: { id: Mode; label: string }[] = [
  { id: 'off', label: 'Off · preview and test only' },
  { id: 'pilot', label: 'Send to the pilot group' },
  { id: 'live', label: 'Send to members who subscribe' },
];

export default function WeeklyEmailPage() {
  const { user, userProfile, loading } = useAuth();
  const [preview, setPreview] = useState<Preview>();
  const [mode, setMode] = useState<Mode>('off');
  const [pilot, setPilot] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const admin = userProfile?.isAdmin || userProfile?.role === 'admin';
  const request = useCallback(async (body?: object) => {
    if (!user) throw new Error('Sign in again to continue.');
    const response = await fetch(endpoint, {
      headers: { Authorization: `Bearer ${await user.getIdToken()}`, 'Content-Type': 'application/json' },
      ...(body && { method: 'POST', body: JSON.stringify(body) }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'The Hub couldn’t complete this request.');
    return data;
  }, [user]);
  const load = useCallback(async () => {
    if (!admin || !user) return;
    setBusy(true);
    try {
      const data = await request();
      setMode(data.settings.mode);
      setPilot(data.settings.pilot.join('\n'));
      setPreview(data.preview);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Couldn’t load the weekly email.');
    } finally { setBusy(false); }
  }, [admin, request, user]);
  useEffect(() => { void load(); }, [load]);

  async function act(test: boolean) {
    setBusy(true);
    setMessage('');
    try {
      await request(test ? { action: 'test' } : { mode, pilot: pilot.split(/[\s,;]+/).filter(Boolean) });
      setMessage(test ? 'Test sent to your account email.' : 'Delivery settings saved.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Couldn’t complete this request.');
    } finally { setBusy(false); }
  }

  if (loading) return <p>Loading…</p>;
  if (!admin) return <p>Administrator access is required.</p>;
  return <div className="mx-auto max-w-3xl space-y-6 p-4">
    <Link href="/admin/send-email" className="text-primary underline">Back to Send Email</Link>
    <h1 className="text-3xl font-semibold">This Week at Church</h1>
    <p>Preview the Friday email or send a test to your own address. Scheduled delivery is independent of individual announcements.</p>
    {message && <p role="status" className="rounded-lg bg-card p-3">{message}</p>}
    <div className="space-y-3 rounded-lg border border-border bg-card p-4">
      <label htmlFor="weekly-delivery" className="block font-semibold">Weekly delivery</label>
      <select id="weekly-delivery" value={mode} disabled={busy || !preview}
        onChange={event => setMode(event.target.value as Mode)} className="w-full rounded border border-border bg-card p-2">
        {modes.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
      </select>
      {mode === 'pilot' && <label className="block">Pilot email addresses
        <textarea value={pilot} onChange={event => setPilot(event.target.value)} rows={4}
          className="mt-1 block w-full rounded border border-border bg-card p-2" />
      </label>}
      <button type="button" disabled={busy || !preview} onClick={() => void act(false)}
        className="rounded-lg bg-primary px-4 py-2 text-on-primary">Save delivery setting</button>
    </div>
    <div className="space-y-4 rounded-lg border border-border bg-card p-4">
      <h2 className="text-xl font-semibold">Email preview</h2>
      {preview ? <>
        <p>Friday, {preview.friday}</p>
        {preview.sections.length === 0 && <p>There’s nothing to send for this week yet.</p>}
        {preview.sections.map(section => <section key={section.title}>
          <h3 className="font-semibold">{section.title}</h3>
          <ul className="list-disc pl-5">{section.items.map((item, index) => <li key={item.link + index}>
            <a href={item.link} className="text-primary underline">{item.text}</a>
          </li>)}</ul>
        </section>)}
      </> : <p>{busy ? 'Loading the preview…' : 'Preview unavailable.'}</p>}
      <div className="flex flex-wrap gap-4">
        <button type="button" disabled={busy || !preview} onClick={() => void act(true)}
          className="rounded-lg bg-primary px-4 py-2 text-on-primary">Send me a test</button>
        <button type="button" disabled={busy} onClick={() => void load()} className="px-3 py-2 text-primary">Refresh preview</button>
      </div>
    </div>
  </div>;
}
