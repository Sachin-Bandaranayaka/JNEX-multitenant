import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Invoice } from '../invoice';

const order = {
  id: 'OD2612081234ABC', orderCode: 'DC-1622', createdAt: new Date('2026-12-08'),
  customerName: 'Test Customer', customerPhone: '0700000000', customerAddress: '1 Test Road',
  product: { name: 'Widget', price: 1000 }, quantity: 1, discount: 0, total: 1000, unitPrice: 1000,
};

describe('Invoice order ID', () => {
  it('prints the short order ID', () => {
    const html = renderToStaticMarkup(<Invoice order={order} businessName="Shop" businessAddress="Addr" businessPhone="1" invoiceNumber="INV-55" />);
    expect(html.replace(/<[^>]+>/g, ' ')).toMatch(/Order ID:\s*DC-1622/);
    expect(html).not.toContain('OD2612081234ABC');
  });

  it('leaves the line out when an order has no code', () => {
    const html = renderToStaticMarkup(<Invoice order={{ ...order, orderCode: null }} businessName="Shop" businessAddress="Addr" businessPhone="1" invoiceNumber="INV-55" isMultiPrint />);
    expect(html).not.toContain('Order ID');
  });
});
