import React, { useState, useRef, useCallback, useEffect, useMemo } from 'react';
import { createEmptyDocument, parseDocx } from '@xcrong/docx-editor-core';
import { loadFont, setGoogleFontsEnabled } from '@xcrong/docx-editor-core/utils';
import { DocxEditor, type DocxEditorRef } from '@xcrong/docx-editor-react';
import { installE2EHooks } from './e2eHooks';
import { templatePlugin } from '@xcrong/docx-editor-react/plugin-api';
import {
  AgentChatLog,
  type AgentMessage,
  getToolDisplayName,
} from '@xcrong/docx-editor-agents/react';
import { ExampleSwitcher } from '../../shared/ExampleSwitcher';
import { AdapterSwitcher } from '../../shared/AdapterSwitcher';
import { BrandLogo } from '../../shared/BrandLogo';
import { locales, type LocaleCode } from '@xcrong/docx-editor-i18n';

const LOCALE_OPTIONS: { code: LocaleCode; label: string }[] = [
  { code: 'en', label: 'English' },
  { code: 'zh-CN', label: '简体中文' },
  { code: 'de', label: 'Deutsch' },
  { code: 'fr', label: 'Français' },
  { code: 'he', label: 'עברית' },
  { code: 'hi', label: 'हिन्दी' },
  { code: 'id', label: 'Bahasa Indonesia' },
  { code: 'pl', label: 'Polski' },
  { code: 'pt-BR', label: 'Português (Brasil)' },
  { code: 'tr', label: 'Türkçe' },
];

function initialLocaleCode(): LocaleCode {
  const requested = new URLSearchParams(window.location.search).get('locale');
  return requested && requested in locales ? (requested as LocaleCode) : 'en';
}

const styles: Record<string, React.CSSProperties> = {
  container: {
    display: 'flex',
    flexDirection: 'column',
    flex: 1,
    minHeight: 0,
    overflow: 'hidden',
    background: '#f8fafc',
  },
  main: {
    flex: 1,
    display: 'flex',
    overflow: 'hidden',
  },
  fileInputLabel: {
    padding: '6px 12px',
    background: 'var(--doc-text)',
    color: 'var(--doc-on-primary)',
    borderRadius: '6px',
    cursor: 'pointer',
    fontSize: '13px',
    fontWeight: 500,
    transition: 'background 0.15s',
    whiteSpace: 'nowrap',
  },
  button: {
    padding: '6px 12px',
    background: 'var(--doc-surface)',
    border: '1px solid var(--doc-border)',
    borderRadius: '6px',
    cursor: 'pointer',
    fontSize: '13px',
    fontWeight: 500,
    color: 'var(--doc-text)',
    transition: 'all 0.15s',
    whiteSpace: 'nowrap',
  },
  newButton: {
    padding: '6px 12px',
    background: 'var(--doc-bg-subtle)',
    color: 'var(--doc-text)',
    border: '1px solid var(--doc-border)',
    borderRadius: '6px',
    cursor: 'pointer',
    fontSize: '13px',
    fontWeight: 500,
    transition: 'all 0.15s',
    whiteSpace: 'nowrap',
  },
  status: {
    fontSize: '12px',
    color: 'var(--doc-text-muted)',
    padding: '4px 8px',
    background: 'var(--doc-bg-subtle)',
    borderRadius: '4px',
  },
  localeControl: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '4px',
    padding: '4px 10px',
    background: 'var(--doc-surface)',
    border: '1px solid var(--doc-border)',
    borderRadius: '6px',
    color: 'var(--doc-text-muted)',
    transition: 'border-color 0.15s, box-shadow 0.15s',
  },
  localeSelect: {
    appearance: 'none',
    WebkitAppearance: 'none',
    MozAppearance: 'none',
    background: 'transparent',
    border: 'none',
    outline: 'none',
    padding: 0,
    margin: 0,
    fontFamily: 'inherit',
    fontSize: '13px',
    fontWeight: 500,
    lineHeight: '18px',
    color: 'var(--doc-text)',
    cursor: 'pointer',
  },
};

