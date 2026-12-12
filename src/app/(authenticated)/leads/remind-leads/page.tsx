import { authOptions } from '@/lib/auth';
import { getScopedPrismaClient } from '@/lib/prisma';
import { getServerSession } from 'next-auth';
import { redirect } from 'next/navigation';
import { RemindLeadsClient, type QueueFilter } from './remind-leads-client';

const VALID_TABS: QueueFilter[] = ['due', 'today', 'upcoming', 'all', 'completed'];

export default async function RemindLeadsPage({
  searchParams,
}: {
  searchParams?: Promise<{ tab?: string }>;
}) {
  const session = await getServerSession(authOptions);

  if (!session?.user?.tenantId) {
    return redirect('/auth/signin');
  }

  if (session.user.role === 'TEAM_MEMBER' && !session.user.permissions?.includes('VIEW_LEADS')) {
    return redirect('/unauthorized');
  }

  const resolvedParams = searchParams ? await searchParams : undefined;
  const requestedTab = resolvedParams?.tab as QueueFilter | undefined;
  const initialTab: QueueFilter =
    requestedTab && VALID_TABS.includes(requestedTab) ? requestedTab : 'due';

  const prisma = getScopedPrismaClient(session.user.tenantId);
  const isTeamMember = session.user.role === 'TEAM_MEMBER';
  const isAdmin = session.user.role === 'ADMIN';
  const canEdit =
    isAdmin ||
    session.user.role === 'SUPER_ADMIN' ||
    Boolean(session.user.permissions?.includes('EDIT_LEADS'));
  const canCreateOrder =
    isAdmin ||
    session.user.role === 'SUPER_ADMIN' ||
    Boolean(session.user.permissions?.includes('CREATE_ORDERS'));

  const [reminders, completedReminders, staffList] = await Promise.all([
    prisma.leadReminder.findMany({
      where: {
        status: 'PENDING',
        lead: {
          status: { in: ['PENDING', 'NO_ANSWER'] },
          ...(isTeamMember ? { userId: session.user.id } : {}),
        },
      },
      include: {
        lead: {
          include: {
            product: true,
            assignedTo: { select: { id: true, name: true } },
            _count: { select: { leadNotes: true } },
          },
        },
      },
      orderBy: { remindAt: 'asc' },
    }),
    prisma.leadReminder.findMany({
      where: {
        status: 'COMPLETED',
        ...(isTeamMember ? { lead: { userId: session.user.id } } : {}),
      },
      include: {
        completedBy: { select: { id: true, name: true } },
        lead: {
          include: {
            product: true,
            assignedTo: { select: { id: true, name: true } },
            _count: { select: { leadNotes: true } },
          },
        },
      },
      orderBy: { completedAt: 'desc' },
      take: 100,
    }),
    isAdmin
      ? prisma.user.findMany({
          where: { tenantId: session.user.tenantId, isActive: true },
          select: { id: true, name: true },
          orderBy: { name: 'asc' },
        })
      : Promise.resolve([]),
  ]);

  return (
    <RemindLeadsClient
      reminders={reminders}
      completedReminders={completedReminders}
      staffList={staffList}
      initialTab={initialTab}
      isAdmin={isAdmin}
      canEdit={canEdit}
      canCreateOrder={canCreateOrder}
    />
  );
}
