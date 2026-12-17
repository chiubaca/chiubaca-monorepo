import type { Meta, StoryObj } from "../../../.storybook/types";
import NoteLikeButtonExample from "./NoteLikeButtonExample.astro";

const meta = {
  title: "Components/Like button",
  component: NoteLikeButtonExample,
  args: {
    count: 12,
    liked: false,
    pending: false,
    inColophon: false,
  },
  parameters: { controls: { disable: true } },
} satisfies Meta;

export default meta;
type Story = StoryObj;

export const Default: Story = {};

export const Liked: Story = {
  args: {
    count: 13,
    liked: true,
  },
};

export const FirstLike: Story = {
  args: {
    count: 0,
    liked: false,
  },
};

export const Loading: Story = {
  args: {
    count: null,
    liked: false,
  },
};

export const InColophon: Story = {
  args: {
    count: 12,
    liked: false,
    inColophon: true,
  },
};
