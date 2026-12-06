"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import { ResultCard } from "./ResultCard";
import { useBodyView, useShop } from "./ShopProvider";

type Brief = { title: string | null; garment: string | null; season: string | null; weight: string | null; composition: string | null; stretch: string | null; colours: string | null; quantity: string | null };
type Message = {
  role: "user" | "assistant";
  text: string;
  /** The assistant's question, shown in bold under its reply. */
  question?: string | null;
  /** A photo the brand sent with this message (shown in the chat only). */
  image?: string;
  /** Remembered across tab refreshes even after the photo data is omitted from storage. */
  hasImage?: boolean;
  fabrics?: { id: number; why: string }[];
  quickReplies?: string[];
};

const STORE = "venduo-assistant";

/** Renders inline **bold** segments safely without HTML injection. */
function renderBold(line: string) {
  return line.split(/(\*\*[^*]+\*\*)/g).filter(Boolean).map((part, i) =>
    part.startsWith("**") && part.endsWith("**") && part.length > 4
      ? <strong key={i}>{part.slice(2, -2)}</strong>
      : part,
  );
}

/** Splits assistant text into lines, highlighting full **bold** lines cleanly. */
function renderAssistantLines(text: string) {
  return text.split(/\n+/).map((raw) => raw.trim()).filter(Boolean).map((line, i) => {
    const fullBold = line.startsWith("**") && line.endsWith("**") && line.indexOf("**", 2) === line.length - 2;
    return <p key={i} className={fullBold ? "msg-important" : undefined}>{renderBold(line)}</p>;
  });
}

