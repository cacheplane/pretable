import { PretableSurface, type PretableRejectedWrites } from "@pretable/react";
import { useState } from "react";

import { columns, type Invoice } from "./invoices";

export function InvoiceGrid({
  rows,
  askAgentToResend,
}: {
  rows: readonly Invoice[];
  askAgentToResend: (reason: string) => void;
}) {
  const [rejected, setRejected] = useState<PretableRejectedWrites | null>(null);
  const fault = rejected?.rows;

  return (
    <>
      {fault && (
        <button onClick={() => askAgentToResend(fault.message)}>
          Rejected: {fault.code}. Ask again
        </button>
      )}
      <PretableSurface
        ariaLabel="Invoices"
        rows={rows}
        columns={columns}
        getRowId={(row) => row.id}
        onRejectedWriteChange={setRejected}
        viewportHeight={480}
      />
    </>
  );
}
