import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { referenceParts, Table } from "../Table";

afterEach(cleanup);

const CONTENT = join(process.cwd(), "content", "docs");

/** The column headings of every Markdown table in the docs, by page. */
const TABLES = readdirSync(CONTENT, { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith(".mdx"))
  .flatMap((file) => {
    const lines = readFileSync(join(CONTENT, file), "utf8")
      .replace(/^```[\s\S]*?^```/gm, "")
      .split("\n");
    return lines.flatMap((line, index) =>
      /^\|[\s:|-]+\|$/.test(line)
        ? [
            {
              file,
              labels: lines[index - 1]!.split("|")
                .slice(1, -1)
                .map((label) => label.replaceAll("`", "").trim()),
            },
          ]
        : [],
    );
  });

describe("reference tables", () => {
  it("covers every table of typed members and every API reference page", () => {
    const reference = TABLES.filter(
      ({ file, labels }) =>
        labels[1] === "Type" || file.endsWith("api-reference.mdx"),
    );
    expect(reference.length).toBeGreaterThan(20);
    expect(
      reference.filter(({ labels }) => referenceParts(labels) === null),
    ).toEqual([]);
  });

  it("leaves other tables alone", () => {
    expect(referenceParts(["Key", "Action"])).toBeNull();
    expect(referenceParts(["Token", "Description", "Type"])).toBeNull();
    // Two columns of prose would land in one place.
    expect(referenceParts(["Field", "Meaning", "Notes"])).toBeNull();
  });

  it("marks what each cell holds", () => {
    render(
      <Table>
        <thead>
          <tr>
            <th>Prop</th>
            <th>Type</th>
            <th>Required</th>
            <th>Description</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>tone</td>
            <td>string</td>
            <td>yes</td>
            <td>The state.</td>
          </tr>
        </tbody>
      </Table>,
    );
    const table = screen.getByRole("table");
    expect(table.parentElement).toHaveClass("docs-table-reference");
    expect(
      [
        within(table).getByRole("rowheader"),
        ...within(table).getAllByRole("cell"),
      ].map((cell) => cell.dataset.part),
    ).toEqual(["name", "type", "meta", "description"]);
  });

  it("keeps the headings in view when a table has only two", () => {
    render(
      <Table>
        <thead>
          <tr>
            <th>Field</th>
            <th>Source</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>rowId</td>
            <td>the row's id</td>
          </tr>
        </tbody>
      </Table>,
    );
    // Drawn above the rows from 768px, and beside each value under it.
    expect(screen.getByRole("table").parentElement).toHaveClass(
      "docs-table-headed",
      "docs-table-stack",
    );
  });
});
