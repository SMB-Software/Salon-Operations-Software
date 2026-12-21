import { describe, expect, it } from 'vitest';
import {
  allocateFefo,
  compareQuantity,
  fromMilli,
  isLowStock,
  isNonNegativeQuantity,
  isPositiveQuantity,
  isSignedQuantity,
  lineCost,
  multiplyQuantity,
  negateQuantity,
  normalizeQuantity,
  outstanding,
  receivedStatus,
  stockNeeded,
  subtractQuantity,
  sumQuantity,
  toMilli,
} from './inventory.js';

describe('quantities', () => {
  it('tells counts (zero or more) from changes', () => {
    expect(isNonNegativeQuantity('0')).toBe(true);
    expect(isNonNegativeQuantity('12.125')).toBe(true);
    expect(isNonNegativeQuantity('-1')).toBe(false);
    expect(isNonNegativeQuantity('1.2345')).toBe(false);
    expect(isNonNegativeQuantity(3)).toBe(false);
  });

  it('parses and prints exactly, in thousandths', () => {
    expect(toMilli('12.5')).toBe(12500n);
    expect(toMilli('-0.25')).toBe(-250n);
    expect(fromMilli(2000n)).toBe('2');
    expect(fromMilli(12500n)).toBe('12.5');
    expect(fromMilli(-250n)).toBe('-0.25');
    expect(fromMilli(0n)).toBe('0');
    expect(normalizeQuantity('15.000')).toBe('15');
    expect(() => toMilli('1.2345')).toThrow();
    expect(() => toMilli('abc')).toThrow();
  });

  it('validates signed and positive quantities', () => {
    expect(isSignedQuantity('-3')).toBe(true);
    expect(isSignedQuantity('1.2345')).toBe(false);
    expect(isPositiveQuantity('0.001')).toBe(true);
    expect(isPositiveQuantity('0')).toBe(false);
    expect(isPositiveQuantity('-1')).toBe(false);
    expect(isPositiveQuantity(5)).toBe(false);
  });

  it('adds, subtracts and compares without floating-point drift', () => {
    expect(sumQuantity(['0.1', '0.2', '0.3'])).toBe('0.6');
    expect(subtractQuantity('1', '1.5')).toBe('-0.5');
    expect(negateQuantity('2.25')).toBe('-2.25');
    expect(compareQuantity('2', '2.000')).toBe(0);
    expect(compareQuantity('-1', '0')).toBe(-1);
  });

  it('multiplies a recipe amount by the services done, rounded to 3 decimals', () => {
    expect(multiplyQuantity('15', '3')).toBe('45');
    expect(multiplyQuantity('0.333', '0.5')).toBe('0.167');
    expect(multiplyQuantity('2.5', '2')).toBe('5');
  });

  it('costs a line to the cent', () => {
    expect(lineCost('3', '450.00')).toBe('1350.00');
    expect(lineCost('0.333', '10.00')).toBe('3.33');
    expect(lineCost('0.125', '1.00')).toBe('0.13');
    expect(lineCost('-2', '100.00')).toBe('-200.00');
  });
});

describe('low stock', () => {
  it('is low at or below the threshold, never without one', () => {
    expect(isLowStock('5', '5')).toBe(true);
    expect(isLowStock('4.5', '5')).toBe(true);
    expect(isLowStock('-1', '0')).toBe(true);
    expect(isLowStock('6', '5')).toBe(false);
    expect(isLowStock('0', null)).toBe(false);
  });
});

describe('purchase orders', () => {
  it('follows its receipts: ordered → partially received → received', () => {
    expect(receivedStatus([{ quantity: '10', receivedQuantity: '0' }])).toBe('ORDERED');
    expect(
      receivedStatus([
        { quantity: '10', receivedQuantity: '10' },
        { quantity: '5', receivedQuantity: '2' },
      ]),
    ).toBe('PARTIALLY_RECEIVED');
    expect(
      receivedStatus([
        { quantity: '10', receivedQuantity: '12' },
        { quantity: '5', receivedQuantity: '5' },
      ]),
    ).toBe('RECEIVED');
  });

  it('never shows a negative outstanding quantity', () => {
    expect(outstanding('10', '4')).toBe('6');
    expect(outstanding('10', '12')).toBe('0');
  });
});

describe('first expiry, first out', () => {
  const batches = [
    { id: 'b', expiresOn: '2027-06-30', quantity: '5' },
    { id: 'a', expiresOn: '2027-03-31', quantity: '2' },
    { id: 'c', expiresOn: null, quantity: '10' },
    { id: 'd', expiresOn: '2027-01-31', quantity: '0' },
  ];

  it('takes the batch that expires first, skipping empty ones, no expiry last', () => {
    expect(allocateFefo(batches, '6')).toEqual([
      { batchId: 'a', quantity: '2' },
      { batchId: 'b', quantity: '4' },
    ]);
    expect(allocateFefo(batches, '8')).toEqual([
      { batchId: 'a', quantity: '2' },
      { batchId: 'b', quantity: '5' },
      { batchId: 'c', quantity: '1' },
    ]);
  });

  it('returns what the batches cannot cover without a batch', () => {
    expect(allocateFefo(batches, '20')).toEqual([
      { batchId: 'a', quantity: '2' },
      { batchId: 'b', quantity: '5' },
      { batchId: 'c', quantity: '10' },
      { batchId: null, quantity: '3' },
    ]);
    expect(allocateFefo([], '1.5')).toEqual([{ batchId: null, quantity: '1.5' }]);
  });
});

describe('stock needed by a sale', () => {
  it('totals retail quantities and recipes per product', () => {
    const needed = stockNeeded([
      { kind: 'product', productId: 'shampoo', quantity: '2' },
      {
        kind: 'service',
        quantity: '3',
        recipe: [
          { productId: 'shampoo', quantity: '0.05' },
          { productId: 'foil', quantity: '4' },
        ],
      },
    ]);
    expect(Object.fromEntries(needed)).toEqual({ shampoo: '2.15', foil: '12' });
  });
});
