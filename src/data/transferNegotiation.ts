// Wave 11 — deterministic face-to-face negotiation and persisted sell-on clauses.
import type { SellOnClause } from '../types';

export type SellOnClauses = Record<string, SellOnClause[]>;
export type TransferPlayerStatus = 'rotasyon' | 'ilk11' | 'yildiz';
export type TransferContractYears = 2 | 3 | 4 | 5;

const STATUS_MUL: Record<TransferPlayerStatus, number> = { rotasyon: 0.95, ilk11: 1.08, yildiz: 1.22 };
const YEAR_MUL: Record<TransferContractYears, number> = { 2: 1.10, 3: 1, 4: 0.97, 5: 0.95 };

export const defaultTransferStatus = (gen: number): TransferPlayerStatus => gen >= 72 ? 'yildiz' : 'ilk11';

/** The existing negotiation multipliers, applied to a monthly ₺ bin reference. */
export function transferWageDemand(referenceWage: number, status: TransferPlayerStatus, years: TransferContractYears, leaked = false): number {
  return Math.round(referenceWage * STATUS_MUL[status] * YEAR_MUL[years] * (leaked ? 1.05 : 1));
}

/** A lower offer must remain possible: rotation/long terms and dialogue can
 * put the actual demand below the prior wage. Offers are whole ₺ thousand. */
export function transferWageRange(referenceWage: number): { min: number; max: number } {
  return { min: Math.max(0, Math.floor(referenceWage * 0.75)), max: Math.max(1, Math.ceil(referenceWage * 2.5)) };
}

const roundMoney = (value: number) => Math.round(value * 100) / 100;

/** Show the ledger's full thousandth-million precision when needed, without
 * adding a distracting trailing zero to ordinary hundredth-million fees. */
export function formatTransferMoney(amount: number): string {
  const units = Number.isFinite(amount) ? Math.round(amount * 1000) : 0;
  return `₺${(units / 1000).toFixed(units % 10 === 0 ? 2 : 3)}M`;
}

export function normalizeSellOnClauses(value: unknown): SellOnClauses {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const result: SellOnClauses = {};
  for (const [playerId, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!Array.isArray(raw)) continue;
    const clauses = raw.flatMap((item): SellOnClause[] => {
      if (!item || typeof item !== 'object') return [];
      const row = item as Partial<SellOnClause>;
      if (typeof row.beneficiaryClubId !== 'string' || !row.beneficiaryClubId
        || !Number.isFinite(row.pct) || Number(row.pct) <= 0 || Number(row.pct) > 30
        || !Number.isFinite(row.signedFee) || !Number.isFinite(row.signedDay)) return [];
      return [{ beneficiaryClubId: row.beneficiaryClubId, pct: Number(row.pct), signedFee: Number(row.signedFee), signedDay: Number(row.signedDay) }];
    });
    if (clauses.length) result[playerId] = clauses;
  }
  return result;
}

export function withSellOnClause(current: SellOnClauses, playerId: string, clause: SellOnClause): SellOnClauses {
  const normalized = normalizeSellOnClauses(current);
  const clauses = normalized[playerId] ?? [];
  const totalPct = clauses.reduce((sum, row) => sum + row.pct, 0);
  if (totalPct + clause.pct > 50) return normalized;
  return { ...normalized, [playerId]: [...clauses, { ...clause }] };
}

export interface SellOnSettlement {
  retainedFee: number;
  totalPaid: number;
  payouts: { clubId: string; pct: number; amount: number }[];
}

/** Sell-on comes from the gross cash fee; combined obligations are capped at 50%.
 * The career ledger uses thousandths of a million. Allocate those units by
 * largest remainder instead of rounding each beneficiary independently: the
 * latter can pay more than the entire fee on small multi-clause transfers. */
export function calculateSellOnSettlement(grossFee: number, clauses: SellOnClause[] = []): SellOnSettlement {
  const valid = normalizeSellOnClauses({ player: clauses }).player ?? [];
  const requestedPct = valid.reduce((sum, row) => sum + row.pct, 0);
  const scale = requestedPct > 50 ? 50 / requestedPct : 1;
  const grossUnits = Number.isFinite(grossFee) ? Math.max(0, Math.round(grossFee * 1000)) : 0;
  const shares = valid.map((row, index) => {
    const exact = grossUnits * row.pct * scale / 100;
    const units = Math.floor(exact + 1e-9);
    return { index, exact, units };
  });
  // Round down the aggregate so even the smallest sale cannot exceed the cap.
  const totalUnits = Math.min(grossUnits, Math.floor(grossUnits * Math.min(requestedPct, 50) / 100 + 1e-9));
  let remainder = Math.max(0, totalUnits - shares.reduce((sum, row) => sum + row.units, 0));
  for (const row of [...shares].sort((a, b) => (b.exact - b.units) - (a.exact - a.units) || a.index - b.index)) {
    if (!remainder) break;
    row.units++; remainder--;
  }
  const payouts = valid.map((row, index) => ({
    clubId: row.beneficiaryClubId,
    pct: roundMoney(row.pct * scale),
    amount: shares[index].units / 1000,
  }));
  return { retainedFee: (grossUnits - totalUnits) / 1000, totalPaid: totalUnits / 1000, payouts };
}

export interface SellerResponse {
  outcome: 'accept' | 'counter' | 'walk';
  ask: number;
  patience: number;
}

/** Seller asks are transparent, deterministic and bounded by a fixed reservation value. */
export function respondToSellerOffer(input: {
  price: number; currentAsk: number; floor: number; patience: number; offerValue: number;
}): SellerResponse {
  const { price } = input;
  const ask = Math.max(0, input.currentAsk);
  const offerValue = Math.max(0, input.offerValue);
  if (offerValue + 0.0001 >= ask) return { outcome: 'accept', ask, patience: input.patience };
  if (input.patience <= 0) {
    return offerValue + 0.0001 >= input.floor
      ? { outcome: 'accept', ask: offerValue, patience: 0 }
      : { outcome: 'walk', ask, patience: 0 };
  }
  const stepDown = Math.max(price * 0.06, (ask - offerValue) * 0.25);
  const nextAsk = Math.max(input.floor, roundMoney(ask - stepDown));
  return { outcome: 'counter', ask: nextAsk, patience: input.patience - 1 };
}

export function transferLeakRisk(input: { playerGen: number; price: number; offerValue: number; round: number }): number {
  const lowOffer = input.offerValue < input.price * 0.85 ? 18 : 0;
  const profile = input.playerGen >= 78 ? 16 : input.playerGen >= 70 ? 9 : 0;
  return Math.max(4, Math.min(65, 7 + profile + lowOffer + Math.max(0, input.round - 1) * 8));
}

function hashText(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
  return hash >>> 0;
}

export function transferOfferLeaks(input: { seed: number; day: number; playerId: string; round: number; risk: number }): boolean {
  const hash = hashText(`${input.seed}:${input.day}:${input.playerId}:${input.round}`);
  return hash % 100 < Math.max(0, Math.min(100, input.risk));
}

export function sellOnCredit(price: number, pct: number): number {
  return roundMoney(Math.max(0, price) * Math.max(0, Math.min(30, pct)) / 100 * 0.35);
}

export function counterCashAsk(ask: number, swapValue: number, sellOnValue: number): number {
  return roundMoney(Math.max(0, ask - Math.max(0, swapValue) - Math.max(0, sellOnValue)));
}
