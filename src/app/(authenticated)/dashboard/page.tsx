import { LeadStatus, OrderStatus } from "@prisma/client";
import { getSession } from "@/lib/auth";
import { getScopedPrismaClient } from "@/lib/prisma";
import { redirect } from "next/navigation";
import { DashboardClient } from "./dashboard-client";

function monthKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

async function getDashboardData(
  tenantId: string,
  user: { id: string; role: string; permissions?: string[] },
) {
  const prisma = getScopedPrismaClient(tenantId);
  const now = new Date();
  const canViewLeads =
    user.role === "ADMIN" ||
    user.role === "SUPER_ADMIN" ||
    Boolean(user.permissions?.includes("VIEW_LEADS"));
  const reminderLeadScope = {
    status: { in: [LeadStatus.PENDING, LeadStatus.NO_ANSWER] },
    ...(user.role === "TEAM_MEMBER" ? { userId: user.id } : {}),
  };
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const startOfTomorrow = new Date(startOfToday);
  startOfTomorrow.setDate(startOfTomorrow.getDate() + 1);
  const startOfWeek = new Date(startOfToday);
  const dayOfWeek = startOfWeek.getDay();
  startOfWeek.setDate(startOfWeek.getDate() - (dayOfWeek === 0 ? 6 : dayOfWeek - 1));
  const startOfMonth = new Date(startOfToday.getFullYear(), startOfToday.getMonth(), 1);
  const startOfSecondHalf = new Date(startOfToday.getFullYear(), startOfToday.getMonth(), 16);
  const endOfFirstHalf = new Date(startOfToday.getFullYear(), startOfToday.getMonth(), 16);
  const chartMonths = 12;
  const chartStart = new Date(startOfToday.getFullYear(), startOfToday.getMonth() - (chartMonths - 1), 1);

  const orderSummaryStart = startOfWeek < startOfMonth ? startOfWeek : startOfMonth;
  const [chartOrders, leads, summaryOrders, dueNowCallbacks, laterTodayCallbacks, upcomingCallbacks] = await Promise.all([
    prisma.order.findMany({
      where: {
        OR: [
          { shippedAt: { gte: chartStart, lt: startOfTomorrow } },
          {
            status: "DELIVERED",
            OR: [
              { deliveredAt: { gte: chartStart, lt: startOfTomorrow } },
              { deliveredAt: null, updatedAt: { gte: chartStart, lt: startOfTomorrow } },
            ],
          },
        ],
      },
      select: { total: true, status: true, shippedAt: true, deliveredAt: true, updatedAt: true },
    }),
    prisma.lead.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.order.findMany({
      where: { createdAt: { gte: orderSummaryStart, lt: startOfTomorrow } },
      select: { createdAt: true, status: true, total: true },
    }),
    canViewLeads
      ? prisma.leadReminder.count({
          where: { status: "PENDING", remindAt: { lte: now }, lead: reminderLeadScope },
        })
      : Promise.resolve(null),
    canViewLeads
      ? prisma.leadReminder.count({
          where: {
            status: "PENDING",
            remindAt: { gt: now, lt: startOfTomorrow },
            lead: reminderLeadScope,
          },
        })
      : Promise.resolve(null),
    canViewLeads
      ? prisma.leadReminder.count({
          where: { status: "PENDING", remindAt: { gte: startOfTomorrow }, lead: reminderLeadScope },
        })
      : Promise.resolve(null),
  ]);

  type SummaryBucket = { count: number; total: number };
  type OrderSummary = {
    total: SummaryBucket;
    pending: SummaryBucket;
    shipped: SummaryBucket;
    returned: SummaryBucket;
    delivered: SummaryBucket;
  };
  const emptySummary = (): OrderSummary => ({
    total: { count: 0, total: 0 },
    pending: { count: 0, total: 0 },
    shipped: { count: 0, total: 0 },
    returned: { count: 0, total: 0 },
    delivered: { count: 0, total: 0 },
  });
  const summarizeOrders = (rangeStart: Date, rangeEnd: Date): OrderSummary => {
    const summary = emptySummary();
    const pendingStatuses = new Set<OrderStatus>([
      OrderStatus.PENDING,
      OrderStatus.CONFIRMED,
      OrderStatus.RESCHEDULED,
    ]);

    for (const order of summaryOrders) {
      if (order.createdAt < rangeStart || order.createdAt >= rangeEnd) continue;
      summary.total.count += 1;
      summary.total.total += order.total;

      let bucket: SummaryBucket | undefined;
      if (pendingStatuses.has(order.status)) bucket = summary.pending;
      else if (order.status === OrderStatus.SHIPPED) bucket = summary.shipped;
      else if (order.status === OrderStatus.RETURNED) bucket = summary.returned;
      else if (order.status === OrderStatus.DELIVERED) bucket = summary.delivered;

      if (bucket) {
        bucket.count += 1;
        bucket.total += order.total;
      }
    }
    return summary;
  };

  const firstHalfEnd = startOfTomorrow < endOfFirstHalf ? startOfTomorrow : endOfFirstHalf;
  const orderSummaries = {
    today: summarizeOrders(startOfToday, startOfTomorrow),
    week: summarizeOrders(startOfWeek, startOfTomorrow),
    month: summarizeOrders(startOfMonth, startOfTomorrow),
    firstHalf: summarizeOrders(startOfMonth, firstHalfEnd),
    secondHalf: startOfToday.getDate() >= 16
      ? summarizeOrders(startOfSecondHalf, startOfTomorrow)
      : emptySummary(),
  };

  const monthly = new Map<string, { shipped: number; delivered: number; deliveredOrders: number }>();
  for (let offset = 0; offset < chartMonths; offset++) {
    monthly.set(monthKey(new Date(chartStart.getFullYear(), chartStart.getMonth() + offset, 1)), { shipped: 0, delivered: 0, deliveredOrders: 0 });
  }
  for (const order of chartOrders) {
    if (order.shippedAt) {
      const bucket = monthly.get(monthKey(order.shippedAt));
      if (bucket) bucket.shipped += order.total;
    }
    if (order.status === OrderStatus.DELIVERED) {
      const deliveredOn = order.deliveredAt ?? order.updatedAt;
      const bucket = deliveredOn >= chartStart ? monthly.get(monthKey(deliveredOn)) : undefined;
      if (bucket) {
        bucket.delivered += order.total;
        bucket.deliveredOrders += 1;
      }
    }
  }

  const leadsByStatus = leads.map((lead) => ({
    status: lead.status,
    count: lead._count._all,
  }));
  const totalLeads = leadsByStatus.reduce((sum, item) => sum + item.count, 0);
  const convertedLeads = leadsByStatus.find((item) => item.status === LeadStatus.CONFIRMED)?.count ?? 0;

  return {
    monthlySales: Array.from(monthly, ([month, values]) => ({ month, ...values })),
    leadsByStatus,
    allTime: {
      totalLeads,
      convertedLeads,
      conversionRate: totalLeads ? (convertedLeads / totalLeads) * 100 : 0,
    },
    orderSummaries,
    reminders: canViewLeads
      ? {
          dueNow: dueNowCallbacks ?? 0,
          laterToday: laterTodayCallbacks ?? 0,
          upcoming: upcomingCallbacks ?? 0,
        }
      : null,
  };
}

export default async function DashboardPage() {
  const session = await getSession();
  if (!session?.user?.tenantId) redirect("/auth/signin");
  if (session.user.role !== "ADMIN" && !session.user.permissions?.includes("VIEW_DASHBOARD")) redirect("/unauthorized");

  const dashboardData = await getDashboardData(session.user.tenantId, session.user);
  return <DashboardClient initialData={dashboardData} userName={session.user.name} />;
}
