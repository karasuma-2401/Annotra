import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  EyeOff,
  FileText,
  History,
  KeyRound,
  Lock,
  RefreshCw,
  User,
  X,
} from 'lucide-react';

type RequestFn = (path: string, data?: unknown) => Promise<any>;

export interface AccountToolsProps {
  request: RequestFn;
  task?: string;
  flush?: () => Promise<boolean>;
}

export interface RecoveryProps {
  name: string;
  request: RequestFn;
}

interface SnapshotBox {
  side?: unknown;
  cls?: unknown;
  xy?: unknown;
  decision?: unknown;
}

interface SnapshotData {
  boxes?: SnapshotBox[];
  notes?: unknown;
}

interface HistoryEntry {
  rev: number | string;
  at: number;
  final?: boolean;
  boxes?: number | SnapshotBox[];
  notes?: unknown;
  data?: SnapshotData | null;
}

type AccountTab = 'history' | 'password';

const STYLE_ID = 'rp-account-tools-scoped-css';
const MIN_PASSWORD_LEN = 12;
const MAX_PASSWORD_LEN = 128;

const useIsomorphicLayoutEffect =
  typeof window !== 'undefined' ? useLayoutEffect : useEffect;

const SCOPED_CSS = `
.at-scope,
.at-dialog {
  --at-bg: #ffffff;
  --at-bg-subtle: #f8fafc;
  --at-bg-hover: #f1f5f9;
  --at-bg-active: #eff6ff;
  --at-border: #e2e8f0;
  --at-border-strong: #cbd5e1;
  --at-text: #0f172a;
  --at-text-secondary: #475569;
  --at-text-muted: #64748b;
  --at-accent: #2563eb;
  --at-accent-hover: #1d4ed8;
  --at-accent-soft: #eff6ff;
  --at-accent-border: #bfdbfe;
  --at-accent-text: #1d4ed8;
  --at-success-bg: #f0fdf4;
  --at-success-border: #bbf7d0;
  --at-success-text: #15803d;
  --at-warn-bg: #fffbeb;
  --at-warn-border: #fde68a;
  --at-warn-text: #b45309;
  --at-danger: #dc2626;
  --at-danger-hover: #b91c1c;
  --at-danger-bg: #fef2f2;
  --at-danger-border: #fecaca;
  --at-danger-text: #b91c1c;
  --at-shadow: 0 20px 50px -12px rgba(15, 23, 42, 0.22), 0 4px 12px -2px rgba(15, 23, 42, 0.08);
  --at-focus: 0 0 0 3px rgba(37, 99, 235, 0.24);
  --at-radius: 12px;
  --at-radius-sm: 8px;
  --at-font: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  --at-mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace;
  font-family: var(--at-font);
  color: var(--at-text);
  box-sizing: border-box;
}

:root[data-theme="dark"] .at-scope,
:root[data-theme="dark"] .at-dialog {
  --at-bg: #11161f;
  --at-bg-subtle: #181f2b;
  --at-bg-hover: #212a3a;
  --at-bg-active: rgba(59, 130, 246, 0.16);
  --at-border: #283345;
  --at-border-strong: #3b4a62;
  --at-text: #f1f5f9;
  --at-text-secondary: #cbd5e1;
  --at-text-muted: #94a3b8;
  --at-accent: #3b82f6;
  --at-accent-hover: #2563eb;
  --at-accent-soft: rgba(59, 130, 246, 0.14);
  --at-accent-border: rgba(96, 165, 250, 0.36);
  --at-accent-text: #93c5fd;
  --at-success-bg: rgba(34, 197, 94, 0.12);
  --at-success-border: rgba(74, 222, 128, 0.32);
  --at-success-text: #86efac;
  --at-warn-bg: rgba(245, 158, 11, 0.12);
  --at-warn-border: rgba(251, 191, 36, 0.32);
  --at-warn-text: #fcd34d;
  --at-danger: #ef4444;
  --at-danger-hover: #dc2626;
  --at-danger-bg: rgba(239, 68, 68, 0.14);
  --at-danger-border: rgba(248, 113, 113, 0.35);
  --at-danger-text: #fca5a5;
  --at-shadow: 0 24px 60px -12px rgba(2, 6, 23, 0.72), 0 4px 16px -2px rgba(2, 6, 23, 0.48);
  --at-focus: 0 0 0 3px rgba(96, 165, 250, 0.32);
}

.at-scope *,
.at-dialog * {
  box-sizing: border-box;
}

.at-scope {
  display: inline-flex;
  align-items: center;
}

.at-trigger,
.at-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  font-family: var(--at-font);
  font-size: 13px;
  font-weight: 500;
  line-height: 1.25;
  border-radius: var(--at-radius-sm);
  border: 1px solid var(--at-border-strong);
  background: var(--at-bg);
  color: var(--at-text);
  padding: 6px 10px;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease, box-shadow 140ms ease;
}

.at-trigger:hover:not(:disabled),
.at-btn:hover:not(:disabled) {
  background: var(--at-bg-hover);
  border-color: var(--at-border-strong);
}

.at-trigger:focus-visible,
.at-btn:focus-visible,
.at-icon-btn:focus-visible,
.at-tab:focus-visible,
.at-rev-item:focus-visible,
.at-input:focus-visible,
.at-checkbox:focus-visible {
  outline: none;
  box-shadow: var(--at-focus);
}

.at-btn:disabled,
.at-trigger:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.at-trigger-compact {
  padding: 5px 9px;
  font-size: 12.5px;
  height: 30px;
}

.at-trigger-danger {
  color: var(--at-danger-text);
  border-color: var(--at-danger-border);
  background: var(--at-danger-bg);
}

.at-trigger-danger:hover:not(:disabled) {
  background: var(--at-danger);
  border-color: var(--at-danger);
  color: #ffffff;
}

.at-btn-primary {
  background: var(--at-accent);
  border-color: var(--at-accent);
  color: #ffffff;
  padding: 8px 14px;
}

.at-btn-primary:hover:not(:disabled) {
  background: var(--at-accent-hover);
  border-color: var(--at-accent-hover);
}

.at-btn-secondary {
  background: var(--at-bg);
  border-color: var(--at-border-strong);
  color: var(--at-text);
  padding: 8px 14px;
}

.at-btn-danger {
  background: var(--at-danger);
  border-color: var(--at-danger);
  color: #ffffff;
  padding: 8px 14px;
}

.at-btn-danger:hover:not(:disabled) {
  background: var(--at-danger-hover);
  border-color: var(--at-danger-hover);
}

.at-btn-ghost {
  background: transparent;
  border-color: transparent;
  color: var(--at-text-secondary);
  padding: 5px 8px;
}

.at-btn-ghost:hover:not(:disabled) {
  background: var(--at-bg-hover);
  color: var(--at-text);
}

.at-dialog {
  padding: 0;
  border: 1px solid var(--at-border);
  border-radius: var(--at-radius);
  background: var(--at-bg);
  color: var(--at-text);
  box-shadow: var(--at-shadow);
  width: min(460px, calc(100vw - 24px));
  max-width: calc(100vw - 24px);
  max-height: calc(100vh - 32px);
  overflow: hidden;
  color-scheme: light;
}

:root[data-theme="dark"] .at-dialog {
  color-scheme: dark;
}

.at-dialog-wide {
  width: min(900px, calc(100vw - 24px));
}

.at-dialog::backdrop {
  background: rgba(15, 23, 42, 0.48);
  backdrop-filter: blur(2px);
}

:root[data-theme="dark"] .at-dialog::backdrop {
  background: rgba(2, 6, 23, 0.72);
}

.at-dialog:not([open]) {
  display: none;
}

.at-surface {
  display: flex;
  flex-direction: column;
  max-height: calc(100vh - 32px);
  background: var(--at-bg);
}

.at-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 16px;
  border-bottom: 1px solid var(--at-border);
  background: var(--at-bg);
  flex-shrink: 0;
}

.at-header-title-wrap {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.at-title {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  line-height: 1.3;
  color: var(--at-text);
}

.at-task-pill {
  font-family: var(--at-mono);
  font-size: 11.5px;
  color: var(--at-text-secondary);
  background: var(--at-bg-subtle);
  border: 1px solid var(--at-border);
  border-radius: 999px;
  padding: 2px 8px;
  max-width: 240px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.at-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 6px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--at-text-muted);
  cursor: pointer;
  flex-shrink: 0;
  transition: background-color 120ms ease, color 120ms ease;
}

.at-icon-btn:hover:not(:disabled) {
  background: var(--at-bg-hover);
  color: var(--at-text);
}

.at-icon-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.at-tablist {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 8px 16px 0;
  border-bottom: 1px solid var(--at-border);
  background: var(--at-bg-subtle);
  flex-shrink: 0;
}

.at-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-family: var(--at-font);
  font-size: 13px;
  font-weight: 500;
  color: var(--at-text-secondary);
  background: transparent;
  border: none;
  border-bottom: 2px solid transparent;
  padding: 8px 12px 9px;
  margin-bottom: -1px;
  cursor: pointer;
  border-radius: 6px 6px 0 0;
  transition: color 120ms ease, background-color 120ms ease, border-color 120ms ease;
}

.at-tab:hover {
  color: var(--at-text);
  background: var(--at-bg-hover);
}

.at-tab[aria-selected="true"] {
  color: var(--at-accent-text);
  border-bottom-color: var(--at-accent);
  background: var(--at-bg);
}

.at-body {
  padding: 16px;
  overflow-y: auto;
  flex: 1 1 auto;
  min-height: 0;
}

.at-body-flush {
  padding: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  flex: 1 1 auto;
  min-height: 0;
}

.at-history-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 16px;
  border-bottom: 1px solid var(--at-border);
  background: var(--at-bg-subtle);
  font-size: 12.5px;
  color: var(--at-text-secondary);
  flex-shrink: 0;
}

.at-history-split {
  display: grid;
  grid-template-columns: 248px minmax(0, 1fr);
  min-height: 360px;
  max-height: calc(100vh - 200px);
  flex: 1 1 auto;
  overflow: hidden;
}

.at-rev-list {
  list-style: none;
  margin: 0;
  border-right: 1px solid var(--at-border);
  background: var(--at-bg-subtle);
  overflow-y: auto;
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.at-rev-li {
  margin: 0;
  padding: 0;
}

.at-form-shell {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
  overflow: hidden;
}

.at-rev-item {
  width: 100%;
  text-align: left;
  font-family: var(--at-font);
  background: var(--at-bg);
  border: 1px solid var(--at-border);
  border-radius: var(--at-radius-sm);
  padding: 9px 10px;
  cursor: pointer;
  color: var(--at-text);
  display: flex;
  flex-direction: column;
  gap: 5px;
  transition: border-color 120ms ease, background-color 120ms ease;
}

.at-rev-item:hover {
  border-color: var(--at-border-strong);
  background: var(--at-bg-hover);
}

.at-rev-item[aria-current="true"] {
  border-color: var(--at-accent);
  background: var(--at-bg-active);
}

.at-rev-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.at-rev-id {
  font-family: var(--at-mono);
  font-size: 12.5px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.at-rev-time {
  font-family: var(--at-mono);
  font-size: 11.5px;
  color: var(--at-text-muted);
  font-variant-numeric: tabular-nums;
}

.at-rev-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 11.5px;
  color: var(--at-text-secondary);
}

.at-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  font-weight: 600;
  line-height: 1.2;
  padding: 2px 7px;
  border-radius: 999px;
  border: 1px solid var(--at-border);
  background: var(--at-bg-subtle);
  color: var(--at-text-secondary);
  white-space: nowrap;
}

.at-badge-success {
  background: var(--at-success-bg);
  border-color: var(--at-success-border);
  color: var(--at-success-text);
}

.at-badge-warn {
  background: var(--at-warn-bg);
  border-color: var(--at-warn-border);
  color: var(--at-warn-text);
}

.at-badge-accent {
  background: var(--at-accent-soft);
  border-color: var(--at-accent-border);
  color: var(--at-accent-text);
}

.at-snapshot-pane {
  padding: 14px 16px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
}

.at-snapshot-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.at-snapshot-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13.5px;
  font-weight: 600;
}

.at-section-label {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  color: var(--at-text-muted);
  margin: 0 0 6px;
}

.at-table-wrap {
  border: 1px solid var(--at-border);
  border-radius: var(--at-radius-sm);
  overflow: auto;
  max-height: 260px;
  background: var(--at-bg);
}

.at-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12.5px;
  text-align: left;
}

.at-table th {
  position: sticky;
  top: 0;
  background: var(--at-bg-subtle);
  color: var(--at-text-secondary);
  font-weight: 600;
  padding: 8px 10px;
  border-bottom: 1px solid var(--at-border);
  white-space: nowrap;
  z-index: 1;
}

.at-table td {
  padding: 7px 10px;
  border-bottom: 1px solid var(--at-border);
  color: var(--at-text);
  vertical-align: top;
}

.at-table tbody tr:last-child td {
  border-bottom: none;
}

.at-table tbody tr:hover td {
  background: var(--at-bg-subtle);
}

.at-mono {
  font-family: var(--at-mono);
  font-variant-numeric: tabular-nums;
}

.at-notes-box {
  margin: 0;
  padding: 10px 12px;
  border: 1px solid var(--at-border);
  border-radius: var(--at-radius-sm);
  background: var(--at-bg-subtle);
  color: var(--at-text);
  font-family: var(--at-font);
  font-size: 13px;
  line-height: 1.5;
  white-space: pre-wrap;
  word-break: break-word;
}

.at-empty {
  padding: 28px 16px;
  text-align: center;
  color: var(--at-text-muted);
  font-size: 13px;
}

.at-empty-compact {
  padding: 14px 12px;
  text-align: center;
  color: var(--at-text-muted);
  font-size: 12.5px;
  border: 1px dashed var(--at-border);
  border-radius: var(--at-radius-sm);
}

.at-form {
  display: flex;
  flex-direction: column;
  gap: 14px;
  max-width: 440px;
}

.at-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.at-label-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.at-label {
  font-size: 13px;
  font-weight: 500;
  color: var(--at-text);
}

.at-counter {
  font-family: var(--at-mono);
  font-size: 11.5px;
  color: var(--at-text-muted);
  font-variant-numeric: tabular-nums;
}

.at-counter-ok {
  color: var(--at-success-text);
}

.at-counter-bad {
  color: var(--at-danger-text);
}

.at-input-wrap {
  position: relative;
  display: flex;
  align-items: center;
}

.at-input {
  width: 100%;
  font-family: var(--at-font);
  font-size: 13.5px;
  padding: 8px 36px 8px 10px;
  border-radius: var(--at-radius-sm);
  border: 1px solid var(--at-border-strong);
  background: var(--at-bg);
  color: var(--at-text);
  transition: border-color 120ms ease, box-shadow 120ms ease;
}

.at-input:focus {
  border-color: var(--at-accent);
}

.at-input[aria-invalid="true"] {
  border-color: var(--at-danger);
}

.at-input-eye {
  position: absolute;
  right: 5px;
}

.at-hint {
  font-size: 12px;
  color: var(--at-text-muted);
  line-height: 1.4;
}

.at-hint-error {
  color: var(--at-danger-text);
}

.at-alert {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 12px;
  border-radius: var(--at-radius-sm);
  border: 1px solid var(--at-border);
  background: var(--at-bg-subtle);
  color: var(--at-text-secondary);
  font-size: 12.5px;
  line-height: 1.45;
}

.at-alert svg {
  flex-shrink: 0;
  margin-top: 1px;
}

.at-alert-danger {
  background: var(--at-danger-bg);
  border-color: var(--at-danger-border);
  color: var(--at-danger-text);
}

.at-alert-warn {
  background: var(--at-warn-bg);
  border-color: var(--at-warn-border);
  color: var(--at-warn-text);
}

.at-alert-success {
  background: var(--at-success-bg);
  border-color: var(--at-success-border);
  color: var(--at-success-text);
}

.at-footer {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  padding: 12px 16px;
  border-top: 1px solid var(--at-border);
  background: var(--at-bg-subtle);
  flex-shrink: 0;
}

.at-check-row {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  padding: 10px 12px;
  border-radius: var(--at-radius-sm);
  border: 1px solid var(--at-border);
  background: var(--at-bg-subtle);
  font-size: 13px;
  line-height: 1.4;
  color: var(--at-text);
  cursor: pointer;
  user-select: none;
}

.at-checkbox {
  margin: 2px 0 0;
  width: 15px;
  height: 15px;
  accent-color: var(--at-danger);
  flex-shrink: 0;
  cursor: pointer;
}

.at-code-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 14px;
  border-radius: var(--at-radius-sm);
  border: 1px solid var(--at-accent-border);
  background: var(--at-accent-soft);
}

.at-code-value {
  font-family: var(--at-mono);
  font-size: 16px;
  font-weight: 700;
  letter-spacing: 0.04em;
  color: var(--at-text);
  word-break: break-all;
  user-select: all;
}

.at-meta-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.at-spin {
  animation: at-spin-kf 0.9s linear infinite;
}

@keyframes at-spin-kf {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}

@media (max-width: 700px) {
  .at-history-split {
    grid-template-columns: 1fr;
    grid-template-rows: minmax(140px, 190px) minmax(0, 1fr);
  }

  .at-rev-list {
    border-right: none;
    border-bottom: 1px solid var(--at-border);
  }
}
`;

