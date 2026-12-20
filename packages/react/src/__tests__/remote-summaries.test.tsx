// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import {
  createRemoteModel,
  remoteAggregateDefinitionKey,
  type PretableRemoteProvider,
  type PretableSummaryScope,
} from "@pretable/core";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { StrictMode, useRef, useSyncExternalStore } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { PretableSurface } from "../pretable-surface";
import { RemoteSummaries } from "../remote/remote-summaries";
import { compileValueFormatters } from "../value-formatting";
import { fixture, remoteColumns, type RemoteRow } from "./remote-fixture";

afterEach(cleanup);

type Provider = PretableRemoteProvider<RemoteRow, typeof remoteColumns>;
const answer: Provider["summary"] = async (session, scope) => ({
  ok: true,
  value: {
    ...session,
    scope,
    registryVersion: "1",
    aggregateIds: ["sum"],
    authority: "server",
    completeness: scope === "all" ? "partial" : "complete",
    values: {
      sum: {
        authority: "server",
        aggregateDefinitionKey: remoteAggregateDefinitionKey(
          "1",
          "amount",
          "sum",
        ),
        state: "ready",
        completeness: "complete",
        value: scope === "all" ? 12345 : 0,
      },
    },
  },
});

function summaryProvider(summary = answer, supportAll = true) {
  const f = fixture(false, 100, 10, true);
  f.model.dispose();
  const provider: Provider = {
    ...f.provider,
    capabilities: {
      ...f.provider.capabilities,
      summaries: {
        filtered: "same-version",
        all: supportAll ? "same-version" : "unavailable",
      },
    },
    summary: vi.fn(summary),
  };
  return { provider, query: f.query, read: f.read };
}

async function setup(summary = answer, supportAll = true) {
  const { provider, query, read } = summaryProvider(summary, supportAll);
  const model = createRemoteModel(provider);
  await model.setQuery(query);
  read.mockClear();
  return { model, provider, query };
}

function View({
  model,
  width = 300,
  scopes = ["filtered", "all"],
}: {
  model: Awaited<ReturnType<typeof setup>>["model"];
  width?: number;
  scopes?: readonly PretableSummaryScope[];
}) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const snapshot = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const columns = [
    { id: "label", header: "Label" },
    { ...remoteColumns[0], numberFormat: { minimumFractionDigits: 2 } },
  ];
  return (
    <div>
      <div ref={viewportRef} data-testid="viewport" />
      <RemoteSummaries
        model={model}
        snapshot={snapshot}
        columns={columns}
        formatters={compileValueFormatters(columns, "en")}
        aggregateId={(id) => (id === "amount" ? "sum" : id)}
        scopes={scopes}
        track={{
          display: "grid",
          gridTemplateColumns: "100px " + width + "px",
        }}
        viewportRef={viewportRef}
      />
    </div>
  );
}

it("keeps each scope aligned and independently labelled without refetching on resize", async () => {
  const { model, provider } = await setup();
  const view = render(
    <StrictMode>
      <View model={model} />
    </StrictMode>,
  );
  await screen.findByText("12,345.00");
  const filtered = screen.getByRole("table", {
    name: /Matching rows.*Server totals/,
  });
  const all = screen.getByRole("table", {
    name: /All input rows.*Server totals.*Partial result/,
  });
  expect(within(filtered).getByText("0.00")).toBeVisible();
  expect(within(all).getAllByRole("cell")[0]).toBeEmptyDOMElement();
  expect(within(all).getAllByRole("cell")[1]).toHaveTextContent("12,345.00");
  const viewport = screen.getByTestId("viewport");
  fireEvent.scroll(viewport, { target: { scrollLeft: 80 } });
  view.rerender(
    <StrictMode>
      <View model={model} width={400} />
    </StrictMode>,
  );
  for (const table of [filtered, all]) {
    expect(
      table.querySelector("[data-pretable-summary-scroll]")?.scrollLeft,
    ).toBe(80);
    expect(within(table).getAllByRole("cell")[0]?.parentElement).toHaveStyle({
      gridTemplateColumns: "100px 400px",
    });
  }
  expect(provider.summary).toHaveBeenCalledTimes(2);
  expect(provider.read).not.toHaveBeenCalled();
  view.unmount();
  model.dispose();
});

it("shows errors and unsupported totals without falling back to resident rows", async () => {
  const { model, provider } = await setup(
    async () => ({ ok: false, error: { code: "timeout" } }),
    false,
  );
  const view = render(<View model={model} />);
  await screen.findByRole("table", { name: /Matching rows.*Error/ });
  expect(
    screen.getByRole("table", { name: /All input rows.*Unavailable/ }),
  ).toBeVisible();
  expect(provider.summary).toHaveBeenCalledTimes(1);
  expect(provider.read).not.toHaveBeenCalled();
  expect(screen.queryByText("0.00")).toBeNull();
  view.unmount();
  model.dispose();
});

it("distinguishes individual partial and failed cells from complete totals", async () => {
  const { model } = await setup(async (...args) => {
    const result = await answer(...args);
    if (!result.ok) return result;
    const sum = result.value.values.sum!;
    return {
      ok: true,
      value: {
        ...result.value,
        completeness: "complete",
        values: {
          sum:
            args[1] === "filtered"
              ? { ...sum, state: "ready", completeness: "partial", value: 32 }
              : {
                  state: "error",
                  authority: "server",
                  aggregateDefinitionKey: sum.aggregateDefinitionKey,
                  error: { code: "timeout" },
                },
        },
      },
    };
  });
  const view = render(<View model={model} />);
  await screen.findByRole("cell", { name: /32.00.*partial/i });
  await screen.findByRole("cell", { name: "Error" });
  view.unmount();
  model.dispose();
});

it("labels a retained answer as stale, requests the new session once and clears on auth changes", async () => {
  const { model, provider, query } = await setup();
  const view = render(<View model={model} scopes={["filtered"]} />);
  await screen.findByText("0.00");
  let refresh!: Promise<void>;
  act(() => {
    refresh = model.refresh();
  });
  expect(screen.getByRole("table", { name: /Stale/ })).toHaveTextContent(
    "0.00",
  );
  await act(async () => refresh);
  await screen.findByText("0.00");
  expect(provider.summary).toHaveBeenCalledTimes(2);
  act(() => {
    refresh = model.setQuery({ ...query, authScope: "other" });
  });
  expect(screen.queryByText("0.00")).toBeNull();
  view.unmount();
  await refresh;
  model.dispose();
});

it("renders a formatted server summary below the remote treegrid without adding a row", async () => {
  const { provider, query } = summaryProvider();
  const formatSummary = vi.fn(
    ({ value }: { value: unknown }) => "Total " + value,
  );
  const columns = [{ ...remoteColumns[0], formatSummary }] as const;
  const view = render(
    <PretableSurface
      ariaLabel="Sales"
      viewportHeight={100}
      columns={columns}
      remoteProvider={provider}
      remoteQuery={query}
      remoteSummaries={["all"]}
    />,
  );
  const result = await screen.findByText("Total 12345");
  expect(formatSummary).toHaveBeenCalledWith(
    expect.objectContaining({
      summary: {
        state: "ready",
        authority: "server",
        completeness: "partial",
        scope: "all",
      },
    }),
  );
  const grid = screen.getByRole("treegrid");
  expect(grid).not.toContainElement(result);
  expect(grid).toHaveAttribute("aria-rowcount", "101");
  expect(provider.summary).toHaveBeenCalledTimes(1);
  view.unmount();
});
