// src\lib\orders.ts

import { getScopedPrismaClient, prisma as unscopedPrisma } from './prisma';
import { LeadStatus, OrderStatus, Prisma, ShippingProvider } from '@prisma/client';
import { createNotification } from '@/lib/notifications';
import { CreateOrderData } from '@/types/orders';
import { transitionOrder } from '@/lib/order-workflow';
import { extractDeliveryNote } from '@/lib/lead-notes';
import { claimOrderCode } from '@/lib/order-code';

const sendOrderConfirmationEmail = typeof window === 'undefined' ? require('./email').sendOrderConfirmationEmail : null;

/** The unit count saved on a lead, or 1 when the lead never recorded one. */
export function leadQuantity(csvData: unknown): number {
  const raw = Number((csvData as { quantity?: unknown } | null)?.quantity);
  return Number.isInteger(raw) && raw > 0 ? raw : 1;
}

export async function createOrderFromLead(data: CreateOrderData) {
  const prisma = getScopedPrismaClient(data.tenantId);

  let orderResult: (Prisma.OrderGetPayload<{}>) | null = null;

  try {
    const [lead, tenant] = await Promise.all([
      prisma.lead.findUnique({
        where: { id: data.leadId },
        include: { product: true },
      }),
      // --- FIX: Fetch the invoicePrefix along with other tenant settings ---
      unscopedPrisma.tenant.findUnique({
        where: { id: data.tenantId },
        select: {
          defaultShippingProvider: true,
          invoicePrefix: true, // <-- ADDED THIS LINE
        },
      })
    ]);

    if (!lead) throw new Error('Lead not found');
    if (!tenant) throw new Error('Tenant settings not found.');
    if (lead.status === LeadStatus.CONFIRMED) throw new Error('Lead already converted to order');

    const csvData = lead.csvData as any;
    if (!csvData.name || !csvData.phone || !csvData.address) {
      throw new Error('Missing required customer information in lead data');
    }
    // The quantity the customer asked for lives on the lead. Confirming from
    // the lead list sends no quantity, and defaulting that to 1 left a lead for
    // two units with an order (and a stock deduction) for one.
    const quantity = data.quantity ?? leadQuantity(csvData);

    orderResult = await unscopedPrisma.$transaction(async (tx) => {
      const date = new Date();
      const year = date.getFullYear().toString().slice(-2);
      const month = (date.getMonth() + 1).toString().padStart(2, '0');
      const day = date.getDate().toString().padStart(2, '0');

      const time = date.getTime().toString().slice(-5);
      const random = Math.random().toString(36).substring(2, 5).toUpperCase();

      // --- FIX: Use the tenant's invoicePrefix for the Order ID ---
      // If no prefix is set, it defaults to 'OD' to ensure an ID is always generated.
      const prefix = tenant.invoicePrefix || 'OD';
      const orderId = `${prefix}${year}${month}${day}${time}${random}`;
      // --- End of FIX ---

      const discount = (lead.csvData as any).discount || 0;
      const total = (lead.product.price * quantity) - discount;
      const orderCode = await claimOrderCode(tx, data.tenantId);

      const order = await tx.order.create({
        data: {
          id: orderId, // Use the new, dynamic ID
          orderCode,
          tenant: { connect: { id: data.tenantId } },
          lead: { connect: { id: data.leadId } },
          product: { connect: { id: lead.product.id } },
          assignedTo: { connect: { id: data.userId } },
          status: OrderStatus.CONFIRMED,
          quantity: quantity,
          total: total,
          unitPrice: lead.product.price, deliveryFee: 0, prepaidAmount: 0, codAmount: total,
          discount: discount,
          customerName: csvData.name,
          customerPhone: csvData.phone,
          customerSecondPhone: csvData.secondPhone || null,
          customerAddress: csvData.address,
          customerCity: data.shippingLocation?.cityName || csvData.city || '',
          shippingLocationProvider: data.shippingLocation?.provider,
          shippingDistrictId: data.shippingLocation?.districtId,
          shippingDistrictName: data.shippingLocation?.districtName,
          shippingCityId: data.shippingLocation?.cityId,
          shippingCityName: data.shippingLocation?.cityName,
          customerEmail: csvData.email,
          notes: extractDeliveryNote(lead) || null,
          shippingProvider: tenant.defaultShippingProvider === ShippingProvider.ROYAL_EXPRESS
            ? null
            : tenant.defaultShippingProvider || ShippingProvider.FARDA_EXPRESS,
        },
      });

      await tx.lead.update({
        where: { id: data.leadId },
        data: {
          status: LeadStatus.CONFIRMED,
          reminderDate: null,
          reminderNote: null,
        }
      });
      await tx.leadReminder.updateMany({
        where: { leadId: data.leadId, tenantId: data.tenantId, status: 'PENDING' },
        data: {
          status: 'CANCELLED',
          completedAt: new Date(),
          completedById: data.userId,
        },
      });

      const currentProduct = await tx.product.findUnique({ where: { id: lead.product.id } });
      if (!currentProduct) throw new Error('Product not found when adjusting stock');

      const stockUpdate = await tx.product.updateMany({
        where: { id: lead.product.id, tenantId: data.tenantId, stock: { gte: quantity } },
        data: { stock: { decrement: quantity } },
      });
      if (stockUpdate.count !== 1) {
        throw new Error(`Insufficient stock. Only ${currentProduct.stock} unit(s) available.`);
      }
      const newStock = currentProduct.stock - quantity;

      await tx.stockAdjustment.create({
        data: {
          tenant: { connect: { id: data.tenantId } },
          product: { connect: { id: lead.product.id } },
          adjustedBy: { connect: { id: data.userId } },
          quantity: -quantity,
          reason: `Order: ${orderId}`,
          previousStock: currentProduct.stock,
          newStock: newStock,
        },
      });
      return order;
    }, { timeout: 30000 });

  } catch (error) {
    console.error('Critical error creating order:', error);
    throw error;
  }

  if (orderResult && sendOrderConfirmationEmail) {
    try {
      // sendOrderConfirmationEmail(orderResult.id); 
    } catch (emailError) {
      console.error('Non-critical error sending order confirmation email:', emailError);
    }
  }

  return orderResult;
}

// Enhanced order status update with business logic
export async function updateOrderStatus(orderId: string, status: OrderStatus, tenantId: string, userId?: string) {
  if (!userId) throw new Error('A user is required to update an order');
  return transitionOrder({ orderId, tenantId, userId, to: status, source: 'manual update' });
}

export async function getConfirmedOrders(tenantId: string) {
  const prisma = getScopedPrismaClient(tenantId);
  return await prisma.order.findMany({
    where: { status: 'CONFIRMED' },
  });
}

export async function getOrder(orderId: string, tenantId: string) {
  const prisma = getScopedPrismaClient(tenantId);
  return await prisma.order.findUnique({
    where: { id: orderId },
  });
}
