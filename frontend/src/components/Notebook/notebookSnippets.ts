// Reference catalog for the Notebook Tools panel
// (NotebookToolsPanel). Each item is a pair (short label shown on the
// button, actual value inserted/copied). Content data, not business
// rules, so they live as simple constants here instead of coming
// from a database table (the Notebook is a personal notebook, this
// is the equivalent of a "symbol keyboard", not an entity of the
// app domain).

export interface SnippetItem {
  /** Short text shown on the button. */
  label: string;
  /** Text actually inserted/copied when the button is used. */
  value: string;
  /** Optional i18n key of the description, shown as title="" (tooltip) on hover. */
  description?: string;
}

export interface SnippetSection {
  id: string;
  /** i18n key of the section title. */
  title: string;
  items: SnippetItem[];
}

const MATH_SYMBOLS: SnippetItem[] = [
  { label: '±', value: '±' },
  { label: '×', value: '×' },
  { label: '÷', value: '÷' },
  { label: '≈', value: '≈', description: 'snippet.approximatelyEqual' },
  { label: '≠', value: '≠', description: 'snippet.notEqual' },
  { label: '≤', value: '≤' },
  { label: '≥', value: '≥' },
  { label: '∞', value: '∞', description: 'snippet.infinity' },
  { label: '√', value: '√', description: 'snippet.squareRoot' },
  { label: '∑', value: '∑', description: 'snippet.sum' },
  { label: '∏', value: '∏', description: 'snippet.product' },
  { label: '∫', value: '∫', description: 'snippet.integral' },
  { label: '∂', value: '∂', description: 'snippet.partialDerivative' },
  { label: 'Δ', value: 'Δ', description: 'snippet.deltaChangeIn' },
  { label: 'π', value: 'π', description: 'snippet.pi' },
  { label: 'θ', value: 'θ', description: 'snippet.theta' },
  { label: 'λ', value: 'λ', description: 'snippet.lambda' },
  { label: 'μ', value: 'μ', description: 'snippet.mu' },
  { label: 'σ', value: 'σ', description: 'snippet.sigma' },
  { label: 'ω', value: 'ω', description: 'snippet.omega' },
  { label: '∈', value: '∈', description: 'snippet.elementOf' },
  { label: '∉', value: '∉', description: 'snippet.notAnElementOf' },
  { label: '∀', value: '∀', description: 'snippet.forAll' },
  { label: '∃', value: '∃', description: 'snippet.thereExists' },
  { label: '→', value: '→', description: 'snippet.arrowImplies' },
  { label: '⇒', value: '⇒', description: 'snippet.implies' },
  { label: '⇔', value: '⇔', description: 'snippet.ifAndOnlyIf' },
  { label: '∅', value: '∅', description: 'snippet.emptySet' },
  { label: '∪', value: '∪', description: 'snippet.union' },
  { label: '∩', value: '∩', description: 'snippet.intersection' },
];

