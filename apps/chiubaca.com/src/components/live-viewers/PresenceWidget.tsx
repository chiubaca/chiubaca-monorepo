import { COMPOSER_SKETCH, DISMISS_SKETCH, DOT_SKETCH, SEND_SKETCH, TRIGGER_SKETCH } from "./sketch";
import {
  cloudStyle,
  composerPlaceholder,
  inputIdForSlug,
  MAX_MESSAGE_LENGTH,
  presenceTriggerText,
  readerToneIndex,
  readerToneMap,
  type ChatMessage,
  type ConnectionStatus,
  type Reader,
} from "./types";

export interface PresenceWidgetProps {
  slug: string;
  status: ConnectionStatus;
  readers: ReadonlyArray<Reader>;
  ownId: string | null;
  messages: ReadonlyArray<ChatMessage>;
  composerOpen: boolean;
  draft: string;
  onOpen?: () => void;
  onClose?: () => void;
  onDraftChange?: (value: string) => void;
  onSubmit?: (event: Event) => void;
  rootRef?: (element: HTMLDivElement | null) => void;
  triggerRef?: (element: HTMLButtonElement | null) => void;
  inputRef?: (element: HTMLInputElement | null) => void;
}

const ShellSketchFrame = () => (
  <svg
    class="amber-live-readers-sketch"
    viewBox={COMPOSER_SKETCH.viewBox}
    preserveAspectRatio="none"
    aria-hidden="true"
    focusable="false"
  >
    <path
      class="amber-live-readers-highlight amber-live-readers-highlight-wash"
      pathLength="1"
      d={TRIGGER_SKETCH.highlight}
    />
    <path
      class="amber-live-readers-highlight amber-live-readers-highlight-underline"
      pathLength="1"
      d={COMPOSER_SKETCH.highlight}
    />
    <path
      class="amber-live-readers-sketch-primary"
      vector-effect="non-scaling-stroke"
      d={COMPOSER_SKETCH.primary}
    />
    <path
      class="amber-live-readers-sketch-secondary"
      vector-effect="non-scaling-stroke"
      d={COMPOSER_SKETCH.secondary}
    />
  </svg>
);

const ReaderSketchDot = ({ tone }: { tone: number }) => (
  <span class="amber-live-readers-dot" data-tone={String(tone)}>
    <svg viewBox={DOT_SKETCH.viewBox} width="14" height="14" aria-hidden="true" focusable="false">
      <path class="amber-live-readers-dot-halo" d={DOT_SKETCH.halo} />
      <path class="amber-live-readers-dot-dab" d={DOT_SKETCH.dab} />
      <path class="amber-live-readers-dot-scribble" d={DOT_SKETCH.scribble} />
    </svg>
  </span>
);

const SendSketchIcon = () => (
  <svg
    class="amber-live-readers-btn-svg"
    viewBox={SEND_SKETCH.viewBox}
    width="32"
    height="32"
    aria-hidden="true"
    focusable="false"
  >
    <path class="amber-live-readers-btn-hachure" pathLength="1" d={SEND_SKETCH.hachure} />
    <path class="amber-live-readers-btn-ring" d={SEND_SKETCH.ringPrimary} />
    <path class="amber-live-readers-btn-ring-echo" d={SEND_SKETCH.ringSecondary} />
    <path class="amber-live-readers-btn-glyph" d={SEND_SKETCH.arrowStem} />
    <path class="amber-live-readers-btn-glyph" d={SEND_SKETCH.arrowHead} />
    <path class="amber-live-readers-btn-glyph-echo" d={SEND_SKETCH.arrowHeadEcho} />
  </svg>
);

const DismissSketchIcon = () => (
  <svg
    class="amber-live-readers-btn-svg"
    viewBox={DISMISS_SKETCH.viewBox}
    width="28"
    height="28"
    aria-hidden="true"
    focusable="false"
  >
    <path class="amber-live-readers-btn-hachure" pathLength="1" d={DISMISS_SKETCH.hachure} />
    <path
      class="amber-live-readers-btn-ring amber-live-readers-dismiss-ring"
      d={DISMISS_SKETCH.ring}
    />
    <path class="amber-live-readers-btn-glyph" d={DISMISS_SKETCH.strokeA} />
    <path class="amber-live-readers-btn-glyph" d={DISMISS_SKETCH.strokeB} />
    <path class="amber-live-readers-btn-glyph-echo" d={DISMISS_SKETCH.strokeEcho} />
  </svg>
);

