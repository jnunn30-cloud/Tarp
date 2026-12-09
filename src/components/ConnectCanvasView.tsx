import { useState, type FormEvent } from 'react';
import {
  Calendar,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ArrowRight,
  CheckCircle2,
  HelpCircle,
} from 'lucide-react';
import type { CanvasConnectionMode } from '../shared/types.ts';
import { loadLastCanvasDomain } from '../utils/deviceVault.ts';

interface ConnectCanvasViewProps {
  onConnect: (payload: {
    mode: CanvasConnectionMode;
    baseUrl?: string;
    accessToken?: string;
    icsUrl?: string;
    remember: boolean;
  }) => Promise<void>;
  isConnecting: boolean;
  errorMessage: string | null;
  noticeMessage?: string | null;
  isModal?: boolean;
  onCancel?: () => void;
}

export function ConnectCanvasView({
  onConnect,
  isConnecting,
  errorMessage,
  noticeMessage = null,
  isModal = false,
  onCancel,
}: ConnectCanvasViewProps) {
  const savedDomain = loadLastCanvasDomain();
  const [mode, setMode] = useState<CanvasConnectionMode>(
    savedDomain.baseUrl ? savedDomain.mode : 'ics'
  );
  const [icsUrl, setIcsUrl] = useState('');
  const [baseUrl, setBaseUrl] = useState(savedDomain.baseUrl);
  const [accessToken, setAccessToken] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [remember, setRemember] = useState(true);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (mode === 'ics') {
      await onConnect({ mode: 'ics', icsUrl, remember });
    } else {
      await onConnect({ mode: 'token', baseUrl, accessToken, remember });
    }
  }

  const formCard = (
    <div className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl p-6 sm:p-8">
      {noticeMessage && !isModal && (
        <div
          role="status"
          className="mb-5 p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 text-sm text-emerald-800 dark:text-emerald-300 flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span>{noticeMessage}</span>
        </div>
      )}

      <div className="flex items-center justify-between gap-4 mb-5">
        <div>
          <h2 className="font-display text-xl font-bold text-[var(--tarp-text)]">
            Link your Canvas account
          </h2>
          <p className="text-sm text-[var(--tarp-text-muted)] mt-1">
            Choose the connection method supported by your school.
          </p>
        </div>
        {isModal && onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="px-3 py-1.5 text-sm font-medium text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)] rounded-lg hover:bg-[var(--tarp-surface-strong)] transition-colors"
          >
            Cancel
          </button>
        )}
      </div>

      {/* Mode Switcher */}
      <div
        role="tablist"
        aria-label="Canvas connection method"
        className="grid grid-cols-2 gap-1 p-1 bg-[var(--tarp-surface-strong)] rounded-lg mb-6"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'ics'}
          onClick={() => setMode('ics')}
          className={`flex items-center justify-center gap-2 py-2 px-3 rounded-md text-sm font-medium transition-colors whitespace-nowrap ${
            mode === 'ics'
              ? 'bg-[var(--tarp-surface)] text-[var(--tarp-text)] shadow-xs'
              : 'text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)]'
          }`}
        >
          <Calendar className="w-4 h-4 shrink-0" />
          <span>Calendar Feed (.ics)</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'token'}
          onClick={() => setMode('token')}
          className={`flex items-center justify-center gap-2 py-2 px-3 rounded-md text-sm font-medium transition-colors whitespace-nowrap ${
            mode === 'token'
              ? 'bg-[var(--tarp-surface)] text-[var(--tarp-text)] shadow-xs'
              : 'text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)]'
          }`}
        >
          <KeyRound className="w-4 h-4 shrink-0" />
          <span>Access Token</span>
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-5">
        {mode === 'ics' ? (
          <div>
            <label
              htmlFor="canvas-ics-input"
              className="block text-sm font-medium text-[var(--tarp-text-secondary)] mb-1.5"
            >
              Canvas Calendar Feed URL
            </label>
            <input
              id="canvas-ics-input"
              type="url"
              required
              value={icsUrl}
              onChange={(e) => setIcsUrl(e.target.value)}
              placeholder="https://school.instructure.com/feeds/calendars/user_xxxx.ics"
              className="w-full px-3.5 py-2.5 text-sm bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border-strong)] rounded-lg text-[var(--tarp-text)] placeholder:text-[var(--tarp-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)] focus:border-[var(--tarp-accent)]"
            />
            <div className="mt-4 pt-4 border-t border-[var(--tarp-border-subtle)] space-y-2 text-xs text-[var(--tarp-text-muted)]">
              <p className="font-medium text-[var(--tarp-text-secondary)]">
                Where to find your Calendar Feed (works on all Canvas schools):
              </p>
              <ol className="list-decimal list-inside space-y-1">
                <li>
                  Sign in to Canvas and open <strong>Calendar</strong> on the left menu.
                </li>
                <li>
                  Click <strong>Calendar Feed</strong> at the bottom of the right sidebar.
                </li>
                <li>
                  Copy the <code className="font-mono text-[var(--tarp-text)]">.ics</code> link and
                  paste it above.
                </li>
              </ol>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div>
              <label
                htmlFor="canvas-domain-input"
                className="block text-sm font-medium text-[var(--tarp-text-secondary)] mb-1.5"
              >
                Canvas School Domain
              </label>
              <input
                id="canvas-domain-input"
                type="text"
                required
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="school.instructure.com"
                className="w-full px-3.5 py-2.5 text-sm bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border-strong)] rounded-lg text-[var(--tarp-text)] placeholder:text-[var(--tarp-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)] focus:border-[var(--tarp-accent)]"
              />
            </div>

            <div>
              <label
                htmlFor="canvas-token-input"
                className="block text-sm font-medium text-[var(--tarp-text-secondary)] mb-1.5"
              >
                Personal Access Token
              </label>
              <div className="relative">
                <input
                  id="canvas-token-input"
                  type={showToken ? 'text' : 'password'}
                  required
                  value={accessToken}
                  onChange={(e) => setAccessToken(e.target.value)}
                  placeholder="Paste your Canvas access token"
                  className="w-full pl-3.5 pr-10 py-2.5 text-sm font-mono bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border-strong)] rounded-lg text-[var(--tarp-text)] placeholder:text-[var(--tarp-text-muted)] placeholder:font-sans focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)] focus:border-[var(--tarp-accent)]"
                />
                <button
                  type="button"
                  onClick={() => setShowToken((prev) => !prev)}
                  aria-label={showToken ? 'Hide token' : 'Show token'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)] rounded"
                >
                  {showToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="pt-3 border-t border-[var(--tarp-border-subtle)] space-y-2 text-xs text-[var(--tarp-text-muted)]">
              <p className="font-medium text-[var(--tarp-text-secondary)]">
                How to get your Canvas API key (Personal Access Token):
              </p>
              <ol className="list-decimal list-inside space-y-1.5 leading-relaxed">
                <li>
                  Copy your Canvas web domain from your browser bar (e.g.{' '}
                  <code className="font-mono text-[var(--tarp-text)]">school.instructure.com</code>) into{' '}
                  <strong>Canvas School Domain</strong>.
                </li>
                <li>
                  In Canvas, click <strong>Account</strong> (top-left profile icon) &rarr;{' '}
                  <strong>Settings</strong>.
                </li>
                <li>
                  Scroll to <strong>Approved Integrations</strong> and click{' '}
                  <strong>+ New Access Token</strong>.
                </li>
                <li>
                  Enter <span className="font-medium text-[var(--tarp-text)]">Tarp</span> as the purpose, leave expiration blank (or pick end of term), click{' '}
                  <strong>Generate Token</strong>, and copy it right away (Canvas only shows it once).
                </li>
              </ol>
              <p className="text-[11px] pt-1">
                Don&apos;t see <strong>+ New Access Token</strong>? Your school may restrict API keys—use the{' '}
                <button
                  type="button"
                  onClick={() => setMode('ics')}
                  className="font-semibold text-[var(--tarp-accent-text)] hover:underline"
                >
                  Calendar Feed (.ics)
                </button>{' '}
                tab instead.
              </p>
            </div>
          </div>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 text-sm text-red-800 dark:text-red-300"
          >
            {errorMessage}
          </div>
        )}

        <label className="flex items-start gap-2.5 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-[var(--tarp-border-strong)] accent-[var(--tarp-accent)]"
          />
          <span className="text-xs text-[var(--tarp-text-secondary)] leading-relaxed">
            <span className="font-medium text-[var(--tarp-text)]">Remember on this device</span>
            {' — '}keeps your domain and token encrypted in this browser so you stay connected across reloads.
          </span>
        </label>

        <button
          type="submit"
          disabled={isConnecting}
          className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg text-sm font-semibold bg-[var(--tarp-accent)] text-[var(--tarp-accent-fg)] hover:bg-[var(--tarp-accent-hover)] disabled:opacity-60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--tarp-accent)] focus-visible:ring-offset-2"
        >
          <span>{isConnecting ? 'Connecting to Canvas...' : 'Link Canvas Account'}</span>
          {!isConnecting && <ArrowRight className="w-4 h-4" />}
        </button>

        <div className="flex items-start gap-2 pt-1 text-xs text-[var(--tarp-text-muted)]">
          <Lock className="w-3.5 h-3.5 mt-0.5 shrink-0" />
          <span>
            Sent over HTTPS to the server proxy and encrypted in an HttpOnly session cookie (plus an encrypted browser vault when remembered).
          </span>
        </div>
      </form>
    </div>
  );

  if (isModal) {
    return formCard;
  }

  return (
    <main className="max-w-[1200px] mx-auto px-4 sm:px-6 py-10 lg:py-16">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
        {/* Left Editorial / Feature Column */}
        <div className="lg:col-span-6 space-y-6 pt-2">
          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-[var(--tarp-text)] [text-wrap:balance]">
            All your upcoming Canvas deadlines in a cleaner, more user-friendly UI.
          </h1>
          <p className="text-base text-[var(--tarp-text-secondary)] leading-relaxed max-w-xl">
            Stop digging through separate Canvas course tabs to figure out what is due tonight. Link your Canvas feed or token once to get a unified To-do stream, class cards with upcoming previews, and a clean weekly calendar.
          </p>

          <div className="space-y-4 pt-2 border-t border-[var(--tarp-border)]">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-[var(--tarp-accent-text)] shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-semibold text-[var(--tarp-text)]">
                  Assigned, Missing, and Done buckets
                </h3>
                <p className="text-sm text-[var(--tarp-text-muted)] mt-0.5">
                  Work is automatically grouped into Due today, This week, Next week, and Later in a clean, user-friendly To-do layout.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-[var(--tarp-accent-text)] shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-semibold text-[var(--tarp-text)]">
                  Class cards with live upcoming previews
                </h3>
                <p className="text-sm text-[var(--tarp-text-muted)] mt-0.5">
                  Every enrolled course displays its next three deadlines right on the card, plus one-click filtering.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-[var(--tarp-accent-text)] shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-semibold text-[var(--tarp-text)]">
                  Works even if your school locks API tokens
                </h3>
                <p className="text-sm text-[var(--tarp-text-muted)] mt-0.5">
                  Use your Canvas Calendar Feed (.ics) link in three clicks, or connect a Personal Access Token for full submission and grade status.
                </p>
              </div>
            </div>
          </div>

          {/* Dedicated Canvas API Key Guide Card */}
          <section
            aria-label="How to get a Canvas API key"
            className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl p-5 space-y-3"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <HelpCircle className="w-4 h-4 text-[var(--tarp-accent-text)] shrink-0" />
                <h2 className="font-display text-sm font-bold text-[var(--tarp-text)]">
                  How to get your Canvas API key (Access Token)
                </h2>
              </div>
              {mode !== 'token' && (
                <button
                  type="button"
                  onClick={() => {
                    setMode('token');
                    requestAnimationFrame(() => {
                      document.getElementById('canvas-domain-input')?.focus();
                    });
                  }}
                  className="text-xs font-semibold text-[var(--tarp-accent-text)] hover:underline whitespace-nowrap shrink-0"
                >
                  Use Access Token &rarr;
                </button>
              )}
            </div>

            <p className="text-xs text-[var(--tarp-text-muted)] leading-relaxed">
              An Access Token lets Tarp sync your class grades, missing work flags, CBL outcomes, and direct assignment turn-ins.
            </p>

            <ol className="list-decimal list-inside space-y-1.5 text-xs text-[var(--tarp-text-secondary)] leading-relaxed">
              <li>
                Open your school&apos;s Canvas site and note the web address (e.g.{' '}
                <code className="font-mono text-[var(--tarp-text)]">school.instructure.com</code>).
              </li>
              <li>
                Click <strong>Account</strong> in the left navigation bar, then click{' '}
                <strong>Settings</strong>.
              </li>
              <li>
                Scroll down to <strong>Approved Integrations</strong> and select{' '}
                <strong>+ New Access Token</strong>.
              </li>
              <li>
                Type <span className="font-semibold text-[var(--tarp-text)]">Tarp</span> under Purpose, optionally set an expiration date, and click{' '}
                <strong>Generate Token</strong>.
              </li>
              <li>
                Copy the token immediately (Canvas hides it once you close the popup) and paste it into the{' '}
                <strong>Access Token</strong> tab.
              </li>
            </ol>

            <p className="text-[11px] text-[var(--tarp-text-muted)] pt-1 border-t border-[var(--tarp-border-subtle)]">
              If your school hides the <strong>+ New Access Token</strong> button, switch to the{' '}
              <strong>Calendar Feed (.ics)</strong> tab on the right instead—no API key required.
            </p>
          </section>
        </div>

        {/* Right Connection Card */}
        <div className="lg:col-span-6">{formCard}</div>
      </div>
    </main>
  );
}
