export type DoodleColorId = "ink" | "ochre" | "terracotta" | "pine" | "cobalt" | "plum";

export type DoodleBrushId = "fine" | "medium" | "marker";

export type AuthProvider = "google" | "github";

/** Canonical scene-space coordinate in CSS pixels at zoom = 1, centered around (0, 0). */
export type DoodlePoint = [number, number];

export interface DoodleColor {
  id: DoodleColorId;
  label: string;
  light: string;
  dark: string;
}

export interface DoodleBrush {
  id: DoodleBrushId;
  label: string;
  width: number;
  dotSize: number;
}

export interface DoodleStroke {
  colorId: DoodleColorId;
  width: number;
  seed: number;
  points: DoodlePoint[];
}

export interface GuestDoodle {
  id: string;
  author: string;
  provider: AuthProvider;
  /** Stamp anchor in scene coordinates (origin 0,0 is the center of the board). */
  stampX: number;
  stampY: number;
  /** Subtle stamp tilt in degrees. */
  rotation: number;
  colorId: DoodleColorId;
  createdLabel: string;
  strokes: DoodleStroke[];
  /** True when just stamped in the current session. */
  fresh?: boolean;
}

export interface DoodlepadPageProps {
  /** Pre-existing doodles left by earlier visitors. */
  doodles?: GuestDoodle[];
  /** Number of guests currently viewing or drawing on the board. */
  liveCount?: number;
  /** Initial draft strokes on the active layer (useful for Storybook states). */
  initialDraftStrokes?: DoodleStroke[];
  /** Open the Google / GitHub sign-in prompt immediately. */
  signInOpen?: boolean;
  /** Pre-filled confirmation banner after stamping a doodle. */
  stampedAs?: {
    author: string;
    provider: AuthProvider;
  } | null;
  /** Worker base URL for live WebSockets, persistence, and OAuth. */
  endpoint?: string;
  /** When true (Storybook), simulates auth/stamping locally without network calls. */
  preview?: boolean;
}

export const BOARD_WIDTH = 2200;
export const BOARD_HEIGHT = 1400;

export const DOODLE_PALETTE: readonly DoodleColor[] = [
  { id: "ink", label: "Ink & chalk", light: "#303d36", dark: "#f3f1ea" },
  { id: "ochre", label: "Warm ochre", light: "#856230", dark: "#f2d085" },
  { id: "terracotta", label: "Terracotta", light: "#a64432", dark: "#f29a86" },
  { id: "pine", label: "Pine green", light: "#2a6b58", dark: "#8fd6be" },
  { id: "cobalt", label: "Cobalt blue", light: "#35568a", dark: "#9ec2f5" },
  { id: "plum", label: "Damson plum", light: "#74457a", dark: "#dba8e0" },
] as const;

export const DOODLE_BRUSHES: readonly DoodleBrush[] = [
  { id: "fine", label: "Fine pen", width: 2.2, dotSize: 5 },
  { id: "medium", label: "Sketch pen", width: 3.8, dotSize: 8 },
  { id: "marker", label: "Felt marker", width: 6.8, dotSize: 12 },
] as const;

export const COLOR_BY_ID: Record<DoodleColorId, DoodleColor> = Object.fromEntries(
  DOODLE_PALETTE.map((c) => [c.id, c]),
) as Record<DoodleColorId, DoodleColor>;

const CX = BOARD_WIDTH / 2;
const CY = BOARD_HEIGHT / 2;
const shift = (pts: DoodlePoint[], dx: number, dy: number): DoodlePoint[] =>
  pts.map(([x, y]) => [x + dx, y + dy]);

