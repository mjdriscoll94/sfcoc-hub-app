'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { LoadingCardList } from '@/components/LoadingSkeleton';
import { useFamilyResources } from '@/hooks/useFamilyResources';
import { useAuth } from '@/lib/auth/AuthContext';
import { uploadFamilyResourcePdf } from '@/lib/cloudinary/upload';
import { parseFamilyResourceDetails, parseFamilyResourceUrl } from '@/lib/familyResources/input';
import { familyResourceCategories, groupFamilyResources, type FamilyResource } from '@/types/familyResources';
import { getRoleCapabilities } from '@/types/roles';

const emptyResource: Omit<FamilyResource, 'id'> = {
  title: '', description: '', category: 'devotional', url: '',
};
const uploadLimit = 10 * 1024 * 1024;
const fieldClass = 'mt-1 block min-h-11 w-full rounded-lg border border-border bg-bg px-3 py-2 text-charcoal';
const actionClass = 'inline-flex min-h-11 items-center rounded-lg px-3 font-semibold text-coral-dark hover:bg-coral/10 disabled:opacity-50';

export default function ManageFamilyResourcesPage() {
  const { user, userProfile, loading: authLoading } = useAuth();
  const isAdmin = getRoleCapabilities(userProfile).isAdmin;
  const router = useRouter();
  const { resources, setResources, loading, error, retry } = useFamilyResources();
  const [form, setForm] = useState(emptyResource);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [formError, setFormError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  const category = familyResourceCategories.find(option => option.id === form.category)!;

  useEffect(() => {
    if (!authLoading && !isAdmin) router.replace('/resources/family-resources');
  }, [authLoading, isAdmin, router]);

  if (authLoading || !isAdmin) return null;

  function clearFile() {
    setFile(null);
    if (fileInput.current) fileInput.current.value = '';
  }

  function reset() {
    setForm(emptyResource);
    setEditingId(null);
    setFormError('');
    clearFile();
  }

  function edit(resource: FamilyResource) {
    setEditingId(resource.id);
    const { title, description, category, url } = resource;
    setForm({ title, description, category, url });
    clearFile();
    setMessage('');
    setFormError('');
    titleInput.current?.focus();
  }

  async function changeResource(method: 'POST' | 'PATCH' | 'DELETE', id?: string, data?: Omit<FamilyResource, 'id'>) {
    if (!user) throw new Error('Sign in again to continue.');
    const response = await fetch('/api/family-resources' + (id ? '/' + encodeURIComponent(id) : ''), {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
      body: data && JSON.stringify(data),
    });
    if (response.status === 204) return;
    const result = await response.json().catch(() => null) as { item?: FamilyResource; error?: string } | null;
    if (!response.ok || !result?.item) throw new Error(result?.error || 'We couldn’t update the resource.');
    return result.item;
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setFormError('');
    setMessage('');
    try {
      // Validate the text before sending a file to the upload provider.
      const details = parseFamilyResourceDetails(form);
      let url = form.url;
      if (file) {
        if (!(file.type === 'application/pdf' || (!file.type && file.name.toLowerCase().endsWith('.pdf')))) {
          throw new Error('Choose a PDF file.');
        }
        if (file.size === 0 || file.size > uploadLimit) throw new Error('Choose a PDF up to 10 MB.');
        url = parseFamilyResourceUrl(await uploadFamilyResourcePdf(file));
        setForm(current => ({ ...current, url }));
        clearFile();
      }
      const item = await changeResource(editingId ? 'PATCH' : 'POST', editingId ?? undefined, { ...details, url: parseFamilyResourceUrl(url) });
      if (item) {
        setResources(current => editingId ? current.map(existing => existing.id === editingId ? item : existing) : [item, ...current]);
      }
      setMessage(editingId ? 'Resource updated.' : 'Resource published.');
      reset();
    } catch (caught) {
      setFormError(caught instanceof Error ? caught.message : 'We couldn’t save the resource.');
    } finally {
      setBusy(false);
    }
  }

  async function remove(resource: FamilyResource) {
    if (!window.confirm(`Remove “${resource.title}” from Family Resources?`)) return;
    setBusy(true);
    setMessage('');
    setFormError('');
    try {
      await changeResource('DELETE', resource.id);
      setResources(current => current.filter(item => item.id !== resource.id));
      if (editingId === resource.id) reset();
      setMessage('Resource removed from the library.');
    } catch (caught) {
      setFormError(caught instanceof Error ? caught.message : 'We couldn’t remove the resource.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl">
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        <h1 className="text-3xl font-bold text-charcoal">Family Resources</h1>
        <Link href="/resources/family-resources" className={actionClass}>View Family Resources</Link>
      </div>

      <form onSubmit={save} className="mt-5 rounded-xl border border-border bg-white p-5">
        <h2 className="text-xl font-bold text-charcoal">{editingId ? 'Edit resource' : 'Add a resource'}</h2>
        <p className="mt-1 text-text-light">Resources you publish are available on the public website and in the app.</p>
        <fieldset disabled={busy || loading || error} className="mt-4 space-y-4">
          <label className="block font-semibold text-charcoal">
            Title
            <input ref={titleInput} value={form.title} maxLength={120} required className={fieldClass}
              onChange={event => setForm(current => ({ ...current, title: event.target.value }))} />
          </label>
          <label className="block font-semibold text-charcoal">
            Category
            <select value={form.category} className={fieldClass} onChange={event => {
              const next = familyResourceCategories.find(option => option.id === event.target.value);
              if (!next) return;
              if (next.pdf !== category.pdf) clearFile();
              setForm(current => ({ ...current, category: next.id, url: next.pdf === category.pdf ? current.url : '' }));
            }}>
              {familyResourceCategories.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
            </select>
          </label>
          <label className="block font-semibold text-charcoal">
            Description <span className="font-normal text-text-light">(optional)</span>
            <textarea value={form.description} rows={3} maxLength={500} className={fieldClass}
              onChange={event => setForm(current => ({ ...current, description: event.target.value }))} />
          </label>
          {category.pdf && (
            <label className="block font-semibold text-charcoal">
              Upload PDF
              <input ref={fileInput} type="file" accept="application/pdf,.pdf" className={fieldClass}
                onChange={event => setFile(event.target.files?.[0] ?? null)} />
              <span className="mt-1 block text-sm font-normal text-text-light">Up to 10 MB. You can also paste a PDF link below.</span>
            </label>
          )}
          {file && <button type="button" onClick={clearFile} className={actionClass}>Use a PDF link instead</button>}
          <label className="block font-semibold text-charcoal">
            {category.pdf ? 'PDF link' : 'Resource link'}
            <input type="url" value={form.url} placeholder="https://" required={!file} disabled={Boolean(file)}
              maxLength={2048} className={fieldClass} onChange={event => setForm(current => ({ ...current, url: event.target.value }))} />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="submit" className="min-h-11 rounded-lg bg-charcoal px-4 font-semibold text-white hover:bg-charcoal-light disabled:opacity-50">
              {busy ? 'Saving…' : editingId ? 'Save changes' : 'Publish resource'}
            </button>
            {editingId && <button type="button" onClick={reset} className={actionClass}>Cancel edit</button>}
          </div>
        </fieldset>
        {formError && <p className="mt-3 text-error" role="alert">{formError}</p>}
        {message && <p className="mt-3 text-charcoal" role="status">{message}</p>}
      </form>

      <div className="mt-8 space-y-6">
        {loading ? <LoadingCardList label="Loading family resources…" count={2} compact /> : error ? (
          <div>
            <p role="alert">We couldn’t load Family Resources.</p>
            <button type="button" onClick={retry} className={actionClass}>Try again</button>
          </div>
        ) : resources.length === 0 ? (
          <p className="text-text-light">There are no published resources yet.</p>
        ) : groupFamilyResources(resources).map(group => (
          <section key={group.id} aria-labelledby={`manage-family-${group.id}`}>
            <h2 id={`manage-family-${group.id}`} className="mb-2 text-lg font-bold text-charcoal">{group.label}</h2>
            <ul className="divide-y divide-border rounded-xl border border-border bg-white">
              {group.resources.map(resource => (
                <li key={resource.id} className="flex flex-wrap items-center justify-between gap-x-3 px-4 py-2">
                  <span className="min-w-0 break-words font-semibold text-charcoal">{resource.title}</span>
                  <div className="flex gap-1">
                    <button type="button" disabled={busy} onClick={() => edit(resource)} className={actionClass} aria-label={`Edit ${resource.title}`}>Edit</button>
                    <button type="button" disabled={busy} onClick={() => void remove(resource)} className={actionClass} aria-label={`Remove ${resource.title}`}>Remove</button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
