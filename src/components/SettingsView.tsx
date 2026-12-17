import { useEffect, useState, type FormEvent } from 'react';
import {
  Bot,
  Calendar,
  Check,
  CheckCircle2,
  Cpu,
  Eye,
  EyeOff,
  KeyRound,
  LogOut,
  Mail,
  Palette,
  RefreshCw,
  RotateCcw,
  Save,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { CanvasConnectionMode, CanvasWorkspaceData } from '../shared/types.ts';
import type { GmailAuthState } from '../utils/gmailClient.ts';
import { isValidEmailAddress, type TeacherContact } from '../utils/teacherContacts.ts';
import { GoogleSignInButton } from './GoogleSignInButton.tsx';
import {
  loadEncryptedCredentials,
  loadLastCanvasDomain,
} from '../utils/deviceVault.ts';
import {
  THEMES,
  type DefaultStartView,
  type DefaultTutorEngine,
  type DefaultTutorMode,
  type DefaultTutorModelSize,
  type PersonalizationSettings,
} from '../utils/themeManager.ts';

interface SettingsViewProps {
  workspace: CanvasWorkspaceData | null;
  settings: PersonalizationSettings;
  onUpdateSettings: (patch: Partial<PersonalizationSettings>) => void;
  onResetDefaults: () => void;
  onConnectCanvas: (payload: {
    mode: CanvasConnectionMode;
    baseUrl?: string;
    accessToken?: string;
    icsUrl?: string;
    remember: boolean;
  }) => Promise<boolean>;
  isConnecting: boolean;
  connectError: string | null;
  onSyncCanvas: () => void;
  isSyncing: boolean;
  onLogout: () => void;
  isLoggingOut: boolean;
  localDoneCount: number;
  onClearLocalDone: () => void;
  onClearSavedDeviceVault: () => Promise<void>;
  onOpenPersonalize: () => void;
  gmailAuth: GmailAuthState;
  isSigningInGmail: boolean;
  gmailAuthError: string | null;
  onSignInGmail: () => Promise<void>;
  onSignOutGmail: () => Promise<void>;
  teacherContacts: Record<string, TeacherContact>;
  onSaveTeacherContact: (courseId: string, contact: TeacherContact) => void;
}

export function SettingsView({
  workspace,
  settings,
  onUpdateSettings,
  onResetDefaults,
  onConnectCanvas,
  isConnecting,
  connectError,
  onSyncCanvas,
  isSyncing,
  onLogout,
  isLoggingOut,
  localDoneCount,
  onClearLocalDone,
  onClearSavedDeviceVault,
  onOpenPersonalize,
  gmailAuth,
  isSigningInGmail,
  gmailAuthError,
  onSignInGmail,
  onSignOutGmail,
  teacherContacts,
  onSaveTeacherContact,
}: SettingsViewProps) {
  const lastDomain = loadLastCanvasDomain();
  const [canvasMode, setCanvasMode] = useState<CanvasConnectionMode>(
    workspace?.mode ?? (lastDomain.baseUrl ? lastDomain.mode : 'ics')
  );
  const [baseUrl, setBaseUrl] = useState(
    workspace?.user.institutionHost || lastDomain.baseUrl || ''
  );
  const [accessToken, setAccessToken] = useState('');
  const [icsUrl, setIcsUrl] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [rememberOnDevice, setRememberOnDevice] = useState(true);
  const [hasVaultCreds, setHasVaultCreds] = useState(false);

  const [canvasNotice, setCanvasNotice] = useState<string | null>(null);
  const [dataNotice, setDataNotice] = useState<string | null>(null);
  const [teacherDrafts, setTeacherDrafts] = useState<Record<string, TeacherContact>>({});
  const [teacherContactError, setTeacherContactError] = useState<string | null>(null);
  const [teacherSavedId, setTeacherSavedId] = useState<string | null>(null);

  useEffect(() => {
    if (!workspace?.courses) return;
    setTeacherDrafts((prev) => {
      const next: Record<string, TeacherContact> = { ...prev };
      for (const course of workspace.courses) {
        const stored = teacherContacts[course.id];
        next[course.id] = {
          teacherName: stored?.teacherName ?? course.teacherName ?? '',
          email: stored?.email ?? '',
        };
      }
      return next;
    });
  }, [workspace?.courses, teacherContacts]);

  useEffect(() => {
    let active = true;
    async function hydrateVault() {
      const saved = await loadEncryptedCredentials();
      if (!active || !saved) return;
      setHasVaultCreds(true);
      setCanvasMode(saved.mode);
      if (saved.baseUrl) setBaseUrl(saved.baseUrl);
      if (saved.accessToken) setAccessToken(saved.accessToken);
      if (saved.icsUrl) setIcsUrl(saved.icsUrl);
    }
    void hydrateVault();
    return () => {
      active = false;
    };
  }, []);

  async function handleSaveCanvas(e: FormEvent) {
    e.preventDefault();
    setCanvasNotice(null);
    const ok =
      canvasMode === 'ics'
        ? await onConnectCanvas({
            mode: 'ics',
            icsUrl,
            remember: rememberOnDevice,
          })
        : await onConnectCanvas({
            mode: 'token',
            baseUrl,
            accessToken,
            remember: rememberOnDevice,
          });
    if (ok) {
      setHasVaultCreds(rememberOnDevice);
      setCanvasNotice('Canvas connection updated and synced.');
    }
  }

  async function handleWipeVault() {
    await onClearSavedDeviceVault();
    setHasVaultCreds(false);
    setAccessToken('');
    setIcsUrl('');
    setDataNotice('Saved encrypted Canvas credentials were removed from this device.');
  }

  function handleClearDone() {
    onClearLocalDone();
    setDataNotice('Cleared locally checked-off assignments.');
  }

  function handleResetAll() {
    onResetDefaults();
    setDataNotice('Workspace and Robert preferences were reset to defaults.');
  }

  const activeTheme = THEMES.find((t) => t.id === settings.themeId) ?? THEMES[0];

  return (
    <div className="max-w-[960px] mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Settings className="w-5 h-5 text-[var(--tarp-accent-text)] shrink-0" />
            <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--tarp-text)]">
              Settings
            </h1>
          </div>
          <p className="text-sm text-[var(--tarp-text-muted)] mt-0.5">
            Adjust your Canvas connection credentials, Robert defaults, workspace behavior, and saved device data.
          </p>
        </div>

        <button
          type="button"
          onClick={handleResetAll}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-[var(--tarp-surface)] border border-[var(--tarp-border)] text-[var(--tarp-text-secondary)] hover:bg-[var(--tarp-surface-muted)] transition-colors self-start sm:self-auto whitespace-nowrap"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Reset preferences</span>
        </button>
      </div>

      {/* Section 1: Canvas Connection & Token */}
      <section className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--tarp-border-subtle)] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-[var(--tarp-text)]">
              Canvas connection &amp; token
            </h2>
            <p className="text-xs text-[var(--tarp-text-muted)] mt-0.5">
              {workspace
                ? `Connected as ${workspace.user.name} (${workspace.user.institutionHost}) via ${
                    workspace.mode === 'token' ? 'Access Token' : 'Calendar Feed'
                  }.`
                : 'Not currently connected to Canvas. Enter your Calendar Feed URL or Canvas Access Token below.'}
            </p>
          </div>

          {workspace && (
            <button
              type="button"
              onClick={onSyncCanvas}
              disabled={isSyncing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border)] text-[var(--tarp-text)] hover:bg-[var(--tarp-surface-strong)] disabled:opacity-60 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              <span>{isSyncing ? 'Syncing...' : 'Sync now'}</span>
            </button>
          )}
        </div>

        <form onSubmit={handleSaveCanvas} className="p-5 space-y-4">
          <div
            role="tablist"
            aria-label="Canvas connection method"
            className="grid grid-cols-2 gap-1 p-1 bg-[var(--tarp-surface-strong)] rounded-lg max-w-md"
          >
            <button
              type="button"
              role="tab"
              aria-selected={canvasMode === 'ics'}
              onClick={() => setCanvasMode('ics')}
              className={`flex items-center justify-center gap-2 py-2 px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                canvasMode === 'ics'
                  ? 'bg-[var(--tarp-surface)] text-[var(--tarp-text)] shadow-xs'
                  : 'text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)]'
              }`}
            >
              <Calendar className="w-3.5 h-3.5 shrink-0" />
              <span>Calendar Feed (.ics)</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={canvasMode === 'token'}
              onClick={() => setCanvasMode('token')}
              className={`flex items-center justify-center gap-2 py-2 px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                canvasMode === 'token'
                  ? 'bg-[var(--tarp-surface)] text-[var(--tarp-text)] shadow-xs'
                  : 'text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)]'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5 shrink-0" />
              <span>Access Token</span>
            </button>
          </div>

          {canvasMode === 'ics' ? (
            <div>
              <label
                htmlFor="settings-canvas-ics"
                className="block text-xs font-medium text-[var(--tarp-text-secondary)] mb-1.5"
              >
                Canvas Calendar Feed URL (.ics)
              </label>
              <input
                id="settings-canvas-ics"
                type="url"
                required
                value={icsUrl}
                onChange={(e) => setIcsUrl(e.target.value)}
                placeholder="https://school.instructure.com/feeds/calendars/user_xxxx.ics"
                className="w-full px-3.5 py-2 text-sm bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border-strong)] rounded-lg text-[var(--tarp-text)] placeholder:text-[var(--tarp-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)]"
              />
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="settings-canvas-domain"
                  className="block text-xs font-medium text-[var(--tarp-text-secondary)] mb-1.5"
                >
                  Canvas School Domain
                </label>
                <input
                  id="settings-canvas-domain"
                  type="text"
                  required
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  placeholder="school.instructure.com"
                  className="w-full px-3.5 py-2 text-sm bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border-strong)] rounded-lg text-[var(--tarp-text)] placeholder:text-[var(--tarp-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)]"
                />
              </div>

              <div>
                <label
                  htmlFor="settings-canvas-token"
                  className="block text-xs font-medium text-[var(--tarp-text-secondary)] mb-1.5"
                >
                  Canvas Personal Access Token
                </label>
                <div className="relative">
                  <input
                    id="settings-canvas-token"
                    type={showToken ? 'text' : 'password'}
                    required
                    value={accessToken}
                    onChange={(e) => setAccessToken(e.target.value)}
                    placeholder="Paste your Canvas access token"
                    className="w-full pl-3.5 pr-10 py-2 text-sm font-mono bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border-strong)] rounded-lg text-[var(--tarp-text)] placeholder:text-[var(--tarp-text-muted)] placeholder:font-sans focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)]"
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
            </div>
          )}

          <label className="flex items-start gap-2.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={rememberOnDevice}
              onChange={(e) => setRememberOnDevice(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-[var(--tarp-border-strong)] accent-[var(--tarp-accent)]"
            />
            <span className="text-xs text-[var(--tarp-text-secondary)] leading-relaxed">
              <span className="font-medium text-[var(--tarp-text)]">Remember encrypted on this device</span>
              {' — '}stores your Canvas credentials encrypted in this browser so reloads stay signed in.
            </span>
          </label>

          {connectError && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 text-xs text-red-800 dark:text-red-300"
            >
              {connectError}
            </div>
          )}

          {canvasNotice && (
            <div
              role="status"
              className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{canvasNotice}</span>
            </div>
          )}

          <div className="flex items-center justify-between gap-3 pt-1">
            <span className="inline-flex items-center gap-1.5 text-xs text-[var(--tarp-text-muted)]">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              <span>
                {hasVaultCreds
                  ? 'Encrypted device credentials saved locally'
                  : 'Credentials sent only to the Canvas server proxy'}
              </span>
            </span>
            <button
              type="submit"
              disabled={isConnecting}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--tarp-accent)] text-[var(--tarp-accent-fg)] hover:bg-[var(--tarp-accent-hover)] disabled:opacity-60 transition-colors shrink-0"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{isConnecting ? 'Connecting...' : 'Save & Connect Canvas'}</span>
            </button>
          </div>
        </form>
      </section>

      {/* Section 1B: Gmail & Class Teacher Emails */}
      <section className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[var(--tarp-border-subtle)] flex items-center gap-2">
          <Mail className="w-4 h-4 text-[var(--tarp-accent-text)]" />
          <h2 className="font-display text-sm font-semibold text-[var(--tarp-text)]">
            Gmail &amp; class teacher emails
          </h2>
        </div>

        <div className="divide-y divide-[var(--tarp-border-subtle)]">
          {/* Gmail OAuth Account Row */}
          <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-medium text-[var(--tarp-text)]">
                Google account for Gmail &amp; Google Drive sharing
              </p>
              <p className="text-xs text-[var(--tarp-text-muted)] mt-0.5">
                {gmailAuth.signedIn
                  ? `Connected as ${gmailAuth.email}. Checks teacher emails, sends extension requests, and adds teachers as editors on submitted Google Docs/Slides without Gmail alerts.`
                  : 'Sign in with Google to check teacher emails, send extension requests, and share submitted Google Docs/Slides with teachers as editors silently.'}
              </p>
            </div>

            {gmailAuth.signedIn ? (
              <button
                type="button"
                onClick={() => void onSignOutGmail()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border)] text-[var(--tarp-text-secondary)] hover:bg-[var(--tarp-surface-strong)] transition-colors self-start sm:self-auto shrink-0 whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Disconnect Gmail</span>
              </button>
            ) : (
              <div className="self-start sm:self-auto shrink-0">
                <GoogleSignInButton
                  onClick={() => void onSignInGmail()}
                  disabled={isSigningInGmail}
                />
              </div>
            )}
          </div>

          {gmailAuthError && (
            <div className="px-5 py-3 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
              {gmailAuthError}
            </div>
          )}

          {/* Teacher Contacts per Class */}
          <div className="px-5 py-4 space-y-3">
            <div>
              <p className="text-sm font-medium text-[var(--tarp-text)]">
                Attached teacher emails by class
              </p>
              <p className="text-xs text-[var(--tarp-text-muted)] mt-0.5">
                Save your teachers&apos; email addresses here or from the Classes tab so extension requests auto-fill.
              </p>
            </div>

            {teacherContactError && (
              <div
                role="alert"
                className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 text-xs text-red-800 dark:text-red-300"
              >
                {teacherContactError}
              </div>
            )}

            {!workspace || workspace.courses.length === 0 ? (
              <p className="text-xs text-[var(--tarp-text-muted)] py-1">
                Connect your Canvas account to attach teacher emails to your classes.
              </p>
            ) : (
              <div className="space-y-2.5">
                {workspace.courses.map((course) => {
                  const draft = teacherDrafts[course.id] ?? {
                    teacherName: course.teacherName ?? '',
                    email: '',
                  };
                  const savedContact = teacherContacts[course.id];
                  const isDirty =
                    draft.email.trim() !== (savedContact?.email ?? '') ||
                    draft.teacherName.trim() !== (savedContact?.teacherName ?? (course.teacherName ?? ''));
                  const justSaved = teacherSavedId === course.id;

                  return (
                    <div
                      key={course.id}
                      className="p-3 rounded-lg bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border)] flex flex-col md:flex-row md:items-center gap-2.5"
                    >
                      <div className="flex items-center gap-2 md:w-52 shrink-0 min-w-0">
                        <span
                          aria-hidden="true"
                          className="w-2.5 h-2.5 rounded-xs shrink-0"
                          style={{ backgroundColor: course.color }}
                        />
                        <span className="text-xs font-semibold text-[var(--tarp-text)] truncate">
                          {course.name}
                        </span>
                      </div>

                      <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={draft.teacherName}
                          onChange={(e) => {
                            const val = e.target.value;
                            setTeacherDrafts((prev) => ({
                              ...prev,
                              [course.id]: { ...draft, teacherName: val },
                            }));
                          }}
                          placeholder="Teacher name"
                          aria-label={`Teacher name for ${course.name}`}
                          className="px-2.5 py-1.5 text-xs bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-md text-[var(--tarp-text)] placeholder:text-[var(--tarp-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)]"
                        />
                        <input
                          type="email"
                          value={draft.email}
                          onChange={(e) => {
                            const val = e.target.value;
                            setTeacherContactError(null);
                            setTeacherDrafts((prev) => ({
                              ...prev,
                              [course.id]: { ...draft, email: val },
                            }));
                          }}
                          placeholder="teacher@school.edu"
                          aria-label={`Teacher email for ${course.name}`}
                          className="px-2.5 py-1.5 text-xs bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-md text-[var(--tarp-text)] placeholder:text-[var(--tarp-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)]"
                        />
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          const cleaned = draft.email.trim();
                          if (cleaned && !isValidEmailAddress(cleaned)) {
                            setTeacherContactError(
                              `Enter a valid email address for ${course.name}.`
                            );
                            return;
                          }
                          setTeacherContactError(null);
                          onSaveTeacherContact(course.id, {
                            teacherName: draft.teacherName.trim(),
                            email: cleaned,
                          });
                          setTeacherSavedId(course.id);
                          setTimeout(() => {
                            setTeacherSavedId((curr) => (curr === course.id ? null : curr));
                          }, 2000);
                        }}
                        disabled={!isDirty && !justSaved}
                        className={`inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors shrink-0 whitespace-nowrap ${
                          justSaved
                            ? 'bg-emerald-600 text-white'
                            : 'bg-[var(--tarp-accent)] text-[var(--tarp-accent-fg)] hover:bg-[var(--tarp-accent-hover)] disabled:opacity-45'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>{justSaved ? 'Saved' : 'Save'}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Section 2: Robert Defaults */}
      <section className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[var(--tarp-border-subtle)] flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-[var(--tarp-accent-text)]" />
          <h2 className="font-display text-sm font-semibold text-[var(--tarp-text)]">
            Robert defaults
          </h2>
        </div>

        <div className="divide-y divide-[var(--tarp-border-subtle)]">
          {/* Default AI Engine */}
          <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-medium text-[var(--tarp-text)]">Default AI engine</p>
              <p className="text-xs text-[var(--tarp-text-muted)] mt-0.5">
                On-Device AI runs locally in your browser; Cohere uses your Render backend key.
              </p>
            </div>
            <div
              role="radiogroup"
              aria-label="Default AI engine"
              className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[var(--tarp-surface-track)] self-start sm:self-auto shrink-0"
            >
              <button
                type="button"
                role="radio"
                aria-checked={settings.tutorEngine === 'local'}
                onClick={() =>
                  onUpdateSettings({ tutorEngine: 'local' as DefaultTutorEngine })
                }
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  settings.tutorEngine === 'local'
                    ? 'bg-[var(--tarp-surface)] text-[var(--tarp-text)] shadow-xs'
                    : 'text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)]'
                }`}
              >
                <Cpu className="w-3.5 h-3.5 shrink-0" />
                <span>On-Device AI</span>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={settings.tutorEngine === 'cohere'}
                onClick={() =>
                  onUpdateSettings({ tutorEngine: 'cohere' as DefaultTutorEngine })
                }
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  settings.tutorEngine === 'cohere'
                    ? 'bg-[var(--tarp-surface)] text-[var(--tarp-text)] shadow-xs'
                    : 'text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)]'
                }`}
              >
                <Bot className="w-3.5 h-3.5 shrink-0" />
                <span>Cohere</span>
              </button>
            </div>
          </div>

          {/* Default On-Device Model */}
          <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-medium text-[var(--tarp-text)]">
                Default on-device model size
              </p>
              <p className="text-xs text-[var(--tarp-text-muted)] mt-0.5">
                Fast (~130 MB) uses minimal memory; Balanced (~350 MB) gives richer explanations.
              </p>
            </div>
            <select
              aria-label="Default on-device model size"
              value={settings.tutorModelSize}
              onChange={(e) =>
                onUpdateSettings({
                  tutorModelSize: (e.target.value === 'balanced'
                    ? 'balanced'
                    : 'fast') as DefaultTutorModelSize,
                })
              }
              className="px-3 py-1.5 rounded-lg text-sm bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border)] text-[var(--tarp-text)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)] shrink-0"
            >
              <option value="fast">Fast (~130 MB)</option>
              <option value="balanced">Balanced (~350 MB)</option>
            </select>
          </div>

          {/* Default Help Style */}
          <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-medium text-[var(--tarp-text)]">Default help style</p>
              <p className="text-xs text-[var(--tarp-text-muted)] mt-0.5">
                Sets the starting mode whenever you open the Robert tab.
              </p>
            </div>
            <select
              aria-label="Default help style"
              value={settings.tutorHelpMode}
              onChange={(e) =>
                onUpdateSettings({ tutorHelpMode: e.target.value as DefaultTutorMode })
              }
              className="px-3 py-1.5 rounded-lg text-sm bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border)] text-[var(--tarp-text)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)] shrink-0"
            >
              <option value="guide">Step-by-step</option>
              <option value="explain">Explain</option>
              <option value="quiz">Practice quiz</option>
              <option value="review">Check work</option>
            </select>
          </div>
        </div>
      </section>

      {/* Section 3: Workspace & Appearance */}
      <section className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[var(--tarp-border-subtle)] flex items-center justify-between gap-3">
          <h2 className="font-display text-sm font-semibold text-[var(--tarp-text)]">
            Workspace &amp; display
          </h2>
          <button
            type="button"
            onClick={onOpenPersonalize}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--tarp-accent-text)] hover:underline"
          >
            <Palette className="w-3.5 h-3.5" />
            <span>Theme: {activeTheme.name}</span>
          </button>
        </div>

        <div className="divide-y divide-[var(--tarp-border-subtle)]">
          {/* Default Start View */}
          <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-medium text-[var(--tarp-text)]">Default start page</p>
              <p className="text-xs text-[var(--tarp-text-muted)] mt-0.5">
                Page shown automatically when you sign in to Tarp.
              </p>
            </div>
            <select
              aria-label="Default start page"
              value={settings.defaultHomeView}
              onChange={(e) =>
                onUpdateSettings({ defaultHomeView: e.target.value as DefaultStartView })
              }
              className="px-3 py-1.5 rounded-lg text-sm bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border)] text-[var(--tarp-text)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)] shrink-0"
            >
              <option value="command">Command Center</option>
              <option value="todo">Daily To-Do List</option>
              <option value="upcoming">Upcoming</option>
              <option value="classes">Classes</option>
              <option value="notifications">Notifications</option>
              <option value="calendar">Calendar</option>
              <option value="summary">Summary</option>
              <option value="cbl">CBL Sheets</option>
              <option value="tutor">Robert</option>
            </select>
          </div>

          {/* Workspace Density */}
          <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-medium text-[var(--tarp-text)]">Workspace density</p>
              <p className="text-xs text-[var(--tarp-text-muted)] mt-0.5">
                Compact mode fits more assignments and course rows on screen at once.
              </p>
            </div>
            <div
              role="radiogroup"
              aria-label="Workspace density"
              className="inline-flex items-center gap-1 p-1 rounded-lg bg-[var(--tarp-surface-track)] self-start sm:self-auto shrink-0"
            >
              <button
                type="button"
                role="radio"
                aria-checked={!settings.compactDensity}
                onClick={() => onUpdateSettings({ compactDensity: false })}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  !settings.compactDensity
                    ? 'bg-[var(--tarp-surface)] text-[var(--tarp-text)] shadow-xs'
                    : 'text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)]'
                }`}
              >
                Comfortable
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={settings.compactDensity}
                onClick={() => onUpdateSettings({ compactDensity: true })}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  settings.compactDensity
                    ? 'bg-[var(--tarp-surface)] text-[var(--tarp-text)] shadow-xs'
                    : 'text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)]'
                }`}
              >
                Compact
              </button>
            </div>
          </div>

          {/* Atmospheric Theme Backdrop */}
          <div className="px-5 py-4 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-sm font-medium text-[var(--tarp-text)]">
                Atmospheric theme backdrop
              </p>
              <p className="text-xs text-[var(--tarp-text-muted)] mt-0.5">
                Show subtle starfields, ocean ripples, and sky gradients on playful themes.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.showBackdropPattern}
              onClick={() =>
                onUpdateSettings({ showBackdropPattern: !settings.showBackdropPattern })
              }
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors shrink-0 ${
                settings.showBackdropPattern
                  ? 'bg-[var(--tarp-accent)] border-[var(--tarp-accent)] text-[var(--tarp-accent-fg)]'
                  : 'bg-[var(--tarp-surface-muted)] border-[var(--tarp-border)] text-[var(--tarp-text-secondary)]'
              }`}
            >
              {settings.showBackdropPattern && <Check className="w-3.5 h-3.5" />}
              <span>{settings.showBackdropPattern ? 'Enabled' : 'Off'}</span>
            </button>
          </div>

          {/* Greeting Nickname */}
          <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <label
                htmlFor="settings-nickname-input"
                className="block text-sm font-medium text-[var(--tarp-text)]"
              >
                Command Center greeting name
              </label>
              <p className="text-xs text-[var(--tarp-text-muted)] mt-0.5">
                Leave blank to use your Canvas profile name.
              </p>
            </div>
            <input
              id="settings-nickname-input"
              type="text"
              maxLength={40}
              value={settings.customNickname}
              onChange={(e) => onUpdateSettings({ customNickname: e.target.value })}
              placeholder="Canvas profile name"
              className="w-full sm:w-56 px-3 py-1.5 rounded-lg text-sm bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border)] text-[var(--tarp-text)] placeholder:text-[var(--tarp-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)] shrink-0"
            />
          </div>
        </div>
      </section>

      {/* Section 4: Device Storage & Session */}
      <section className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[var(--tarp-border-subtle)]">
          <h2 className="font-display text-sm font-semibold text-[var(--tarp-text)]">
            Device storage &amp; session
          </h2>
        </div>

        <div className="p-5 space-y-4">
          {dataNotice && (
            <div
              role="status"
              className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{dataNotice}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-medium text-[var(--tarp-text)]">
                Locally checked-off assignments ({localDoneCount})
              </p>
              <p className="text-xs text-[var(--tarp-text-muted)] mt-0.5">
                Clear tasks you marked done only inside this browser.
              </p>
            </div>
            <button
              type="button"
              onClick={handleClearDone}
              disabled={localDoneCount === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border)] text-[var(--tarp-text-secondary)] hover:bg-[var(--tarp-surface-strong)] disabled:opacity-50 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear done marks</span>
            </button>
          </div>

          <div className="pt-4 border-t border-[var(--tarp-border-subtle)] flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-medium text-[var(--tarp-text)]">
                Saved Canvas device credentials
              </p>
              <p className="text-xs text-[var(--tarp-text-muted)] mt-0.5">
                Remove your encrypted Canvas token or calendar URL stored in this browser.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleWipeVault()}
              disabled={!hasVaultCreds}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border)] text-[var(--tarp-text-secondary)] hover:bg-[var(--tarp-surface-strong)] disabled:opacity-50 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Forget saved credentials</span>
            </button>
          </div>

          {workspace && (
            <div className="pt-4 border-t border-[var(--tarp-border-subtle)] flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-medium text-[var(--tarp-text)]">Sign out of Canvas</p>
                <p className="text-xs text-[var(--tarp-text-muted)] mt-0.5">
                  Disconnect your active Canvas session and clear saved credentials on this device.
                </p>
              </div>
              <button
                type="button"
                onClick={onLogout}
                disabled={isLoggingOut}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 hover:bg-red-100 dark:hover:bg-red-950/70 disabled:opacity-60 transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>{isLoggingOut ? 'Logging out...' : 'Log out'}</span>
              </button>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
