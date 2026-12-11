/** Application state for the Lintel web app.
 *
 * The reducer is pure so it can be unit tested without React. The provider in
 * `state-provider.tsx` wires it to React and to the routes.
 */

import type { ReceiptAction } from '../wallet/receipt';

export type NetworkState = 'unknown' | 'live' | 'offline';

export interface NetworkStatus {
  state: NetworkState;
  /** The last live height, or undefined before the first successful reading. */
  blockHeight: number | undefined;
  chainId: string;
  /** True when the latest reading is offline and the last live value is stale. */
  stale: boolean;
  /** Policy realm path reported by the node probe, when known. */
  realmPackage: string;
  /** True when the node refuses realm code execution over RPC. */
  codeExecutionDisabled: boolean;
}

export interface WalletStatus {
  connected: boolean;
  address: string;
  error: string;
}

export interface DialogState {
  open: boolean;
  title: string;
  description: string;
}

export type ReceiptTab = 'adena' | 'gnokey' | 'gnomcp';
export type ReceiptStatus =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'switching'
  | 'ready'
  | 'confirming'
  | 'broadcasting'
  | 'polling'
  | 'confirmed'
  | 'halted'
  | 'error';

export interface ReceiptState {
  open: boolean;
  action: ReceiptAction | null;
  tab: ReceiptTab;
  status: ReceiptStatus;
  address: string;
  hash: string;
  height: number;
  error: string;
  haltReason: string;
}

export interface LintelState {
  selectedStatuteId: string;
  network: NetworkStatus;
  wallet: WalletStatus;
  dialog: DialogState;
  receipt: ReceiptState;
  lastReceiptId: string;
}

export const initialState: LintelState = {
  selectedStatuteId: '',
  network: {
    state: 'unknown',
    blockHeight: undefined,
    chainId: '',
    stale: false,
    realmPackage: '',
    codeExecutionDisabled: false,
  },
  wallet: { connected: false, address: '', error: '' },
  dialog: { open: false, title: '', description: '' },
  receipt: {
    open: false,
    action: null,
    tab: 'adena',
    status: 'idle',
    address: '',
    hash: '',
    height: 0,
    error: '',
    haltReason: '',
  },
  lastReceiptId: '',
};

export interface NetworkStatusPayload {
  state: NetworkState;
  blockHeight: number | undefined;
  chainId: string;
  realmPackage?: string;
  codeExecutionDisabled?: boolean;
}

export type LintelAction =
  | { type: 'statute/select'; payload: string }
  | { type: 'network/status'; payload: NetworkStatusPayload }
  | { type: 'wallet/status'; payload: WalletStatus }
  | { type: 'dialog/open'; payload: { title: string; description?: string } }
  | { type: 'dialog/close' }
  | { type: 'receipt/open'; payload: { action: ReceiptAction; tab?: ReceiptTab } }
  | { type: 'receipt/tab'; payload: ReceiptTab }
  | {
      type: 'receipt/status';
      payload: Partial<Omit<ReceiptState, 'open' | 'action'>>;
    }
  | { type: 'receipt/close' }
  | { type: 'receipt/select'; payload: string };

export function stateReducer(state: LintelState, action: LintelAction): LintelState {
  switch (action.type) {
    case 'statute/select':
      return { ...state, selectedStatuteId: action.payload };
    case 'network/status':
      return {
        ...state,
        network: {
          state: action.payload.state,
          // Keep the last known height so the header does not blink to zero
          // while the node is briefly unreachable.
          blockHeight:
            action.payload.blockHeight !== undefined
              ? action.payload.blockHeight
              : state.network.blockHeight,
          chainId: action.payload.chainId || state.network.chainId,
          stale: action.payload.state === 'offline',
          realmPackage: action.payload.realmPackage || state.network.realmPackage,
          codeExecutionDisabled:
            action.payload.codeExecutionDisabled ?? state.network.codeExecutionDisabled,
        },
      };
    case 'wallet/status':
      return { ...state, wallet: action.payload };
    case 'dialog/open':
      return {
        ...state,
        dialog: {
          open: true,
          title: action.payload.title,
          description: action.payload.description ?? state.dialog.description,
        },
      };
    case 'dialog/close':
      return { ...state, dialog: { open: false, title: '', description: '' } };
    case 'receipt/open':
      return {
        ...state,
        receipt: {
          open: true,
          action: action.payload.action,
          tab: action.payload.tab ?? 'adena',
          status: 'idle',
          address: state.wallet.address,
          hash: '',
          height: 0,
          error: '',
          haltReason: '',
        },
      };
    case 'receipt/tab':
      return { ...state, receipt: { ...state.receipt, tab: action.payload } };
    case 'receipt/status':
      return { ...state, receipt: { ...state.receipt, ...action.payload } };
    case 'receipt/close':
      return { ...state, receipt: { ...initialState.receipt, tab: state.receipt.tab } };
    case 'receipt/select':
      return { ...state, lastReceiptId: action.payload };
    default:
      return state;
  }
}
