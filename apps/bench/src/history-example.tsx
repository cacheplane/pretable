import { useState } from "react";
import {
  createColumnHelper,
  createLocalRowModel,
  createModelHistory,
  createRowsHistory,
  type PretableModelHistoryOptions,
} from "@pretable/core";
import {
  Pretable,
  PretableSurface,
  useDisposeOnUnmount,
  type PretableSurfaceMessages,
} from "@pretable/react";

type Person = { id: number; name: string; city: string };
const initial: Person[] = [
  { id: 17, name: "Ada", city: "Lille" },
  { id: 42, name: "Bruno", city: "Paris" },
];
const column = createColumnHelper<Person>();
const columns = [
  column.accessor("name", { header: "Nom", type: "text", editable: true }),
  column.accessor("city", {
    header: "Ville",
    type: "text",
    editable: true,
    validate: (city) => (/\d/.test(city) ? "Ville invalide" : true),
  }),
] as const;

const options: PretableModelHistoryOptions<number> = {
  owner: "contacts-v1",
  normalize: ({ fields }) =>
    fields.map((field) =>
      field.after.present && typeof field.after.value === "string"
        ? {
            ...field,
            after: { present: true, value: field.after.value.trim() },
          }
        : field,
    ),
  policy: {
    generation: () => 1,
    authorize: ({ fields }) =>
      fields.every(({ after }) => !after.present || after.value !== "Bloqué"),
  },
};

const messages: PretableSurfaceMessages = {
  historyAction({ direction, next }) {
    const verb = direction === "undo" ? "Annuler" : "Rétablir";
    if (!next) return verb;
    return next.gesture === "edit"
      ? `${verb} la modification`
      : `${verb} le collage (${cellCount(next.accepted)})`;
  },
  historyAnnouncement(result) {
    if (result.status === "refused") {
      if (result.reason !== "conflict") return "Opération refusée.";
      return result.direction === "undo"
        ? "Annulation impossible. Une valeur a changé."
        : "Rétablissement impossible. Une valeur a changé.";
    }
    if (result.direction === "paste")
      return `Collage de ${cellCount(result.accepted)}. Refusées ${result.rejected}. Hors grille ${result.clipped}.`;
    if (result.status === "noop") return "Aucune modification.";
    if (result.direction === "edit") return "Modification enregistrée.";
    return result.direction === "undo"
      ? "Opération annulée."
      : "Opération rétablie.";
  },
  historyClearLabel: () => "Effacer l’historique",
};

function cellCount(count: number) {
  return count + (count === 1 ? " cellule" : " cellules");
}

const grid = { ariaLabel: "Contacts", messages, toolPanel: false } as const;

function ModelExample() {
  const [{ model, history }] = useState(() => {
    const model = createLocalRowModel({ rows: initial, columns });
    return { model, history: createModelHistory(model, options) };
  });
  useDisposeOnUnmount(history);
  useDisposeOnUnmount(model);
  return (
    <>
      <Controls
        filter={(active) =>
          model.setQuery({
            filters: active
              ? [{ columnId: "name", operator: "equals", value: "Bruno" }]
              : [],
            sort: [],
            rowGroups: [],
          })
        }
        update={() =>
          model.applyTransaction({
            update: [{ id: 42, changes: { city: "Tours" } }],
          })
        }
      />
      <PretableSurface
        {...grid}
        viewportHeight={240}
        model={model}
        history={history}
      />
    </>
  );
}

function createStore(publish: (rows: Person[]) => void) {
  const records = new Map(initial.map((row) => [row.id, row]));
  const history = createRowsHistory<Person, number>({
    ...options,
    getRowId: (row) => row.id,
    getRow: (id) => records.get(id),
    compareAndSwap({ rows, policyGeneration }) {
      // Immutable row identity is our version. Check the entire batch first.
      if (
        policyGeneration !== 1 ||
        rows.some(
          ({ rowId, previousRow }) => records.get(rowId) !== previousRow,
        )
      )
        return false;
      for (const { rowId, row } of rows) records.set(rowId, row);
      return true;
    },
    write(_proposal, confirm) {
      if (confirm()) publish([...records.values()]);
    },
  });
  function update() {
    const row = records.get(42)!;
    records.set(row.id, { ...row, city: "Tours" });
    history.externalChange([{ rowId: row.id, key: "city" }]);
    publish([...records.values()]);
  }
  return { history, update };
}

function RowsExample() {
  const [rows, setRows] = useState(initial);
  const [{ history, update }] = useState(() => createStore(setRows));
  const [filtered, setFiltered] = useState(false);
  useDisposeOnUnmount(history);
  return (
    <>
      <Controls filter={setFiltered} update={update} />
      <Pretable
        {...grid}
        columns={columns}
        history={history}
        rows={filtered ? rows.filter((row) => row.name === "Bruno") : rows}
      />
    </>
  );
}

function Controls({
  filter,
  update,
}: {
  filter: (active: boolean) => void;
  update: () => void;
}) {
  return (
    <div className="my-4 flex items-center gap-4">
      <label>
        <input
          type="checkbox"
          onChange={(e) => filter(e.currentTarget.checked)}
        />{" "}
        Afficher uniquement Bruno
      </label>
      <button
        type="button"
        className="rounded border px-2 py-1"
        onClick={update}
      >
        Modifier la dernière ville
      </button>
    </div>
  );
}

export function HistoryExample({ owner }: { owner: "rows" | "model" }) {
  return (
    <main lang="fr" className="mx-auto max-w-3xl p-6">
      <h1 className="mb-3 text-xl font-bold">
        Historique local · {owner === "model" ? "Modèle" : "Application"}
      </h1>
      <p>
        Double-cliquez pour modifier une cellule ou collez un tableau. Les
        villes avec des chiffres sont ignorées. La valeur « Bloqué » annule
        toute la saisie.
      </p>
      <p>
        Pour simuler un conflit, modifiez la ville de Bruno puis utilisez le
        bouton ci-dessous avant d’annuler.
      </p>
      {owner === "model" ? <ModelExample /> : <RowsExample />}
    </main>
  );
}
