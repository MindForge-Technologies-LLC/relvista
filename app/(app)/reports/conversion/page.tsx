import { planGate } from "@/components/billing/upgrade-notice";
import { requireContext } from "@/lib/auth/context";
import { conversionAnalytics } from "@/lib/db/conversion-analytics";
import PageHeader from "@/components/_common/page-header";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/_ui/table";
export default async function Conversion() {
  const c = await requireContext();
  if (!c) return null;
  const locked = await planGate(c.org.id, "reports");
  if (locked) return locked;
  const data = await conversionAnalytics(c.org.id);
  return (
    <section className="min-h-0 flex-1 space-y-6 overflow-auto p-6">
      <PageHeader
        title="Conversion and stage time"
        description="Lead cohorts by recorded source, plus historical stage visits. These are observed outcomes, not predictions."
      />
      <h3 className="eyebrow-style">Lead sources</h3>
      <Table>
        <TableHeader>
          <TableRow>
            {[
              "Source",
              "Leads",
              "Qualified or converted",
              "Converted",
              "Conversion rate",
              "Won",
              "Won value (USD)",
            ].map((h) => (
              <TableHead key={h}>{h}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.sources.map((s) => (
            <TableRow key={s.source}>
              <TableCell>{s.source}</TableCell>
              <TableCell>{s.leads}</TableCell>
              <TableCell>{s.qualified}</TableCell>
              <TableCell>{s.converted}</TableCell>
              <TableCell>
                {s.leads
                  ? `${((100 * s.converted) / s.leads).toFixed(1)}%`
                  : "—"}
              </TableCell>
              <TableCell>{s.won}</TableCell>
              <TableCell>
                {(Number(s.wonMinor) / 100).toLocaleString("en-US", {
                  minimumFractionDigits: 2,
                })}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <h3 className="eyebrow-style">Stage visits and duration</h3>
      <p className="text-subtle text-sm">
        Visits count distinct deals, including reopened deals. Average duration
        includes time still spent in the current stage. Historical accuracy
        starts when stage tracking was introduced.
      </p>
      <Table>
        <TableHeader>
          <TableRow>
            {[
              "Pipeline",
              "Stage",
              "Deals that reached stage",
              "Average days per visit",
            ].map((h) => (
              <TableHead key={h}>{h}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.stages.map((s, i) => (
            <TableRow key={i}>
              <TableCell>{s.pipeline}</TableCell>
              <TableCell>{s.stage}</TableCell>
              <TableCell>{s.visits}</TableCell>
              <TableCell>{s.averageDays}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  );
}
