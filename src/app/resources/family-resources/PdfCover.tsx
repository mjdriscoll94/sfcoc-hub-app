'use client';

import { useEffect, useRef, useState } from 'react';
import { FileText } from 'lucide-react';
import type { PDFDocumentLoadingTask, RenderTask } from 'pdfjs-dist';

export function PdfCover({ url }: { url: string }) {
  const cover = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const element = cover.current;
    const surface = canvas.current;
    if (!element || !surface) return;

    let stopped = false;
    let loadingTask: PDFDocumentLoadingTask | undefined;
    let renderTask: RenderTask | undefined;

    function releaseDocument() {
      const task = loadingTask;
      loadingTask = undefined;
      void task?.destroy().catch(() => {});
    }

    async function renderCover(target: HTMLCanvasElement) {
      try {
        const { AnnotationMode, getDocument, GlobalWorkerOptions } = await import('pdfjs-dist');
        if (stopped) return;
        GlobalWorkerOptions.workerSrc ||= new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
        loadingTask = getDocument({ url, disableAutoFetch: true, disableStream: true });
        const document = await loadingTask.promise;
        const page = await document.getPage(1);
        if (stopped) return;

        const fullSize = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: Math.min(224 / fullSize.width, 288 / fullSize.height) });
        target.width = Math.ceil(viewport.width);
        target.height = Math.ceil(viewport.height);
        renderTask = page.render({ canvas: target, viewport, annotationMode: AnnotationMode.DISABLE });
        await renderTask.promise;
        if (!stopped) setReady(true);
      } catch {
        // Keep the PDF icon when a document is unavailable or its host blocks browser previews.
      } finally {
        releaseDocument();
      }
    }

    const observer = 'IntersectionObserver' in window ? new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      observer?.disconnect();
      void renderCover(surface);
    }, { rootMargin: '160px' }) : null;
    if (observer) observer.observe(element);
    else void renderCover(surface);

    return () => {
      stopped = true;
      observer?.disconnect();
      renderTask?.cancel();
      releaseDocument();
    };
  }, [url]);

  return (
    <div ref={cover} aria-hidden="true" className="relative grid h-24 w-[4.5rem] shrink-0 place-items-center overflow-hidden rounded-lg border border-border bg-bg sm:h-28 sm:w-20">
      {!ready && <FileText className="h-6 w-6 text-text-light" />}
      <canvas ref={canvas} className={ready ? 'absolute inset-0 h-full w-full object-contain' : 'hidden'} />
    </div>
  );
}
