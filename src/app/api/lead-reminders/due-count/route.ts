import { authOptions } from '@/lib/auth';
import { getScopedPrismaClient } from '@/lib/prisma';
import { getServerSession } from 'next-auth';
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.tenantId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    if (session.user.role === 'TEAM_MEMBER' && !session.user.permissions?.includes('VIEW_LEADS')) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const prisma = getScopedPrismaClient(session.user.tenantId);
    const now = new Date();
    // End of current local day in Sri Lanka (+05:30)
    const slOffsetMs = 5.5 * 60 * 60 * 1000;
    const slNow = new Date(now.getTime() + slOffsetMs);
    const endOfSlToday = new Date(
      Date.UTC(
        slNow.getUTCFullYear(),
        slNow.getUTCMonth(),
        slNow.getUTCDate(),
        23,
        59,
        59,
        999,
      ) - slOffsetMs,
    );

    const baseLeadWhere = {
      status: { in: ['PENDING', 'NO_ANSWER'] as ('PENDING' | 'NO_ANSWER')[] },
      ...(session.user.role === 'TEAM_MEMBER' ? { userId: session.user.id } : {}),
    };

    const [dueCount, todayLaterCount, upcomingCount] = await Promise.all([
      prisma.leadReminder.count({
        where: {
          status: 'PENDING',
          remindAt: { lte: now },
          lead: baseLeadWhere,
        },
      }),
      prisma.leadReminder.count({
        where: {
          status: 'PENDING',
          remindAt: { gt: now, lte: endOfSlToday },
          lead: baseLeadWhere,
        },
      }),
      prisma.leadReminder.count({
        where: {
          status: 'PENDING',
          remindAt: { gt: endOfSlToday },
          lead: baseLeadWhere,
        },
      }),
    ]);

    return NextResponse.json({
      count: dueCount,
      dueCount,
      todayLaterCount,
      upcomingCount,
    });
  } catch (error) {
    console.error('Error fetching due reminder count:', error);
    return NextResponse.json({ error: 'Failed to fetch reminder count' }, { status: 500 });
  }
}
