import type { PostSummaryProps } from "../components/journal/types";

export interface PermanentNoteEntry {
  id: string;
  data: {
    title: string;
    publish_date: Date;
    description?: string | null;
    tags: string[];
  };
}

const fallbackDescriptions: Record<string, string> = {
  "everthing-ive-built-with-ai-this-year":
    "Useful, playful things made in the small hours between parenting and everything else.",
  "coding-is-dead-long-live-coding":
    "The tools are changing. Clear thinking and good engineering still matter.",
  "skill-stacking": "Learning new things by building something that connects them.",
  "leaning-into-the-vibes":
    "Finding joy, and a little uncertainty, in a new way of making software.",
  "betacap-taper-journal": "Keeping a record of the small steps towards feeling better.",
  "4am-hugs": "A few words on fatherhood, the small hours, and being there.",
};

export function cleanPostTags(tags: readonly string[]): string[] {
  const cleaned = [...new Set(tags)].filter(
    (tag) => tag !== "uncategorised" && tag !== "permanent",
  );
  return cleaned.length > 0 ? cleaned : ["uncategorised"];
}

export function toPostSummary(entry: PermanentNoteEntry): PostSummaryProps {
  return {
    title: entry.data.title,
    href: `/${entry.id}/`,
    published: entry.data.publish_date.toISOString(),
    tags: cleanPostTags(entry.data.tags),
    summary: fallbackDescriptions[entry.id.toLowerCase()] || entry.data.description || undefined,
  };
}
