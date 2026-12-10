import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getActiveEvent } from "@/lib/currentAdmin";
import { formatNaira } from "@/lib/format";
import { EventDashboard } from "@/lib/types";

function StatCard({ label, value, tone }: { label: string; value: string; tone?: "green" | "orange" | "red" | "default" }) {
  const toneClass = {
    green: "text-paid",
    orange: "text-part",
    red: "text-unpaid",
    default: "text-navy",
  }[tone ?? "default"];

  return (
    <div className="card min-w-0 px-4 py-3">
      <p className="text-[13px] font-semibold uppercase tracking-wide text-slate-500 mb-1">{label}</p>
      <p className={`text-[30px] md:text-[34px] font-bold leading-none break-words ${toneClass}`}>{value}</p>
    </div>
  );
}

export default async function DashboardPage() {
  const activeEvent = await getActiveEvent();
  if (!activeEvent) {
    return <p className="text-slate-500">No active event. Ask the Owner to activate one from Events.</p>;
  }

  const supabase = createClient();
  const [dashboardResult, guestResult, unassignedPaymentsResult] = await Promise.all([
    supabase.from("event_dashboard").select("*").eq("event_id", activeEvent.id).single(),
    supabase.from("guest_financials").select("ticket_fee, balance, status").eq("event_id", activeEvent.id),
    supabase
      .from("payments")
      .select("amount, guest_name_snapshot, guest_code_snapshot, payment_code, paid_at")
      .eq("event_id", activeEvent.id)
      .eq("is_voided", false)
      .is("guest_id", null),
  ]);

  const d = dashboardResult.data as EventDashboard | null;
  const guests = guestResult.data;
  const unassignedPayments = unassignedPaymentsResult.data;

  if (!d || guests === null || unassignedPayments === null) {
    return <p className="text-slate-500">Unable to load complete dashboard figures. Refresh or contact the Owner.</p>;
  }

  const eligibleGuests = guests.filter((g) => Number(g.ticket_fee) > 0);
  const complimentaryGuests = guests.filter((g) => Number(g.ticket_fee) === 0).length;
  const paidGuests = eligibleGuests.filter((g) => g.status === "paid").length;
  const partPaymentGuests = eligibleGuests.filter((g) => g.status === "part_payment").length;
  const unpaidGuests = eligibleGuests.filter((g) => g.status === "unpaid").length;
  const outstanding = eligibleGuests.reduce((sum, g) => sum + Number(g.balance || 0), 0);

  // These two retained receipts belong to guests who cancelled attendance.
  const cancelledGuestCodes = new Set(["TRE019", "TRE022"]);
  const cancelledGuestPayments = unassignedPayments.filter(
    (payment) => payment.guest_code_snapshot && cancelledGuestCodes.has(payment.guest_code_snapshot)
  );
  const otherUnassignedPayments = unassignedPayments.filter(
    (payment) => !payment.guest_code_snapshot || !cancelledGuestCodes.has(payment.guest_code_snapshot)
  );
  const cancelledGuestReceipts = cancelledGuestPayments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
  const otherUnassignedReceipts = otherUnassignedPayments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
  const allUnassignedReceipts = cancelledGuestReceipts + otherUnassignedReceipts;
  const guestLinkedReceipts = Number(d.total_money_received) - allUnassignedReceipts;

  const collectionRate = d.total_expected_income > 0
    ? ((guestLinkedReceipts / d.total_expected_income) * 100).toFixed(1)
    : "0.0";

  const expensesPct = d.total_money_received > 0
    ? ((d.total_expenses / d.total_money_received) * 100).toFixed(1)
    : "0.0";

  return (
    <div className="space-y-5 dashboard-mobile">
      <section className="space-y-1">
        <h1 className="text-[28px] md:text-[32px] font-bold leading-tight text-navy">Dashboard</h1>
        <p className="text-[15px] md:text-[16px] text-slate-500 leading-tight">Live figures for {d.name}</p>
      </section>

      <section className="grid grid-cols-3 gap-2">
        <Link href="/guests" className="btn-primary text-[13px] font-semibold px-2 py-2 h-11 flex items-center justify-center">Add guest</Link>
        <Link href="/payments" className="btn-primary text-[13px] font-semibold px-2 py-2 h-11 flex items-center justify-center">Payment</Link>
        <Link href="/expenses" className="btn-primary text-[13px] font-semibold px-2 py-2 h-11 flex items-center justify-center">Expense</Link>
      </section>

      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Total Expected Income" value={formatNaira(d.total_expected_income)} />
        <StatCard label="Total Money Received" value={formatNaira(d.total_money_received)} tone="green" />
        <StatCard label="Outstanding Guest Balances" value={formatNaira(outstanding)} tone="red" />
        <StatCard label="Cancelled Guest Payments" value={formatNaira(cancelledGuestReceipts)} tone="orange" />
        <StatCard label="Other Unassigned Receipts" value={formatNaira(otherUnassignedReceipts)} tone="orange" />
        <StatCard label="Total Expenses" value={formatNaira(d.total_expenses)} tone="red" />
        <StatCard label="Available Balance" value={formatNaira(d.available_balance)} />
        <StatCard label="Collection Rate" value={`${collectionRate}%`} />
        <StatCard label="Expenses / Received" value={`${expensesPct}%`} />
        <StatCard label="Total Guests" value={String(d.total_guests)} />
      </section>

      {cancelledGuestPayments.length > 0 && (
        <section className="card px-4 py-3 space-y-3">
          <div>
            <h2 className="font-semibold text-navy">Cancelled Guest Payment Details</h2>
            <p className="text-sm text-slate-500">These payments remain part of total money received and available balance, but are excluded from attending guest collections.</p>
          </div>
          <div className="divide-y divide-slate-100">
            {cancelledGuestPayments.map((payment) => (
              <div key={payment.payment_code} className="flex items-center justify-between gap-3 py-2 text-sm">
                <div className="min-w-0">
                  <p className="font-medium text-navy">{payment.guest_name_snapshot || "Cancelled guest"}</p>
                  <p className="text-xs text-slate-400">{payment.guest_code_snapshot || payment.payment_code}</p>
                </div>
                <p className="font-semibold text-paid whitespace-nowrap">{formatNaira(payment.amount)}</p>
              </div>
            ))}
            <div className="flex items-center justify-between gap-3 pt-3 font-semibold">
              <span className="text-navy">Total retained</span>
              <span className="text-paid">{formatNaira(cancelledGuestReceipts)}</span>
            </div>
          </div>
        </section>
      )}

      <section className="grid grid-cols-1 sm:grid-cols-4 gap-3">
        <StatCard label="Paid Guests" value={String(paidGuests)} tone="green" />
        <StatCard label="Part Payment" value={String(partPaymentGuests)} tone="orange" />
        <StatCard label="Unpaid Guests" value={String(unpaidGuests)} tone="red" />
        <StatCard label="Complimentary Guests" value={String(complimentaryGuests)} />
      </section>

      <section className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="card px-4 py-3">
          <p className="text-[13px] font-semibold uppercase tracking-wide text-slate-500 mb-1">Male Guests</p>
          <p className="text-[30px] font-bold leading-none text-navy">{d.male_guests}</p>
          <p className="text-[13px] text-slate-400 mt-1">{formatNaira(d.male_ticket_revenue)} revenue</p>
        </div>
        <div className="card px-4 py-3">
          <p className="text-[13px] font-semibold uppercase tracking-wide text-slate-500 mb-1">Female Guests</p>
          <p className="text-[30px] font-bold leading-none text-navy">{d.female_guests}</p>
          <p className="text-[13px] text-slate-400 mt-1">{formatNaira(d.female_ticket_revenue)} revenue</p>
        </div>
      </section>
    </div>
  );
}
