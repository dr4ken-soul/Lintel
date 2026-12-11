'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { buildGnokeyCommand, buildGnomcpInvocation, gnowebTransactionUrl, pollTransaction } from '@/lib/wallet/receipt';
import { adenaChainId, broadcastAdena, connectAdena, switchAdenaNetwork } from '@/lib/wallet/adena-runtime';
import { Close } from './icons';
import { CountUp } from './count-up';

export interface DialogProps {
  open: boolean;
  title: string;
  description?: string;
  onClose: () => void;
  children?: ReactNode;
}

/**
 * Accessible native modal dialog: focus moves in on open, Escape closes,
 * focus is restored on close, and the background is inert to pointer input.
 */
export function Dialog({ open, title, description, onClose, children }: DialogProps) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const restoreRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    if (open && !node.open) {
      restoreRef.current = document.activeElement as HTMLElement | null;
      node.showModal();
    }
    if (!open && node.open) node.close();
  }, [open]);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const close = () => {
      onClose();
      restoreRef.current?.focus?.();
    };
    node.addEventListener('close', close);
    return () => node.removeEventListener('close', close);
  }, [onClose]);

  return (
    <dialog
      ref={ref}
      aria-label={title}
      className="m-auto w-[calc(100%-2rem)] max-w-[560px] border border-[var(--color-ink)] bg-[var(--color-sheet)] p-6 text-[var(--color-ink)] backdrop:bg-black/55"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className="flex items-start justify-between gap-6">
        <div>
          <h2 className="font-display text-[26px] leading-tight tracking-[-0.01em]">{title}</h2>
          {description ? <p className="mt-2 text-[14px] leading-relaxed text-[var(--color-ink2)]">{description}</p> : null}
        </div>
        <button type="button" onClick={onClose} className="btn btn-ghost min-h-[36px] gap-2 px-3" aria-label="Close dialog">
          <Close className="h-4 w-4" />
          <span>Close</span>
        </button>
      </div>
      {children ? <div className="mt-6">{children}</div> : null}
    </dialog>
  );
}

const TABS = [
  { id: 'adena', label: 'Adena' },
  { id: 'gnokey', label: 'gnokey' },
  { id: 'gnomcp', label: 'gnomcp' },
] as const;

