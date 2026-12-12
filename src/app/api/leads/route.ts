// src/app/api/leads/route.ts

import { getScopedPrismaClient } from '@/lib/prisma';
import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { z } from 'zod';
import { Prisma, LeadStatus } from '@prisma/client';
import { requirePermission } from '@/lib/authz';

export const dynamic = 'force-dynamic';

// --- UPDATED: Add secondPhone to the schema ---
const leadSchema = z.object({
  csvData: z.object({
    name: z.string().min(1, 'Name is required'),
    phone: z.string().min(1, 'Phone number is required'),
    secondPhone: z.string().optional(), // New optional field
    email: z.string().email('Invalid email').optional().nullable(),
    address: z.string().min(1, 'Address is required'),
    city: z.string().optional().default(""),
    source: z.string().optional().default(""),
    notes: z.string().optional(),
    quantity: z.number().int().positive().optional().default(1),
    discount: z.number().min(0).optional().default(0),
  }),
  productCode: z.string().min(1, 'Product code is required'),
  internalNote: z.string().trim().max(2000).optional(),
  forceCreate: z.boolean().optional().default(false),
});

// SECURED GET HANDLER (No changes)
export async function GET(request: Request) {
  try {
    const session = await getServerSession(authOptions);

    if (!session?.user?.tenantId) {
      return new NextResponse('Unauthorized', { status: 401 });
    }

    const prisma = getScopedPrismaClient(session.user.tenantId);

    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status') as LeadStatus | null;
    const startDate = searchParams.get('startDate');
    const endDate = searchParams.get('endDate');

    const where: Prisma.LeadWhereInput = {
      ...(session.user.role !== 'ADMIN' && { userId: session.user.id }),
      ...(status ? { status: status as LeadStatus } : { status: { not: 'DELETED' } }),
      ...(startDate && endDate && {
        createdAt: {
          gte: new Date(startDate),
          lte: new Date(endDate),
        },
      }),
    };

    const leads = await prisma.lead.findMany({
      where,
      include: {
        product: true,
        assignedTo: { select: { name: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    // Sort: PENDING status first, then others, keeping createdAt order within status groups
    const sortedLeads = [...leads].sort((a, b) => {
      if (a.status === 'PENDING' && b.status !== 'PENDING') return -1;
      if (a.status !== 'PENDING' && b.status === 'PENDING') return 1;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

    return NextResponse.json(sortedLeads);
  } catch (error) {
    console.error('Error fetching leads:', error);
    return NextResponse.json({ error: 'Failed to fetch leads' }, { status: 500 });
  }
}

// SECURED POST HANDLER
export async function POST(request: Request) {
  try {
    // CREATE_LEADS was enforced on the page and in the UI only, so a team
    // member with read-only VIEW_LEADS could still create leads by calling
    // this endpoint directly.
    const guard = await requirePermission('CREATE_LEADS');
    if (!guard.ok) return guard.response;
    const session = guard.session;

    const prisma = getScopedPrismaClient(guard.tenantId);
    const data = await request.json();
    const validatedData = leadSchema.parse(data);

    const product = await prisma.product.findFirst({
      where: { 
        code: validatedData.productCode,
        isActive: true
      },
    });

    if (!product) {
      return NextResponse.json({ error: 'Product not found for this tenant' }, { status: 404 });
    }

    if (product.stock <= 0) {
        return NextResponse.json({ error: `Product "${product.name}" is out of stock.` }, { status: 400 });
    }

    if (product.stock <= product.lowStockAlert && !validatedData.forceCreate) {
        return NextResponse.json({
            requiresConfirmation: true,
            message: `Low stock warning for "${product.name}". Only ${product.stock} items left. Do you want to proceed?`,
        });
    }
    
    const deliveryNote = validatedData.csvData.notes?.trim() || null;
    const internalNote = validatedData.internalNote?.trim() || null;
    const initialNotes: Array<{
      tenantId: string;
      authorId: string;
      type: 'DELIVERY' | 'INTERNAL';
      content: string;
    }> = [];
    if (deliveryNote) {
      initialNotes.push({
        tenantId: session.user.tenantId,
        authorId: session.user.id,
        type: 'DELIVERY',
        content: deliveryNote,
      });
    }
    if (internalNote) {
      initialNotes.push({
        tenantId: session.user.tenantId,
        authorId: session.user.id,
        type: 'INTERNAL',
        content: internalNote,
      });
    }

    const lead = await prisma.lead.create({
      data: {
        // The entire csvData object, including the new secondPhone, is saved as JSON
        csvData: {
          ...validatedData.csvData,
          notes: deliveryNote ?? '',
        } as unknown as Prisma.JsonObject,
        notes: deliveryNote,
        internalNotes: internalNote,
        ...(initialNotes.length > 0
          ? { leadNotes: { create: initialNotes } }
          : {}),
        status: 'PENDING' as LeadStatus,
        assignedTo: {
          connect: {
            id: session.user.id,
          },
        },
        tenant: {
          connect: {
            id: session.user.tenantId,
          },
        },
        product: {
          connect: {
            code_tenantId: {
              code: validatedData.productCode,
              tenantId: session.user.tenantId,
            },
          },
        },
      },
      include: {
        product: true,
        assignedTo: true,
      },
    });

    let notification: string | null = null;
    if (product.stock <= product.lowStockAlert) {
        notification = `Lead created, but product "${product.name}" is low on stock (${product.stock} left).`;
    }

    return NextResponse.json({ ...lead, notification });

  } catch (error) {
    console.error('Error creating lead:', error);
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Invalid request data', details: error.errors }, { status: 400 });
    }
    return NextResponse.json({ error: 'Failed to create lead' }, { status: 500 });
  }
}
