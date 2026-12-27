import type { ReactNode } from "react";

/** A collapsible Settings section: icon + title + one-line description + optional badge, chevron on the right. */
export default function SettingsSection({
  icon, title, desc, badge, tone = "default", id, group, order, children,
}: {
  icon: string;
  title: string;
  desc?: string;
  badge?: ReactNode;
  tone?: "default" | "ok" | "warn" | "danger";
  id: string;
  /** Tab it belongs to, and its position on the page. */
  group: "business" | "courier" | "web" | "system";
  order: number;
  children: ReactNode;
}) {
  return (
    <details id={id} data-group={group} style={{ order }} className={`set-sec set-${tone}`}>
      <summary>
        <span className="set-ico" aria-hidden>{icon}</span>
        <span className="set-ttl">
          <b>{title}</b>
          {desc && <small>{desc}</small>}
        </span>
        {badge}
        <span className="set-chev" aria-hidden />
      </summary>
      <div className="set-body">{children}</div>
    </details>
  );
}