/** The global transaction receipt. Every on-chain action enters here. */
export function ReceiptDialog({ receipt, dispatch, closeReceipt }: {
  receipt: import('@/lib/state/store').ReceiptState;
  dispatch: (action: import('@/lib/state/store').LintelAction) => void;
  closeReceipt: () => void;
}) {
  const action = receipt.action;
  const confirming = receipt.status === 'confirming';
  const busy = ['connecting', 'switching', 'confirming', 'broadcasting', 'polling'].includes(receipt.status);

  async function runAdena() {
    if (!action) return;
    try {
      dispatch({ type: 'receipt/status', payload: { status: 'connecting', error: '', haltReason: '' } });
      const address = await connectAdena();
      dispatch({ type: 'receipt/status', payload: { status: 'connected', address } });
      const chainId = await adenaChainId();
      if (chainId && chainId !== action.network) {
        dispatch({ type: 'receipt/status', payload: { status: 'switching' } });
        await switchAdenaNetwork(action.network);
      }
      dispatch({ type: 'receipt/status', payload: { status: 'ready' } });
      dispatch({ type: 'receipt/status', payload: { status: 'confirming' } });
      const hash = await broadcastAdena(action, address);
      dispatch({ type: 'receipt/status', payload: { status: 'polling', hash } });
      const result = await pollTransaction(hash, { rpcUrl: action.rpcUrl });
      dispatch({
        type: 'receipt/status',
        payload: result.status === 'confirmed'
          ? { status: 'confirmed', hash: result.hash, height: result.height, error: '' }
          : result.status === 'halted'
            ? { status: 'halted', hash, height: result.height, haltReason: result.reason, error: '' }
            : { status: 'error', hash, height: result.height, error: result.reason },
      });
    } catch (error) {
      dispatch({ type: 'receipt/status', payload: { status: 'error', error: (error as Error).message } });
    }
  }

  if (!action) return null;

  return (
    <Dialog
      open={receipt.open}
      title="Transaction receipt"
      description={`${action.kind === 'run' ? 'Run' : 'Call'} ${action.func} on ${action.network}`}
      onClose={confirming ? () => undefined : closeReceipt}
    >
      <div role="tablist" aria-label="Transaction wallet" className="flex gap-4 border-b border-[var(--color-rule)]">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={receipt.tab === tab.id}
            className="pb-3 font-mono text-[11px] uppercase tracking-[0.16em]"
            onClick={() => dispatch({ type: 'receipt/tab', payload: tab.id })}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <dl className="mt-5 grid gap-3 text-[13px] sm:grid-cols-2">
        <div><dt className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Network</dt><dd className="ledger-mono mt-1">{action.network}</dd></div>
        <div><dt className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Package</dt><dd className="ledger-mono mt-1 break-all">{action.pkgPath}</dd></div>
        <div><dt className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Gas</dt><dd className="ledger-mono mt-1">{action.gasFee} · {action.gasWanted}</dd></div>
        <div><dt className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Deposit</dt><dd className="ledger-mono mt-1">{action.deposit}</dd></div>
      </dl>

      {receipt.tab === 'adena' ? (
        <div className="mt-6">
          <button type="button" className="btn" onClick={() => void runAdena()} disabled={busy || receipt.status === 'confirmed'}>
            {receipt.status === 'confirmed' ? 'Confirmed' : busy ? 'Waiting for Adena…' : 'Connect, confirm and broadcast'}
          </button>
          {confirming ? (
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <p className="text-[13px] text-[var(--color-ink2)]">Confirm the request in Adena. Escape is held until Adena answers.</p>
              <button type="button" className="btn btn-ghost min-h-[36px] px-4" onClick={closeReceipt}>Cancel wait</button>
            </div>
          ) : null}
          {receipt.status === 'polling' ? <p className="mt-3 text-[13px] text-[var(--color-ink2)]">Polling the transaction every 2 seconds for up to 30 seconds…</p> : null}
        </div>
      ) : null}

      {receipt.tab === 'gnokey' ? (
        <div className="mt-6">
          <p className="text-[13px] leading-relaxed text-[var(--color-ink2)]">Run this exact command with a funded key:</p>
          <pre className="ledger-mono mt-3 overflow-x-auto border border-[var(--color-rule)] bg-[var(--color-paper)] p-4 text-[12px] leading-relaxed">{buildGnokeyCommand(action, '<keyname>')}</pre>
        </div>
      ) : null}

      {receipt.tab === 'gnomcp' ? (
        <div className="mt-6">
          <p className="text-[13px] leading-relaxed text-[var(--color-ink2)]">Invoke this exact MCP tool request:</p>
          <pre className="ledger-mono mt-3 overflow-x-auto border border-[var(--color-rule)] bg-[var(--color-paper)] p-4 text-[12px] leading-relaxed">{buildGnomcpInvocation(action)}</pre>
        </div>
      ) : null}

      {receipt.error ? <p role="alert" className="mt-5 border-l-2 border-[var(--color-halt)] pl-4 text-[13px]">{receipt.error}</p> : null}
      {receipt.haltReason ? <p role="alert" className="mt-5 border-l-2 border-[var(--color-halt)] pl-4 text-[13px]">{receipt.haltReason}</p> : null}
      {receipt.status === 'confirmed' ? (
        <div className="mt-5 border border-[var(--color-rule)] p-4" data-testid="receipt-confirmed">
          <p className="stamp stamp-allowed">Confirmed</p>
          <p className="ledger-mono mt-3 text-[12px] break-all">{receipt.hash}</p>
          <p className="mt-2 text-[13px]">Block <CountUp value={receipt.height} /></p>
          <a className="ledger-mono mt-2 inline-block text-[12px] underline" href={gnowebTransactionUrl(receipt.hash, action.gnowebUrl)} target="_blank" rel="noreferrer">View on gnoweb</a>
        </div>
      ) : null}
    </Dialog>
  );
}
