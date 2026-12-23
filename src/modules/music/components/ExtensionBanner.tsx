import React, { useEffect, useMemo, useState } from 'react';
import {
  X, Download, Puzzle, Music2, Check, ExternalLink, Copy, CheckCircle2,
  FolderOpen, ToggleRight, Globe, RotateCw, MonitorSmartphone, AlertTriangle,
} from 'lucide-react';
import { useMusicPlayerStore } from '../store/useMusicPlayerStore';
import { XainyMusicBridge } from '../extension/bridge';

export const EXTENSION_ZIP_URL = '/downloads/xainy-music-extension.zip';
export const EXTENSION_INSTALL_EVENT = 'xainy:open-extension-install';

/** Opens the guided extension install modal from anywhere in the music module. */
export function openExtensionInstall() {
  window.dispatchEvent(new CustomEvent(EXTENSION_INSTALL_EVENT));
}

const DISMISS_KEY = 'xainy_ext_banner_dismissed_at';
const DISMISS_TTL_MS = 7 * 24 * 60 * 60 * 1000; // re-nag after 7 days

type BrowserKind = 'chromium' | 'firefox' | 'other';

function detectBrowser(): BrowserKind {
  if (typeof navigator === 'undefined') return 'other';
  const ua = navigator.userAgent;
  if (/firefox|fxios/i.test(ua)) return 'firefox';
  if (/chrome|chromium|edg|opr|brave|vivaldi|arc/i.test(ua)) return 'chromium';
  return 'other';
}

const isMobileViewport = () =>
  typeof window !== 'undefined' && window.matchMedia('(max-width: 1023px)').matches;

interface InstallStep {
  icon: React.ReactNode;
  title: string;
  detail: string;
  action?: { label: string; copyText?: string; href?: string };
}

function buildSteps(kind: BrowserKind): InstallStep[] {
  const downloadAction = {
    label: 'Download .zip',
    href: EXTENSION_ZIP_URL,
  };

  if (kind === 'chromium') {
    return [
      {
        icon: <Download className="w-4 h-4" />,
        title: 'Download the extension',
        detail: 'Grab the package — it\'s ~80 KB, instant.',
        action: downloadAction,
      },
      {
        icon: <FolderOpen className="w-4 h-4" />,
        title: 'Unzip it',
        detail: 'Right-click the .zip → "Extract All" (or double-click). Keep the folder somewhere permanent — Chrome loads it in place.',
      },
      {
        icon: <Globe className="w-4 h-4" />,
        title: 'Open extensions page',
        detail: 'Go to chrome://extensions (works in Chrome, Edge, Brave, Opera — same address).',
        action: { label: 'Copy chrome://extensions', copyText: 'chrome://extensions' },
      },
      {
        icon: <ToggleRight className="w-4 h-4" />,
        title: 'Enable Developer mode',
        detail: 'Flip the "Developer mode" toggle in the top-right corner.',
      },
      {
        icon: <Puzzle className="w-4 h-4" />,
        title: 'Load unpacked',
        detail: 'Click "Load unpacked" and select the unzipped xainymusic-extension folder.',
      },
      {
        icon: <Music2 className="w-4 h-4" />,
        title: 'Sign in to YouTube Music',
        detail: 'Open music.youtube.com in this browser, sign in with Google — then come back here.',
      },
    ];
  }

  if (kind === 'firefox') {
    return [
      {
        icon: <Download className="w-4 h-4" />,
        title: 'Download the extension',
        detail: 'Grab the package — it\'s ~80 KB, instant.',
        action: downloadAction,
      },
      {
        icon: <FolderOpen className="w-4 h-4" />,
        title: 'Unzip it',
        detail: 'Extract the .zip anywhere — Firefox reads manifest.json straight from the folder.',
      },
      {
        icon: <Globe className="w-4 h-4" />,
        title: 'Open about:debugging',
        detail: 'In Firefox, go to about:debugging → "This Firefox" → "Load Temporary Add-on".',
        action: { label: 'Copy about:debugging', copyText: 'about:debugging' },
      },
      {
        icon: <Puzzle className="w-4 h-4" />,
        title: 'Pick manifest.json',
        detail: 'Select the manifest.json inside the unzipped folder. Note: temporary add-ons unload on browser restart.',
      },
      {
        icon: <Music2 className="w-4 h-4" />,
        title: 'Sign in to YouTube Music',
        detail: 'Open music.youtube.com in this browser, sign in with Google — then come back here.',
      },
    ];
  }

  return [
    {
      icon: <AlertTriangle className="w-4 h-4" />,
      title: 'Desktop browser required',
      detail: 'The companion extension needs a desktop Chromium or Firefox browser. Open Xainy Music on a computer to install it.',
    },
  ];
}

