import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ZoomIn,
  ZoomOut,
  RotateCw,
  Download,
  Printer,
  Maximize2,
  Loader2,
  ExternalLink,
  Share2,
  AlertCircle,
} from 'lucide-react';
import { openPdfDocumentBytes, getSafeCanvasScale, isIOSDevice } from '@/lib/pdfRender';
import {
  shareOrDownloadPdfBytes,
  generateHospitalCompatiblePdf,
  downloadPdfBytes,
  type BasePageLayout,
} from '@/lib/generateFilledPdf';
import { LivePdfOverlay, type LiveOverlayPayload } from '@/components/formularios/LivePdfOverlay';

function escapeHtml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

interface PdfLiveViewerProps {
  pdfBytes: Uint8Array | null;
  basePdfBytes?: Uint8Array | null;
  baseCacheKey?: string;
  pageLayouts?: BasePageLayout[];
  liveOverlay?: LiveOverlayPayload | null;
  onEnsurePdfBytes?: () => Promise<Uint8Array | null>;
  title?: string;
  onDownload?: () => void;
  printTriggerRef?: React.MutableRefObject<(() => void) | null>;
  compact?: boolean;
}

interface PageImage {
  pageNumber: number;
  dataUrl: string;
  width: number;
  height: number;
}

const RENDERED_BASE_CACHE = new Map<string, PageImage[]>();

async function renderPdfPagesToImages(
  bytes: Uint8Array,
  rotation: number,
  desiredScale: number,
  jpegQuality: number
): Promise<PageImage[]> {
  let loadingTask: any = null;
  try {
    loadingTask = openPdfDocumentBytes(bytes);
    const pdf = await loadingTask.promise;
    const renderedPages: PageImage[] = [];

    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const unscaled = page.getViewport({ scale: 1, rotation });
      const targetScale = getSafeCanvasScale(unscaled.width, unscaled.height, desiredScale);
      const viewport = page.getViewport({ scale: targetScale, rotation });

      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({ canvasContext: ctx, viewport, canvas } as any).promise;
      const dataUrl = canvas.toDataURL('image/jpeg', jpegQuality);
      canvas.width = 0;
      canvas.height = 0;

      renderedPages.push({
        pageNumber: i,
        dataUrl,
        width: unscaled.width,
        height: unscaled.height,
      });
    }
    return renderedPages;
  } finally {
    if (loadingTask) {
      loadingTask.destroy().catch(() => {});
    }
  }
}

function waitForImagesDecoded(imgs: HTMLImageElement[]): Promise<void> {
  return Promise.all(
    imgs.map(
      (img) =>
        new Promise<void>((resolve) => {
          const finish = () => {
            if (typeof img.decode === 'function') {
              img
                .decode()
                .then(() => resolve())
                .catch(() => resolve());
            } else {
              resolve();
            }
          };
          if (img.complete && img.naturalWidth > 0) {
            finish();
          } else {
            img.onload = finish;
            img.onerror = () => resolve();
          }
        })
    )
  ).then(() => undefined);
}

/**
 * Renders the real generated PDF bytes (from pdf-lib) using pdf.js inside a
 * universal PDF viewer frame (#323639 toolbar + #525659 backdrop).
 * Compatible with Chrome, Safari (macOS), and iOS/iPadOS (Safari & Chrome) inside sandboxed iframes.
 */
