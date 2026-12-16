/**
 * Stub enrichment provider (`ENRICH_PROVIDER=stub`, the default; also `hunter` without a key).
 * Its fixtures only cover RESERVED test domains (RFC 2606 `.example`): for any real domain it
 * returns nothing, so the default configuration never invents a contact.
 *
 * It also simulates Hunter `/v2/account` (tanda 27): by default a fresh Free plan (50 searches,
 * none used, reset on the 16th); every lookup with results uses one search, like Hunter. Tests set
 * `quota` (or `accountError`) to exercise the reserve and the prudent mode.
 */
import { EnrichError, type EnrichCandidate, type EnrichProvider, type ProviderAccount } from './types.js';

export const STUB_ENRICH_FIXTURES: Readonly<Record<string, readonly EnrichCandidate[]>> = {
  'conservas-ejemplo.example': [
    {
      email: 'laura.marin@conservas-ejemplo.example',
      firstName: 'Laura',
      lastName: 'Marín',
      position: 'Responsable de Marketing',
      department: 'marketing',
      confidence: 0.91,
      sources: ['https://conservas-ejemplo.example/prensa'],
    },
    {
      email: 'j.soto@conservas-ejemplo.example',
      firstName: 'Javier',
      lastName: 'Soto',
      position: null,
      department: null,
      confidence: 0.52,
      sources: [],
    },
  ],
  'poco-fiable.example': [
    { email: 'pedro@poco-fiable.example', firstName: 'Pedro', lastName: null, position: 'Director comercial', department: 'sales', confidence: 0.55, sources: [] },
  ],
};

export const STUB_DEFAULT_QUOTA: ProviderAccount = { resetDate: '2027-01-16', searches: { used: 0, available: 50, remaining: 50 } };

export class StubEnrichProvider implements EnrichProvider {
  readonly name = 'stub';
  readonly calls: string[] = [];
  /** `/account` calls (free). */
  accountCalls = 0;
  /** Simulated quota; null = the account cannot be read (prudent mode). */
  quota: ProviderAccount | null;
  accountError: EnrichError | null = null;

  constructor(
    private readonly fixtures: Readonly<Record<string, readonly EnrichCandidate[]>> = STUB_ENRICH_FIXTURES,
    quota: ProviderAccount | null = STUB_DEFAULT_QUOTA,
  ) {
    this.quota = quota ? { resetDate: quota.resetDate, searches: { ...quota.searches } } : null;
  }

  async lookup(domain: string): Promise<EnrichCandidate[]> {
    this.calls.push(domain);
    const out = (this.fixtures[domain.toLowerCase()] ?? []).map((c) => ({ ...c, sources: [...c.sources] }));
    if (out.length > 0 && this.quota) {
      this.quota.searches.used += 1;
      this.quota.searches.remaining = Math.max(0, this.quota.searches.remaining - 1);
    }
    return out;
  }

  async account(): Promise<ProviderAccount> {
    this.accountCalls += 1;
    if (this.accountError) throw this.accountError;
    if (!this.quota) throw new EnrichError('ENRICH_ACCOUNT_UNAVAILABLE', 'stub: cuenta no disponible');
    return { resetDate: this.quota.resetDate, searches: { ...this.quota.searches } };
  }
}