function useResponsiveLayout() {
  const calcZoom = () => {
    const pageWidth = 816 + 48; // 8.5in * 96dpi + padding
    const vw = window.innerWidth;
    return vw < pageWidth ? Math.max(0.35, Math.floor((vw / pageWidth) * 20) / 20) : 1.0;
  };

  const [zoom, setZoom] = useState(calcZoom);
  const [isMobile, setIsMobile] = useState(() => window.innerWidth <= 768);

  useEffect(() => {
    const onResize = () => {
      setZoom(calcZoom());
      setIsMobile(window.innerWidth <= 768);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  return { zoom, isMobile };
}

/**
 * Language picker. Styled as a chip button (surface + border + radius 6) so it
 * sits with the Open/New/Save buttons instead of looking like a raw OS select —
 * the native control is made transparent and the globe / chevron icons carry
 * the affordance. Focus ring renders on the wrapper (see `.locale-control` in
 * styles.css).
 */
function LocaleSelect({
  value,
  onChange,
}: {
  value: LocaleCode;
  onChange: (value: LocaleCode) => void;
}) {
  return (
    <span className="locale-control" style={styles.localeControl}>
      <svg
        aria-hidden="true"
        width="15"
        height="15"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <circle cx="12" cy="12" r="10" />
        <path d="M2 12h20" />
        <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
      </svg>
      <select
        aria-label="Editor language"
        data-testid="locale-select"
        value={value}
        onChange={(e) => onChange(e.target.value as LocaleCode)}
        onMouseDown={(e) => e.stopPropagation()}
        style={styles.localeSelect}
      >
        {LOCALE_OPTIONS.map((opt) => (
          <option key={opt.code} value={opt.code}>
            {opt.label}
          </option>
        ))}
      </select>
      <svg
        aria-hidden="true"
        width="12"
        height="12"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="m6 9 6 6 6-6" />
      </svg>
    </span>
  );
}

/** Fumadocs-style segmented light/dark toggle (sun/moon, sliding highlight). */
function ThemeToggle({
  value,
  onChange,
}: {
  value: 'light' | 'dark';
  onChange: (m: 'light' | 'dark') => void;
}) {
  const options: { mode: 'light' | 'dark'; label: string; icon: React.ReactNode }[] = [
    {
      mode: 'light',
      label: 'Light',
      icon: (
        <svg
          width="15"
          height="15"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        </svg>
      ),
    },
    {
      mode: 'dark',
      label: 'Dark',
      icon: (
        <svg
          width="15"
          height="15"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
        </svg>
      ),
    },
  ];
  return (
    <div
      role="radiogroup"
      aria-label="Color theme"
      onMouseDown={(e) => e.stopPropagation()}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 2,
        padding: 2,
        borderRadius: 9999,
        border: '1px solid var(--doc-border)',
        background: 'var(--doc-bg-subtle)',
      }}
    >
      {options.map((opt) => {
        const selected = value === opt.mode;
        return (
          <button
            key={opt.mode}
            type="button"
            role="radio"
            aria-checked={selected}
            title={`${opt.label} mode`}
            onClick={() => onChange(opt.mode)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 26,
              height: 26,
              border: 'none',
              borderRadius: 9999,
              cursor: 'pointer',
              transition: 'background 0.15s, color 0.15s',
              background: selected ? 'var(--doc-surface)' : 'transparent',
              boxShadow: selected ? '0 1px 2px var(--doc-shadow-subtle)' : 'none',
              color: selected ? 'var(--doc-text)' : 'var(--doc-text-subtle)',
            }}
          >
            {opt.icon}
          </button>
        );
      })}
    </div>
  );
}

