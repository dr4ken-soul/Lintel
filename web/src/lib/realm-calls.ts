/** Exact qeval call shapes for the live policy and treasury realms. */

/** Escape a string for a Gno string literal in a qeval expression. */
export function gnoString(text: string): string {
  return `"${text
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t')}"`;
}

/** Simulate an action against an agent's registered statute. */
export function buildSimulateCheckExpression(
  targetRealm: string,
  agentAddr: string,
  funcName: string,
  recipient: string,
  amount: number,
  vaultBalanceBefore: number,
): string {
  return `SimulateCheck(${gnoString(targetRealm)},${gnoString(agentAddr)},${gnoString(funcName)},${gnoString(recipient)},${amount},${vaultBalanceBefore})`;
}

/** Simulate an action with an explicit amount already spent in the window. */
export function buildSimulateCheckWithSpentExpression(
  targetRealm: string,
  agentAddr: string,
  funcName: string,
  recipient: string,
  amount: number,
  vaultBalanceBefore: number,
  windowSpent: number,
): string {
  return `SimulateCheckWithSpent(${gnoString(targetRealm)},${gnoString(agentAddr)},${gnoString(funcName)},${gnoString(recipient)},${amount},${vaultBalanceBefore},${windowSpent})`;
}

/** Simulate an action while a candidate clause is under evaluation. */
export function buildSimulateCandidateClauseExpression(
  targetRealm: string,
  agentAddr: string,
  funcName: string,
  recipient: string,
  amount: number,
  vaultBalanceBefore: number,
  windowSpent: number,
): string {
  return `SimulateCandidateClause(${gnoString(targetRealm)},${gnoString(agentAddr)},${gnoString(funcName)},${gnoString(recipient)},${amount},${vaultBalanceBefore},${windowSpent})`;
}

/** Ask the treasury realm for its operational dry-run verdict. */
export function buildDryRunActionExpression(
  agentAddr: string,
  funcName: string,
  recipient: string,
  amount: number,
  argExtra: string,
): string {
  return `DryRunAction(${gnoString(agentAddr)},${gnoString(funcName)},${gnoString(recipient)},${amount},${gnoString(argExtra)})`;
}
