import { planGate } from "@/components/billing/upgrade-notice";
import { billingFor } from "@/lib/db/billing";
import ForecastTable from "@/components/deals/forecast-table";
import { requireContext } from "@/lib/auth/context";
import { loadForecast } from "@/lib/db/forecast";

/**
 * Forecast.
 *
 * It was an empty state that said a forecast needs deals grouped by close
 * period and measured against a target. Both halves exist now: the grouping
 * is a query over deals, and `forecast_targets` holds the number.
 *
 * Who may set that number is decided here, from the membership role, and
 * `setForecastTargetAction` checks the same thing again — a read-only input
 * is a courtesy, not a permission.
 */
export default async function ForecastPage() {
  const context = await requireContext();
  if (!context) return null;
  const locked = await planGate(context.org.id, "reports");
  if (locked) return locked;
  const billing = await billingFor(context.org.id);

  const forecast = await loadForecast(context.org.id);

  return (
    <ForecastTable
      forecast={forecast}
      canEdit={billing.writable && (context.org.role === "owner" || context.org.role === "admin")}
    />
  );
}
