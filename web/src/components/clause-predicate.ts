/**
 * Deterministic clause rendering.
 *
 * The composer receives a clause specification from the compiler (kind,
 * parameter, reason). Everything in this file is a pure function of that
 * specification: the same clause always renders the same rule text, the same
 * predicate source, the same realm parameters and the same realm call, on
 * every machine. Nothing here invents chain state.
 */

export interface ClauseDraft {
  id: string;
  kind: string;
  param: string;
  enabled?: boolean;
  reason?: string;
}

const AMOUNT_RE = /^(\d+)(?:ugnot)?$/i;
const WINDOW_RE = /(\d+)[^\d]*(\d+)\s*s/i;

function amountLiteral(param: string): string | null {
  const match = AMOUNT_RE.exec(param.trim());
  return match?.[1] ?? null;
}

function targets(param: string): string[] {
  return param
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part !== '');
}

/** The plain-language rule a clause kind states, given its parameters. */
export function ruleText(kind: string, param: string): string {
  const value = (param ?? '').trim();
  switch (kind) {
    case 'MaxSingleOutflow':
      return `No single crossing may move more than ${value || 'the configured cap'}.`;
    case 'ReserveFloor':
      return `A crossing may not take the balance below ${value || 'the configured floor'}.`;
    case 'RecipientAllowlist':
      return `Only ${value || 'the listed recipients'} may be paid.`;
    case 'RealmHopAllowlist':
      return `Only ${value || 'the listed realms'} may cross the gate.`;
    case 'FunctionBlocklist':
      return `The functions ${value || 'on the blocklist'} may not be called.`;
    case 'WindowCap':
      return `At most ${value || 'the configured count'} may cross inside the window.`;
    case 'CircuitBreaker':
      return 'Every crossing is refused while the circuit breaker is tripped.';
    default:
      return `Clause kind ${kind}.`;
  }
}

/** The realm arguments that register the clause, in call order. */
export function paramsFor(kind: string, param: string): string[] {
  const value = (param ?? '').trim();
  switch (kind) {
    case 'MaxSingleOutflow':
    case 'ReserveFloor':
      return value ? [value] : [];
    case 'RecipientAllowlist':
    case 'RealmHopAllowlist':
    case 'FunctionBlocklist':
      return targets(value);
    case 'WindowCap': {
      const match = WINDOW_RE.exec(value);
      if (!match) return value ? [value] : [];
      const [, count, seconds] = match;
      return count && seconds ? [count, seconds] : [];
    }
    case 'CircuitBreaker':
      return [];
    default:
      return value ? [value] : [];
  }
}

/** Render the predicate the realm evaluates for a clause kind. */
export function predicateSource(clause: ClauseDraft): string {
  const param = (clause.param ?? '').trim();

  switch (clause.kind) {
    case 'MaxSingleOutflow': {
      const amount = amountLiteral(param);
      if (!amount) return `// MaxSingleOutflow needs one amount, got "${param}"`;
      return ['func MaxSingleOutflow(amount int64) bool {', `\treturn amount <= ${amount}`, '}'].join('\n');
    }
    case 'ReserveFloor': {
      const floor = amountLiteral(param);
      if (!floor) return `// ReserveFloor needs one amount, got "${param}"`;
      return [
        'func ReserveFloor(balance int64, amount int64) bool {',
        `\treturn balance-amount >= ${floor}`,
        '}',
      ].join('\n');
    }
    case 'RecipientAllowlist': {
      const list = targets(param);
      if (list.length === 0) return `// RecipientAllowlist needs at least one recipient, got "${param}"`;
      return [
        'func RecipientAllowlist(recipient string) bool {',
        '\tswitch recipient {',
        `\tcase ${list.map((target) => `"${target}"`).join(', ')}:`,
        '\t\treturn true',
        '\t}',
        '\treturn false',
        '}',
      ].join('\n');
    }
    case 'RealmHopAllowlist': {
      const list = targets(param);
      if (list.length === 0) return `// RealmHopAllowlist needs at least one realm, got "${param}"`;
      return [
        'func RealmHopAllowlist(callerRealm string) bool {',
        '\tswitch callerRealm {',
        `\tcase ${list.map((target) => `"${target}"`).join(', ')}:`,
        '\t\treturn true',
        '\t}',
        '\treturn false',
        '}',
      ].join('\n');
    }
    case 'FunctionBlocklist': {
      const list = targets(param);
      if (list.length === 0) return `// FunctionBlocklist needs at least one function, got "${param}"`;
      return [
        'func FunctionBlocklist(action string) bool {',
        `\treturn action != ${list.map((target) => `"${target}"`).join(' && action != ')}`,
        '}',
      ].join('\n');
    }
    case 'WindowCap': {
      const match = WINDOW_RE.exec(param);
      const count = match ? match[1] : null;
      const seconds = match ? match[2] : null;
      if (!count || !seconds) return `// WindowCap needs a count and a window, got "${param}"`;
      return [
        'func WindowCap(crossingsInWindow int64) bool {',
        `\treturn crossingsInWindow < ${count}`,
        '}',
        `// window length: ${seconds}s`,
      ].join('\n');
    }
    case 'CircuitBreaker':
      return ['func CircuitBreaker(breakerTripped bool) bool {', '\treturn !breakerTripped', '}'].join('\n');
    default:
      return `// unknown clause kind "${clause.kind}"`;
  }
}

/** The realm call that registers the clause on chain. */
export function registrationCall(realm: string, clause: ClauseDraft): string {
  const args = paramsFor(clause.kind, clause.param ?? '').map((value) => `"${value}"`);
  return `RegisterClause("${clause.id}", "${clause.kind}"${args.length ? `, ${args.join(', ')}` : ''})`;
}