/**
 * Subtle live-presence whisper and open-air cloud notes.
 * A single hand-drawn shell smoothly morphs between the quiet presence cue
 * and the inline text input; sent words drift upward into open air like clouds
 * in each reader's own colour before dissolving.
 */
export default function PresenceWidget({
  slug,
  status,
  readers,
  ownId,
  messages,
  composerOpen,
  draft,
  onOpen = () => {},
  onClose = () => {},
  onDraftChange = () => {},
  onSubmit = (event) => event.preventDefault(),
  rootRef,
  triggerRef,
  inputRef,
}: PresenceWidgetProps) {
  const others = readers.filter((reader) => reader.id !== ownId);
  if (others.length === 0) return null;

  const inputId = inputIdForSlug(slug);
  const dotReaders = others.slice(0, 3);
  const triggerLabel = presenceTriggerText(others);
  const tones = readerToneMap(readers, ownId);
  const toneFor = (readerId: string, own: boolean): number =>
    tones.get(readerId) ?? readerToneIndex(readerId, own);

  return (
    <div
      ref={rootRef}
      class="amber-live-readers"
      data-status={status}
      data-open={composerOpen ? "true" : "false"}
    >
      <div
        class="amber-live-readers-sky"
        role="log"
        aria-live="polite"
        aria-relevant="additions text"
        aria-label="Fleeting reader notes"
      >
        {messages.map((message) => {
          const own = message.readerId === ownId;
          const tone = toneFor(message.readerId, own);
          return (
            <p
              key={message.id}
              class="amber-live-readers-cloud"
              data-own={own ? "true" : "false"}
              data-tone={String(tone)}
              style={cloudStyle(message.id, message.text, own)}
            >
              <span class="amber-live-readers-cloud-text">{message.text}</span>
              <span class="amber-live-readers-cloud-author">{own ? "You" : message.name}</span>
            </p>
          );
        })}
      </div>

      <div class="amber-live-readers-shell">
        <ShellSketchFrame />
        <span
          class="amber-live-readers-dots"
          aria-hidden="true"
          onClick={!composerOpen ? onOpen : undefined}
        >
          {dotReaders.map((reader) => (
            <ReaderSketchDot key={reader.id} tone={toneFor(reader.id, false)} />
          ))}
        </span>

        <div class="amber-live-readers-morph">
          <div
            class="amber-live-readers-pane amber-live-readers-trigger-pane"
            aria-hidden={composerOpen}
          >
            <button
              ref={triggerRef}
              type="button"
              class="amber-live-readers-trigger"
              tabIndex={composerOpen ? -1 : 0}
              aria-expanded={composerOpen}
              aria-label={`${triggerLabel}. Click to send a fleeting note.`}
              onClick={onOpen}
            >
              <span class="amber-live-readers-label">{triggerLabel}</span>
            </button>
          </div>

          <div
            class="amber-live-readers-pane amber-live-readers-composer-pane"
            aria-hidden={!composerOpen}
          >
            <form class="amber-live-readers-composer" onSubmit={onSubmit}>
              <label class="amber-visually-hidden" for={inputId}>
                Send a fleeting note
              </label>
              <input
                ref={inputRef}
                id={inputId}
                class="amber-live-readers-input"
                type="text"
                name="message"
                autocomplete="off"
                maxLength={MAX_MESSAGE_LENGTH}
                placeholder={composerPlaceholder(others, status)}
                value={draft}
                tabIndex={composerOpen ? 0 : -1}
                disabled={status !== "open"}
                onInput={(event) => onDraftChange((event.currentTarget as HTMLInputElement).value)}
              />
              <button
                type="submit"
                class="amber-live-readers-send"
                aria-label="Send fleeting note"
                tabIndex={composerOpen ? 0 : -1}
                disabled={!draft.trim() || status !== "open"}
              >
                <SendSketchIcon />
              </button>
              <button
                type="button"
                class="amber-live-readers-dismiss"
                aria-label="Hide note input"
                tabIndex={composerOpen ? 0 : -1}
                onClick={onClose}
              >
                <DismissSketchIcon />
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