export const SAMPLE_GUEST_DOODLES: GuestDoodle[] = [
  {
    id: "guest-coffee",
    author: "Maya Lin",
    provider: "google",
    stampX: CX - 295,
    stampY: CY - 62,
    rotation: -2.4,
    colorId: "ochre",
    createdLabel: "2m ago",
    strokes: [
      {
        colorId: "ochre",
        width: 3.4,
        seed: 101,
        points: shift(
          [
            [78, 108],
            [82, 162],
            [94, 174],
            [148, 173],
            [158, 160],
            [161, 108],
            [78, 108],
          ],
          CX - 460,
          CY - 270,
        ),
      },
      {
        colorId: "ochre",
        width: 3.2,
        seed: 102,
        points: shift(
          [
            [160, 121],
            [179, 121],
            [184, 136],
            [177, 152],
            [159, 153],
          ],
          CX - 460,
          CY - 270,
        ),
      },
      {
        colorId: "terracotta",
        width: 2.4,
        seed: 103,
        points: shift(
          [
            [104, 96],
            [98, 82],
            [108, 70],
            [103, 57],
          ],
          CX - 460,
          CY - 270,
        ),
      },
      {
        colorId: "terracotta",
        width: 2.4,
        seed: 104,
        points: shift(
          [
            [131, 95],
            [125, 81],
            [135, 68],
            [129, 54],
          ],
          CX - 460,
          CY - 270,
        ),
      },
    ],
  },
  {
    id: "guest-cat",
    author: "@samk",
    provider: "github",
    stampX: CX - 255,
    stampY: CY + 224,
    rotation: 1.9,
    colorId: "cobalt",
    createdLabel: "14m ago",
    strokes: [
      {
        colorId: "cobalt",
        width: 3.4,
        seed: 201,
        points: shift(
          [
            [102, 376],
            [110, 344],
            [134, 366],
            [164, 365],
            [186, 343],
            [194, 376],
            [202, 412],
            [186, 444],
            [150, 452],
            [112, 444],
            [96, 412],
            [102, 376],
          ],
          CX - 455,
          CY - 265,
        ),
      },
      {
        colorId: "ink",
        width: 2.6,
        seed: 202,
        points: shift(
          [
            [124, 402],
            [132, 394],
            [140, 402],
          ],
          CX - 455,
          CY - 265,
        ),
      },
      {
        colorId: "ink",
        width: 2.6,
        seed: 203,
        points: shift(
          [
            [158, 402],
            [166, 394],
            [174, 402],
          ],
          CX - 455,
          CY - 265,
        ),
      },
      {
        colorId: "terracotta",
        width: 2.4,
        seed: 204,
        points: shift(
          [
            [145, 412],
            [151, 418],
            [156, 412],
          ],
          CX - 455,
          CY - 265,
        ),
      },
      {
        colorId: "cobalt",
        width: 2.2,
        seed: 205,
        points: shift(
          [
            [138, 424],
            [145, 428],
            [151, 421],
            [157, 428],
            [164, 424],
          ],
          CX - 455,
          CY - 265,
        ),
      },
      {
        colorId: "cobalt",
        width: 2,
        seed: 206,
        points: shift(
          [
            [78, 408],
            [106, 413],
          ],
          CX - 455,
          CY - 265,
        ),
      },
      {
        colorId: "cobalt",
        width: 2,
        seed: 207,
        points: shift(
          [
            [80, 424],
            [107, 422],
          ],
          CX - 455,
          CY - 265,
        ),
      },
      {
        colorId: "cobalt",
        width: 2,
        seed: 208,
        points: shift(
          [
            [192, 413],
            [220, 407],
          ],
          CX - 455,
          CY - 265,
        ),
      },
      {
        colorId: "cobalt",
        width: 2,
        seed: 209,
        points: shift(
          [
            [191, 422],
            [218, 425],
          ],
          CX - 455,
          CY - 265,
        ),
      },
    ],
  },
  {
    id: "guest-plane",
    author: "Priya R.",
    provider: "google",
    stampX: CX + 310,
    stampY: CY - 44,
    rotation: -1.8,
    colorId: "pine",
    createdLabel: "1h ago",
    strokes: [
      {
        colorId: "pine",
        width: 3.4,
        seed: 301,
        points: shift(
          [
            [742, 118],
            [858, 84],
            [818, 166],
            [784, 134],
            [742, 118],
          ],
          CX - 480,
          CY - 270,
        ),
      },
      {
        colorId: "pine",
        width: 2.6,
        seed: 302,
        points: shift(
          [
            [858, 84],
            [784, 134],
            [788, 162],
            [804, 148],
          ],
          CX - 480,
          CY - 270,
        ),
      },
      {
        colorId: "plum",
        width: 2.3,
        seed: 303,
        points: shift(
          [
            [668, 188],
            [692, 174],
            [712, 186],
            [704, 200],
            [692, 191],
            [706, 162],
            [736, 146],
          ],
          CX - 480,
          CY - 270,
        ),
      },
      {
        colorId: "ochre",
        width: 2.4,
        seed: 304,
        points: shift(
          [
            [876, 126],
            [880, 142],
            [894, 146],
            [880, 150],
            [876, 164],
            [872, 150],
            [858, 146],
            [872, 142],
            [876, 126],
          ],
          CX - 480,
          CY - 270,
        ),
      },
    ],
  },
  {
    id: "guest-mushroom",
    author: "Jules T.",
    provider: "github",
    stampX: CX - 720,
    stampY: CY + 128,
    rotation: 2.2,
    colorId: "terracotta",
    createdLabel: "3h ago",
    strokes: [
      {
        colorId: "terracotta",
        width: 3.6,
        seed: 501,
        points: [
          [CX - 790, CY + 45],
          [CX - 775, CY - 5],
          [CX - 725, CY - 24],
          [CX - 675, CY - 4],
          [CX - 660, CY + 45],
          [CX - 790, CY + 45],
        ],
      },
      {
        colorId: "ochre",
        width: 3.2,
        seed: 502,
        points: [
          [CX - 745, CY + 46],
          [CX - 748, CY + 96],
          [CX - 702, CY + 96],
          [CX - 706, CY + 46],
        ],
      },
      {
        colorId: "ink",
        width: 2.8,
        seed: 503,
        points: [
          [CX - 742, CY + 12],
          [CX - 734, CY + 10],
          [CX - 734, CY + 18],
          [CX - 742, CY + 12],
        ],
      },
      {
        colorId: "ink",
        width: 2.8,
        seed: 504,
        points: [
          [CX - 702, CY + 22],
          [CX - 694, CY + 20],
          [CX - 694, CY + 28],
          [CX - 702, CY + 22],
        ],
      },
    ],
  },
  {
    id: "guest-moon",
    author: "Nadia K.",
    provider: "google",
    stampX: CX + 710,
    stampY: CY + 240,
    rotation: -2.1,
    colorId: "plum",
    createdLabel: "5h ago",
    strokes: [
      {
        colorId: "plum",
        width: 3.6,
        seed: 601,
        points: [
          [CX + 730, CY + 112],
          [CX + 694, CY + 124],
          [CX + 676, CY + 158],
          [CX + 692, CY + 196],
          [CX + 732, CY + 206],
          [CX + 710, CY + 186],
          [CX + 706, CY + 152],
          [CX + 730, CY + 112],
        ],
      },
      {
        colorId: "ochre",
        width: 2.4,
        seed: 602,
        points: [
          [CX + 756, CY + 136],
          [CX + 762, CY + 150],
          [CX + 776, CY + 154],
          [CX + 762, CY + 158],
          [CX + 756, CY + 172],
          [CX + 750, CY + 158],
          [CX + 736, CY + 154],
          [CX + 750, CY + 150],
          [CX + 756, CY + 136],
        ],
      },
    ],
  },
];

