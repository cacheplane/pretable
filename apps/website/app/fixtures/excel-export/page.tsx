"use client";

import { useEffect, useState } from "react";

import { createExportScope } from "../../../content/examples/export-excel/access";
import { ExcelOrders } from "../../../content/examples/export-excel/ExcelOrders";

export default function ExcelExportFixture() {
  const [scope] = useState(createExportScope);
  // Simulate an external permission update while the modal owns focus.
  useEffect(() => {
    window.addEventListener("revoke-export", scope.revoke);
    return () => window.removeEventListener("revoke-export", scope.revoke);
  }, [scope]);

  return (
    <main style={{ padding: 24 }}>
      <ExcelOrders scope={scope} />
    </main>
  );
}
