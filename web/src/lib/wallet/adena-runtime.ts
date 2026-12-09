/** Browser-only Adena extension runtime used by the global receipt dialog. */

import type { ReceiptAction } from './receipt';

export interface AdenaNetwork {
  chainId?: string;
  [key: string]: unknown;
}

export interface AdenaAccountResponse {
  status?: string;
  message?: string;
  data?: { address?: string; chainId?: string };
}

export interface AdenaContractResponse {
  status?: string;
  message?: string;
  data?: { hash?: string; txhash?: string; height?: string } | null;
}

export interface AdenaExtension {
  AddEstablish?: () => Promise<unknown>;
  GetAccount?: () => Promise<AdenaAccountResponse>;
  GetNetwork?: () => Promise<{ status?: string; message?: string; data?: AdenaNetwork }>;
  SwitchNetwork?: (params: { chainId: string }) => Promise<unknown>;
  DoContract?: (params: {
    messages: unknown[];
    gasFee: number;
    gasWanted: number;
  }) => Promise<AdenaContractResponse>;
}

export function adenaExtension(): AdenaExtension | null {
  if (typeof window === 'undefined') return null;
  const extension = (window as unknown as { adena?: AdenaExtension }).adena;
  return extension ?? null;
}

export async function connectAdena(): Promise<string> {
  const extension = adenaExtension();
  if (!extension) throw new Error('the Adena extension is not installed in this browser');
  if (extension.AddEstablish) await extension.AddEstablish();
  const account = await extension.GetAccount?.();
  const address = account?.data?.address ?? '';
  if (!address) throw new Error(account?.message ?? 'the wallet did not return an account');
  return address;
}

export async function adenaChainId(): Promise<string> {
  const extension = adenaExtension();
  const network = await extension?.GetNetwork?.();
  return network?.data?.chainId ?? '';
}

export async function switchAdenaNetwork(chainId: string): Promise<void> {
  const extension = adenaExtension();
  if (!extension?.SwitchNetwork) throw new Error('the Adena extension cannot switch networks');
  await extension.SwitchNetwork({ chainId });
}

/** The extension message body for /vm.m_call or /vm.m_run. */
export function adenaMessage(action: ReceiptAction, caller: string): unknown {
  const value = {
    caller,
    send: action.deposit,
    max_deposit: action.deposit,
    pkg_path: action.pkgPath,
    func: action.func,
    args: action.args,
  };
  return { type: action.kind === 'run' ? '/vm.m_run' : '/vm.m_call', value };
}

/** Ask Adena to sign, confirm and broadcast the action. */
export async function broadcastAdena(action: ReceiptAction, caller: string): Promise<string> {
  const extension = adenaExtension();
  if (!extension?.DoContract) throw new Error('the Adena extension cannot broadcast contracts');
  const response = await extension.DoContract({
    messages: [adenaMessage(action, caller)],
    gasFee: Number.parseInt(action.gasFee, 10),
    gasWanted: action.gasWanted,
  });
  if (response?.status && response.status !== 'success') {
    throw new Error(response.message ?? 'the wallet refused the transaction');
  }
  const hash = response?.data?.hash ?? response?.data?.txhash ?? '';
  if (!hash) throw new Error(response?.message ?? 'the wallet broadcast no transaction hash');
  return hash;
}
