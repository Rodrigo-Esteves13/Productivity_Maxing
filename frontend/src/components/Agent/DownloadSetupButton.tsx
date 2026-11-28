import { useState } from 'react';
import { createApiKey } from '../../api/apiKeysService';
import { DownloadIcon } from '../UI/Icons';
import {
  AGENT_EMBED_MARKER_END,
  AGENT_EMBED_MARKER_START,
  AGENT_EXE_DOWNLOAD_PATH,
  exeSupportsEmbeddedConfig,
} from '../../lib/agentConstants';
import { todayKey } from '../../lib/dateKey';
import { useI18n } from '../../i18n/useI18n';
import { API_BASE_URL } from '../../api/apiBaseUrl';

// One-click setup: generates a new API key (named automatically,
// e.g. "agent-desktop-2026-07-16") and appends it to the end of the vanilla .exe before
// triggering the download: the user never sees or copies the key by hand, and
// gets only one file (not two). This complements
// "Manage API keys" (which still lives in /developer for management/
// revoke) and the manual download of the .exe + "-set-key" (see
// SetupInstructions), which still exist as an alternative for those who
// prefer them.
//
// Technique: Windows ignores data appended after the logical end of an
// .exe when running the binary, but the agent itself knows how to look for those
// bytes (see internal/config/embedded.go in the agent code), so
// it is enough to concatenate [vanilla exe] + [start marker] + [JSON with the
// key] + [end marker] into a Blob and download that as the final .exe.
// The markers MUST be byte-for-byte identical to those defined in
// embedded.go: if one side changes, the other must change too.
const VANILLA_EXE_URL = AGENT_EXE_DOWNLOAD_PATH;
// V2: the payload between the markers is now sent in base64 instead of plain
// JSON (see embedded.go in the agent): the key no longer appears literally
// in a "strings pmaxing-agent.exe" or a hex editor. This is obfuscation, not
// real encryption: whoever knows the scheme can still decode it.
// The strong defense (ideal in time) is to bind the key to a device id validated on the
// server instead of a static bearer token embedded in the binary: see the
// note in agent-config.controller.ts on the same topic.
const MARKER_START = AGENT_EMBED_MARKER_START;
const MARKER_END = AGENT_EMBED_MARKER_END;

export default function DownloadSetupButton() {
  const { t } = useI18n();
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleClick = async () => {
    setIsGenerating(true);
    setError(null);
    try {
      // First the vanilla .exe, only then the key: if the download fails (or the
      // binary is old and cannot read the embedded config), no orphan API key
      // is created on every click.
      //
      // fetch(VANILLA_EXE_URL) is on purpose outside `api` (axios) and
      // `rawFetch` (api/client.ts): VANILLA_EXE_URL is a relative
      // path to a static file served by Netlify itself
      // (public/downloads/), not a backend endpoint; rawFetch
      // always prefixes the API base URL, which would point this to the
      // wrong place.
      const exeResponse = await fetch(VANILLA_EXE_URL);
      if (!exeResponse.ok) {
        throw new Error(`Failed to download base executable (HTTP ${exeResponse.status})`);
      }
      const exeBytes = await exeResponse.arrayBuffer();
      if (!exeSupportsEmbeddedConfig(exeBytes)) {
        throw new Error('Base executable does not support the embedded config format');
      }

      // Explicit 'TASKS' - this key ends up embedded (base64-only, not
      // encrypted) in a downloadable .exe, so it must never be able to
      // reach admin routes, regardless of what the default might be.
      const keyResult = await createApiKey(`agent-desktop-${todayKey()}`, 'TASKS');

      const configJson = JSON.stringify({
        api: {
          // Never hardcoded: the same environment variable the rest of the
          // app uses to talk to the backend (see src/api/client.ts),
          // so the generated .exe always points to the real backend of this
          // frontend build (production, staging, or local), never to
          // a fixed domain that ignores where this site is actually running.
          baseUrl: API_BASE_URL,
          apiKey: keyResult.apiKey,
        },
      });

      // base64, not plain JSON: see the comment next to MARKER_START.
      // btoa() only accepts Latin1, so we first go through
      // encodeURIComponent/unescape to safely handle any
      // non-ASCII character that may one day appear in the payload (e.g. the
      // backend plan name in an error message included here in the future).
      const configPayload = btoa(unescape(encodeURIComponent(configJson)));

      // Blob accepts a list of parts (ArrayBuffer/string/Blob) and
      // concatenates them in the given order: the browser handles the UTF-8
      // encoding of the string parts automatically.
      const finalBlob = new Blob([exeBytes, MARKER_START, configPayload, MARKER_END], {
        type: 'application/octet-stream',
      });

      const url = URL.createObjectURL(finalBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'pmaxing-agent.exe';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      console.error('Failed to generate pre-configured agent:', err);
      setError(t('ui.couldNotGenerateThePre'));
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div>
      <button
        type="button"
        onClick={handleClick}
        disabled={isGenerating}
        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-sm font-semibold transition-colors disabled:opacity-50"
      >
        <DownloadIcon className="w-4 h-4" />
        {isGenerating ? t('ui.generating') : t('ui.downloadAgentPreconfigured')}
      </button>
      {error && <p className="text-sm text-red-400 mt-2">{error}</p>}
    </div>
  );
}