export function PdfLiveViewer({
  pdfBytes,
  basePdfBytes,
  baseCacheKey,
  pageLayouts,
  liveOverlay,
  onEnsurePdfBytes,
  title = 'Documento.pdf',
  onDownload,
  printTriggerRef,
  compact = false,
}: PdfLiveViewerProps) {
  const [pages, setPages] = useState<PageImage[]>([]);
  const [basePages, setBasePages] = useState<PageImage[]>([]);
  const [isRendering, setIsRendering] = useState(false);
  const [isPreparingPrint, setIsPreparingPrint] = useState(false);
  const [isGeneratingHospitalPdf, setIsGeneratingHospitalPdf] = useState(false);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [zoom, setZoom] = useState<number>(100);
  const [rotation, setRotation] = useState<number>(0);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const printPortalRef = useRef<HTMLDivElement>(null);
  const isIOS = isIOSDevice();

  const useInstantOverlayMode = Boolean(liveOverlay && rotation === 0 && basePdfBytes);

  // 1. Render blank base sheet ONCE per template + halfSheetMode (cached in memory -> 0ms switch!)
  useEffect(() => {
    if (!basePdfBytes || basePdfBytes.length === 0 || !useInstantOverlayMode) return;
    const scaleKey = compact ? 'c' : 'f';
    const fullCacheKey = baseCacheKey ? `${baseCacheKey}::r${rotation}::${scaleKey}` : '';
    if (fullCacheKey) {
      const cached = RENDERED_BASE_CACHE.get(fullCacheKey);
      if (cached) {
        setBasePages(cached);
        setRenderError(null);
        return;
      }
    }

    let cancelled = false;
    setIsRendering(true);
    setRenderError(null);

    const desiredScale = compact ? (isIOS ? 1.4 : 1.65) : isIOS ? 1.65 : 2.1;
    renderPdfPagesToImages(basePdfBytes, rotation, desiredScale, compact ? 0.88 : 0.92)
      .then((rendered) => {
        if (cancelled) return;
        if (fullCacheKey) {
          if (RENDERED_BASE_CACHE.size >= 20) {
            const oldest = RENDERED_BASE_CACHE.keys().next().value;
            if (oldest) RENDERED_BASE_CACHE.delete(oldest);
          }
          RENDERED_BASE_CACHE.set(fullCacheKey, rendered);
        }
        setBasePages(rendered);
      })
      .catch((err: any) => {
        if (!cancelled && err?.name !== 'RenderingCancelledException') {
          console.error('Error rendering base PDF sheet:', err);
          setRenderError('Não foi possível renderizar a folha base.');
        }
      })
      .finally(() => {
        if (!cancelled) setIsRendering(false);
      });

    return () => {
      cancelled = true;
    };
  }, [basePdfBytes, baseCacheKey, rotation, isIOS, compact, useInstantOverlayMode]);

  // 2. Render filled PDF bytes (immediately when overlay is off/rotated, or in browser idle time for Ctrl+P portal)
  useEffect(() => {
    if (!pdfBytes || pdfBytes.length === 0) return;

    let cancelled = false;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    let idleId: number | null = null;

    if (!useInstantOverlayMode) {
      setIsRendering(true);
      setRenderError(null);
    }

    const desiredScale = compact ? (isIOS ? 1.4 : 1.65) : isIOS ? 1.65 : 2.1;
    const runRasterize = () => {
      if (cancelled) return;
      renderPdfPagesToImages(pdfBytes, rotation, desiredScale, compact ? 0.88 : 0.92)
        .then((renderedPages) => {
          if (cancelled) return;
          setPages(renderedPages);
          if (currentPage > renderedPages.length) {
            setCurrentPage(1);
          }
        })
        .catch((err: any) => {
          if (
            !cancelled &&
            !useInstantOverlayMode &&
            err?.name !== 'RenderingCancelledException' &&
            !String(err?.message || '').includes('Worker was destroyed')
          ) {
            console.error('Error rendering live PDF bytes:', err);
            setRenderError('Não foi possível renderizar a prévia na tela.');
          }
        })
        .finally(() => {
          if (!cancelled && !useInstantOverlayMode) setIsRendering(false);
        });
    };

    if (!useInstantOverlayMode) {
      runRasterize();
    } else if (typeof window !== 'undefined' && typeof (window as any).requestIdleCallback === 'function') {
      idleId = (window as any).requestIdleCallback(runRasterize, { timeout: 1500 });
    } else {
      timerId = globalThis.setTimeout(runRasterize, 250);
    }

    return () => {
      cancelled = true;
      if (idleId !== null && typeof window !== 'undefined' && typeof (window as any).cancelIdleCallback === 'function') {
        (window as any).cancelIdleCallback(idleId);
      }
      if (timerId !== null) {
        globalThis.clearTimeout(timerId);
      }
    };
  }, [pdfBytes, rotation, isIOS, compact, useInstantOverlayMode]);

  const displayedPages = useInstantOverlayMode && basePages.length > 0 ? basePages : pages;

  // Keep body print portal class and @page orientation synchronized so both direct button print and Ctrl+P work
  useEffect(() => {
    const hasPages = pages.length > 0;
    document.body.classList.toggle('has-pdf-print-portal', hasPages);

    let styleEl = document.getElementById('evolutigas-print-page-rule') as HTMLStyleElement | null;
    if (hasPages) {
      if (!styleEl) {
        styleEl = document.createElement('style');
        styleEl.id = 'evolutigas-print-page-rule';
        document.head.appendChild(styleEl);
      }
      const isLandscape = pages[0].width > pages[0].height;
      styleEl.textContent = `@page { size: ${isLandscape ? 'A4 landscape' : 'A4 portrait'}; margin: 0mm; }`;
    }

    return () => {
      document.body.classList.remove('has-pdf-print-portal');
    };
  }, [pages]);

  const handlePrint = useCallback(async () => {
    setIsPreparingPrint(true);
    try {
      let pagesToPrint = pages;
      if (onEnsurePdfBytes) {
        const latestBytes = await onEnsurePdfBytes();
        if (latestBytes && latestBytes.length > 0 && latestBytes !== pdfBytes) {
          pagesToPrint = await renderPdfPagesToImages(latestBytes, rotation, isIOS ? 1.65 : 2.1, 0.94);
          setPages(pagesToPrint);
        } else if (pagesToPrint.length === 0 && latestBytes) {
          pagesToPrint = await renderPdfPagesToImages(latestBytes, rotation, isIOS ? 1.65 : 2.1, 0.94);
          setPages(pagesToPrint);
        }
      }

      if (pagesToPrint.length === 0) {
        setIsPreparingPrint(false);
        onDownload?.();
        return;
      }

      // Ensure portal images in parent document are decoded too (for Safari/iOS or parent window fallback)
      if (printPortalRef.current) {
        const portalImgs = Array.from(printPortalRef.current.querySelectorAll('img'));
        await waitForImagesDecoded(portalImgs);
      }

      const isLandscape = pagesToPrint[0].width > pagesToPrint[0].height;
      const existingFrame = document.getElementById('pdf-print-iframe');
      if (existingFrame) existingFrame.remove();

      // IMPORTANT: Do NOT use width:1px / height:1px / opacity:0 — Chrome & Safari skip painting 0-opacity/1px iframes!
      const iframe = document.createElement('iframe');
      iframe.id = 'pdf-print-iframe';
      iframe.style.position = 'fixed';
      iframe.style.left = '-10000px';
      iframe.style.top = '0';
      iframe.style.width = isLandscape ? '1123px' : '794px';
      iframe.style.height = isLandscape ? '794px' : '1123px';
      iframe.style.border = '0';
      iframe.style.opacity = '1';
      iframe.style.visibility = 'visible';
      iframe.style.pointerEvents = 'none';
      iframe.style.zIndex = '-1';
      document.body.appendChild(iframe);

      const pageWmm = isLandscape ? '297mm' : '210mm';
      const pageHmm = isLandscape ? '209.5mm' : '296.5mm';
      const imgsHtml = pagesToPrint
        .map(
          (p) =>
            `<div class="print-page">
               <img src="${p.dataUrl}" alt="Página ${p.pageNumber}" />
             </div>`
        )
        .join('');

      const doc = iframe.contentWindow?.document;
      if (doc && iframe.contentWindow) {
        doc.open();
        doc.write(`<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(title)}</title>
    <style>
      @page {
        size: ${isLandscape ? 'A4 landscape' : 'A4 portrait'};
        margin: 0mm !important;
      }
      * {
        box-sizing: border-box;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      html, body {
        margin: 0 !important;
        padding: 0 !important;
        width: 100%;
        background: #ffffff !important;
      }
      .print-page {
        display: flex;
        align-items: center;
        justify-content: center;
        width: ${pageWmm};
        height: ${pageHmm};
        overflow: hidden;
        margin: 0;
        padding: 0;
        page-break-after: always;
        break-after: page;
        page-break-inside: avoid;
        break-inside: avoid;
      }
      .print-page:last-child {
        page-break-after: auto;
        break-after: auto;
      }
      .print-page img {
        display: block;
        width: 100%;
        height: 100%;
        object-fit: contain;
        margin: 0 auto;
      }
    </style>
  </head>
  <body>${imgsHtml}</body>
</html>`);
        doc.close();

        const iframeImgs = Array.from(doc.querySelectorAll('img'));
        await waitForImagesDecoded(iframeImgs);

        // Wait 2 animation frames so Blink/WebKit commits the decoded bitmap to the print layer
        await new Promise<void>((r) =>
          requestAnimationFrame(() => requestAnimationFrame(() => r()))
        );

        const cleanupIframe = () => {
          setTimeout(() => {
            if (iframe.parentNode) iframe.remove();
          }, 1500);
        };
        try {
          iframe.contentWindow.addEventListener('afterprint', cleanupIframe, { once: true });
        } catch {
          // ignore
        }
        setTimeout(cleanupIframe, 120000);

        setIsPreparingPrint(false);
        iframe.contentWindow.focus();
        iframe.contentWindow.print();
        return;
      }
    } catch (err) {
      console.warn('Iframe print fallback to window.print():', err);
    } finally {
      setIsPreparingPrint(false);
    }

    // Fallback to parent window print (which uses #pdf-print-portal via @media print)
    try {
      window.print();
    } catch {
      onDownload?.();
    }
  }, [pages, pdfBytes, rotation, isIOS, onEnsurePdfBytes, title, onDownload]);

  useEffect(() => {
    if (printTriggerRef) {
      printTriggerRef.current = handlePrint;
    }
  }, [printTriggerRef, handlePrint]);

  const handleOpenBlobInNewTab = async () => {
    const activeBytes = (onEnsurePdfBytes ? await onEnsurePdfBytes() : pdfBytes) || pdfBytes;
    if (!activeBytes) return;
    const blob = new Blob([activeBytes], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };

  const handleNativeShare = async () => {
    const activeBytes = (onEnsurePdfBytes ? await onEnsurePdfBytes() : pdfBytes) || pdfBytes;
    if (!activeBytes) return;
    await shareOrDownloadPdfBytes(activeBytes, title);
  };

  const handleDownloadHospitalPdf = async () => {
    if (isGeneratingHospitalPdf) return;
    setIsGeneratingHospitalPdf(true);
    try {
      const activeBytes = (onEnsurePdfBytes ? await onEnsurePdfBytes() : pdfBytes) || pdfBytes;
      if (!activeBytes) return;
      const compatBytes = await generateHospitalCompatiblePdf(activeBytes);
      const baseName = title.replace(/\.pdf$/i, '');
      downloadPdfBytes(compatBytes, `${baseName}_impressora_hospital.pdf`);
    } catch (err) {
      console.error('Error generating hospital-compatible PDF:', err);
      onDownload?.();
    } finally {
      setIsGeneratingHospitalPdf(false);
    }
  };

  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    if (displayedPages.length <= 1) return;
    const el = e.currentTarget;
    const ratio = el.scrollTop / Math.max(1, el.scrollHeight - el.clientHeight);
    const pageIdx = Math.min(displayedPages.length, Math.max(1, Math.round(ratio * (displayedPages.length - 1)) + 1));
    if (pageIdx !== currentPage) setCurrentPage(pageIdx);
  };

  return (
    <div className="flex flex-col w-full h-full bg-[#525659] text-white select-none overflow-hidden rounded-xl">
      {/* Hidden Print Portal in document.body so window.print() / Ctrl+P also prints the exact PDF pages */}
      {typeof document !== 'undefined' &&
        pages.length > 0 &&
        createPortal(
          <div id="pdf-print-portal" ref={printPortalRef} aria-hidden="true">
            {pages.map((p) => (
              <div key={p.pageNumber} className="pdf-print-page">
                <img src={p.dataUrl} alt={`Página ${p.pageNumber}`} />
              </div>
            ))}
          </div>,
          document.body
        )}
      {/* Universal PDF Viewer Top Toolbar (Chrome / Safari / iOS compatible) */}
      <div
        className={
          compact
            ? 'h-9 bg-[#323639] px-2.5 flex items-center justify-between gap-2 border-b border-black/30 shadow-xs shrink-0 z-10 flex-nowrap overflow-x-auto no-scrollbar'
            : 'min-h-11 bg-[#323639] px-2.5 sm:px-3 py-1.5 flex items-center justify-between gap-2 border-b border-black/30 shadow-xs shrink-0 z-10 flex-wrap'
        }
      >
        {/* Left: Document title */}
        <div
          className={
            compact
              ? 'hidden sm:flex items-center gap-1.5 min-w-0 max-w-[140px]'
              : 'flex items-center gap-2 min-w-0 max-w-[32%] sm:max-w-[35%]'
          }
        >
          <span className="text-xs font-medium text-slate-200 truncate" title={title}>
            {title}
          </span>
        </div>

        {/* Center: Page counter & Zoom controls */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          <div className="flex items-center gap-1 bg-black/25 px-2 py-0.5 rounded text-xs font-mono text-slate-200">
            <span>{currentPage}</span>
            <span className="text-slate-400">/</span>
            <span>{Math.max(1, displayedPages.length)}</span>
          </div>

          <div className="h-4 w-[1px] bg-white/15 mx-0.5 sm:mx-1" />

          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(50, z - 15))}
            className="p-1 rounded hover:bg-white/10 text-slate-200 transition-colors"
            title="Diminuir zoom"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>

          <span className="bg-black/25 px-1.5 py-0.5 rounded text-[11px] font-mono min-w-[40px] text-center text-slate-200">
            {zoom}%
          </span>

          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(200, z + 15))}
            className="p-1 rounded hover:bg-white/10 text-slate-200 transition-colors"
            title="Aumentar zoom"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setZoom(100)}
            className="hidden sm:inline-flex p-1 rounded hover:bg-white/10 text-slate-200 transition-colors"
            title="Ajustar à largura (100%)"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setRotation((r) => (r + 90) % 360)}
            className="p-1 rounded hover:bg-white/10 text-slate-200 transition-colors"
            title="Girar página"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Right: Share (iOS), Download, Print & Open in New Tab */}
        <div className="flex items-center gap-1 shrink-0">
          {isRendering && <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-400 mr-1" />}
          {isIOS && (
            <button
              type="button"
              onClick={handleNativeShare}
              className="p-1 rounded hover:bg-white/10 text-teal-300 transition-colors"
              title="Compartilhar / Salvar em Arquivos (iOS)"
            >
              <Share2 className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={handleOpenBlobInNewTab}
            className="p-1 rounded hover:bg-white/10 text-slate-200 transition-colors"
            title="Abrir PDF em nova guia"
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleDownloadHospitalPdf}
            disabled={!pdfBytes || isGeneratingHospitalPdf}
            className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[11px] font-medium text-teal-200 transition-colors disabled:opacity-50 whitespace-nowrap"
            title="Baixar PDF Achatado (Modo Universal para impressoras antigas de hospital)"
          >
            {isGeneratingHospitalPdf ? 'Gerando...' : compact ? 'Hospitalar' : 'PDF Hospitalar'}
          </button>
          <button
            type="button"
            onClick={onDownload}
            className="p-1 rounded hover:bg-white/10 text-slate-200 transition-colors"
            title="Baixar PDF"
          >
            <Download className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handlePrint}
            disabled={isPreparingPrint}
            className="p-1 rounded hover:bg-white/10 text-slate-200 transition-colors disabled:opacity-50"
            title="Imprimir PDF"
          >
            {isPreparingPrint ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-400" />
            ) : (
              <Printer className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Scrollable Document Viewport */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className={
          compact
            ? 'flex-1 overflow-auto p-2 sm:p-3 flex flex-col items-center gap-3 [-webkit-overflow-scrolling:touch]'
            : 'flex-1 overflow-auto p-3 sm:p-6 flex flex-col items-center gap-5 [-webkit-overflow-scrolling:touch]'
        }
      >
        {renderError ? (
          <div className="flex flex-col items-center justify-center h-full text-slate-200 gap-3 text-center max-w-sm px-4">
            <AlertCircle className="w-7 h-7 text-amber-400" />
            <p className="text-xs text-slate-300">{renderError}</p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleOpenBlobInNewTab}
                className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold transition-colors"
              >
                Abrir PDF
              </button>
              {onDownload && (
                <button
                  type="button"
                  onClick={onDownload}
                  className="px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-semibold transition-colors"
                >
                  Baixar PDF
                </button>
              )}
            </div>
          </div>
        ) : displayedPages.length === 0 ? (
          <div className="flex items-center justify-center h-full text-slate-300 gap-2 text-sm">
            <Loader2 className="w-5 h-5 animate-spin text-teal-400" />
            Gerando prévia do PDF...
          </div>
        ) : (
          displayedPages.map((p, idx) => (
            <div
              key={p.pageNumber}
              style={{
                containerType: 'inline-size',
                width: `${zoom}%`,
                maxWidth: `${(p.width * zoom) / 100}px`,
              }}
              className="relative bg-white shadow-[0_4px_18px_rgba(0,0,0,0.45)] transition-all duration-150 shrink-0"
            >
              <img
                src={p.dataUrl}
                alt={`Página ${p.pageNumber}`}
                className="block w-full h-auto"
                draggable={false}
              />
              {useInstantOverlayMode && liveOverlay && basePages.length > 0 && (
                <LivePdfOverlay
                  pageNumber={p.pageNumber}
                  pageWidthPts={p.width}
                  pageHeightPts={p.height}
                  baseLayout={pageLayouts?.[idx]}
                  overlay={liveOverlay}
                />
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
