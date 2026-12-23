import type { ReactNode } from 'react';

export type HistoryNoteProps = {
  readonly icon: ReactNode;
  readonly title: string;
  readonly description?: string;
  readonly children?: ReactNode;
};

/** What the list's room says when it has no rows. */
export const HistoryNote = ({
  children,
  description,
  icon,
  title,
}: HistoryNoteProps) => (
  <div className="str-agents__history__note">
    <span className="str-agents__history__note-icon">{icon}</span>
    <div className="str-agents__history__note-title">{title}</div>
    {description && (
      <div className="str-agents__history__note-description">{description}</div>
    )}
    {children}
  </div>
);
