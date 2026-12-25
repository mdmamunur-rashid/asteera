import type { ReactNode } from "react";

/** A collapsible Settings section: icon + title + one-line description + optional badge, chevron on the right. */
export default function SettingsSection({
  icon, title, desc, badge, tone = "default", id, children,
}: {
  icon: string;
  title: string;
  desc?: string;
  badge?: ReactNode;
  tone?: "default" | "ok" | "warn" | "danger";
  id?: string;
  children: ReactNode;
}) {
  return (
    <details id={id} className={`set-sec set-${tone}`}>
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