function useScopedStyles(): void {
  useIsomorphicLayoutEffect(() => {
    if (typeof document === 'undefined') return;
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = SCOPED_CSS;
    document.head.appendChild(style);
  }, []);
}

function formatError(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message.trim().length > 0) {
    return err.message.trim();
  }
  if (typeof err === 'string' && err.trim().length > 0) {
    return err.trim();
  }
  if (
    err !== null &&
    typeof err === 'object' &&
    'message' in err &&
    typeof (err as { message?: unknown }).message === 'string'
  ) {
    const msg = (err as { message: string }).message.trim();
    if (msg.length > 0) return msg;
  }
  return fallback;
}

function formatUnixSeconds(at: number): string {
  if (typeof at !== 'number' || !Number.isFinite(at) || at <= 0) {
    return '—';
  }
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(new Date(at * 1000));
  } catch {
    return new Date(at * 1000).toISOString();
  }
}

function formatCellValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Có' : 'Không';
  if (typeof value === 'number') {
    return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(3)));
  }
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function formatCoords(xy: unknown): string {
  if (xy === null || xy === undefined) return '—';
  if (Array.isArray(xy)) {
    if (xy.length === 0) return '—';
    return xy
      .map((v) =>
        typeof v === 'number' && Number.isFinite(v)
          ? Number.isInteger(v)
            ? String(v)
            : String(Number(v.toFixed(2)))
          : formatCellValue(v),
      )
      .join(', ');
  }
  return formatCellValue(xy);
}