export const ExtensionBanner: React.FC = () => {
  const extensionConnected = useMusicPlayerStore(state => state.extensionConnected);
  const [dismissed, setDismissed] = useState(() => {
    try {
      const at = Number(localStorage.getItem(DISMISS_KEY) || 0);
      return at > 0 && Date.now() - at < DISMISS_TTL_MS;
    } catch {
      return false;
    }
  });
  const [modalOpen, setModalOpen] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checkResult, setCheckResult] = useState<'idle' | 'found' | 'missing'>('idle');
  const [copied, setCopied] = useState<string | null>(null);

  const browser = useMemo(() => detectBrowser(), []);
  const steps = useMemo(() => buildSteps(browser), [browser]);
  const mobile = isMobileViewport();

  // Auto-open the modal once per session if the extension isn't installed
  useEffect(() => {
    if (extensionConnected || dismissed || mobile || modalOpen) return;
    const seen = sessionStorage.getItem('xainy_ext_modal_seen');
    if (!seen) {
      sessionStorage.setItem('xainy_ext_modal_seen', '1');
      const t = setTimeout(() => setModalOpen(true), 2500);
      return () => clearTimeout(t);
    }
  }, [extensionConnected, dismissed, mobile, modalOpen]);

  // Allow Sidebar / Settings to open the modal even after the banner was dismissed
  useEffect(() => {
    const onOpen = () => setModalOpen(true);
    window.addEventListener(EXTENSION_INSTALL_EVENT, onOpen);
    return () => window.removeEventListener(EXTENSION_INSTALL_EVENT, onOpen);
  }, []);

  const handleDismiss = () => {
    try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch {}
    setDismissed(true);
    setModalOpen(false);
  };

  const handleCheck = async () => {
    setChecking(true);
    setCheckResult('idle');
    try {
      const bridge = XainyMusicBridge.getInstance();
      const res = await bridge.ping(4000);
      if (res.ok) {
        setCheckResult('found');
        setTimeout(() => setModalOpen(false), 1200);
      } else {
        setCheckResult('missing');
      }
    } catch {
      setCheckResult('missing');
    } finally {
      setChecking(false);
    }
  };

  const handleCopy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(null), 1500);
    } catch {}
  };

  const browserLabel =
    browser === 'chromium' ? 'Chrome / Edge / Brave' :
    browser === 'firefox' ? 'Firefox' : 'this browser';

  const showBanner = !extensionConnected && !dismissed;

  return (
    <>
      {/* Banner */}
      {showBanner && (
        <div className="mx-4 sm:mx-6 mt-4 rounded-xl bg-[#151518] border border-white/10 p-4 sm:p-5 animate-fade-in">
          <div className="flex items-start gap-4">
            <div className="w-11 h-11 rounded-lg bg-[#222227] border border-white/10 flex items-center justify-center shrink-0">
              <Music2 className="w-5 h-5 text-[rgb(var(--primary-color))]" />
            </div>

            <div className="min-w-0 flex-1">
              <p className="font-bold text-white tracking-tight text-sm">
                Unlock YouTube Music with the Xainy extension
              </p>
              <p className="text-white/50 text-xs mt-1 leading-relaxed">
                Search, your library, Liked Songs, playlists, and full-length playback — one small add-on, ~2 minutes to set up.
              </p>
              <p className="text-white/35 text-[11px] mt-2 flex items-center gap-1.5">
                <MonitorSmartphone className="w-3 h-3" /> Detected: {browserLabel}
              </p>
            </div>

            <div className="flex flex-col items-end gap-2 shrink-0">
              <button
                onClick={() => setModalOpen(true)}
                className="px-4 py-2 rounded-lg bg-[#F5F5F7] text-[#0B0B0D] font-semibold text-xs flex items-center gap-1.5 hover:bg-white transition-colors"
              >
                <span>Get Extension</span>
                <Download className="w-3 h-3" />
              </button>
              <button
                onClick={handleDismiss}
                className="p-1.5 text-white/40 hover:text-white rounded-lg hover:bg-white/5 transition-colors"
                title="Dismiss"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Install modal — stays mounted so sidebar/settings can reopen it */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-fade-in"
          onClick={handleDismiss}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-[#151518] border border-white/10 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-start justify-between p-5 pb-4 border-b border-white/5">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[rgb(var(--primary-color))]/15 border border-[rgb(var(--primary-color))]/25 flex items-center justify-center">
                  <Puzzle className="w-5 h-5 text-[rgb(var(--primary-color))]" />
                </div>
                <div>
                  <h2 className="font-bold text-white text-base tracking-tight">Install Xainy Music</h2>
                  <p className="text-white/45 text-xs mt-0.5">For {browserLabel} — about 2 minutes</p>
                </div>
              </div>
              <button
                onClick={handleDismiss}
                className="p-1.5 text-white/40 hover:text-white rounded-lg hover:bg-white/5 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Steps */}
            <div className="p-5 pt-4 space-y-1 max-h-[50vh] overflow-y-auto">
              {steps.map((step, i) => (
                <div key={i} className="flex gap-3 py-2.5">
                  <div className="flex flex-col items-center shrink-0">
                    <div className="w-7 h-7 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center text-white/70">
                      {step.icon}
                    </div>
                    {i < steps.length - 1 && <div className="w-px flex-1 bg-white/10 mt-1.5" />}
                  </div>
                  <div className="min-w-0 pb-1">
                    <p className="text-sm font-semibold text-white/90">
                      <span className="text-white/35 mr-1.5">{i + 1}.</span>
                      {step.title}
                    </p>
                    <p className="text-xs text-white/50 mt-0.5 leading-relaxed">{step.detail}</p>
                    {step.action && (
                      <div className="mt-1.5 flex items-center gap-2">
                        {step.action.href ? (
                          <a
                            href={step.action.href}
                            download
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[rgb(var(--primary-color))]/15 border border-[rgb(var(--primary-color))]/30 text-[rgb(var(--primary-color))] text-xs font-semibold hover:bg-[rgb(var(--primary-color))]/25 transition-colors"
                          >
                            <Download className="w-3 h-3" />
                            {step.action.label}
                          </a>
                        ) : step.action.copyText ? (
                          <button
                            onClick={() => handleCopy(step.action!.copyText!, step.action!.copyText!)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 text-white/70 text-xs font-semibold hover:bg-white/10 transition-colors"
                          >
                            {copied === step.action.copyText ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                            {copied === step.action.copyText ? 'Copied!' : step.action.label}
                          </button>
                        ) : null}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Footer */}
            <div className="p-5 pt-3 border-t border-white/5 space-y-3">
              {checkResult === 'found' && (
                <div className="flex items-center gap-2 text-emerald-400 text-xs font-semibold animate-fade-in">
                  <CheckCircle2 className="w-4 h-4" /> Extension detected — you're all set!
                </div>
              )}
              {checkResult === 'missing' && (
                <div className="flex items-center gap-2 text-amber-400 text-xs animate-fade-in">
                  <AlertTriangle className="w-4 h-4" /> Not detected yet — finish the steps above, then check again.
                </div>
              )}
              <div className="flex items-center gap-2">
                <button
                  onClick={handleCheck}
                  disabled={checking}
                  className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#F5F5F7] text-[#0B0B0D] text-sm font-bold hover:bg-white transition-colors disabled:opacity-50"
                >
                  {checking ? (
                    <RotateCw className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                  {checking ? 'Checking…' : 'I\'ve installed it — check again'}
                </button>
                <a
                  href={EXTENSION_ZIP_URL}
                  download
                  className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white/80 text-sm font-semibold hover:bg-white/10 transition-colors"
                >
                  <Download className="w-4 h-4" />
                  ZIP
                </a>
                <a
                  href="https://github.com/anassar12jS/bitchord-extension"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="p-2.5 rounded-xl bg-white/5 border border-white/10 text-white/50 hover:text-white hover:bg-white/10 transition-colors"
                  title="Source on GitHub"
                >
                  <ExternalLink className="w-4 h-4" />
                </a>
              </div>
              <p className="text-[11px] text-white/30 text-center">
                Works on desktop only · Chrome, Edge, Brave, Opera, Firefox
              </p>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
