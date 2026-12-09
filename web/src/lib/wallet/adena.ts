/**
 * Adena wallet helpers.
 *
 * The wallet is a browser extension: the SDK only runs client-side, and every
 * helper here is pure so it can be unit tested without a browser.
 */

export interface AdenaAccountLike {
  data?: { address?: string; [key: string]: unknown };
  [key: string]: unknown;
}

/** Read the address out of an Adena account response. */
export function accountAddressFromResponse(response: AdenaAccountLike | null | undefined): string {
  if (!response || typeof response !== 'object') return '';
  const data = response.data;
  if (!data || typeof data !== 'object') return '';
  const address = data.address;
  return typeof address === 'string' ? address : '';
}

/** Map an Adena account response onto the app's wallet state. */
export function walletStatusFromAccount(response: AdenaAccountLike | null | undefined): {
  connected: boolean;
  address: string;
  error: string;
} {
  const address = accountAddressFromResponse(response);
  return { connected: address !== '', address, error: '' };
}

/**
 * True when the page is running in a browser that has the Adena extension
 * injected. Used to hide the connect button rather than fail on click.
 */
export function hasAdenaExtension(): boolean {
  return typeof window !== 'undefined' && 'adena' in window;
}
