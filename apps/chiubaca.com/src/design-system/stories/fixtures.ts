import type { PostSummaryProps } from "../../components/journal/types";
import type { VariantProps } from "../../components/homepage-prototype/types";

export const posts: PostSummaryProps[] = [
  {
    title: "Everything I’ve built with AI this year",
    href: "/everthing-ive-built-with-ai-this-year/",
    tags: ["ai", "side-projects"],
    summary:
      "Useful, playful things made in the small hours between parenting and everything else.",
    published: "2026-07-18T00:00:00.000Z",
  },
  {
    title: "Coding is dead, long live coding",
    href: "/coding-is-dead-long-live-coding/",
    tags: ["ai", "agentic-coding"],
    summary: "The tools are changing. Clear thinking and good engineering still matter.",
    published: "2026-02-05T00:00:00.000Z",
  },
  {
    title: "Skill-stacking",
    href: "/skill-stacking/",
    tags: ["learning", "making"],
    summary: "Learning new things by building something that connects them.",
    published: "2026-01-07T00:00:00.000Z",
  },
];

const prototypePosts = posts.map((post) => ({
  title: post.title,
  href: post.href,
  tags: post.tags ?? [],
  category: post.tags?.join(" · ") ?? "",
  description: post.summary ?? "",
  datetime: post.published,
  date: new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(post.published)),
  readingTime: 5,
}));

export const journalFixture: VariantProps = {
  posts: prototypePosts,
  featured: prototypePosts[0],
  personal: { ...prototypePosts[0], title: "4am Hugs", href: "/4am-hugs/" },
  note: {
    title: "The Boring Truth About Passive Income",
    href: "/fleeting-notes/2026-08-07/",
    date: "7 Aug 2026",
    excerpt:
      "A data visualisation that ranks 41 income streams by the metric side-hustle lists conveniently bury: dollars per hour of your time.",
    tags: ["personal-finance", "data-visualisation"],
  },
};
