import { UiGlassButton } from './ui/UiGlassButton';
import { currentLocale } from '../i18n/core';
import { localizeMessage } from '../i18n/messages';
import { tr, useLocale } from "../i18n";
/**
 * FilePreviewModal — Universal file preview modal orchestrator.
 *
 * CALLING SPEC:
 *   <FilePreviewModal
 *     name="report.docx"
 *     type="application/vnd.openxmlformats-officedocument.wordprocessingml.document"
 *     dataUrl={dataUrl}
 *     httpUrl={httpUrl}
 *     projectId={projectId}
 *     fileId={fileId}
 *     onDownload={() => ...}
 *     onClose={() => ...}
 *   />
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileText,
  FileSpreadsheet,
  FileCode,
  Image as ImageIcon,
  Film,
  Music,
  Maximize2,
  Minimize2,
  RefreshCw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type * as pdfjsLib from 'pdfjs-dist';
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { ApiService } from '../services/api';
import { downloadFile } from '../utils/fileTransfer';
import { copyText } from '../utils/clipboard';
const DocxPreview=React.lazy(()=>import('./preview/DocxPreview').then(module=>({default:module.DocxPreview})));
const ExcelPreview=React.lazy(()=>import('./preview/ExcelPreview').then(module=>({default:module.ExcelPreview})));
const MarkdownPreview=React.lazy(()=>import('./preview/MarkdownPreview').then(module=>({default:module.MarkdownPreview})));
import { ImagePreview, ImagePreviewHandle } from './preview/ImagePreview';
const VideoPreview=React.lazy(()=>import('./preview/VideoPreview').then(module=>({default:module.VideoPreview})));


interface Props {
  name: string;
  type?: string;
  dataUrl?: string;
  httpUrl?: string;
  projectId?: string;
  fileId?: string;
  onDownload?: () => void;
  onClose: () => void;
}

const textExt = /\.(txt|text|json|json5|csv|tsv|xml|yaml|yml|log|ini|conf|env|js|jsx|ts|tsx|css|scss|less|html|htm|vue|svelte|rs|py|java|kt|go|rb|php|c|cc|cpp|h|hpp|sql|sh|bash|ps1|bat|toml|properties|gitignore|dockerfile)$/i;
const markdownExt = /\.(md|markdown|mdown|mkdn)$/i;
const sheetExt = /\.(xlsx|xls|csv|tsv)$/i;
const wordExt = /\.(docx)$/i;

const isMarkdown = (n: string) => markdownExt.test(n);
const isWord = (n: string, t: string) => /wordprocessingml|msword/.test(t) || wordExt.test(n);
const isSheet = (n: string, t: string) => /spreadsheet|excel/.test(t) || sheetExt.test(n);
const isPdf = (n: string, t: string) => t === 'application/pdf' || /\.pdf$/i.test(n);
const isImage = (n: string, t: string) => t.startsWith('image/') || /\.(png|jpg|jpeg|gif|webp|svg|bmp|ico)$/i.test(n);
const isVideo = (n: string, t: string) => t.startsWith('video/') || /\.(mp4|webm|ogg|mov|m4v|avi|mkv)$/i.test(n);
const isAudio = (n: string, t: string) => t.startsWith('audio/') || /\.(mp3|wav|ogg|flac|aac|m4a)$/i.test(n);
const isText = (n: string, t: string) => t.startsWith('text/') || /json|javascript|xml|yaml/.test(t) || textExt.test(n);

export const FilePreviewModal: React.FC<Props> = ({
  name,
  type = '',
  dataUrl,
  httpUrl,
  projectId,
  fileId,
  onDownload,
  onClose,
}) => {
  useLocale();
  const source = httpUrl || dataUrl;
  const isMd = isMarkdown(name);
  const isDocx = isWord(name, type);
  const isXlsx = isSheet(name, type);
  const isPdfFile = isPdf(name, type);
  const isImg = isImage(name, type);
  const isVid = isVideo(name, type);
  const isAud = isAudio(name, type);
  const isTxt = isText(name, type) && !isMd && !isXlsx;

  const [buffer, setBuffer] = useState<ArrayBuffer | null>(null);
  const [textContent, setTextContent] = useState<string | null>(null);
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [pdfPage, setPdfPage] = useState(1);
  const [pdfScale, setPdfScale] = useState(1.15);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [imageScale, setImageScale] = useState(1);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imagePreviewRef = useRef<ImagePreviewHandle>(null);

  useEffect(() => {
    const controller = new AbortController();
    let disposed = false;
    let pdfTask: pdfjsLib.PDFDocumentLoadingTask | undefined;

    const readBuffer = async () => {
      if (!source) throw new Error(tr("common:filePreviewModal.noReadableDataSourceForThisFile"));
      const dataSeparator = source.startsWith('data:') ? source.indexOf(',') : -1;
      if (dataSeparator !== -1 && source.slice(0, dataSeparator).endsWith(';base64')) {
        const binary = atob(source.slice(dataSeparator + 1));
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        return bytes.buffer;
      }
      const timeoutId = window.setTimeout(() => controller.abort(), 10_000);
      try {
        const res = await fetch(source, { signal: controller.signal });
        if (!res.ok) throw new Error(tr("common:filePreviewModal.couldNotReadFileHttp", { value0: res.status }));
        return await res.arrayBuffer();
      } catch (error) {
        if (controller.signal.aborted) {
          throw new Error(tr("common:filePreviewModal.fileRequestTimedOutRetryOrDownload"));
        }
        throw error;
      } finally {
        window.clearTimeout(timeoutId);
      }
    };

    const load = async () => {
      setLoading(true);
      setError(null);
      setBuffer(null);
      setTextContent(null);
      setPdfDoc(null);
      setPdfPage(1);
      setPdfScale(1.15);
      setCopied(false);
      setImageScale(1);

      try {
        if (isMd || isTxt) {
          let text: string | null = null;
          if (projectId && fileId) {
            try {
              text = await ApiService.readProjectFileContent(projectId, fileId);
            } catch {
              // Read through the preview URL when the native read is unavailable.
            }
          }
          if (disposed) return;
          if (text === null) text = new TextDecoder().decode(await readBuffer());
          if (!disposed) setTextContent(text);
        } else if (isDocx || isXlsx) {
          const data = await readBuffer();
          if (!disposed) setBuffer(data);
        } else if (isPdfFile) {
          const data = await readBuffer();
          if (disposed) return;
          const pdfjs = await import('pdfjs-dist');
          if (disposed) return;
          pdfjs.GlobalWorkerOptions.workerSrc = pdfWorker;
          pdfTask = pdfjs.getDocument({ data });
          const doc = await pdfTask.promise;
          if (!disposed) setPdfDoc(doc);
        }
      } catch (error) {
        if (disposed) return;
        console.error('File preview loading failed', error);
        setError(error instanceof Error ? error.message : tr("common:filePreviewModal.couldNotPreviewThisFileDownloadIt"));
      } finally {
        if (!disposed) setLoading(false);
      }
    };

    void load();
    return () => {
      disposed = true;
      controller.abort();
      void pdfTask?.destroy().catch((error) => console.error('PDF preview cleanup failed', error));
    };
  }, [name, source, projectId, fileId, isMd, isTxt, isDocx, isXlsx, isPdfFile]);

  // PDF Page rendering
  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!pdfDoc || !canvas || !context) return;
    let disposed = false;
    let render: pdfjsLib.RenderTask | undefined;
    void pdfDoc.getPage(pdfPage).then((page) => {
      if (disposed) return;
      const viewport = page.getViewport({ scale: pdfScale });
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      render = page.render({ canvas, canvasContext: context, viewport });
      return render.promise;
    }).catch((error) => {
      if (disposed) return;
      console.error('PDF page rendering failed', error);
      setError(tr("common:filePreviewModal.couldNotPreviewThisFileDownloadIt"));
    });
    return () => {
      disposed = true;
      render?.cancel();
    };
  }, [pdfDoc, pdfPage, pdfScale]);

  // Keyboard shortcut Esc
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const handleDownload = () => {
    if (onDownload) {
      onDownload();
    } else {
      void downloadFile(source, name);
    }
  };

  const handleCopyText = () => {
    if (!textContent) return;
    void copyText(textContent).then(() => {
      setCopied(true);
    }).catch((error) => console.error('Could not copy preview text', error));
  };
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const fileFormatInfo = useMemo(() => {
    if (isDocx) return { label: tr("common:filePreviewModal.wordPreview"), icon: <FileText className="h-4 w-4 text-info" /> };
    if (isXlsx) return { label: tr("common:filePreviewModal.excelPreview"), icon: <FileSpreadsheet className="h-4 w-4 text-success" /> };
    if (isMd) return { label: tr("common:filePreviewModal.markdownPreview"), icon: <FileCode className="h-4 w-4 text-feature" /> };
    if (isPdfFile) return { label: tr("common:filePreviewModal.pdfPreview"), icon: <FileText className="h-4 w-4 text-danger" /> };
    if (isImg) return { label: tr("common:filePreviewModal.imagePreview"), icon: <ImageIcon className="h-4 w-4 text-warning" /> };
    if (isVid) return { label: tr("common:filePreviewModal.videoPlayer"), icon: <Film className="h-4 w-4 text-feature" /> };
    if (isAud) return { label: tr("common:filePreviewModal.audioPlayer"), icon: <Music className="h-4 w-4 text-success" /> };
    return { label: tr("common:filePreviewModal.textPreview"), icon: <FileText className="h-4 w-4 text-info" /> };
  }, [isDocx, isXlsx, isMd, isPdfFile, isImg, isVid, isAud, currentLocale()]);

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-overlay p-3 backdrop-blur-sm sm:p-6 animate-in fade-in duration-150"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={tr("common:filePreviewModal.preview", { value0: name })}
    >
      <div data-glass-surface="dialog"
        className={`flex w-full flex-col overflow-hidden rounded-2xl border border-edge bg-surface shadow-popover transition-all ${
          isFullscreen ? 'h-full max-h-full max-w-full rounded-none' : 'max-h-[92vh] max-w-6xl h-[88vh]'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header Bar */}
          <div className="flex items-center justify-between gap-3 border-b border-edge/80 bg-surface px-5 py-3">
          {/* File Title & Tag */}
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-card/60 border border-subtle/60">
              {fileFormatInfo.icon}
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-xs font-bold text-main font-mono tracking-tight" title={name}>
                {name}
              </h2>
              <p className="text-[10px] text-sub">{fileFormatInfo.label}</p>
            </div>
          </div>

          {/* Controls & Action Buttons */}
          <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
            {/* Copy button for plain text */}
            {isTxt && textContent && (
              <button
                onClick={handleCopyText}
                className="glass-action flex h-8 items-center gap-1.5 rounded-lg border border-subtle bg-card/80 px-2.5 text-xs text-sub hover:text-main transition-colors"
                title={tr("common:filePreviewModal.copyText")}
              >
                {copied ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? tr("common:filePreviewModal.copied") : tr("common:filePreviewModal.copy")}</span>
              </button>
            )}

            {/* PDF Zoom & Page Nav */}
            {pdfDoc && (
              <div className="flex items-center gap-1 rounded-lg border border-edge bg-surface/90 px-2 py-1 text-xs text-sub">
                <button
                  disabled={pdfPage <= 1}
                  onClick={() => setPdfPage((p) => Math.max(1, p - 1))}
                  className="p-1 hover:text-main disabled:opacity-30"
                  title={tr("common:filePreviewModal.previousPage")}
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="px-1 text-[11px] font-mono tabular-nums text-sub">
                  {pdfPage} / {pdfDoc.numPages}
                </span>
                <button
                  disabled={pdfPage >= pdfDoc.numPages}
                  onClick={() => setPdfPage((p) => Math.min(pdfDoc.numPages, p + 1))}
                  className="p-1 hover:text-main disabled:opacity-30"
                  title={tr("common:filePreviewModal.nextPage")}
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
                <div className="mx-1 h-3 w-[1px] bg-edge" />
                <button
                  onClick={() => setPdfScale((s) => Math.max(0.6, s - 0.15))}
                  className="p-1 hover:text-main"
                  title={tr("common:filePreviewModal.zoomOut")}
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => setPdfScale((s) => Math.min(2.5, s + 0.15))}
                  className="p-1 hover:text-main"
                  title={tr("common:filePreviewModal.zoomIn")}
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {/* Image Zoom */}
            {isImg && source && (
              <div className="flex items-center gap-1 rounded-lg border border-edge bg-surface/90 px-2 py-1 text-xs text-sub">
                <button
                  disabled={imageScale <= 0.15}
                  onClick={() => imagePreviewRef.current?.zoomOut()}
                  className="p-1 hover:text-main disabled:opacity-30"
                  title={tr("common:filePreviewModal.zoomOutImage")}
                  aria-label={tr("common:filePreviewModal.zoomOutImage")}
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </button>
                <span className="min-w-10 px-1 text-center text-[11px] font-mono text-sub">
                  {Math.round(imageScale * 100)}%
                </span>
                <button
                  disabled={imageScale >= 8}
                  onClick={() => imagePreviewRef.current?.zoomIn()}
                  className="p-1 hover:text-main disabled:opacity-30"
                  title={tr("common:filePreviewModal.zoomInImage")}
                  aria-label={tr("common:filePreviewModal.zoomInImage")}
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => imagePreviewRef.current?.reset()}
                  className="p-1 hover:text-main disabled:opacity-30"
                  title={tr("common:filePreviewModal.resetImageZoom")}
                  aria-label={tr("common:filePreviewModal.resetImageZoom")}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {/* Download Button */}
            <UiGlassButton
              onClick={handleDownload}
              className="theme-btn-primary flex h-8 items-center gap-1.5 px-3 text-xs font-semibold rounded-lg"
              title={tr("common:filePreviewModal.downloadFile")}
            >
              <Download className="h-3.5 w-3.5" />
              <span>{tr("common:filePreviewModal.download")}</span>
            </UiGlassButton>

            {/* Fullscreen Toggle */}
            <button
              onClick={() => setIsFullscreen(!isFullscreen)}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-subtle/80 bg-card/80 text-sub hover:text-main transition-colors"
              title={isFullscreen ? tr("common:filePreviewModal.exitFullscreen") : tr("common:filePreviewModal.fullscreenPreview")}
            >
              {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            </button>

            {/* Close Button */}
            <button
              onClick={onClose}
              className="ui-modal-close-btn"
              title={tr("common:filePreviewModal.closePreviewEsc")}
              aria-label={tr("common:filePreviewModal.closePreview")}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Content Body Area */}
        <div className="min-h-0 flex-1 overflow-hidden bg-canvas">
          {loading ? (
            <div className="flex h-full flex-col items-center justify-center py-24 text-center">
              <RefreshCw className="h-8 w-8 motion-safe:animate-spin text-info mb-3" />
              <p className="text-xs text-sub">{tr("common:filePreviewModal.preparingPreview")}</p>
            </div>
          ) : error ? (
            <div className="flex h-full flex-col items-center justify-center py-24 text-center">
              <AlertCircle className="h-10 w-10 text-warning mb-3" />
              <p className="text-xs text-sub">{localizeMessage(error)}</p>
              <UiGlassButton onClick={handleDownload} className="theme-btn-primary mt-4 px-4 py-2 text-xs font-semibold">
                {tr("common:filePreviewModal.downloadToView")}</UiGlassButton>
            </div>
          ) : isDocx && buffer ? (
            <React.Suspense fallback={null}><DocxPreview arrayBuffer={buffer} fileName={name} /></React.Suspense>
          ) : isXlsx && buffer ? (
            <React.Suspense fallback={null}><ExcelPreview arrayBuffer={buffer} fileName={name} /></React.Suspense>
          ) : isMd && textContent !== null ? (
            <React.Suspense fallback={null}><MarkdownPreview content={textContent} fileName={name} /></React.Suspense>
          ) : isPdfFile && pdfDoc ? (
            <div className="h-full overflow-auto p-6 flex justify-center bg-canvas">
              <canvas ref={canvasRef} className="rounded-lg shadow-popover bg-white" />
            </div>
          ) : isImg && source ? (
            <ImagePreview
              ref={imagePreviewRef}
              src={source}
              alt={name}
              scale={imageScale}
              onScaleChange={setImageScale}
            />
          ) : isVid ? (
            <React.Suspense fallback={null}><VideoPreview
              name={name}
              type={type}
              source={source}
              onDownload={handleDownload}
            /></React.Suspense>
          ) : isAud && source ? (
            <div className="flex h-full flex-col items-center justify-center p-6 bg-canvas">
              <div className="mb-6 flex h-24 w-24 items-center justify-center rounded-3xl bg-teal-500/10 text-success border border-teal-500/20">
                <Music className="h-12 w-12" />
              </div>
              <audio src={source} controls className="w-full max-w-md" />
            </div>
          ) : isTxt && textContent !== null ? (
            <div className="h-full overflow-auto p-6 bg-canvas">
              <pre className="mx-auto max-w-4xl whitespace-pre-wrap break-words rounded-2xl border border-edge bg-surface/90 p-6 font-mono text-xs leading-6 text-main select-text">
                {textContent}
              </pre>
            </div>
          ) : (
            <div className="flex h-full flex-col items-center justify-center py-24 text-center text-quiet">
              <FileText className="h-12 w-12 mb-3 opacity-40" />
              <p className="text-xs">{tr("common:filePreviewModal.previewIsNotAvailableForThisFile")}</p>
              <UiGlassButton onClick={handleDownload} className="theme-btn-primary mt-4 px-4 py-2 text-xs font-semibold">
                {tr("common:filePreviewModal.downloadAndViewLocally")}</UiGlassButton>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
