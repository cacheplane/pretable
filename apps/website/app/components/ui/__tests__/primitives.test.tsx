import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  Button,
  Card,
  Container,
  CopyCommand,
  DemoStage,
  FactsList,
  FAQ,
  Logo,
  Panel,
  Section,
  SectionHeading,
  TextLink,
} from "..";

describe("Button", () => {
  it("is a non-submitting button without href", () => {
    render(<Button>Save</Button>);
    expect(screen.getByRole("button", { name: "Save" })).toHaveAttribute(
      "type",
      "button",
    );
  });

  it("is a link with href, internal or external", () => {
    render(
      <>
        <Button href="/docs/grid">Docs</Button>
        <Button href="https://b4.run">b4</Button>
      </>,
    );
    expect(screen.getByRole("link", { name: "Docs" })).toHaveAttribute(
      "href",
      "/docs/grid",
    );
    expect(screen.getByRole("link", { name: "b4" })).toHaveAttribute(
      "href",
      "https://b4.run",
    );
  });

  it("is ink when primary, never the accent", () => {
    render(<Button>Go</Button>);
    const button = screen.getByRole("button");
    expect(button).toHaveClass("bg-ink", "text-page");
    expect(button).toHaveAttribute("data-variant", "primary");
    expect(button.className).not.toContain("accent");
  });

  it("extends the medium size to a 44px hit area", () => {
    render(
      <>
        <Button size="md">Medium</Button>
        <Button size="lg">Large</Button>
      </>,
    );
    expect(screen.getByRole("button", { name: "Medium" })).toHaveClass(
      "h-9",
      "before:-inset-y-[5px]",
    );
    expect(screen.getByRole("button", { name: "Large" })).toHaveClass("h-11");
  });

  it("calls onClick, and does not when disabled", () => {
    const onClick = vi.fn();
    const { rerender } = render(<Button onClick={onClick}>Go</Button>);
    fireEvent.click(screen.getByRole("button"));
    rerender(
      <Button disabled onClick={onClick}>
        Go
      </Button>,
    );
    fireEvent.click(screen.getByRole("button"));
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe("TextLink", () => {
  it("names the link by its text only, and is 44px tall", () => {
    render(<TextLink href="/bench">See the numbers</TextLink>);
    const link = screen.getByRole("link", { name: "See the numbers" });
    expect(link).toHaveAttribute("href", "/bench");
    expect(link).toHaveClass("min-h-11");
    expect(link.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  });
});

describe("layout", () => {
  it("Container switches between the two widths", () => {
    const { container } = render(
      <>
        <Container />
        <Container size="wide" />
      </>,
    );
    expect(container.children[0]).toHaveClass("max-w-site", "px-site-gutter");
    expect(container.children[1]).toHaveClass("max-w-site-wide");
  });

  it("Section wraps its children in one Container and marks the tint band", () => {
    const { container } = render(
      <>
        <Section aria-label="Plain">a</Section>
        <Section aria-label="Band" tint>
          b
        </Section>
      </>,
    );
    expect(container.querySelectorAll(".max-w-site")).toHaveLength(2);
    expect(container.querySelectorAll(".bg-accent-tint")).toHaveLength(1);
    expect(screen.getByRole("region", { name: "Band" })).toHaveAttribute(
      "data-section",
      "tint",
    );
  });

  it("SectionHeading renders an h2, and a lede only when given one", () => {
    const { rerender, container } = render(
      <SectionHeading id="why" title="Why" />,
    );
    expect(screen.getByRole("heading", { level: 2 })).toHaveAttribute(
      "id",
      "why",
    );
    expect(container.querySelector("p")).toBeNull();
    rerender(<SectionHeading align="left" lede="Because." title="Why" />);
    expect(screen.getByText("Because.")).toBeInTheDocument();
    expect(container.firstChild).not.toHaveClass("text-center");
  });

  it("Card renders the element it is asked for", () => {
    render(
      <ul>
        <Card as="li">x</Card>
      </ul>,
    );
    expect(screen.getByRole("listitem")).toHaveClass("rounded-card");
  });
});

describe("Panel and DemoStage", () => {
  it("fixes the stage height per breakpoint, each falling back to the one below", () => {
    const { container } = render(
      <Panel toolbar={<button type="button">Calm</button>}>
        <DemoStage height={{ base: 320, md: 480 }}>grid</DemoStage>
      </Panel>,
    );
    const stage =
      container.querySelector<HTMLElement>("[data-demo-stage]")!.style;
    expect(stage.getPropertyValue("--stage-h")).toBe("320px");
    expect(stage.getPropertyValue("--stage-h-md")).toBe("480px");
    expect(stage.getPropertyValue("--stage-h-lg")).toBe("480px");
    expect(container.querySelector("[data-panel-toolbar]")).toContainElement(
      screen.getByRole("button", { name: "Calm" }),
    );
  });

  it("omits the toolbar row when there is no toolbar", () => {
    const { container } = render(<Panel>x</Panel>);
    expect(container.querySelector("[data-panel-toolbar]")).toBeNull();
  });
});

describe("CopyCommand", () => {
  afterEach(() => vi.useRealTimers());

  const stubClipboard = (writeText: () => Promise<void>) =>
    Object.assign(navigator, { clipboard: { writeText: vi.fn(writeText) } });

  it("copies the command and announces it", async () => {
    stubClipboard(() => Promise.resolve());
    render(<CopyCommand command="npm install @pretable/react" />);
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    fireEvent.click(
      screen.getByRole("button", { name: "Copy install command" }),
    );
    expect(await screen.findByText("Copied")).toBe(screen.getByRole("status"));
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
      "npm install @pretable/react",
    );
  });

  it("keeps each word whole, so no browser splits a package name", () => {
    const { container } = render(
      <CopyCommand command="npm i @pretable/react @pretable/ui" />,
    );
    const code = container.querySelector("code")!;
    expect(code.textContent).toBe("npm i @pretable/react @pretable/ui");
    expect(
      [...code.querySelectorAll(".inline-block")].map((el) => el.textContent),
    ).toEqual(["npm", "i", "@pretable/react", "@pretable/ui"]);
  });

  it("says so when the clipboard refuses, beside the button", async () => {
    stubClipboard(() => Promise.reject(new Error("denied")));
    render(<CopyCommand command="ls" label="Copy list command" />);
    fireEvent.click(screen.getByRole("button", { name: "Copy list command" }));
    const status = screen.getByRole("status");
    await vi.waitFor(() => expect(status).toHaveTextContent("Copy failed"));
    expect(status.closest("button")).toBeNull();
    // Said twice: once to look at, once to hear.
    expect(screen.getAllByText("Copy failed")).toHaveLength(2);
  });
});

describe("Logo", () => {
  it("reads as pretable and nothing else", () => {
    render(
      <a href="/">
        <Logo />
      </a>,
    );
    expect(screen.getByRole("link", { name: "pretable" })).toBeInTheDocument();
  });
});

describe("FAQ", () => {
  it("renders native disclosures, closed at first", () => {
    const { container } = render(
      <FAQ items={[{ question: "Is it free?", answer: "Yes." }]} />,
    );
    const details = container.querySelector("details")!;
    expect(details.open).toBe(false);
    expect(details.querySelector("summary")).toHaveTextContent("Is it free?");
    expect(details).toHaveTextContent("Yes.");
  });
});

describe("FactsList", () => {
  it("links a title only when it has an href", () => {
    render(
      <FactsList
        items={[
          { title: "Sorting", detail: "By many columns.", href: "/docs/grid" },
          { title: "Paste", detail: "From Excel." },
        ]}
      />,
    );
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Sorting" })).toHaveAttribute(
      "href",
      "/docs/grid",
    );
  });
});
