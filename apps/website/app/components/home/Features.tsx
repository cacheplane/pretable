import { type Fact, FactsList, Section, SectionHeading } from "../ui";

const FEATURES: readonly Fact[] = [
  {
    title: "Sorting",
    detail: "By one column or several.",
    href: "/docs/grid/sorting",
  },
  {
    title: "Filtering",
    detail: "Operators that fit each column type.",
    href: "/docs/grid/filtering",
  },
  {
    title: "Grouping",
    detail: "Nested groups with totals.",
    href: "/docs/grid/grouping",
  },
  {
    title: "Editing",
    detail: "In the cell, with async validation.",
    href: "/docs/grid/editing",
  },
  {
    title: "Undo and redo",
    detail: "For edits and pastes.",
    href: "/docs/grid/undo-redo",
  },
  {
    title: "Copy and paste",
    detail: "To and from a spreadsheet.",
    href: "/docs/grid/clipboard",
  },
  {
    title: "Export",
    detail: "Excel or CSV, built in the browser.",
    href: "/docs/grid/excel-export",
  },
  {
    title: "Column layout",
    detail: "Resize, reorder and pin.",
    href: "/docs/grid/column-layout",
  },
  {
    title: "Keyboard",
    detail: "Arrow keys move between cells, from one tab stop.",
    href: "/docs/grid/keyboard",
  },
  {
    title: "Find and quick filter",
    detail: "Search every column at once.",
    href: "/docs/grid/find",
  },
  {
    title: "Server data",
    detail: "Asks your code for more rows as you scroll.",
    href: "/docs/server-data",
  },
  {
    title: "Themes",
    detail: "Three to start from, set with CSS variables.",
    href: "/docs/theming",
  },
];

export function Features() {
  return (
    <Section aria-labelledby="features-title">
      <SectionHeading
        id="features-title"
        size="home"
        title="What is in the grid"
      />
      <FactsList items={FEATURES} />
    </Section>
  );
}
