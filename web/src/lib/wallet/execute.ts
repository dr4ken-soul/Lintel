/**
 * On-chain execution through the connected wallet.
 *
 * The browser never holds a key: the crossing is signed by the wallet
 * extension and broadcast by it. When the extension or the SDK is missing,
 * the failure is reported verbatim — no transaction hash is invented.
 */

export interface ExecuteInput {
  policyPackage: string;
  action: string;
  recipient: string;
  amount: number;
  memo: string;
  clauseId: string;
}

export interface ExecuteResult {
  ok: boolean;
  txHash: string;
  error: string;
}

/**
 * Ask the wallet to sign and broadcast a MsgCall to the policy realm.
 *
 * The realm judges the crossing itself; the wallet only carries the call.
 */
export async function executeCrossing(input: ExecuteInput): Promise<ExecuteResult> {
  try {
    if (typeof window === 'undefined' || !('adena' in window)) {
      return {
        ok: false,
        txHash: '',
        error: 'the Adena extension is not installed in this browser',
      };
    }

    const [{ AdenaSDK, TransactionBuilder, makeMsgCallMessage }, { MsgCall }] = await Promise.all([
      import('@adena-wallet/sdk'),
      import('@gnolang/gno-js-client'),
    ]);

    const sdk = AdenaSDK.createAdenaWallet({ isSession: false });
    await sdk.connectWallet();
    const account = (await sdk.getAccount()) as { data?: { address?: string } };
    const caller = account?.data?.address ?? '';

    const message = makeMsgCallMessage(
      MsgCall.create({
        caller,
        send: '',
        max_deposit: '',
        pkg_path: input.policyPackage,
        func: 'CheckAndRecord',
        args: [input.action, input.recipient, String(input.amount), input.clauseId],
      }),
    );

    const tx = TransactionBuilder.create()
      .messages(message)
      .fee(4000, 'ugnot')
      .gasWanted(4000000)
      .memo(input.memo)
      .build();

    const response = (await sdk.broadcastTransaction({ tx })) as {
      status?: string;
      message?: string;
      data?: { hash?: string };
    };
    if (response?.status && response.status !== 'success') {
      return {
        ok: false,
        txHash: '',
        error: response.message ?? 'the wallet refused the transaction',
      };
    }
    const hash = response?.data?.hash ?? '';
    if (!hash) {
      return {
        ok: false,
        txHash: '',
        error: response?.message ?? 'the wallet broadcast no transaction hash',
      };
    }
    return { ok: true, txHash: hash, error: '' };
  } catch (error) {
    return { ok: false, txHash: '', error: (error as Error).message };
  }
}
