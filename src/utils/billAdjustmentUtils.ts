/**
 * Pure financial helpers for bill subtotals, manual final amount overrides,
 * and Discount / Round-off adjustment formatting.
 */

export function roundCurrency(value: number): number {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 0;
  return Number((Math.round((numeric + Number.EPSILON) * 100) / 100).toFixed(2));
}

export interface BillFinancialSummary {
  subtotal: number;
  adjustment: number;
  finalAmount: number;
  hasAdjustment: boolean;
}

/**
 * Computes rounded subtotal, signed adjustment (final - subtotal), and final payable amount.
 */
export function computeBillAdjustment(
  subtotal: number,
  finalAmount: number
): BillFinancialSummary {
  const cleanSubtotal = roundCurrency(subtotal);
  const cleanFinal = roundCurrency(finalAmount);
  const adjustment = roundCurrency(cleanFinal - cleanSubtotal);
  return {
    subtotal: cleanSubtotal,
    adjustment,
    finalAmount: cleanFinal,
    hasAdjustment: Math.abs(adjustment) >= 0.01,
  };
}

/**
 * Resolves financial breakdown for any persisted bill or receipt object.
 * Falls back cleanly to summing line items if subtotal_amount is not populated.
 */
export function resolveBillFinancials(bill: {
  subtotal_amount?: number | null;
  adjustment_amount?: number | null;
  total_amount: number;
  items?: Array<{ total_price?: number | string | null }>;
  bill_items?: Array<{ total_price?: number | string | null }>;
}): BillFinancialSummary {
  const finalAmount = roundCurrency(Number(bill.total_amount) || 0);
  const lineItems = bill.items ?? bill.bill_items ?? [];
  const computedItemsSubtotal =
    lineItems.length > 0
      ? roundCurrency(
          lineItems.reduce((sum, item) => sum + (Number(item.total_price) || 0), 0)
        )
      : finalAmount;

  const subtotal =
    bill.subtotal_amount !== null && bill.subtotal_amount !== undefined
      ? roundCurrency(Number(bill.subtotal_amount))
      : computedItemsSubtotal;

  const adjustment =
    bill.adjustment_amount !== null && bill.adjustment_amount !== undefined
      ? roundCurrency(Number(bill.adjustment_amount))
      : roundCurrency(finalAmount - subtotal);

  return {
    subtotal,
    adjustment,
    finalAmount,
    hasAdjustment: Math.abs(adjustment) >= 0.01,
  };
}

/**
 * Formats signed Discount / Round-off adjustment in INR (e.g. "-₹10.00" or "+₹10.00").
 */
export function formatAdjustmentINR(adjustment: number): string {
  const rounded = roundCurrency(adjustment);
  if (Math.abs(rounded) < 0.01) {
    return '₹0.00';
  }
  const sign = rounded < 0 ? '-' : '+';
  const formattedAbs = Math.abs(rounded).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${sign}₹${formattedAbs}`;
}
