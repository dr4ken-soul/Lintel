/**
 * Application state for the Lintel web app.
 *
 * The reducer is pure so it can be unit tested without React. The provider in
 * `state-provider.tsx` wires it to React and to the routes.
 */

export type NetworkState = 'unknown' | 'live' | 'offline';

export interface NetworkStatus {
  state: NetworkState;
  blockHeight: number;
  chainId: string;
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

export interface LintelState {
  selectedStatuteId: string;
  network: NetworkStatus;
  wallet: WalletStatus;
  dialog: DialogState;
  lastReceiptId: string;
}

export const initialState: LintelState = {
  selectedStatuteId: '',
  network: {
    state: 'unknown',
    blockHeight: 0,
    chainId: '',
    realmPackage: '',
    codeExecutionDisabled: false,
  },
  wallet: { connected: false, address: '', error: '' },
  dialog: { open: false, title: '', description: '' },
  lastReceiptId: '',
};

export interface NetworkStatusPayload {
  state: NetworkState;
  blockHeight: number;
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
          blockHeight: action.payload.blockHeight || state.network.blockHeight,
          chainId: action.payload.chainId || state.network.chainId,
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
    case 'receipt/select':
      return { ...state, lastReceiptId: action.payload };
    default:
      return state;
  }
}