/** A photo from the computer or phone as a JPEG of at most 1024 px, so it uploads quickly. */
async function shrink(file: File) {
  const img = new Image();
  img.src = URL.createObjectURL(file);
  await img.decode();
  const scale = Math.min(1, 1024 / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  URL.revokeObjectURL(img.src);
  return canvas.toDataURL("image/jpeg", 0.85);
}

/**
 * The fabric assistant: the brand says what it is making, or sends a photo of the piece, and gets
 * fabrics from the catalog with a reason for each. A start screen, then the conversation, with what
 * the assistant has understood at the top. The conversation stays in this browser tab.
 */
export function AssistantView() {
  const { t, lang, idx } = useShop();
  const router = useRouter();
  useBodyView("assistant");
  const [messages, setMessages] = useState<Message[]>([]);
  const [brief, setBrief] = useState<Brief | null>(null);
  const [text, setText] = useState("");
  const [image, setImage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Set when a reply takes longer than usual, to say so instead of looking stuck. */
  const [slow, setSlow] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // The conversation survives a refresh of this tab (photos are not kept, to stay small).
  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(STORE) ?? "null") as { messages: Message[]; brief: Brief | null } | null;
      if (saved?.messages?.length) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- restoring this tab's conversation once
        setMessages(saved.messages);
        setBrief(saved.brief);
      }
    } catch { /* no storage: start fresh */ }
  }, []);
  useEffect(() => {
    if (!messages.length) return;
    try { sessionStorage.setItem(STORE, JSON.stringify({ messages: messages.map(({ image: _i, ...m }) => m), brief })); } catch { /* not kept */ }
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, brief, busy]);

  async function send(say: string) {
    const words = say.trim();
    if ((!words && !image) || busy) return;
    const mine: Message = { role: "user", text: words, image: image ?? undefined, hasImage: Boolean(image) };
    const next = [...messages, mine];
    const hasPhoto = next.some((m) => m.role === "user" && (m.image || m.hasImage));
    setMessages(next);
    setText("");
    setImage(null);
    setError(null);
    setBusy(true);
    setSlow(false);
    const slowTimer = setTimeout(() => setSlow(true), 20_000);
    try {
      const res = await api<{ reply: string; question: string | null; fabrics: { id: number; why: string }[]; quickReplies: string[]; brief: Brief }>("/api/brand/assistant", {
        body: {
          lang,
          messages: next.map((m) => ({ role: m.role, text: [m.text || (m.image ? t("Here's a photo of the piece.") : ""), m.question].filter(Boolean).join(" "), fabricIds: m.fabrics?.map((f) => f.id) })),
          image: mine.image ? { mime: "image/jpeg", data: mine.image.slice(mine.image.indexOf(",") + 1) } : null,
          hasPhoto,
        },
      });
      setMessages([...next, { role: "assistant", text: res.reply, question: res.question, fabrics: res.fabrics.filter((f) => idx.fabric(f.id)), quickReplies: res.quickReplies }]);
      setBrief(res.brief);
    } catch (err) {
      // The server's messages are in English; known ones read in the brand's language.
      setError(err instanceof ApiError ? t(err.message) : t("Something went wrong. Try again."));
    }
    clearTimeout(slowTimer);
    setBusy(false);
  }

  const restart = () => { setMessages([]); setBrief(null); setError(null); try { sessionStorage.removeItem(STORE); } catch { /* fine */ } };
  const pickPhoto = async (f: File | undefined) => { if (f) setImage(await shrink(f)); };
  const photoInput = <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; pickPhoto(f); }} />;
  const attachment = image && (
    <div className="chat-attachment">
      <img src={image} alt={t("Photo of the piece")} />
      <button type="button" className="link" onClick={() => setImage(null)}>{t("Remove")}</button>
    </div>
  );

  // The start screen: one question and a big box, like a brief.
  if (!messages.length) {
    return (
      <div className="assistant assistant-start">
        <h1>{t("What fabric are we finding today?")}</h1>
        <form onSubmit={(e) => { e.preventDefault(); send(text); }}>
          <div className="start-box">
            <textarea
              value={text}
              rows={6}
              autoFocus
              placeholder={t("A black oversized hoodie for winter, heavy cotton, about 300 kg.")}
              aria-label={t("What are you making?")}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send(text); } }}
            />
            {attachment}
            <button type="button" className="add-ref" onClick={() => fileRef.current?.click()}>＋ {t("Add a photo of the piece")}</button>
            {photoInput}
          </div>
          <p className="start-hint">{t("More detail (the piece, season, weight, feel, colours, quantity) gets you closer fabrics.")}</p>
          <div className="start-actions">
            <button className="pill-btn" disabled={busy || (!text.trim() && !image)}>{t("Start the chat")} <span aria-hidden="true">{lang === "ar" ? "←" : "→"}</span></button>
            <span className="muted">{t("or")}</span>
            <button type="button" className="link" onClick={() => router.push("/brand/fabrics")}>{t("Browse fabrics with filters instead")}</button>
          </div>
          {error && <p className="error-text" role="alert">{error}</p>}
          <button type="button" className="link back-link" onClick={() => router.push("/brand")}>{t("Back")}</button>
        </form>
      </div>
    );
  }

  const last = messages[messages.length - 1];

  return (
    <div className="assistant">
      <div className="chat-bar">
        <button type="button" className="link" onClick={() => router.push("/brand/fabrics")}>{t("Browse with filters")}</button>
        <button type="button" className="link" onClick={restart}>{t("Start over")}</button>
      </div>

      <div className="chat" aria-live="polite">
        {messages.map((m, i) => (
          <div key={i} className={`msg from-${m.role}`}>
            {m.image && <img className="msg-photo" src={m.image} alt={t("Photo of the piece")} />}
            {m.role === "user" ? (m.text && <p className="msg-bubble">{m.text}</p>) : (
              <div className="msg-text">
                {m.text && renderAssistantLines(m.text)}
                {m.question && <p className="msg-question">{renderBold(m.question)}</p>}
              </div>
            )}
            {!!m.fabrics?.length && (
              <div className="row compact-row chat-fabrics">
                {m.fabrics.map((f) => idx.fabric(f.id) && <ResultCard key={f.id} f={idx.fabric(f.id)!} note={f.why} compact />)}
              </div>
            )}
          </div>
        ))}
        {busy && <div className="msg from-assistant"><p className="msg-typing">{t(slow ? "Taking longer than usual…" : "Thinking…")}</p></div>}
        {error && <div className="msg from-assistant"><p className="error-text" role="alert">{error}</p></div>}
        {!busy && last.role === "assistant" && !!last.quickReplies?.length && (
          <div className="quick-replies">
            {last.quickReplies.map((q) => <button key={q} type="button" onClick={() => send(q)}>{q}</button>)}
          </div>
        )}
        <div ref={endRef} />
      </div>

      <form className="composer" onSubmit={(e) => { e.preventDefault(); send(text); }}>
        {attachment}
        <textarea
          value={text}
          rows={1}
          placeholder={t("Tell me more, or ask about a fabric")}
          aria-label={t("Your message")}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(text); } }}
        />
        <div className="composer-row">
          <button type="button" className="add-ref" disabled={busy} onClick={() => fileRef.current?.click()}>＋ {t("Add a photo")}</button>
          {photoInput}
          <button className="send-btn" aria-label={t("Send")} disabled={busy || (!text.trim() && !image)}>↑</button>
        </div>
      </form>
    </div>
  );
}
