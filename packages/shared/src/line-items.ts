import type { MaintenanceLineItemCreateSchema } from './schemas';
import type { z } from 'zod';

type LineItem = z.infer<typeof MaintenanceLineItemCreateSchema>;

export type LineItemBreakdown = {
  totalCost: number;
  laborCost: number;
  partsCost: number;
  fluidsCost: number;
  taxCost: number;
  discountAmount: number;
};

/**
 * Line items' cost, split the way a record stores it and rounded to the paisa
 * the way the edit form rounds it. A discount is a magnitude, taken off.
 */
export function getLineItemBreakdown(
  lineItems: ReadonlyArray<Pick<LineItem, 'kind' | 'quantity' | 'unitPrice' | 'lineTotal'>>,
): LineItemBreakdown {
  const totals = lineItems.reduce(
    (sum, lineItem) => {
      const amount =
        typeof lineItem.lineTotal === 'number'
          ? roundMoney(lineItem.lineTotal)
          : typeof lineItem.quantity === 'number' && typeof lineItem.unitPrice === 'number'
            ? roundMoney(lineItem.quantity * lineItem.unitPrice)
            : 0;

      switch (lineItem.kind) {
        case 'labor':
          sum.laborCost += amount;
          sum.totalCost += amount;
          break;
        case 'part':
          sum.partsCost += amount;
          sum.totalCost += amount;
          break;
        case 'fluid':
          sum.fluidsCost += amount;
          sum.totalCost += amount;
          break;
        case 'tax':
          sum.taxCost += amount;
          sum.totalCost += amount;
          break;
        case 'discount':
          sum.discountAmount += amount;
          sum.totalCost -= amount;
          break;
        default:
          sum.totalCost += amount;
          break;
      }

      return sum;
    },
    { totalCost: 0, laborCost: 0, partsCost: 0, fluidsCost: 0, taxCost: 0, discountAmount: 0 },
  );

  return {
    totalCost: roundMoney(totals.totalCost),
    laborCost: roundMoney(totals.laborCost),
    partsCost: roundMoney(totals.partsCost),
    fluidsCost: roundMoney(totals.fluidsCost),
    taxCost: roundMoney(totals.taxCost),
    discountAmount: roundMoney(totals.discountAmount),
  };
}

export function roundMoney(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}
