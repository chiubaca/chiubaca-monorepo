import { useEffect, useRef, useState } from "preact/hooks";
import { NOTE_LIKES_EVENT, type NoteLikesEventDetail } from "../journal/note-like";
import PresenceWidget from "./PresenceWidget";
import {
  cloudLifetimeMs,
  MAX_MESSAGE_LENGTH,
  type ChatMessage,
  type ConnectionStatus,
  type Reader,
} from "./types";

export interface LiveReadersProps {
  slug: string;
  /** WebSocket origin, e.g. `wss://live-viewers.chiubaca.com`. Derived when omitted. */
  endpoint?: string;
}

type ServerMessage =
  | { type: "welcome"; you: Reader; readers: Reader[] }
  | { type: "presence"; readers: Reader[] }
  | { type: "chat"; message: ChatMessage }
  | { type: "likes"; count: number }
  | { type: "pong" };

interface StoredIdentity {
  id: string;
  name?: string;
}

const STORAGE_KEY = "amber-live-reader-v1";
const MAX_MESSAGES = 24;

const randomId = (): string => {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
  } catch {
    // Fall through to getRandomValues.
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  }
  return `reader-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
};

const readIdentity = (): StoredIdentity => {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed === "object" && parsed !== null) {
        const { id, name } = parsed as Partial<StoredIdentity>;
        if (typeof id === "string" && /^[a-zA-Z0-9_-]{8,80}$/.test(id)) {
          return {
            id,
            ...(typeof name === "string" && name.trim() ? { name: name.trim() } : {}),
          };
        }
      }
    }
  } catch {
    // Storage may be unavailable in private or restricted contexts.
  }
  const identity: StoredIdentity = { id: randomId() };
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(identity));
  } catch {
    // The in-memory identity still works for this page view.
  }
  return identity;
};

const rememberName = (identity: StoredIdentity, name: string): StoredIdentity => {
  if (!name || identity.name === name) return identity;
  const next = { ...identity, name };
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage failures.
  }
  return next;
};

const resolveEndpoint = (endpoint: string | undefined): string => {
  const configured = endpoint?.trim();
  if (configured) return configured.replace(/\/+$/, "");
  if (typeof window === "undefined") return "wss://live-viewers.chiubaca.com";
  const { hostname, protocol } = window.location;
  if (hostname === "chiubaca.com" || hostname.endsWith(".chiubaca.com")) {
    return "wss://live-viewers.chiubaca.com";
  }
  return `${protocol === "https:" ? "wss" : "ws"}://${hostname}:1337`;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const parseReader = (value: unknown): Reader | undefined => {
  if (!isRecord(value)) return undefined;
  if (typeof value.id !== "string" || typeof value.name !== "string") return undefined;
  return { id: value.id, name: value.name };
};

const parseReaders = (value: unknown): Reader[] | undefined => {
  if (!Array.isArray(value)) return undefined;
  const readers: Reader[] = [];
  for (const item of value) {
    const reader = parseReader(item);
    if (reader) readers.push(reader);
  }
  return readers;
};

const parseServerMessage = (data: string): ServerMessage | undefined => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(data);
  } catch {
    return undefined;
  }
  if (!isRecord(parsed) || typeof parsed.type !== "string") return undefined;
  if (parsed.type === "welcome") {
    const you = parseReader(parsed.you);
    const readers = parseReaders(parsed.readers);
    if (!you || !readers) return undefined;
    return { type: "welcome", you, readers };
  }
  if (parsed.type === "presence") {
    const readers = parseReaders(parsed.readers);
    if (!readers) return undefined;
    return { type: "presence", readers };
  }
  if (parsed.type === "chat") {
    if (!isRecord(parsed.message)) return undefined;
    const { id, readerId, name, text, sentAt } = parsed.message;
    if (
      typeof id !== "string" ||
      typeof readerId !== "string" ||
      typeof name !== "string" ||
      typeof text !== "string" ||
      typeof sentAt !== "number"
    ) {
      return undefined;
    }
    return { type: "chat", message: { id, readerId, name, text, sentAt } };
  }
  if (parsed.type === "likes") {
    if (typeof parsed.count !== "number" || !Number.isFinite(parsed.count)) return undefined;
    return { type: "likes", count: parsed.count };
  }
  if (parsed.type === "pong") return { type: "pong" };
  return undefined;
};

