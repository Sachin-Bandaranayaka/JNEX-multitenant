'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { format } from 'date-fns';
import {
  ArrowUturnLeftIcon,
  BellAlertIcon,
  CalendarIcon,
  CheckCircleIcon,
  ClipboardDocumentListIcon,
  ClockIcon,
  TruckIcon,
} from '@heroicons/react/24/outline';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { LeadsChart } from '@/components/dashboard/leads-chart';

interface SummaryBucket { count: number; total: number }
interface OrderSummary {
  total: SummaryBucket;
  pending: SummaryBucket;
  shipped: SummaryBucket;
  returned: SummaryBucket;
  delivered: SummaryBucket;
}

type SummaryPeriod = 'today' | 'week' | 'month' | 'firstHalf' | 'secondHalf';

interface DashboardData {
  monthlySales: Array<{ month: string; shipped: number; delivered: number; deliveredOrders: number }>;
  allTime: { totalLeads: number; convertedLeads: number; conversionRate: number };
  leadsByStatus: Array<{ status: string; count: number }>;
  orderSummaries: Record<SummaryPeriod, OrderSummary>;
  reminders?: { dueNow: number; laterToday: number; upcoming: number } | null;
}

const SHIPPED_COLOR = '#3b63e0';
const DELIVERED_COLOR = '#14a38b';
const monthLabel = (month: string) => format(new Date(`${month}-01T00:00:00`), 'MMM yyyy');
const money = (value: number) => `Rs. ${value.toLocaleString('en-LK', { maximumFractionDigits: 0 })}`;

