import { createClient } from "@/lib/supabase/server";
import { getActiveEvent } from "@/lib/currentAdmin";
import { EventDashboard } from "@/lib/types";
import ReportsClient from "./reports-client";

export default async function ReportsPage() {
  const activeEvent = await getActiveEvent();
  if (!activeEvent) return <p className="text-slate-500">No active event selected.</p>;

  const supabase = createClient();
  const [dashboardResult, guestResult, unassignedPaymentsResult] = await Promise.all([
    supabase.from("event_dashboard").select("*").eq("event_id", activeEvent.id).single(),
    supabase.from("guest_financials").select("guest_id, ticket_fee, total_paid, balance, status").eq("event_id", activeEvent.id),
    supabase.from("payments").select("amount").eq("event_id", activeEvent.id).eq("is_voided", false).is("guest_id", null),
  ]);

  const dashboard = dashboardResult.data as EventDashboard | null;
  const guests = guestResult.data;
  const unassignedPayments = unassignedPaymentsResult.data;

  if (!dashboard || guests === null || unassignedPayments === null) {
    return <p className="text-slate-500">Unable to load complete financial report.</p>;
  }

  const eligibleGuests = guests.filter((g) => Number(g.ticket_fee) > 0);
  const complimentaryGuests = guests.filter((g) => Number(g.ticket_fee) === 0).length;
  const paidGuests = eligibleGuests.filter((g) => g.status === "paid").length;
  const partPaymentGuests = eligibleGuests.filter((g) => g.status === "part_payment").length;
  const unpaidGuests = eligibleGuests.filter((g) => g.status === "unpaid").length;
  const outstanding = eligibleGuests.reduce((sum, g) => sum + Number(g.balance || 0), 0);
  const unassignedReceipts = unassignedPayments.reduce((sum, p) => sum + Number(p.amount || 0), 0);
  const guestLinkedReceipts = Number(dashboard.total_money_received) - unassignedReceipts;
  const payingGuests = eligibleGuests.filter((g) => Number(g.total_paid) > 0);
  const averageReceivedPerPayingGuest = payingGuests.length
    ? payingGuests.reduce((sum, g) => sum + Number(g.total_paid), 0) / payingGuests.length
    : 0;

  return (
    <ReportsClient
      dashboard={dashboard}
      outstanding={outstanding}
      unassignedReceipts={unassignedReceipts}
      guestLinkedReceipts={guestLinkedReceipts}
      paidGuests={paidGuests}
      partPaymentGuests={partPaymentGuests}
      unpaidGuests={unpaidGuests}
      complimentaryGuests={complimentaryGuests}
      averageReceivedPerPayingGuest={averageReceivedPerPayingGuest}
      eventId={activeEvent.id}
    />
  );
}
