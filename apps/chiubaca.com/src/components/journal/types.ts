export interface PostSummaryProps {
  title: string;
  href: string;
  /** ISO 8601 publication date; stays portable across story render transports. */
  published: string;
  summary?: string;
  tags?: string[];
  category?: string;
  headingLevel?: "h2" | "h3";
}

export interface WritingSectionProps {
  id: string;
  title: string;
  archiveHref?: string;
  archiveLabel?: string;
}

export interface AppearanceSelectProps {
  /** Omit to control the document. Supply an ID for an isolated preview. */
  targetId?: string;
  persist?: boolean;
}

export interface BreadcrumbItem {
  label: string;
  href?: string;
}

export interface JournalShellProps {
  active?: "home" | "writing" | "notes" | "memories" | "doodlepad";
  homeHref?: string;
  writingHref?: string;
  wide?: boolean;
  breadcrumbs?: BreadcrumbItem[];
}

export interface PermanentNotePageProps {
  title: string;
  description?: string | null;
  tags: string[];
  published: string;
  updated?: string;
  readingMinutes: number;
  draft?: boolean;
  /** Blog slug used as the live-readers Durable Object room name. */
  slug?: string;
}

export interface FleetingNoteSummary {
  id: string;
  href: string;
  title: string;
  excerpt: string;
  /** The Markdown already provides an H1; don't add a second page title. */
  hasTitle: boolean;
  published: string;
  tags: string[];
}
