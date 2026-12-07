// src/types/orders.ts

export interface CreateOrderData {
    leadId: string;
    userId: string;
    /** Units ordered. Omit to use the quantity saved on the lead. */
    quantity?: number;
    tenantId: string;
    shippingLocation?: {
      provider: 'TRANS_EXPRESS';
      districtId: number;
      districtName: string;
      cityId: number;
      cityName: string;
    };
  }
