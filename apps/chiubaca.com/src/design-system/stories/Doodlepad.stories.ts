import type { Meta, StoryObj } from "../../../.storybook/types";
import DoodlepadPage from "../../components/doodlepad/DoodlepadPage.astro";
import {
  BOARD_HEIGHT,
  BOARD_WIDTH,
  DRAFT_PREVIEW_STROKES,
  SAMPLE_GUEST_DOODLES,
  type DoodlepadPageProps,
} from "../../components/doodlepad/types";

const meta = {
  title: "Patterns/Doodlepad",
  component: DoodlepadPage,
  args: {
    doodles: SAMPLE_GUEST_DOODLES,
    liveCount: 3,
    initialDraftStrokes: [],
    signInOpen: false,
    stampedAs: null,
  },
  parameters: { controls: { disable: true }, amber: { fullPage: true } },
} satisfies Meta<DoodlepadPageProps>;

export default meta;
type Story = StoryObj<DoodlepadPageProps>;

/** Interactive collaborative board with earlier visitors' doodles already pinned. */
export const Board: Story = {};

/** After finishing a doodle: the Google / GitHub sign-in prompt ready to stamp the guest's name. */
export const SignInPrompt: Story = {
  args: {
    initialDraftStrokes: DRAFT_PREVIEW_STROKES,
    signInOpen: true,
  },
};

/** Right after signing in: the guest's doodle is pinned on the sheet with their fresh name stamp. */
export const Stamped: Story = {
  args: {
    doodles: [
      ...SAMPLE_GUEST_DOODLES,
      {
        id: "guest-sun-fresh",
        author: "Alex Chen",
        provider: "google",
        stampX: BOARD_WIDTH / 2 + 64,
        stampY: BOARD_HEIGHT / 2 + 96,
        rotation: -1.6,
        colorId: "terracotta",
        createdLabel: "just now",
        strokes: DRAFT_PREVIEW_STROKES,
        fresh: true,
      },
    ],
    stampedAs: {
      author: "Alex Chen",
      provider: "google",
    },
  },
};

/** A fresh sheet with no guest doodles yet. */
export const EmptyBoard: Story = {
  args: {
    doodles: [],
    liveCount: 1,
  },
};