export default function LiveReaders({ slug, endpoint }: LiveReadersProps) {
  const [isReading, setIsReading] = useState(false);
  const [status, setStatus] = useState<ConnectionStatus>("idle");
  const [ownId, setOwnId] = useState<string | null>(null);
  const [readers, setReaders] = useState<Reader[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [composerOpen, setComposerOpen] = useState(false);
  const [draft, setDraft] = useState("");

  const socketRef = useRef<WebSocket | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const draftRef = useRef("");
  const messageTimers = useRef(new Map<string, number>());

  draftRef.current = draft;

  // Count the reader as present only after they scroll into the article body.
  useEffect(() => {
    if (isReading) return;
    const article = document.querySelector<HTMLElement>(".amber-article-reading");
    if (!article) {
      setIsReading(true);
      return;
    }
    if (typeof IntersectionObserver === "undefined") {
      const onScroll = () => {
        const rect = article.getBoundingClientRect();
        if (rect.top < window.innerHeight * 0.9 && rect.bottom > 0) {
          setIsReading(true);
          window.removeEventListener("scroll", onScroll);
        }
      };
      window.addEventListener("scroll", onScroll, { passive: true });
      onScroll();
      return () => window.removeEventListener("scroll", onScroll);
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setIsReading(true);
            observer.disconnect();
            break;
          }
        }
      },
      { rootMargin: "0px 0px -10% 0px", threshold: 0 },
    );
    observer.observe(article);
    return () => observer.disconnect();
  }, [isReading]);

  // Connect only once the reader has reached the article; stay out of the way otherwise.
  useEffect(() => {
    if (!isReading || !slug) return;
    let disposed = false;
    let attempt = 0;
    let retryTimer: number | undefined;
    let identity = readIdentity();
    setOwnId(identity.id);

    const scheduleReconnect = () => {
      if (disposed) return;
      const delay = Math.min(1000 * 2 ** Math.min(attempt, 4), 15_000);
      attempt += 1;
      retryTimer = window.setTimeout(connect, delay);
    };

    const handleMessage = (raw: string) => {
      const message = parseServerMessage(raw);
      if (!message) return;
      if (message.type === "welcome") {
        identity = rememberName(identity, message.you.name);
        setOwnId(message.you.id);
        setReaders(message.readers);
        return;
      }
      if (message.type === "presence") {
        setReaders(message.readers);
        return;
      }
      if (message.type === "likes") {
        window.dispatchEvent(
          new CustomEvent<NoteLikesEventDetail>(NOTE_LIKES_EVENT, {
            detail: { slug, count: message.count },
          }),
        );
        return;
      }
      if (message.type === "chat") {
        const chat = message.message;
        setMessages((previous) => {
          if (previous.some((item) => item.id === chat.id)) return previous;
          return [...previous, chat].slice(-MAX_MESSAGES);
        });
        if (!messageTimers.current.has(chat.id)) {
          const timer = window.setTimeout(() => {
            messageTimers.current.delete(chat.id);
            setMessages((previous) => previous.filter((item) => item.id !== chat.id));
          }, cloudLifetimeMs(chat.text));
          messageTimers.current.set(chat.id, timer);
        }
      }
    };

    const connect = () => {
      if (disposed) return;
      setStatus(attempt === 0 ? "connecting" : "reconnecting");
      const params = new URLSearchParams({ id: identity.id });
      if (identity.name) params.set("name", identity.name);
      const url = `${resolveEndpoint(endpoint)}/ws/${encodeURIComponent(slug)}?${params.toString()}`;
      let socket: WebSocket;
      try {
        socket = new WebSocket(url);
      } catch {
        scheduleReconnect();
        return;
      }
      socketRef.current = socket;
      socket.addEventListener("open", () => {
        if (disposed) return;
        attempt = 0;
        setStatus("open");
      });
      socket.addEventListener("message", (event) => {
        if (disposed || typeof event.data !== "string") return;
        handleMessage(event.data);
      });
      socket.addEventListener("close", () => {
        if (disposed) return;
        if (socketRef.current === socket) socketRef.current = null;
        setStatus("reconnecting");
        scheduleReconnect();
      });
      socket.addEventListener("error", () => {
        // The close handler schedules the reconnect.
      });
    };

    const onOnline = () => {
      if (disposed) return;
      const socket = socketRef.current;
      if (socket && socket.readyState <= WebSocket.OPEN) return;
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
      attempt = 0;
      connect();
    };

    window.addEventListener("online", onOnline);
    connect();

    return () => {
      disposed = true;
      window.removeEventListener("online", onOnline);
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
      const socket = socketRef.current;
      socketRef.current = null;
      if (socket) {
        try {
          socket.close(1000, "Reader left");
        } catch {
          // Already closed.
        }
      }
    };
  }, [isReading, slug, endpoint]);

  const others = readers.filter((reader) => reader.id !== ownId);
  const visible = isReading && others.length > 0;

  useEffect(() => {
    if (!visible) {
      setComposerOpen(false);
    }
  }, [visible]);

  useEffect(() => {
    if (composerOpen) {
      inputRef.current?.focus({ preventScroll: true });
    }
  }, [composerOpen]);

  useEffect(() => {
    if (!composerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setComposerOpen(false);
        requestAnimationFrame(() => triggerRef.current?.focus());
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      if (draftRef.current.trim()) return;
      const root = rootRef.current;
      if (root && event.target instanceof Node && !root.contains(event.target)) {
        setComposerOpen(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [composerOpen]);

  useEffect(() => {
    const timers = messageTimers.current;
    return () => {
      for (const timer of timers.values()) window.clearTimeout(timer);
      timers.clear();
    };
  }, []);

  if (!isReading) return null;

  const onSubmit = (event: Event) => {
    event.preventDefault();
    const text = draft.trim();
    if (!text) return;
    const socket = socketRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) return;
    try {
      socket.send(JSON.stringify({ type: "chat", text: text.slice(0, MAX_MESSAGE_LENGTH) }));
    } catch {
      return;
    }
    setDraft("");
  };

  return (
    <PresenceWidget
      slug={slug}
      status={status}
      readers={readers}
      ownId={ownId}
      messages={messages}
      composerOpen={composerOpen}
      draft={draft}
      onOpen={() => setComposerOpen(true)}
      onClose={() => {
        setComposerOpen(false);
        requestAnimationFrame(() => triggerRef.current?.focus());
      }}
      onDraftChange={setDraft}
      onSubmit={onSubmit}
      rootRef={(element) => {
        rootRef.current = element;
      }}
      triggerRef={(element) => {
        triggerRef.current = element;
      }}
      inputRef={(element) => {
        inputRef.current = element;
      }}
    />
  );
}