function extractBoxes(entry: HistoryEntry): SnapshotBox[] {
  if (Array.isArray(entry.data?.boxes)) {
    return entry.data.boxes;
  }
  if (Array.isArray(entry.boxes)) {
    return entry.boxes;
  }
  return [];
}

function extractBoxCount(entry: HistoryEntry): number {
  if (typeof entry.boxes === 'number' && Number.isFinite(entry.boxes)) {
    return entry.boxes;
  }
  return extractBoxes(entry).length;
}

function extractNotesText(entry: HistoryEntry): string {
  if (typeof entry.data?.notes === 'string' && entry.data.notes.length > 0) {
    return entry.data.notes;
  }
  if (typeof entry.notes === 'string') {
    return entry.notes;
  }
  if (typeof entry.data?.notes === 'string') {
    return entry.data.notes;
  }
  if (
    entry.notes !== null &&
    entry.notes !== undefined &&
    typeof entry.notes !== 'boolean' &&
    typeof entry.notes !== 'number'
  ) {
    return String(entry.notes);
  }
  if (entry.data?.notes !== null && entry.data?.notes !== undefined) {
    return String(entry.data.notes);
  }
  return '';
}

function hasNotesIndicator(entry: HistoryEntry): boolean {
  if (extractNotesText(entry).trim().length > 0) return true;
  if (typeof entry.notes === 'boolean') return entry.notes;
  if (typeof entry.notes === 'number') return entry.notes > 0;
  return false;
}

