"use client";

import { useState } from 'react';
import { scanRealmPath } from '@/lib/onyx/actions';
import type { RealmScan } from '@/lib/inspect/scan';
import { AlertTriangle, ArrowRight, Plug, Scan, Terminal } from './icons';

/**
 * The realm inspector.
 *
 * Any Onyx realm path can be scanned. The scan itself runs on the server
 * against the node: vm/qfuncs for the exported functions, vm/qfile for the
 * file list and the exact bytes of every file. The hashes are computed from
 * those bytes, so they are the hashes of what the chain actually serves.
 */
export function RealmInspector({ defaultPath }: { defaultPath: string }) {
  const [path, setPath] = useState(defaultPath);
  const [scan, setScan] = useState<RealmScan | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState('');

  async function run(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setScan(null);
    setSelected('');
    try {
      const result = await scanRealmPath(path.trim());
      setScan(result.scan);
      if (result.scan.files.length > 0) setSelected(result.scan.files[0]?.name ?? '');
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const file = scan?.files.find((entry) => entry.name === selected) ?? null;

  return (
    <section className="sheet p-6" aria-label="Realm inspector">
      <h2 className="font-display text-[24px] tracking-[-0.04em]">Scan a realm</h2>
      <p className="mt-2 text-[14px] leading-relaxed text-[var(--color-ink2)]">
        The scan reads the realm over the public RPC: exported functions from vm/qfuncs, the file
        list and the exact source of every file from vm/qfile. No result is cached and none is
        simulated.
      </p>

      <form className="mt-6 flex flex-wrap items-end gap-3" onSubmit={(event) => void run(event)}>
        <label className="block min-w-[280px] flex-1">
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">
            Realm path
          </span>
          <input
            className="field mt-2"
            value={path}
            onChange={(event) => setPath(event.target.value)}
            name="realm"
            placeholder="gno.land/r/demo/boards"
            required
          />
        </label>
        <button type="submit" className="btn" disabled={busy} data-testid="inspect-scan">
          <Scan className="h-4 w-4" />
          {busy ? 'Scanning…' : 'Scan realm'}
        </button>
      </form>

      {error ? (
        <p role="alert" className="mt-5 flex items-start gap-2 border-l-2 border-[var(--color-warn)] pl-4 text-[14px] leading-relaxed">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          {error}
        </p>
      ) : null}

      {scan && !scan.ok ? (
        <p role="status" className="mt-5 border-l-2 border-[var(--color-warn)] pl-4 text-[14px] leading-relaxed">
          {scan.error}
          {scan.code ? ` (${scan.code})` : ''}
        </p>
      ) : null}

      {scan && scan.ok ? (
        <div className="mt-8 space-y-8">
          <div>
            <p className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">
              <Terminal className="h-4 w-4" />
              Exported functions ({scan.functions.length})
            </p>
            {scan.functions.length === 0 ? (
              <p className="mt-2 text-[14px] text-[var(--color-ink2)]">
                This realm exports no function the node reports.
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-[var(--color-rule)]">
                {scan.functions.map((fn) => (
                  <li key={fn.name} className="flex flex-wrap items-baseline gap-3 py-2">
                    <span className="ledger-mono text-[13px]">{fn.name}</span>
                    <span className="ledger-mono text-[12px] text-[var(--color-ink2)]">
                      {fn.params.map((param) => `${param.name} ${param.type}`.trim()).join(', ')}
                    </span>
                    {fn.crossing ? <span className="stamp stamp-live">crossing</span> : null}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">
              Files ({scan.files.length})
            </p>
            {scan.files.length === 0 ? (
              <p className="mt-2 text-[14px] text-[var(--color-ink2)]">
                The node served no file for this package.
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-[var(--color-rule)]">
                {scan.files.map((entry) => (
                  <li key={entry.name} className="flex flex-wrap items-center justify-between gap-3 py-2">
                    <button
                      type="button"
                      className="ledger-mono text-[13px] underline underline-offset-4"
                      onClick={() => setSelected(entry.name)}
                    >
                      {entry.name}
                    </button>
                    <span className="ledger-mono text-[12px] text-[var(--color-ink2)]">
                      {entry.bytes} bytes · sha256 {entry.sha256.slice(0, 16)}…
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {file ? (
            <div data-testid="inspect-source">
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">
                  Exact source
                </p>
                <p className="ledger-mono text-[12px] text-[var(--color-ink2)]">
                  {file.name} · sha256 {file.sha256}
                </p>
              </div>
              <pre className="mt-3 max-h-[420px] overflow-auto border border-[var(--color-rule)] bg-[var(--color-paper)] p-4 text-[12px] leading-relaxed">
                {file.source}
              </pre>
            </div>
          ) : null}

          <div>
            <p className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">
              <Plug className="h-4 w-4" />
              Crossing matrix ({scan.edges.length})
            </p>
            <p className="mt-2 text-[13px] leading-relaxed text-[var(--color-ink2)]">
              A heuristic read of the source: which function calls into which other realm.
            </p>
            {scan.edges.length === 0 ? (
              <p className="mt-3 text-[14px] text-[var(--color-ink2)]">
                No cross-realm call was found in the scanned source.
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-[var(--color-rule)]">
                {scan.edges.map((edge, index) => (
                  <li key={`${edge.file}-${edge.caller}-${index}`} className="flex flex-wrap items-baseline gap-3 py-2">
                    <span className="ledger-mono text-[13px]">{edge.caller}</span>
                    <span className="ledger-mono text-[12px] text-[var(--color-ink2)]">{edge.file}</span>
                    <span className="ledger-mono flex items-center gap-2 text-[13px]">
                      <ArrowRight className="h-3.5 w-3.5" />
                      {edge.targetRealm}.{edge.targetFunction}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : null}
    </section>
  );
}
