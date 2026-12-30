'use client';

import Link from 'next/link';
import { ArrowLeft, Download, ExternalLink } from 'lucide-react';
import { LoadingCardList } from '@/components/LoadingSkeleton';
import { useFamilyResources } from '@/hooks/useFamilyResources';
import { groupFamilyResources } from '@/types/familyResources';
import { PdfCover } from './PdfCover';

export default function FamilyResourcesPage() {
  const { resources, loading, error, retry } = useFamilyResources();

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:py-12">
      <Link href="/resources" className="inline-flex min-h-11 items-center gap-2 font-semibold text-coral-dark">
        <ArrowLeft aria-hidden="true" size={18} /> Resources
      </Link>
      <h1 className="mt-3 text-3xl font-bold text-charcoal sm:text-4xl">Family Resources</h1>
      <p className="mt-3 text-lg text-text-light">Find devotionals, songs, and other resources to use at home.</p>

      <div className="mt-8 space-y-8">
        {loading ? <LoadingCardList label="Loading family resources…" count={3} compact /> : error ? (
          <div className="rounded-xl border border-border bg-white p-5">
            <p role="alert" className="text-charcoal">We couldn’t load Family Resources.</p>
            <button type="button" onClick={retry} className="min-h-11 font-semibold text-coral-dark">Try again</button>
          </div>
        ) : resources.length === 0 ? (
          <p className="rounded-xl border border-border bg-white p-5 text-text-light">Family resources will appear here when they’re available.</p>
        ) : groupFamilyResources(resources).map(category => (
          <section key={category.id} aria-labelledby={`family-${category.id}`}>
            <h2 id={`family-${category.id}`} className="mb-3 text-xl font-bold text-charcoal">{category.label}</h2>
            <ul className="grid gap-3">
              {category.resources.map(resource => (
                <li key={resource.id} className="flex flex-col items-start gap-3 rounded-xl border border-border bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-center gap-4">
                    {category.pdf && <PdfCover key={resource.url} url={resource.url} />}
                    <div className="min-w-0 break-words">
                      <h3 className="font-bold text-charcoal">{resource.title}</h3>
                      {resource.description && <p className="mt-1 text-text-light">{resource.description}</p>}
                    </div>
                  </div>
                  <a href={resource.url} target="_blank" rel="noopener noreferrer" download={category.pdf || undefined}
                    aria-label={`${category.action}: ${resource.title}`}
                    className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-lg bg-charcoal px-4 font-semibold text-white hover:bg-charcoal-light">
                    {category.pdf ? <Download aria-hidden="true" size={18} /> : <ExternalLink aria-hidden="true" size={18} />}
                    {category.action}
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