// Abbreviations/commands that show up constantly in networking
// notes (Cisco IOS-style, but most are industry standard). The
// goal is to spare retyping these tokens, not to be a
// CLI simulator.
const NETWORKING_SNIPPETS: SnippetItem[] = [
  { label: 'Gi0/0', value: 'GigabitEthernet0/0' },
  { label: 'Fa0/0', value: 'FastEthernet0/0' },
  { label: 'Se0/0/0', value: 'Serial0/0/0' },
  { label: 'Te0/0', value: 'TenGigabitEthernet0/0' },
  { label: 'Lo0', value: 'Loopback0' },
  { label: 'Po1', value: 'Port-channel1', description: 'snippet.etherchannelLogicalInterface' },
  { label: 'VLAN', value: 'VLAN ' },
  { label: 'SVI', value: 'SVI (Switch Virtual Interface)' },
  { label: 'Trunk', value: 'Trunk' },
  { label: 'Access port', value: 'Access port' },
  { label: 'ACL', value: 'ACL (Access Control List)' },
  { label: 'NAT', value: 'NAT (Network Address Translation)' },
  { label: 'PAT', value: 'PAT (Port Address Translation)' },
  { label: 'DHCP', value: 'DHCP' },
  { label: 'DNS', value: 'DNS' },
  { label: 'OSPF', value: 'OSPF' },
  { label: 'EIGRP', value: 'EIGRP' },
  { label: 'BGP', value: 'BGP' },
  { label: 'STP', value: 'STP (Spanning Tree Protocol)' },
  { label: 'HSRP', value: 'HSRP (Hot Standby Router Protocol)' },
  { label: 'VRRP', value: 'VRRP (Virtual Router Redundancy Protocol)' },
  { label: 'DMZ', value: 'DMZ (Demilitarized Zone)' },
  { label: 'WAN', value: 'WAN' },
  { label: 'LAN', value: 'LAN' },
  { label: 'MAC', value: 'MAC address' },
  { label: 'ARP', value: 'ARP' },
  { label: 'TTL', value: 'TTL' },
  { label: 'MTU', value: 'MTU' },
  { label: '/16', value: '/16' },
  { label: '/24', value: '/24' },
  { label: '/28', value: '/28' },
  { label: '/30', value: '/30' },
  { label: '::/64', value: '::/64', description: 'snippet.ipv6Prefix' },
  { label: 'show run', value: 'show running-config' },
  { label: 'ping', value: 'ping ' },
  { label: 'traceroute', value: 'traceroute ' },
  { label: '↔', value: '↔', description: 'snippet.linkBetweenTwoDevices' },
  { label: '→', value: '→', description: 'snippet.trafficDirection' },
  { label: '[Router]', value: '[Router]' },
  { label: '[Switch]', value: '[Switch]' },
  { label: '[Firewall]', value: '[Firewall]' },
  { label: '[Server]', value: '[Server]' },
  { label: '[PC]', value: '[PC]' },
  { label: '[Cloud]', value: '[Cloud]' },
  { label: '[AP]', value: '[AP]', description: 'snippet.wirelessAccessPoint' },
];

const PROGRAMMING_SNIPPETS: SnippetItem[] = [
  { label: '=>', value: '=>' },
  { label: '->', value: '->' },
  { label: '===', value: '===' },
  { label: '!==', value: '!==' },
  { label: '&&', value: '&&' },
  { label: '||', value: '||' },
  { label: '??', value: '??', description: 'snippet.nullishCoalescing' },
  { label: '?.', value: '?.', description: 'snippet.optionalChaining' },
  { label: '<=', value: '<=' },
  { label: '>=', value: '>=' },
  { label: '{}', value: '{}' },
  { label: '[]', value: '[]' },
  { label: '<>', value: '<>' },
  { label: '//', value: '//' },
  { label: '/* */', value: '/*  */' },
  { label: 'O(n)', value: 'O(n)' },
  { label: 'O(log n)', value: 'O(log n)' },
  { label: 'O(n²)', value: 'O(n²)' },
];

export const SNIPPET_SECTIONS: SnippetSection[] = [
  { id: 'math', title: 'snippet.sectionMath', items: MATH_SYMBOLS },
  { id: 'networking', title: 'snippet.sectionNetworking', items: NETWORKING_SNIPPETS },
  { id: 'programming', title: 'snippet.sectionProgramming', items: PROGRAMMING_SNIPPETS },
];

// Markdown table templates, inserted as plain text inside
// textContent (the same field that already holds the rest of the entry), without
// requiring any schema/backend change. `cols`/`rows` only define the
// generated empty grid; the user writes the content over it.
export function buildMarkdownTable(rows: number, cols: number): string {
  const safeCols = Math.min(Math.max(cols, 1), 10);
  const safeRows = Math.min(Math.max(rows, 1), 20);

  const header = `| ${Array.from({ length: safeCols }, (_, i) => `Column ${i + 1}`).join(' | ')} |`;
  const divider = `| ${Array.from({ length: safeCols }, () => '---').join(' | ')} |`;
  const bodyRows = Array.from(
    { length: safeRows },
    () => `| ${Array.from({ length: safeCols }, () => ' ').join(' | ')} |`,
  );

  return ['', header, divider, ...bodyRows, ''].join('\n');
}

export const TABLE_PRESETS: { label: string; rows: number; cols: number }[] = [
  { label: '2 x 2', rows: 2, cols: 2 },
  { label: '3 x 3', rows: 3, cols: 3 },
  { label: '4 x 3', rows: 4, cols: 3 },
];
