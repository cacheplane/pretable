import { Children, isValidElement, type ReactNode } from "react";

export function Steps({ children }: { children: ReactNode }) {
  const items = Children.toArray(children).filter(isValidElement);
  return (
    // `list-none` removes the list from Safari's accessibility tree without the
    // role. The marker is hidden because the list already conveys position.
    <ol className="my-6 flex list-none flex-col gap-7 p-0" role="list">
      {items.map((item, i) => (
        <li className="flex gap-4" key={i}>
          <span
            aria-hidden="true"
            className="flex size-7 shrink-0 items-center justify-center rounded-input bg-accent-tint text-caption font-semibold text-ink"
          >
            {i + 1}
          </span>
          <div className="min-w-0 flex-1">{item}</div>
        </li>
      ))}
    </ol>
  );
}

export function Step({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <>
      <p className="text-[18px] leading-7 font-semibold text-ink">{title}</p>
      <div className="mt-2 text-secondary [&>:first-child]:mt-0">
        {children}
      </div>
    </>
  );
}