function greetingForHour(hour: number) {
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function DashboardClient({ initialData, userName }: { initialData: DashboardData; userName?: string | null }) {
  const [summaryPeriod, setSummaryPeriod] = useState<SummaryPeriod>('today');
  const [now] = useState(() => new Date());
  const sales = initialData.monthlySales;
  const summary = useMemo(() => {
    const revenue = sales.reduce((sum, item) => sum + item.delivered, 0);
    const orders = sales.reduce((sum, item) => sum + item.deliveredOrders, 0);
    const shipped = sales.reduce((sum, item) => sum + item.shipped, 0);
    return { revenue, orders, shipped, average: orders ? revenue / orders : 0 };
  }, [sales]);
  const firstName = userName?.trim().split(/\s+/)[0];
  const activeOrderSummary = initialData.orderSummaries[summaryPeriod];
  const summaryFilters: Array<{ value: SummaryPeriod; label: string }> = [
    { value: 'today', label: 'Today' },
    { value: 'week', label: 'This Week' },
    { value: 'month', label: 'This Month' },
    { value: 'firstHalf', label: 'This Month 1st Half' },
    { value: 'secondHalf', label: 'This Month 2nd Half' },
  ];
  // One accent per card so each status is recognisable at a glance.
  const orderCards: Array<{ label: string; bucket: keyof OrderSummary; icon: typeof ClockIcon; accent: string; iconWrap: string; value: string }> = [
    { label: 'Total Orders', bucket: 'total', icon: ClipboardDocumentListIcon, accent: 'border-t-indigo-500', iconWrap: 'bg-indigo-50 text-indigo-600 ring-indigo-100 dark:bg-indigo-500/15 dark:text-indigo-300 dark:ring-indigo-500/25', value: 'text-indigo-600 dark:text-indigo-300' },
    { label: 'Pending Orders', bucket: 'pending', icon: ClockIcon, accent: 'border-t-amber-500', iconWrap: 'bg-amber-50 text-amber-600 ring-amber-100 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/25', value: 'text-amber-600 dark:text-amber-300' },
    { label: 'Shipped Orders', bucket: 'shipped', icon: TruckIcon, accent: 'border-t-blue-500', iconWrap: 'bg-blue-50 text-blue-600 ring-blue-100 dark:bg-blue-500/15 dark:text-blue-300 dark:ring-blue-500/25', value: 'text-blue-600 dark:text-blue-300' },
    { label: 'Returned', bucket: 'returned', icon: ArrowUturnLeftIcon, accent: 'border-t-rose-500', iconWrap: 'bg-rose-50 text-rose-600 ring-rose-100 dark:bg-rose-500/15 dark:text-rose-300 dark:ring-rose-500/25', value: 'text-rose-600 dark:text-rose-300' },
    { label: 'Delivered', bucket: 'delivered', icon: CheckCircleIcon, accent: 'border-t-teal-500', iconWrap: 'bg-teal-50 text-teal-600 ring-teal-100 dark:bg-teal-500/15 dark:text-teal-300 dark:ring-teal-500/25', value: 'text-teal-600 dark:text-teal-300' },
  ];

  return <main className="space-y-6 pb-8">
    <header className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200 pb-5">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-slate-800 sm:text-[28px]">{greetingForHour(now.getHours())}{firstName ? `, ${firstName}` : ''}</h1>
        <p className="mt-1.5 text-sm text-slate-500">A clear view of sales and lead conversion.</p>
      </div>
      <div className="flex items-center gap-2 text-sm font-semibold text-slate-600"><CalendarIcon className="h-4 w-4 text-[#e10600]" />{format(now, 'EEEE, MMMM d')}</div>
    </header>

    {initialData.reminders && (
      <section
        aria-label="Follow-up callbacks"
        className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm sm:p-5 dark:border-slate-700 dark:bg-slate-800"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <span
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                initialData.reminders.dueNow > 0
                  ? 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                  : 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
              }`}
            >
              <BellAlertIcon className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100">
                Follow-up Callback Queue
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Scheduled lead reminders waiting for follow-up calls.
              </p>
            </div>
          </div>
          <Link
            href="/leads/remind-leads"
            className="inline-flex items-center justify-center rounded-md bg-slate-900 px-3.5 py-2 text-xs font-bold text-white transition-colors hover:bg-slate-800 dark:bg-slate-700 dark:hover:bg-slate-600"
          >
            Open Callback Queue →
          </Link>
        </div>

        <div className="mt-3.5 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Link
            href="/leads/remind-leads?tab=due"
            className={`flex items-center justify-between rounded-lg border px-3.5 py-2.5 transition-colors ${
              initialData.reminders.dueNow > 0
                ? 'border-red-200 bg-red-50/80 text-red-950 hover:bg-red-100/80 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-100'
                : 'border-slate-200 bg-slate-50/70 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900/50 dark:text-slate-200'
            }`}
          >
            <div>
              <span className="block text-[11px] font-bold uppercase tracking-wide opacity-80">
                Due Now / Overdue
              </span>
              <span className="text-xs opacity-75">Needs immediate callback</span>
            </div>
            <strong className="text-2xl font-extrabold tabular-nums">
              {initialData.reminders.dueNow.toLocaleString('en-LK')}
            </strong>
          </Link>

          <Link
            href="/leads/remind-leads?tab=today"
            className="flex items-center justify-between rounded-lg border border-amber-200/80 bg-amber-50/60 px-3.5 py-2.5 text-amber-950 transition-colors hover:bg-amber-100/70 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-100"
          >
            <div>
              <span className="block text-[11px] font-bold uppercase tracking-wide opacity-80">
                Later Today
              </span>
              <span className="text-xs opacity-75">Scheduled before midnight</span>
            </div>
            <strong className="text-2xl font-extrabold tabular-nums">
              {initialData.reminders.laterToday.toLocaleString('en-LK')}
            </strong>
          </Link>

          <Link
            href="/leads/remind-leads?tab=upcoming"
            className="flex items-center justify-between rounded-lg border border-blue-200/80 bg-blue-50/60 px-3.5 py-2.5 text-blue-950 transition-colors hover:bg-blue-100/70 dark:border-blue-900/60 dark:bg-blue-950/30 dark:text-blue-100"
          >
            <div>
              <span className="block text-[11px] font-bold uppercase tracking-wide opacity-80">
                Upcoming
              </span>
              <span className="text-xs opacity-75">Tomorrow and beyond</span>
            </div>
            <strong className="text-2xl font-extrabold tabular-nums">
              {initialData.reminders.upcoming.toLocaleString('en-LK')}
            </strong>
          </Link>
        </div>
      </section>
    )}

    <section aria-label="Order summary" className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="space-y-3">
        <div className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1" role="group" aria-label="Order summary period">
          {summaryFilters.map((filter) => {
            const isActive = summaryPeriod === filter.value;
            return <button
              key={filter.value}
              type="button"
              onClick={() => setSummaryPeriod(filter.value)}
              aria-pressed={isActive}
              className={`relative shrink-0 rounded-md px-3 py-2 text-left text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e10600] focus-visible:ring-offset-1 ${isActive ? 'bg-[#fff5f5] text-[#b80505]' : 'text-slate-400 hover:bg-[#fff5f5] hover:text-slate-700'}`}
            >
              <span className={`absolute inset-y-2 left-0 w-0.5 rounded-full bg-[#e10600] transition-opacity ${isActive ? 'opacity-100' : 'opacity-0'}`} aria-hidden="true" />
              {filter.label}
            </button>;
          })}
        </div>

        <div className="-mx-1 grid min-w-0 auto-cols-[minmax(150px,1fr)] grid-flow-col gap-3 overflow-x-auto px-1 pb-1">
          {orderCards.map(({ label, bucket, icon: Icon, accent, iconWrap, value }) => {
            const metric = activeOrderSummary[bucket];
            return <article key={bucket} className={`flex min-w-0 flex-col rounded-lg border border-t-[3px] border-slate-200 bg-white px-3 py-2.5 shadow-sm dark:border-slate-700 dark:bg-slate-800 ${accent}`}>
              <div className="flex items-center gap-2">
                <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ring-2 ${iconWrap}`}><Icon className="h-4 w-4" aria-hidden="true" /></span>
                <h2 className="min-w-0 truncate text-xs font-extrabold text-slate-700 dark:text-slate-200">{label}</h2>
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-2">
                <p className={`text-xl font-extrabold leading-none tabular-nums ${value}`}>{metric.count.toLocaleString('en-LK')}</p>
                <p className="whitespace-nowrap text-xs font-semibold tabular-nums text-slate-600 dark:text-slate-300">{money(metric.total)}</p>
              </div>
              <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-400 dark:text-slate-500">
                <span>Commission</span><span className="whitespace-nowrap tabular-nums">Rs. 0</span>
              </div>
            </article>;
          })}
        </div>
      </div>
    </section>

    <section className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-col gap-3 border-b border-slate-200 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div><h2 className="text-base font-bold text-slate-800">Monthly Sales</h2><p className="mt-0.5 text-xs text-slate-500">Shipped and delivered order value over the last 12 months.</p></div>
        <div className="flex items-center gap-4 text-xs font-semibold text-slate-600">
          <span className="flex items-center gap-1.5"><i className="h-3 w-3 rounded-sm" style={{ backgroundColor: SHIPPED_COLOR }} />Shipped value</span>
          <span className="flex items-center gap-1.5"><i className="h-3 w-3 rounded-sm" style={{ backgroundColor: DELIVERED_COLOR }} />Delivered value</span>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-px bg-slate-200 sm:grid-cols-4">
        {[['Delivered sales', money(summary.revenue)], ['Delivered orders', summary.orders.toLocaleString()], ['Average order', money(summary.average)], ['Lead conversion', `${initialData.allTime.conversionRate.toFixed(1)}%`]].map(([label, value]) => <div key={label} className="bg-slate-50 px-4 py-3 sm:px-6"><div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</div><div className="mt-1 text-lg font-extrabold tabular-nums text-slate-800">{value}</div></div>)}
      </div>
      {summary.revenue === 0 && summary.shipped === 0
        ? <div className="flex h-[320px] items-center justify-center px-6 text-center"><div><p className="text-sm font-bold text-slate-700">No shipped or delivered orders yet</p><p className="mt-1 text-xs text-slate-500">Monthly totals appear here once orders ship.</p></div></div>
        : <div className="overflow-x-auto px-2 pb-3 pt-6 sm:px-4">
          <div className="h-[340px] min-w-[960px] sm:h-[380px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={sales} margin={{ top: 8, right: 8, left: 8, bottom: 0 }} barGap={6} barCategoryGap="28%">
                <CartesianGrid vertical={false} stroke="#e2e8f0" strokeDasharray="4 4" />
                <XAxis dataKey="month" axisLine={{ stroke: '#cbd5e1' }} tickLine={false} tickMargin={10} fontSize={12} tick={{ fill: '#64748b' }} tickFormatter={monthLabel} />
                <YAxis axisLine={false} tickLine={false} width={80} fontSize={12} tick={{ fill: '#64748b' }} tickFormatter={(value: number) => value.toLocaleString('en-LK')} />
                <Tooltip cursor={{ fill: '#f1f5f9' }} content={({ active, payload, label }) => active && payload?.length ? <div className="rounded-md border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg"><div className="mb-1.5 font-bold text-slate-700">{monthLabel(String(label))}</div><div className="flex min-w-48 justify-between gap-5" style={{ color: SHIPPED_COLOR }}><span>Shipped value</span><strong>{money(Number(payload.find(p => p.dataKey === 'shipped')?.value ?? 0))}</strong></div><div className="mt-1 flex justify-between gap-5" style={{ color: DELIVERED_COLOR }}><span>Delivered value</span><strong>{money(Number(payload.find(p => p.dataKey === 'delivered')?.value ?? 0))}</strong></div><div className="mt-1 flex justify-between gap-5 text-slate-600"><span>Delivered orders</span><strong>{Number(payload[0]?.payload?.deliveredOrders ?? 0).toLocaleString()}</strong></div></div> : null} />
                <Bar dataKey="shipped" name="Shipped value" fill={SHIPPED_COLOR} radius={[4, 4, 0, 0]} maxBarSize={16} />
                <Bar dataKey="delivered" name="Delivered value" fill={DELIVERED_COLOR} radius={[4, 4, 0, 0]} maxBarSize={16} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>}
    </section>

    <section className="rounded-lg border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-200 px-4 py-4 sm:px-6"><h2 className="text-base font-bold text-slate-800">Lead conversion</h2><p className="mt-0.5 text-xs text-slate-500">All-time lead outcomes at a glance.</p></div>
      <div className="grid items-center gap-3 p-4 sm:p-6 md:grid-cols-[minmax(280px,0.9fr)_minmax(300px,1.1fr)]">
        <LeadsChart data={initialData.leadsByStatus} />
        <div className="border-t border-slate-200 pt-5 md:border-l md:border-t-0 md:pl-8 md:pt-0"><div className="text-3xl font-extrabold tabular-nums text-slate-800">{initialData.allTime.conversionRate.toFixed(1)}%</div><div className="mt-1 text-sm font-bold text-slate-700">Lead conversion rate</div><p className="mt-2 max-w-md text-sm leading-6 text-slate-500">{initialData.allTime.convertedLeads.toLocaleString()} of {initialData.allTime.totalLeads.toLocaleString()} leads are confirmed. Select a segment to inspect its total.</p></div>
      </div>
    </section>
  </main>;
}
