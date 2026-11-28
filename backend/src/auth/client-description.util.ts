// Simple User-Agent reading to describe a device ("Chrome on Windows") in the new
// device alert. Mirrors the frontend parser (lib/userAgent.ts). It does not need
// to be perfect: what it does not recognize stays 'Unknown', and two UAs of the
// same family (only the version changes) count as the same device.

export const UNKNOWN_CLIENT_LABEL = 'Unknown';

export interface ClientDescription {
  browser: string;
  os: string;
}

// Order matters: Edge and Opera also say "Chrome", and Chrome says "Safari".
const BROWSERS: { name: string; pattern: RegExp }[] = [
  { name: 'Edge', pattern: /Edg(e|A|iOS)?\// },
  { name: 'Opera', pattern: /(OPR|Opera)\// },
  { name: 'Samsung Internet', pattern: /SamsungBrowser\// },
  { name: 'Firefox', pattern: /(Firefox|FxiOS)\// },
  { name: 'Chrome', pattern: /(Chrome|CriOS)\// },
  { name: 'Safari', pattern: /Version\/[\d.]+.*Safari\// },
];

const SYSTEMS: { name: string; pattern: RegExp }[] = [
  { name: 'iPadOS', pattern: /iPad/ },
  { name: 'iOS', pattern: /iPhone|iPod/ },
  { name: 'Android', pattern: /Android/ },
  { name: 'Windows', pattern: /Windows/ },
  { name: 'ChromeOS', pattern: /CrOS/ },
  { name: 'macOS', pattern: /Mac OS X|Macintosh/ },
  { name: 'Linux', pattern: /Linux/ },
];

function firstMatch(
  list: { name: string; pattern: RegExp }[],
  userAgent: string,
): string {
  return (
    list.find((entry) => entry.pattern.test(userAgent))?.name ??
    UNKNOWN_CLIENT_LABEL
  );
}

export function describeClient(
  userAgent: string | null | undefined,
): ClientDescription {
  const ua = userAgent ?? '';
  return {
    browser: firstMatch(BROWSERS, ua),
    os: firstMatch(SYSTEMS, ua),
  };
}
