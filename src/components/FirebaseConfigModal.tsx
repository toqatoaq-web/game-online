import React, { useState } from 'react';
import { Check, Settings, Trash2, X } from 'lucide-react';
import {
  FirebaseUserConfig,
  getSavedFirebaseConfig,
  normalizeFirebaseDatabaseUrl,
  parseFirebaseConfigInput,
  saveFirebaseConfig,
} from '../services/roomService';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onSaved: (connected: boolean) => void;
}

export const FirebaseConfigModal: React.FC<Props> = ({ isOpen, onClose, onSaved }) => {
  const existing = getSavedFirebaseConfig();
  const [jsonPaste, setJsonPaste] = useState(
    existing ? JSON.stringify(existing, null, 2) : ''
  );
  const [apiKey, setApiKey] = useState(existing?.apiKey || '');
  const [databaseURL, setDatabaseURL] = useState(existing?.databaseURL || '');
  const [projectId, setProjectId] = useState(existing?.projectId || '');
  const [authDomain, setAuthDomain] = useState(existing?.authDomain || '');
  const [appId, setAppId] = useState(existing?.appId || '');
  const [inputMode, setInputMode] = useState<'json' | 'fields'>('json');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  if (!isOpen) return null;

  const handleJsonChange = (val: string) => {
    setJsonPaste(val);
    setError('');
    const parsed = parseFirebaseConfigInput(val);
    if (parsed) {
      setApiKey(parsed.apiKey);
      setDatabaseURL(parsed.databaseURL);
      setProjectId(parsed.projectId || '');
      setAuthDomain(parsed.authDomain || '');
      setAppId(parsed.appId || '');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    let cfg: FirebaseUserConfig | null = null;
    if (inputMode === 'json') {
      cfg = parseFirebaseConfigInput(jsonPaste);
      if (!cfg) {
        setError(
          'Paste a valid Firebase Web Config JSON containing apiKey and databaseURL.'
        );
        return;
      }
    } else {
      const normalizedUrl = normalizeFirebaseDatabaseUrl(databaseURL);
      if (!apiKey.trim() || !normalizedUrl) {
        setError('API Key and Database URL are required.');
        return;
      }
      cfg = {
        apiKey: apiKey.trim(),
        databaseURL: normalizedUrl,
        ...(projectId.trim() ? { projectId: projectId.trim() } : {}),
        ...(authDomain.trim() ? { authDomain: authDomain.trim() } : {}),
        ...(appId.trim() ? { appId: appId.trim() } : {}),
      };
    }

    if (!cfg.databaseURL.startsWith('https://')) {
      setError('Database URL must start with https://');
      return;
    }

    setSaving(true);
    const ok = await saveFirebaseConfig(cfg);
    setSaving(false);
    if (!ok) {
      setError('Invalid Firebase configuration. Please check your credentials.');
      return;
    }
    onSaved(true);
    onClose();
  };

  const handleClear = async () => {
    setSaving(true);
    await saveFirebaseConfig(null);
    setJsonPaste('');
    setApiKey('');
    setDatabaseURL('');
    setProjectId('');
    setAuthDomain('');
    setAppId('');
    setSaving(false);
    onSaved(false);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4">
      <div className="glass-panel rounded-2xl w-full max-w-md max-h-[90dvh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-amber-400/15">
          <div className="flex items-center gap-2.5">
            <Settings className="w-5 h-5 text-amber-300" />
            <h2 className="font-display text-lg font-bold text-amber-100">
              Server Settings (Firebase RTDB)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white hover:bg-white/5 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-5 space-y-3.5 overflow-y-auto custom-scroll">
          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
            Paste your Firebase Web Config JSON to enable live cross-device rooms (saved in browser localStorage). Without keys, rooms sync locally across tabs via BroadcastChannel.
          </p>

          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-950/80 border border-slate-800">
            <button
              type="button"
              onClick={() => setInputMode('json')}
              className={`min-h-[40px] rounded-lg text-xs font-semibold cursor-pointer ${
                inputMode === 'json'
                  ? 'bg-amber-400/20 text-amber-200 border border-amber-400/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Paste Config JSON
            </button>
            <button
              type="button"
              onClick={() => setInputMode('fields')}
              className={`min-h-[40px] rounded-lg text-xs font-semibold cursor-pointer ${
                inputMode === 'fields'
                  ? 'bg-amber-400/20 text-amber-200 border border-amber-400/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Manual Fields
            </button>
          </div>

          {inputMode === 'json' ? (
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Firebase Web Config JSON *
              </label>
              <textarea
                rows={7}
                value={jsonPaste}
                onChange={(e) => handleJsonChange(e.target.value)}
                placeholder={`{\n  "apiKey": "AIzaSy...",\n  "databaseURL": "https://your-app-default-rtdb.firebaseio.com",\n  "projectId": "your-project-id"\n}`}
                className="w-full rounded-xl bg-slate-900/90 border border-slate-700/80 px-3.5 py-2.5 text-base font-mono-tabular text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
              />
            </div>
          ) : (
            <>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">API Key *</label>
                <input
                  type="text"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="AIzaSy..."
                  className="w-full min-h-[44px] rounded-xl bg-slate-900/90 border border-slate-700/80 px-3.5 py-2 text-base text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Database URL *
                </label>
                <input
                  type="url"
                  value={databaseURL}
                  onChange={(e) => setDatabaseURL(e.target.value)}
                  placeholder="https://your-project-default-rtdb.firebaseio.com"
                  className="w-full min-h-[44px] rounded-xl bg-slate-900/90 border border-slate-700/80 px-3.5 py-2 text-base text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Project ID *
                </label>
                <input
                  type="text"
                  value={projectId}
                  onChange={(e) => setProjectId(e.target.value)}
                  placeholder="your-firebase-project-id"
                  className="w-full min-h-[44px] rounded-xl bg-slate-900/90 border border-slate-700/80 px-3.5 py-2 text-base text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Auth Domain
                  </label>
                  <input
                    type="text"
                    value={authDomain}
                    onChange={(e) => setAuthDomain(e.target.value)}
                    placeholder="project.firebaseapp.com"
                    className="w-full min-h-[44px] rounded-xl bg-slate-900/90 border border-slate-700/80 px-3.5 py-2 text-base text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">App ID</label>
                  <input
                    type="text"
                    value={appId}
                    onChange={(e) => setAppId(e.target.value)}
                    placeholder="1:12345:web:abc"
                    className="w-full min-h-[44px] rounded-xl bg-slate-900/90 border border-slate-700/80 px-3.5 py-2 text-base text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                  />
                </div>
              </div>
            </>
          )}

          {error && (
            <p className="text-xs font-medium text-rose-400 bg-rose-500/10 border border-rose-500/30 rounded-xl px-3 py-2">
              {error}
            </p>
          )}

          <div className="flex items-center gap-2.5 pt-2">
            {existing && (
              <button
                type="button"
                onClick={handleClear}
                disabled={saving}
                className="min-h-[44px] px-4 rounded-xl border border-rose-500/35 bg-rose-500/10 text-rose-300 text-sm font-medium flex items-center gap-1.5 hover:bg-rose-500/20 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>Clear</span>
              </button>
            )}
            <button
              type="submit"
              disabled={saving}
              className="flex-1 min-h-[44px] rounded-xl gold-button text-sm flex items-center justify-center gap-2 cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>{saving ? 'Connecting...' : 'Save & Connect'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
