import type { Meta, StoryObj } from "../../../.storybook/types";
import type { Reader } from "../../components/live-viewers/types";
import PresenceExample from "./PresenceExample.astro";

const you = { id: "you-reader-1234", name: "Restless Stoat" } satisfies Reader;
const quietHeron = { id: "other-reader-5678", name: "Quiet Heron" } satisfies Reader;
const amberFox = { id: "second-reader-9012", name: "Amber Fox" } satisfies Reader;

const meta = {
  title: "Components/Presence",
  component: PresenceExample,
  args: {
    slug: "skill-stacking",
    status: "open",
    ownId: you.id,
    readers: [you, quietHeron],
    messages: [],
    composerOpen: false,
    draft: "",
    showArticleBody: false,
  },
  parameters: { controls: { disable: true } },
} satisfies Meta;

export default meta;
type Story = StoryObj;

export const AnotherReader: Story = {};

export const ChatOpen: Story = {
  args: {
    composerOpen: true,
  },
};

export const SeveralReaders: Story = {
  args: {
    readers: [you, quietHeron, amberFox],
  },
};

export const OverBlogText: Story = {
  args: {
    readers: [you, quietHeron, amberFox],
    composerOpen: true,
    showArticleBody: true,
  },
};

export const Reconnecting: Story = {
  args: {
    status: "reconnecting",
    composerOpen: true,
  },
};
