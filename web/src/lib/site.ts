import {
  encodeStatutePermalink,
  STATUTE_PERMALINK_VERSION,
  type StatutePermalinkPayload,
} from './perm';

export interface NavItem {
  href: string;
  label: string;
  short: string;
}

export const NAV_ITEMS: NavItem[] = [
  { href: '/', label: 'Overview', short: 'Home' },
  { href: '/vault', label: 'Vault', short: 'Vault' },
  { href: '/inspect', label: 'Inspect', short: 'Inspect' },
  { href: '/integrate', label: 'Integrate', short: 'Build' },
];

export interface StatuteSummary {
  slug: string;
  name: string;
  kind: string;
  param: string;
  summary: string;
  haltCode: string;
  /** The deterministic predicate the clause kind evaluates. */
  predicate: string;
  /** The parameters the clause kind takes, in order. */
  params: string[];
}

/** Reference clauses used to explain the product. They are not live registrations. */
export const STATUTES: StatuteSummary[] = [
  {
    slug: 'single-outflow-cap',
    name: 'Single Outflow Cap',
    kind: 'MaxSingleOutflow',
    param: '1000000ugnot',
    summary: 'No single agent action may move more than 1 GNOT out of the treasury in one crossing.',
    haltCode: 'MAX_SINGLE_OUTFLOW_EXCEEDED',
    predicate: 'amount <= 1000000ugnot',
    params: ['1000000ugnot'],
  },
  {
    slug: 'recipient-allowlist',
    name: 'Recipient Allowlist',
    kind: 'RecipientAllowlist',
    param: 'gno.land/r/deployer/treasury',
    summary: 'Only listed recipients may be paid. Anything else is refused at the crossing.',
    haltCode: 'UNLISTED_RECIPIENT',
    predicate: 'recipient in allowlist',
    params: ['gno.land/r/deployer/treasury'],
  },
  {
    slug: 'window-rate-cap',
    name: 'Window Rate Cap',
    kind: 'WindowCap',
    param: '3 crossings / 60s',
    summary: 'At most three crossings are allowed inside any sixty second window.',
    haltCode: 'WINDOW_CAP_EXCEEDED',
    predicate: 'crossings in window <= 3',
    params: ['3', '60'],
  },
];

export function findStatute(slug: string): StatuteSummary | undefined {
  return STATUTES.find((statute) => statute.slug === slug);
}

/** The v1 permalink document for a static statute. */
export function statutePayload(statute: StatuteSummary): StatutePermalinkPayload {
  return {
    v: STATUTE_PERMALINK_VERSION,
    id: statute.slug,
    kind: statute.kind,
    rule: statute.summary,
    predicate: statute.predicate,
    params: statute.params,
  };
}

/** The permalink token of a static statute. */
export function statutePermalink(statute: StatuteSummary): string {
  return encodeStatutePermalink(statutePayload(statute));
}

/** The permalink path of a static statute. */
export function statutePath(statute: StatuteSummary): string {
  return `/s/${statutePermalink(statute)}`;
}