export function App() {
  const randomAuthor = useMemo(
    () => `Docx Editor User ${Math.floor(Math.random() * 900) + 100}`,
    []
  );
  const editorRef = useRef<DocxEditorRef>(null);
  const [currentDocument, setCurrentDocument] = useState<Document | null>(null);
  const [documentBuffer, setDocumentBuffer] = useState<ArrayBuffer | null>(null);
  const [fileName, setFileName] = useState<string>('sample.docx');
  const [status, setStatus] = useState<string>('');
  const [colorMode, setColorMode] = useState<'light' | 'dark'>('light');
  const [localeCode, setLocaleCode] = useState<LocaleCode>(initialLocaleCode);
  const editorLocale = localeCode === 'en' ? undefined : locales[localeCode];
  const disableFindReplaceShortcuts = useMemo(
    () => new URLSearchParams(window.location.search).get('disableFindReplaceShortcuts') === '1',
    []
  );
  // E2E hook: ?customFonts=1 wires a custom-font registration against the
  // bundled fixture so the Playwright suite can verify the `fonts` prop both
  // injects @font-face and renders glyphs from the loaded face.
  const customFonts = useMemo(() => {
    if (typeof window === 'undefined') return undefined;
    const params = new URLSearchParams(window.location.search);
    if (params.get('customFonts') !== '1') return undefined;
    return [
      { family: 'E2E Custom Font', src: '/e2e-fixtures/inter-regular.woff2' },
      { family: 'E2E Custom Font', src: '/e2e-fixtures/inter-bold.woff2', weight: 700 },
    ];
  }, []);

  // E2E hook: ?googleFont=Pacifico demonstrates the explicit-opt-in Google
  // Fonts path. The `fonts` prop is for self-hosted faces; for Google Fonts
  // call `setGoogleFontsEnabled(true)` once, then `loadFont(name)` from
  // `@xcrong/docx-editor-core/utils` directly.
  const googleFontName = useMemo(() => {
    if (typeof window === 'undefined') return null;
    return new URLSearchParams(window.location.search).get('googleFont');
  }, []);
  useEffect(() => {
    if (googleFontName) {
      setGoogleFontsEnabled(true);
      void loadFont(googleFontName);
    }
  }, [googleFontName]);

  // E2E opt-in: ?e2e=1 in URL, MODE=test, or VITE_DOCX_EDITOR_E2E=1. Gates the
  // Playwright debug hooks below. By default E2E still loads the demo fixture
  // (so existing tests are unaffected); ?empty=1 boots from an empty document
  // instead, giving tests that build their own content a deterministic start
  // that doesn't race the demo fetch.
  const { isE2E, e2eBootEmpty, e2eExternalContent, e2eTemplate } = useMemo(() => {
    if (typeof window === 'undefined')
      return {
        isE2E: false,
        e2eBootEmpty: false,
        e2eExternalContent: false,
        e2eTemplate: false,
      };
    const params = new URLSearchParams(window.location.search);
    const env = import.meta.env;
    const e2e =
      params.get('e2e') === '1' || env.MODE === 'test' || env.VITE_DOCX_EDITOR_E2E === '1';
    return {
      isE2E: e2e,
      e2eBootEmpty: e2e && params.get('empty') === '1',
      // Mounts <DocxEditor externalPlugins={templatePlugin.proseMirrorPlugins} />
      // so parity smoke can verify built-in plugin detection on both adapters.
      e2eTemplate: e2e && params.get('template') === '1',
      // Mounts <DocxEditor document={parsed} externalContent /> so e2e can
      // verify headers/styles render from `document` even when the body PM
      // is populated externally (e.g. ySyncPlugin).
      e2eExternalContent: e2e && params.get('externalContent') === '1',
    };
  }, []);

  const { zoom: autoZoom, isMobile } = useResponsiveLayout();

  useEffect(() => {
    // Only expose Playwright/E2E hooks under an explicit opt-in. Otherwise
    // this leaks an internal API into the public demo at docx-editor.dev.
    if (!isE2E) return;
    return installE2EHooks(editorRef, randomAuthor);
  }, [isE2E, randomAuthor]);

  // Set once the user starts their own document (New / open a file). The demo
  // fixture fetch below resolves asynchronously and must NOT clobber that
  // choice if it lands afterwards — otherwise New during the (slow) demo load
  // silently restores the demo. This was the root cause of the formatting /
  // text-editing E2E flakes: `newDocument` cleared the doc, then the late
  // fetch repopulated it and subsequent edits landed on the demo content.
  const userStartedOwnDocRef = useRef(false);
  // Bumped on New / open to force a fresh DocxEditor instance (see handlers).
  const [docVersion, setDocVersion] = useState(0);

  useEffect(() => {
    // Under E2E with ?empty=1, boot empty so tests get a deterministic,
    // known starting document instead of racing this async fixture fetch.
    if (e2eBootEmpty) {
      setCurrentDocument(createEmptyDocument());
      setFileName('Untitled.docx');
      // externalContent skips useDocumentLoader's prop-change reload, so the
      // editor only sees `document` via useDocumentHistory's initial value.
      // Bump the key so it remounts with the seeded empty doc and the
      // toolbar (and its file input) render for the test to drive.
      if (e2eExternalContent) setDocVersion((v) => v + 1);
      return;
    }
    fetch(`${import.meta.env.BASE_URL}sample.docx`)
      .then((res) => res.arrayBuffer())
      .then((buffer) => {
        if (userStartedOwnDocRef.current) return; // user already moved on
        setDocumentBuffer(buffer);
        setFileName('sample.docx');
      })
      .catch(() => {
        if (userStartedOwnDocRef.current) return;
        setCurrentDocument(createEmptyDocument());
        setFileName('Untitled.docx');
      });
  }, [e2eBootEmpty, e2eExternalContent]);

  const handleNewDocument = useCallback(() => {
    userStartedOwnDocRef.current = true;
    setCurrentDocument(createEmptyDocument());
    setDocumentBuffer(null);
    setFileName('Untitled.docx');
    setStatus('');
    // Force a fresh editor instance. Switching the `documentBuffer` prop from a
    // loaded buffer back to an empty `document` does not reliably re-init the
    // editor's content, so remount it via a changing key — otherwise "New"
    // leaves the previous document in the editor.
    setDocVersion((v) => v + 1);
  }, []);

  const handleFileSelect = useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      if (!file) return;

      try {
        userStartedOwnDocRef.current = true;
        setStatus('Loading...');
        const buffer = await file.arrayBuffer();
        if (e2eExternalContent) {
          const parsed = await parseDocx(buffer);
          setDocumentBuffer(null);
          setCurrentDocument(parsed);
        } else {
          setCurrentDocument(null);
          setDocumentBuffer(buffer);
        }
        setFileName(file.name);
        setStatus('');
        setDocVersion((v) => v + 1);
      } catch {
        setStatus('Error loading file');
      }
    },
    [e2eExternalContent]
  );

  const handleSave = useCallback(async () => {
    if (!editorRef.current) return;

    try {
      setStatus('Saving...');
      const buffer = await editorRef.current.save();
      if (buffer) {
        const blob = new Blob([buffer], {
          type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName || 'document.docx';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        setStatus('Saved!');
        setTimeout(() => setStatus(''), 2000);
      }
    } catch {
      setStatus('Save failed');
    }
  }, [fileName]);

  const handleError = useCallback((error: Error) => {
    console.error('Editor error:', error);
    setStatus(`Error: ${error.message}`);
  }, []);

  const renderLogo = useCallback(
    () => (
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
        <BrandLogo />
        <AdapterSwitcher current="react" />
        <ExampleSwitcher current="Vite" />
      </div>
    ),
    []
  );

  const renderTitleBarRight = useCallback(
    () => (
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <LocaleSelect value={localeCode} onChange={setLocaleCode} />
        <ThemeToggle value={colorMode} onChange={setColorMode} />
        <label style={styles.fileInputLabel} onMouseDown={(e) => e.stopPropagation()}>
          <input
            type="file"
            accept=".docx"
            onChange={handleFileSelect}
            style={{ display: 'none' }}
          />
          Open DOCX
        </label>
        <button style={styles.newButton} onClick={handleNewDocument}>
          New
        </button>
        <button style={styles.button} onClick={handleSave}>
          Save
        </button>
        {status && <span style={styles.status}>{status}</span>}
      </div>
    ),
    [handleFileSelect, handleNewDocument, handleSave, status, colorMode, localeCode]
  );

  // Opt-in agent panel for E2E + manual smoke testing. Adds the right-hand
  // panel + toolbar toggle when ?agentPanel=1 (or VITE_DOCX_EDITOR_AGENT_PANEL=1)
  // is set, so the live demo at docx-editor.dev stays unchanged.
  const showAgentPanel = (() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    if (params.get('agentPanel') === '1' || params.get('agentTimeline') === '1') return true;
    return import.meta.env.VITE_DOCX_EDITOR_AGENT_PANEL === '1';
  })();

  // Fixture for the AgentTimeline e2e test. `?agentTimeline=streaming` boots
  // with an in-flight turn (timeline expanded, spinner). `?agentTimeline=done`
  // boots with a completed turn (timeline collapsed). `?agentTimeline=long`
  // boots with 8 calls so the test can assert the "+N earlier steps" cap.
  // Falls back to no fixture so other agent-panel tests are unaffected.
  const agentTimelineFixture: AgentMessage[] | null = (() => {
    if (typeof window === 'undefined') return null;
    const mode = new URLSearchParams(window.location.search).get('agentTimeline');
    if (!mode) return null;
    const isStreaming = mode === 'streaming';
    if (mode === 'long') {
      const calls: NonNullable<AgentMessage['toolCalls']> = [
        { id: 't1', name: 'read_document', status: 'done', result: '...' },
        ...Array.from({ length: 7 }, (_, i) => ({
          id: `t${i + 2}`,
          name: 'add_comment',
          status: 'done' as const,
          result: `Comment ${i + 1} added.`,
        })),
      ];
      return [
        { id: 'u1', role: 'user', text: 'Roast everything.' },
        {
          id: 'a1',
          role: 'assistant',
          text: 'Done — 7 comments.',
          status: 'done',
          toolCalls: calls,
        },
      ];
    }
    return [
      { id: 'u1', role: 'user', text: 'Roast my doc.' },
      {
        id: 'a1',
        role: 'assistant',
        text: isStreaming ? '' : 'Done — left 3 comments.',
        status: isStreaming ? 'streaming' : 'done',
        toolCalls: [
          { id: 't1', name: 'read_document', status: 'done', result: '...' },
          { id: 't2', name: 'add_comment', status: 'done', result: 'Comment 1 added.' },
          {
            id: 't3',
            name: 'add_comment',
            status: isStreaming ? 'running' : 'done',
            result: isStreaming ? undefined : 'Comment 2 added.',
          },
        ],
      },
    ];
  })();

  return (
    <div style={styles.container}>
      <main style={styles.main}>
        <DocxEditor
          key={docVersion}
          ref={editorRef}
          document={documentBuffer ? undefined : currentDocument}
          documentBuffer={documentBuffer}
          externalContent={e2eExternalContent}
          externalPlugins={e2eTemplate ? templatePlugin.proseMirrorPlugins : undefined}
          author={randomAuthor}
          colorMode={colorMode}
          i18n={editorLocale}
          onError={handleError}
          showToolbar={true}
          showRuler={!isMobile}
          showZoomControl={true}
          initialZoom={autoZoom}
          disableFindReplaceShortcuts={disableFindReplaceShortcuts}
          fonts={customFonts}
          watermarkPresets={['SAMPLE', 'DEMO ONLY', 'PREVIEW', 'NOT FOR DISTRIBUTION']}
          renderLogo={renderLogo}
          documentName={fileName}
          onDocumentNameChange={setFileName}
          renderTitleBarRight={renderTitleBarRight}
          agentPanel={
            showAgentPanel
              ? {
                  render: ({ close }) => (
                    <div
                      data-testid="agent-panel-content"
                      style={{ flex: 1, padding: 16, overflow: 'auto' }}
                    >
                      {agentTimelineFixture && (
                        <AgentChatLog
                          messages={agentTimelineFixture}
                          autoScroll={false}
                          humanizeToolName={getToolDisplayName}
                        />
                      )}
                      <p style={{ marginTop: 12, fontSize: 13, color: '#6b7280' }}>
                        BYO chat goes here. This is the demo&apos;s placeholder content.
                      </p>
                      <button
                        type="button"
                        onClick={close}
                        style={{
                          marginTop: 8,
                          padding: '6px 10px',
                          fontSize: 12,
                          background: '#f1f5f9',
                          border: '1px solid #e2e8f0',
                          borderRadius: 6,
                          cursor: 'pointer',
                        }}
                      >
                        Close from inside
                      </button>
                    </div>
                  ),
                }
              : undefined
          }
        />
      </main>
    </div>
  );
}
