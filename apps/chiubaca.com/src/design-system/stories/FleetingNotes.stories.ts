import type { Meta, StoryObj } from "../../../.storybook/types";
import FleetingNotesIndex from "../../components/journal/FleetingNotesIndex.astro";
import { noteFixtures } from "./note-fixtures";

const meta = {
  title: "Patterns/Fleeting notes",
  component: FleetingNotesIndex,
  args: { notes: noteFixtures },
  parameters: { controls: { disable: true }, amber: { fullPage: true } },
} satisfies Meta;

export default meta;
type Story = StoryObj;

export const AllNotes: Story = {};
export const Empty: Story = {
  args: { notes: [] },
};
