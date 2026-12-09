import { OnyxRpc, OnyxRpcError, RPC_CODE_EXEC_DISABLED } from './client';
import { loadRealmSnapshot, type RealmSnapshot } from './queries';

export const POLICY_PACKAGE = process.env.GNO_POLICY_PACKAGE ?? 'gno.land/r/deployer/lintel';
export const TREASURY_PACKAGE = process.env.GNO_TREASURY_PACKAGE ?? 'gno.land/r/deployer/treasury';
export const PURE_PACKAGE = process.env.GNO_PURE_PACKAGE ?? 'gno.land/p/deployer/lintel';
export const GNOWEB_URL = process.env.GNO_GNOWEB_URL ?? 'https://onyx.testnets.gno.land';

export interface RealmView extends RealmSnapshot {
  nodeStatus: {
    state: 'live' | 'offline';
    chainId: string;
    blockHeight: number;
    message: string;
  };
  policyPackage: string;
  treasuryPackage: string;
  gnowebUrl: string;
}

const EMPTY_SNAPSHOT: RealmSnapshot = {
  statutes: [],
  receipts: [],
  stats: { checks: 0, allowed: 0, halted: 0, breakerTripped: false, windowSeconds: 0 },
  codeExecutionDisabled: false,
  error: '',
};

/**
 * Read the live realm for a server-rendered page. Never throws: the page
 * renders the reason it could not read the chain instead of an empty table
 * that looks like a clean ledger.
 */
export async function loadRealmView(): Promise<RealmView> {
  const rpc = new OnyxRpc({
    rpcUrl: process.env.GNO_RPC_URL ?? 'https://rpc.onyx.testnets.gno.land:443',
    chainId: process.env.GNO_CHAIN_ID ?? 'onyx-1',
  });

  let nodeStatus: RealmView['nodeStatus'] = {
    state: 'offline',
    chainId: '',
    blockHeight: 0,
    message: 'the Onyx node did not answer',
  };

  try {
    const status = await rpc.status();
    const rawHeight = status.sync_info?.latest_block_height;
    const height = rawHeight ? Number(rawHeight) : 0;
    nodeStatus = {
      state: 'live',
      chainId: status.node_info?.network ?? process.env.GNO_CHAIN_ID ?? '',
      blockHeight: Number.isFinite(height) ? height : 0,
      message: 'node reachable',
    };
  } catch (error) {
    nodeStatus = {
      ...nodeStatus,
      message: error instanceof OnyxRpcError ? error.message : (error as Error).message,
    };
  }

  try {
    const snapshot = await loadRealmSnapshot(rpc, POLICY_PACKAGE);
    return { ...snapshot, nodeStatus, policyPackage: POLICY_PACKAGE, treasuryPackage: TREASURY_PACKAGE, gnowebUrl: GNOWEB_URL };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'realm read failed';
    const codeExecutionDisabled = error instanceof OnyxRpcError && error.code === RPC_CODE_EXEC_DISABLED;
    return {
      ...EMPTY_SNAPSHOT,
      codeExecutionDisabled,
      error: message,
      nodeStatus,
      policyPackage: POLICY_PACKAGE,
      treasuryPackage: TREASURY_PACKAGE,
      gnowebUrl: GNOWEB_URL,
    };
  }
}
