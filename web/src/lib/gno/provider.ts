/**
 * Gno provider helpers built on @gnolang/gno-js-client.
 *
 * The provider is the typed path to the node: it covers render output and
 * expression evaluation with the node's own error types. The raw JSON-RPC
 * client in `client.ts` stays available for the queries the provider does not
 * expose directly.
 */

import { GnoJSONRPCProvider } from '@gnolang/gno-js-client';
import { encodeQueryData } from './client';

export interface RenderRequest {
  method: 'abci_query';
  path: 'vm/qrender';
  data: string;
}

/** Build the qrender target string for a package and optional sub-path. */
export function renderPathFor(pkgPath: string, renderPath = ''): string {
  return `${pkgPath}:${renderPath}`;
}

/** Build the abci_query body for a render call. */
export function buildRenderRequest(pkgPath: string, renderPath = ''): RenderRequest {
  return {
    method: 'abci_query',
    path: 'vm/qrender',
    data: encodeQueryData(renderPathFor(pkgPath, renderPath)),
  };
}

/** Create a typed Gno provider for the configured node. */
export async function createGnoProvider(rpcUrl: string): Promise<GnoJSONRPCProvider> {
  return GnoJSONRPCProvider.create(rpcUrl);
}

/**
 * Read a realm's Render() output through the typed provider. Returns the raw
 * text, or an explanation of why the node refused.
 */
export async function readRealmRender(
  provider: GnoJSONRPCProvider,
  pkgPath: string,
  renderPath = '',
): Promise<{ ok: boolean; text: string; error: string }> {
  try {
    const text = await provider.getRenderOutput(pkgPath, renderPath);
    return { ok: true, text, error: '' };
  } catch (error) {
    const message = (error as Error)?.message ?? 'render failed';
    const codeExecutionDisabled = /allow_code_execution|does not allow over RPC/i.test(message);
    return {
      ok: false,
      text: '',
      error: codeExecutionDisabled
        ? 'this node runs with rpc.allow_code_execution = false, so realm render output is refused over RPC'
        : message,
    };
  }
}
