// Path of the "vanilla" .exe of pmaxing-agent, served as a static file
// by Netlify from public/downloads/. Used both by the manual download
// link (SetupInstructions.tsx) and by the "one-click pre-configured"
// download (DownloadSetupButton.tsx, which fetches this same file with
// fetch() and appends the API key at the end before handing it to the browser).
// A single place for this path prevents the two files from diverging if the .exe
// ever changes name or folder.
export const AGENT_EXE_DOWNLOAD_PATH = '/downloads/pmaxing-agent.exe';

// Markers of the config embedded in the .exe. They MUST be byte-for-byte identical
// to those in agent/internal/config/embedded.go - if one side changes, the other has
// to change too.
export const AGENT_EMBED_MARKER_START = '\n#--PMAXING-AGENT-EMBEDDED-CONFIG-V2-START--#\n';
export const AGENT_EMBED_MARKER_END = '\n#--PMAXING-AGENT-EMBEDDED-CONFIG-V2-END--#\n';

// The vanilla .exe has the marker string in the compiled code itself. If it does
// not, it is an old binary that will never read the appended key (E-04): better
// to fail before creating an API key that would be orphaned.
export function exeSupportsEmbeddedConfig(exeBytes: ArrayBuffer): boolean {
  const needle = AGENT_EMBED_MARKER_START.trim();
  return new TextDecoder('latin1').decode(exeBytes).includes(needle);
}