export const DRAFT_PREVIEW_STROKES: DoodleStroke[] = [
  {
    colorId: "terracotta",
    width: 3.8,
    seed: 401,
    points: [
      [CX, CY - 42],
      [CX + 30, CY - 34],
      [CX + 44, CY - 6],
      [CX + 36, CY + 26],
      [CX + 4, CY + 42],
      [CX - 30, CY + 32],
      [CX - 44, CY],
      [CX - 32, CY - 32],
      [CX, CY - 42],
    ],
  },
  {
    colorId: "ochre",
    width: 3.2,
    seed: 402,
    points: [
      [CX, CY - 60],
      [CX + 1, CY - 82],
    ],
  },
  {
    colorId: "ochre",
    width: 3.2,
    seed: 403,
    points: [
      [CX + 40, CY - 46],
      [CX + 58, CY - 62],
    ],
  },
  {
    colorId: "ochre",
    width: 3.2,
    seed: 404,
    points: [
      [CX + 60, CY - 2],
      [CX + 82, CY],
    ],
  },
  {
    colorId: "ochre",
    width: 3.2,
    seed: 405,
    points: [
      [CX + 44, CY + 40],
      [CX + 62, CY + 56],
    ],
  },
  {
    colorId: "ochre",
    width: 3.2,
    seed: 406,
    points: [
      [CX + 2, CY + 58],
      [CX + 1, CY + 80],
    ],
  },
  {
    colorId: "ochre",
    width: 3.2,
    seed: 407,
    points: [
      [CX - 40, CY + 42],
      [CX - 58, CY + 58],
    ],
  },
  {
    colorId: "ochre",
    width: 3.2,
    seed: 408,
    points: [
      [CX - 60, CY],
      [CX - 84, CY - 2],
    ],
  },
  {
    colorId: "ochre",
    width: 3.2,
    seed: 409,
    points: [
      [CX - 44, CY - 44],
      [CX - 60, CY - 60],
    ],
  },
  {
    colorId: "ink",
    width: 2.8,
    seed: 410,
    points: [
      [CX - 18, CY + 8],
      [CX - 6, CY + 20],
      [CX + 10, CY + 20],
      [CX + 20, CY + 7],
    ],
  },
  {
    colorId: "ink",
    width: 3,
    seed: 411,
    points: [
      [CX - 14, CY - 11],
      [CX - 12, CY - 7],
    ],
  },
  {
    colorId: "ink",
    width: 3,
    seed: 412,
    points: [
      [CX + 14, CY - 11],
      [CX + 16, CY - 7],
    ],
  },
];
