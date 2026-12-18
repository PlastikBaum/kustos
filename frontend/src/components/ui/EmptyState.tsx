import type { ReactNode } from "react";

type Props = {
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
};

export function EmptyState({ eyebrow, title, description, children }: Props) {
  return (
    <section className="k-empty-state">
      {eyebrow ? <p className="k-empty-state__eyebrow">{eyebrow}</p> : null}
      <h2>{title}</h2>
      {description ? <p className="k-empty-state__description">{description}</p> : null}
      {children ? <div className="k-empty-state__actions">{children}</div> : null}
    </section>
  );
}