function normalizeHistory(raw: unknown): HistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is HistoryEntry => {
    return item !== null && typeof item === 'object' && 'rev' in item;
  });
}

export function AccountTools({
  request,
  task,
  flush,
}: {
  request: (path: string, data?: unknown) => Promise<any>;
  task?: string;
  flush?: () => Promise<boolean>;
}) {
  useScopedStyles();

  const hasTask = typeof task === 'string' && task.trim().length > 0;
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const historyTabRef = useRef<HTMLButtonElement | null>(null);
  const passwordTabRef = useRef<HTMLButtonElement | null>(null);
  const requestRef = useRef(request);
  requestRef.current = request;

  const titleId = useId();
  const historyTabId = useId();
  const passwordTabId = useId();
  const historyPanelId = useId();
  const passwordPanelId = useId();
  const currentPwId = useId();
  const newPwId = useId();
  const confirmPwId = useId();

  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<AccountTab>(hasTask ? 'history' : 'password');

  const [historyItems, setHistoryItems] = useState<HistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [selectedRev, setSelectedRev] = useState<number | string | null>(null);
  const historyReqSeqRef = useRef(0);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [pwSubmitting, setPwSubmitting] = useState(false);
  const [pwReloading, setPwReloading] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);

  const busy = pwSubmitting || pwReloading;

  const resetPasswordForm = useCallback(() => {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setShowCurrent(false);
    setShowNew(false);
    setShowConfirm(false);
    setPwError(null);
  }, []);

  const loadHistory = useCallback(async () => {
    if (!hasTask || !task) return;
    const seq = ++historyReqSeqRef.current;
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const res: unknown = await requestRef.current('history/' + encodeURIComponent(task));
      if (seq !== historyReqSeqRef.current) return;
      const list = normalizeHistory(res);
      setHistoryItems(list);
      setSelectedRev((prev) => {
        if (prev !== null && list.some((item) => item.rev === prev)) {
          return prev;
        }
        const first = list[0];
        return first ? first.rev : null;
      });
    } catch (err) {
      if (seq !== historyReqSeqRef.current) return;
      setHistoryItems([]);
      setSelectedRev(null);
      setHistoryError(formatError(err, 'Không thể tải lịch sử lưu.'));
    } finally {
      if (seq === historyReqSeqRef.current) {
        setHistoryLoading(false);
      }
    }
  }, [hasTask, task]);

  useEffect(() => {
    setHistoryItems([]);
    setSelectedRev(null);
    setHistoryError(null);
  }, [task]);

  useEffect(() => {
    if (!hasTask && tab === 'history') {
      setTab('password');
    }
  }, [hasTask, tab]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    if (open && hasTask && tab === 'history') {
      void loadHistory();
    }
  }, [open, hasTask, tab, loadHistory]);

  const handleOpen = () => {
    setTab(hasTask ? 'history' : 'password');
    setPwError(null);
    setOpen(true);
  };

  const handleClose = useCallback(() => {
    if (busy) return;
    setOpen(false);
    resetPasswordForm();
  }, [busy, resetPasswordForm]);

  const handleDialogClose = () => {
    setOpen(false);
    resetPasswordForm();
  };

  const handleBackdropClick = (e: MouseEvent<HTMLDialogElement>) => {
    if (e.target === e.currentTarget && !busy) {
      handleClose();
    }
  };

  const handleTabKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!hasTask || busy) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      let nextTab: AccountTab;
      if (e.key === 'Home') {
        nextTab = 'history';
      } else if (e.key === 'End') {
        nextTab = 'password';
      } else {
        nextTab = tab === 'history' ? 'password' : 'history';
      }
      setTab(nextTab);
      if (nextTab === 'history') {
        historyTabRef.current?.focus();
      } else {
        passwordTabRef.current?.focus();
      }
    }
  };

  const selectedEntry = useMemo(() => {
    if (historyItems.length === 0) return null;
    if (selectedRev !== null) {
      const match = historyItems.find((item) => item.rev === selectedRev);
      if (match) return match;
    }
    return historyItems[0] ?? null;
  }, [historyItems, selectedRev]);

  const selectedBoxes = useMemo(
    () => (selectedEntry ? extractBoxes(selectedEntry) : []),
    [selectedEntry],
  );

  const selectedNotes = useMemo(
    () => (selectedEntry ? extractNotesText(selectedEntry) : ''),
    [selectedEntry],
  );

  const newPwLenValid =
    newPassword.length >= MIN_PASSWORD_LEN && newPassword.length <= MAX_PASSWORD_LEN;
  const confirmMismatch =
    confirmPassword.length > 0 && newPassword !== confirmPassword;

  const handlePasswordSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;

    setPwError(null);

    if (currentPassword.length === 0) {
      setPwError('Vui lòng nhập mật khẩu hiện tại.');
      return;
    }
    if (currentPassword.length > MAX_PASSWORD_LEN) {
      setPwError(`Mật khẩu hiện tại không được vượt quá ${MAX_PASSWORD_LEN} ký tự.`);
      return;
    }
    if (newPassword.length < MIN_PASSWORD_LEN || newPassword.length > MAX_PASSWORD_LEN) {
      setPwError(`Mật khẩu mới phải từ ${MIN_PASSWORD_LEN} đến ${MAX_PASSWORD_LEN} ký tự.`);
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwError('Mật khẩu xác nhận không khớp.');
      return;
    }
    if (newPassword === currentPassword) {
      setPwError('Mật khẩu mới phải khác mật khẩu hiện tại.');
      return;
    }

    setPwSubmitting(true);
    try {
      if (flush) {
        let flushed = false;
        try {
          flushed = await flush();
        } catch (flushErr) {
          setPwError(
            formatError(
              flushErr,
              'Không thể lưu các thay đổi chưa đồng bộ. Vui lòng thử lại trước khi đổi mật khẩu.',
            ),
          );
          return;
        }
        if (!flushed) {
          setPwError(
            'Không thể lưu các thay đổi hiện tại. Đã hủy đổi mật khẩu để tránh mất dữ liệu.',
          );
          return;
        }
      }

      await request('password', {
        current: currentPassword,
        replacement: newPassword,
      });

      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPwReloading(true);
      window.location.reload();
    } catch (err) {
      setPwError(formatError(err, 'Không thể đổi mật khẩu. Vui lòng kiểm tra lại thông tin.'));
    } finally {
      setPwSubmitting(false);
    }
  };

  return (
    <span className="at-scope">
      <button
        type="button"
        className="at-trigger at-trigger-compact"
        onClick={handleOpen}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <User size={14} aria-hidden="true" />
        <span>Tài khoản</span>
      </button>

      <dialog
        ref={dialogRef}
        className={`at-dialog${hasTask ? ' at-dialog-wide' : ''}`}
        aria-labelledby={titleId}
        onClose={handleDialogClose}
        onCancel={(e) => {
          if (busy) {
            e.preventDefault();
          }
        }}
        onClick={handleBackdropClick}
      >
        <div className="at-surface">
          <div className="at-header">
            <div className="at-header-title-wrap">
              <User size={16} aria-hidden="true" />
              <h2 id={titleId} className="at-title">
                Tài khoản
              </h2>
              {hasTask && task ? (
                <span className="at-task-pill" title={task}>
                  {task}
                </span>
              ) : null}
            </div>
            <button
              type="button"
              className="at-icon-btn"
              onClick={handleClose}
              disabled={busy}
              aria-label="Đóng hộp thoại"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>

          {hasTask ? (
            <div
              className="at-tablist"
              role="tablist"
              aria-label="Mục tài khoản"
              onKeyDown={handleTabKeyDown}
            >
              <button
                ref={historyTabRef}
                id={historyTabId}
                type="button"
                role="tab"
                className="at-tab"
                aria-selected={tab === 'history'}
                aria-controls={historyPanelId}
                tabIndex={tab === 'history' ? 0 : -1}
                disabled={busy}
                onClick={() => setTab('history')}
              >
                <History size={14} aria-hidden="true" />
                <span>Lịch sử</span>
              </button>
              <button
                ref={passwordTabRef}
                id={passwordTabId}
                type="button"
                role="tab"
                className="at-tab"
                aria-selected={tab === 'password'}
                aria-controls={passwordPanelId}
                tabIndex={tab === 'password' ? 0 : -1}
                disabled={busy}
                onClick={() => setTab('password')}
              >
                <Lock size={14} aria-hidden="true" />
                <span>Đổi mật khẩu</span>
              </button>
            </div>
          ) : null}

          {hasTask && tab === 'history' ? (
            <div
              id={historyPanelId}
              role="tabpanel"
              aria-labelledby={historyTabId}
              className="at-body-flush"
            >
              <div className="at-history-bar">
                <span>
                  {historyLoading
                    ? 'Đang tải lịch sử bản lưu…'
                    : `${historyItems.length} bản lưu`}
                </span>
                <button
                  type="button"
                  className="at-btn at-btn-ghost"
                  onClick={() => void loadHistory()}
                  disabled={historyLoading}
                >
                  <RefreshCw
                    size={13}
                    className={historyLoading ? 'at-spin' : ''}
                    aria-hidden="true"
                  />
                  <span>Tải lại</span>
                </button>
              </div>

              {historyError ? (
                <div className="at-body">
                  <div className="at-alert at-alert-danger" role="alert">
                    <AlertTriangle size={15} aria-hidden="true" />
                    <div>
                      <div>{historyError}</div>
                    </div>
                  </div>
                </div>
              ) : historyLoading && historyItems.length === 0 ? (
                <div className="at-empty">Đang tải danh sách lịch sử…</div>
              ) : historyItems.length === 0 ? (
                <div className="at-empty">Chưa có lịch sử lưu cho tác vụ này.</div>
              ) : (
                <div className="at-history-split">
                  <ul className="at-rev-list" aria-label="Danh sách phiên bản">
                    {historyItems.map((entry) => {
                      const isSelected = selectedEntry?.rev === entry.rev;
                      const boxCount = extractBoxCount(entry);
                      const hasNote = hasNotesIndicator(entry);
                      return (
                        <li key={String(entry.rev)} className="at-rev-li">
                          <button
                            type="button"
                            className="at-rev-item"
                            {...(isSelected ? { 'aria-current': 'true' as const } : {})}
                            onClick={() => setSelectedRev(entry.rev)}
                          >
                            <div className="at-rev-top">
                              <span className="at-rev-id">Bản #{String(entry.rev)}</span>
                              {entry.final ? (
                                <span className="at-badge at-badge-success">Hoàn tất</span>
                              ) : (
                                <span className="at-badge">Bản nháp</span>
                              )}
                            </div>
                            <div className="at-rev-time">{formatUnixSeconds(entry.at)}</div>
                            <div className="at-rev-meta">
                              <span>{boxCount} khung</span>
                              {hasNote ? <span>· Có ghi chú</span> : null}
                            </div>
                          </button>
                        </li>
                      );
                    })}
                  </ul>

                  <div className="at-snapshot-pane">
                    {selectedEntry ? (
                      <>
                        <div className="at-snapshot-head">
                          <div className="at-snapshot-title">
                            <span className="at-mono">Bản #{String(selectedEntry.rev)}</span>
                            {selectedEntry.final ? (
                              <span className="at-badge at-badge-success">Hoàn tất</span>
                            ) : (
                              <span className="at-badge">Bản nháp</span>
                            )}
                          </div>
                          <span className="at-rev-time">
                            {formatUnixSeconds(selectedEntry.at)}
                          </span>
                        </div>

                        <div>
                          <h3 className="at-section-label">
                            Khung dữ liệu ({selectedBoxes.length})
                          </h3>
                          {selectedBoxes.length === 0 ? (
                            <div className="at-empty-compact">
                              Không có khung dữ liệu trong bản lưu này.
                            </div>
                          ) : (
                            <div className="at-table-wrap">
                              <table className="at-table">
                                <thead>
                                  <tr>
                                    <th>#</th>
                                    <th>Bên</th>
                                    <th>Nhãn</th>
                                    <th>Tọa độ</th>
                                    <th>Quyết định</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {selectedBoxes.map((box, idx) => (
                                    <tr key={idx}>
                                      <td className="at-mono">{idx + 1}</td>
                                      <td>{formatCellValue(box?.side)}</td>
                                      <td>{formatCellValue(box?.cls)}</td>
                                      <td className="at-mono">{formatCoords(box?.xy)}</td>
                                      <td>{formatCellValue(box?.decision)}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </div>

                        <div>
                          <h3 className="at-section-label">
                            <FileText size={13} aria-hidden="true" />
                            <span>Ghi chú</span>
                          </h3>
                          {selectedNotes.trim().length > 0 ? (
                            <pre className="at-notes-box">{selectedNotes}</pre>
                          ) : (
                            <div className="at-empty-compact">Không có ghi chú.</div>
                          )}
                        </div>
                      </>
                    ) : (
                      <div className="at-empty">Chọn một bản lưu để xem chi tiết.</div>
                    )}
                  </div>
                </div>
              )}

              <div className="at-footer">
                <button
                  type="button"
                  className="at-btn at-btn-secondary"
                  onClick={handleClose}
                >
                  Đóng
                </button>
              </div>
            </div>
          ) : (
            <div
              id={passwordPanelId}
              {...(hasTask ? { role: 'tabpanel', 'aria-labelledby': passwordTabId } : {})}
              className="at-body-flush"
            >
              <form
                className="at-form-shell"
                onSubmit={(e) => void handlePasswordSubmit(e)}
                noValidate
              >
                <div className="at-body">
                  <div className="at-form">
                    <div className="at-alert">
                      <Lock size={15} aria-hidden="true" />
                      <span>
                        Đổi mật khẩu sẽ kết thúc phiên đăng nhập hiện tại và tải lại trang.
                        {flush
                          ? ' Các thay đổi đang làm sẽ được lưu trước khi thực hiện.'
                          : ''}
                      </span>
                    </div>

                    <div className="at-field">
                      <label htmlFor={currentPwId} className="at-label">
                        Mật khẩu hiện tại
                      </label>
                      <div className="at-input-wrap">
                        <input
                          id={currentPwId}
                          type={showCurrent ? 'text' : 'password'}
                          className="at-input"
                          autoComplete="current-password"
                          maxLength={MAX_PASSWORD_LEN}
                          value={currentPassword}
                          disabled={busy}
                          onChange={(e) => setCurrentPassword(e.target.value)}
                          required
                        />
                        <button
                          type="button"
                          className="at-icon-btn at-input-eye"
                          onClick={() => setShowCurrent((v) => !v)}
                          disabled={busy}
                          aria-label={showCurrent ? 'Ẩn mật khẩu hiện tại' : 'Hiện mật khẩu hiện tại'}
                        >
                          {showCurrent ? (
                            <EyeOff size={15} aria-hidden="true" />
                          ) : (
                            <Eye size={15} aria-hidden="true" />
                          )}
                        </button>
                      </div>
                    </div>

                    <div className="at-field">
                      <div className="at-label-row">
                        <label htmlFor={newPwId} className="at-label">
                          Mật khẩu mới
                        </label>
                        <span
                          className={`at-counter${
                            newPassword.length === 0
                              ? ''
                              : newPwLenValid
                                ? ' at-counter-ok'
                                : ' at-counter-bad'
                          }`}
                        >
                          {newPassword.length}/{MAX_PASSWORD_LEN}
                        </span>
                      </div>
                      <div className="at-input-wrap">
                        <input
                          id={newPwId}
                          type={showNew ? 'text' : 'password'}
                          className="at-input"
                          autoComplete="new-password"
                          minLength={MIN_PASSWORD_LEN}
                          maxLength={MAX_PASSWORD_LEN}
                          value={newPassword}
                          disabled={busy}
                          aria-invalid={newPassword.length > 0 && !newPwLenValid}
                          onChange={(e) => setNewPassword(e.target.value)}
                          required
                        />
                        <button
                          type="button"
                          className="at-icon-btn at-input-eye"
                          onClick={() => setShowNew((v) => !v)}
                          disabled={busy}
                          aria-label={showNew ? 'Ẩn mật khẩu mới' : 'Hiện mật khẩu mới'}
                        >
                          {showNew ? (
                            <EyeOff size={15} aria-hidden="true" />
                          ) : (
                            <Eye size={15} aria-hidden="true" />
                          )}
                        </button>
                      </div>
                      <span className="at-hint">
                        Độ dài từ {MIN_PASSWORD_LEN} đến {MAX_PASSWORD_LEN} ký tự.
                      </span>
                    </div>

                    <div className="at-field">
                      <label htmlFor={confirmPwId} className="at-label">
                        Xác nhận mật khẩu mới
                      </label>
                      <div className="at-input-wrap">
                        <input
                          id={confirmPwId}
                          type={showConfirm ? 'text' : 'password'}
                          className="at-input"
                          autoComplete="new-password"
                          minLength={MIN_PASSWORD_LEN}
                          maxLength={MAX_PASSWORD_LEN}
                          value={confirmPassword}
                          disabled={busy}
                          aria-invalid={confirmMismatch}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          required
                        />
                        <button
                          type="button"
                          className="at-icon-btn at-input-eye"
                          onClick={() => setShowConfirm((v) => !v)}
                          disabled={busy}
                          aria-label={showConfirm ? 'Ẩn mật khẩu xác nhận' : 'Hiện mật khẩu xác nhận'}
                        >
                          {showConfirm ? (
                            <EyeOff size={15} aria-hidden="true" />
                          ) : (
                            <Eye size={15} aria-hidden="true" />
                          )}
                        </button>
                      </div>
                      {confirmMismatch ? (
                        <span className="at-hint at-hint-error">
                          Mật khẩu xác nhận chưa khớp.
                        </span>
                      ) : null}
                    </div>

                    {pwError ? (
                      <div className="at-alert at-alert-danger" role="alert">
                        <AlertTriangle size={15} aria-hidden="true" />
                        <span>{pwError}</span>
                      </div>
                    ) : null}

                    {pwReloading ? (
                      <div className="at-alert at-alert-success" role="status">
                        <CheckCircle2 size={15} aria-hidden="true" />
                        <span>Đổi mật khẩu thành công. Đang tải lại trang…</span>
                      </div>
                    ) : null}
                  </div>
                </div>

                <div className="at-footer">
                  <button
                    type="button"
                    className="at-btn at-btn-secondary"
                    onClick={handleClose}
                    disabled={busy}
                  >
                    Đóng
                  </button>
                  <button
                    type="submit"
                    className="at-btn at-btn-primary"
                    disabled={busy}
                  >
                    {pwSubmitting
                      ? 'Đang xử lý…'
                      : pwReloading
                        ? 'Đang tải lại…'
                        : 'Cập nhật mật khẩu'}
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      </dialog>
    </span>
  );
}

export function Recovery({
  name,
  request,
}: {
  name: string;
  request: (path: string, data?: unknown) => Promise<any>;
}) {
  useScopedStyles();

  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const titleId = useId();
  const confirmCheckId = useId();

  const [open, setOpen] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);

  const clearRecoveryState = useCallback(() => {
    setConfirmed(false);
    setError(null);
    setCode(null);
    setCopied(false);
    setCopyFailed(false);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  const handleOpen = () => {
    clearRecoveryState();
    setOpen(true);
  };

  const handleClose = () => {
    if (submitting) return;
    setOpen(false);
    clearRecoveryState();
  };

  const handleDialogClose = () => {
    setOpen(false);
    clearRecoveryState();
  };

  const handleBackdropClick = (e: MouseEvent<HTMLDialogElement>) => {
    if (e.target === e.currentTarget && !submitting && code === null) {
      handleClose();
    }
  };

  const handleConfirmRecover = async () => {
    if (!confirmed || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res: unknown = await request(
        'members/' + encodeURIComponent(name) + '/recover',
        {},
      );
      const issuedCode =
        res !== null &&
        typeof res === 'object' &&
        'code' in res &&
        typeof (res as { code?: unknown }).code === 'string'
          ? (res as { code: string }).code
          : '';
      if (issuedCode.length === 0) {
        setError('Máy chủ không trả về mã khôi phục hợp lệ.');
        return;
      }
      setCode(issuedCode);
    } catch (err) {
      setError(formatError(err, 'Không thể cấp lại mã khôi phục.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopy = async () => {
    if (!code) return;
    setCopyFailed(false);
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(code);
        setCopied(true);
        if (copyTimerRef.current !== null) {
          window.clearTimeout(copyTimerRef.current);
        }
        copyTimerRef.current = window.setTimeout(() => {
          setCopied(false);
          copyTimerRef.current = null;
        }, 2000);
      } else {
        setCopyFailed(true);
      }
    } catch {
      setCopyFailed(true);
    }
  };

  return (
    <span className="at-scope">
      <button
        type="button"
        className="at-trigger at-trigger-compact at-trigger-danger"
        onClick={handleOpen}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <KeyRound size={13} aria-hidden="true" />
        <span>Cấp lại mã</span>
      </button>

      <dialog
        ref={dialogRef}
        className="at-dialog"
        aria-labelledby={titleId}
        onClose={handleDialogClose}
        onCancel={(e) => {
          if (submitting) {
            e.preventDefault();
          }
        }}
        onClick={handleBackdropClick}
      >
        <div className="at-surface">
          <div className="at-header">
            <div className="at-header-title-wrap">
              {code === null ? (
                <AlertTriangle size={16} aria-hidden="true" />
              ) : (
                <CheckCircle2 size={16} aria-hidden="true" />
              )}
              <h2 id={titleId} className="at-title">
                {code === null ? 'Xác nhận cấp lại mã' : 'Mã khôi phục mới'}
              </h2>
            </div>
            <button
              type="button"
              className="at-icon-btn"
              onClick={handleClose}
              disabled={submitting}
              aria-label="Đóng hộp thoại"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>

          {code === null ? (
            <>
              <div className="at-body">
                <div className="at-form">
                  <div className="at-alert at-alert-danger" role="alert">
                    <AlertTriangle size={16} aria-hidden="true" />
                    <div>
                      <div>
                        Cấp lại mã khôi phục cho tài khoản{' '}
                        <strong className="at-mono">{name}</strong> sẽ làm gián đoạn quyền truy cập
                        hiện tại và vô hiệu hóa mã cũ ngay lập tức.
                      </div>
                      <div style={{ marginTop: 4 }}>
                        Mã mới chỉ dùng một lần và hết hạn sau 1 giờ.
                      </div>
                    </div>
                  </div>

                  <label htmlFor={confirmCheckId} className="at-check-row">
                    <input
                      id={confirmCheckId}
                      type="checkbox"
                      className="at-checkbox"
                      checked={confirmed}
                      disabled={submitting}
                      onChange={(e) => setConfirmed(e.target.checked)}
                    />
                    <span>
                      Tôi hiểu thao tác này gây gián đoạn và xác nhận cấp lại mã cho{' '}
                      <strong className="at-mono">{name}</strong>.
                    </span>
                  </label>

                  {error ? (
                    <div className="at-alert at-alert-danger" role="alert">
                      <AlertTriangle size={15} aria-hidden="true" />
                      <span>{error}</span>
                    </div>
                  ) : null}
                </div>
              </div>

              <div className="at-footer">
                <button
                  type="button"
                  className="at-btn at-btn-secondary"
                  onClick={handleClose}
                  disabled={submitting}
                >
                  Hủy
                </button>
                <button
                  type="button"
                  className="at-btn at-btn-danger"
                  onClick={() => void handleConfirmRecover()}
                  disabled={!confirmed || submitting}
                >
                  {submitting ? 'Đang cấp mã…' : 'Xác nhận cấp lại mã'}
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="at-body">
                <div className="at-form">
                  <div className="at-meta-row">
                    <span className="at-badge at-badge-accent">
                      Tài khoản: <span className="at-mono">{name}</span>
                    </span>
                    <span className="at-badge at-badge-warn">
                      <Clock size={11} aria-hidden="true" />
                      Dùng 1 lần · Hết hạn sau 1 giờ
                    </span>
                  </div>

                  <div className="at-code-card">
                    <code className="at-code-value">{code}</code>
                    <button
                      type="button"
                      className="at-btn at-btn-secondary"
                      onClick={() => void handleCopy()}
                    >
                      {copied ? (
                        <>
                          <Check size={14} aria-hidden="true" />
                          <span>Đã sao chép</span>
                        </>
                      ) : (
                        <>
                          <Copy size={14} aria-hidden="true" />
                          <span>Sao chép</span>
                        </>
                      )}
                    </button>
                  </div>

                  {copyFailed ? (
                    <span className="at-hint">
                      Không thể tự động sao chép. Vui lòng chọn và sao chép mã thủ công.
                    </span>
                  ) : null}

                  <div className="at-alert at-alert-warn">
                    <AlertTriangle size={15} aria-hidden="true" />
                    <span>
                      Mã này chỉ hiển thị duy nhất lần này và không được lưu lại. Hãy chuyển cho
                      người dùng trước khi đóng hộp thoại.
                    </span>
                  </div>
                </div>
              </div>

              <div className="at-footer">
                <button
                  type="button"
                  className="at-btn at-btn-primary"
                  onClick={handleClose}
                >
                  Đóng
                </button>
              </div>
            </>
          )}
        </div>
      </dialog>
    </span>
  );
}
