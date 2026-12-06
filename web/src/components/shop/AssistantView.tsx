"use client";

import { useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import { ResultCard } from "./ResultCard";
import { useBodyView, useShop } from "./ShopProvider";

type Message = {
  role: "user" | "assistant";
  text: string;
  /** A photo the brand sent with this message (shown in the chat only). */
  image?: string;
  fabrics?: { id: number; why: string }[];
  quickReplies?: string[];
};

const STORE = "venduo-assistant";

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
 * fabrics from the catalog with a reason for each. The conversation stays in this browser tab.
 */
export function AssistantView() {
  const { t, lang, idx } = useShop();
  useBodyView("assistant");
  const greeting: Message = {
    role: "assistant",
    text: t("Hi! Tell me what you're making (the piece, the season, the feel you want), or send a photo of it, and I'll suggest fabrics we have."),
    quickReplies: [t("A heavy winter hoodie"), t("A light cotton summer tee"), t("Stretch jeans"), t("Wide-leg trousers")],
  };
  const [messages, setMessages] = useState<Message[]>([greeting]);
  const [text, setText] = useState("");
  const [image, setImage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // The conversation survives a refresh of this tab (photos are not kept, to stay small).
  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(STORE) ?? "null") as Message[] | null;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- restoring this tab's conversation once
      if (saved?.length) setMessages(saved);
    } catch { /* no storage: start fresh */ }
  }, []);
  useEffect(() => {
    try { sessionStorage.setItem(STORE, JSON.stringify(messages.map(({ image: _i, ...m }) => m))); } catch { /* not kept */ }
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, busy]);

  async function send(say: string) {
    const words = say.trim();
    if ((!words && !image) || busy) return;
    const mine: Message = { role: "user", text: words || t("Here's a photo of the piece."), image: image ?? undefined };
    const next = [...messages, mine];
    setMessages(next);
    setText("");
    setImage(null);
    setError(null);
    setBusy(true);
    try {
      const res = await api<{ reply: string; fabrics: { id: number; why: string }[]; quickReplies: string[] }>("/api/brand/assistant", {
        body: {
          lang,
          // The greeting is ours, not the model's: it isn't sent.
          messages: next.slice(1).map((m) => ({ role: m.role, text: m.text, fabricIds: m.fabrics?.map((f) => f.id) })),
          image: mine.image ? { mime: "image/jpeg", data: mine.image.slice(mine.image.indexOf(",") + 1) } : null,
        },
      });
      setMessages([...next, { role: "assistant", text: res.reply, fabrics: res.fabrics.filter((f) => idx.fabric(f.id)), quickReplies: res.quickReplies }]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("Something went wrong. Try again."));
    }
    setBusy(false);
  }

  const restart = () => { setMessages([greeting]); setError(null); try { sessionStorage.removeItem(STORE); } catch { /* fine */ } };
  const last = messages[messages.length - 1];

  return (
    <div className="assistant">
      <div className="assistant-head">
        <div>
          <h1>{t("Fabric assistant")}</h1>
          <p className="saved">{t("Describe the piece or send a photo; suggestions come from fabrics on Venduo.")}</p>
        </div>
        {messages.length > 1 && <button type="button" className="btn ghost" onClick={restart}>{t("Start over")}</button>}
      </div>

      <div className="chat" aria-live="polite">
        {messages.map((m, i) => (
          <div key={i} className={`bubble-row ${m.role}`}>
            <div className="bubble">
              {m.image && <img className="bubble-photo" src={m.image} alt={t("Photo of the piece")} />}
              <p>{m.text}</p>
            </div>
            {!!m.fabrics?.length && (
              <div className="row compact-row chat-fabrics">
                {m.fabrics.map((f) => idx.fabric(f.id) && <ResultCard key={f.id} f={idx.fabric(f.id)!} note={f.why} compact />)}
              </div>
            )}
          </div>
        ))}
        {busy && <div className="bubble-row assistant"><div className="bubble typing">{t("Thinking…")}</div></div>}
        {error && <div className="bubble-row assistant"><div className="bubble error-text" role="alert">{error}</div></div>}
        <div ref={endRef} />
      </div>

      <form className="chat-input" onSubmit={(e) => { e.preventDefault(); send(text); }}>
        {!busy && last.role === "assistant" && !!last.quickReplies?.length && (
          <div className="quick-replies">
            {last.quickReplies.map((q) => <button key={q} type="button" className="achip" onClick={() => send(q)}>{q}</button>)}
          </div>
        )}
        {image && (
          <div className="chat-attachment">
            <img src={image} alt={t("Photo of the piece")} />
            <button type="button" className="link" onClick={() => setImage(null)}>{t("Remove")}</button>
          </div>
        )}
        <div className="chat-input-row">
          <button type="button" className="btn ghost" aria-label={t("Send a photo of the piece")} title={t("Send a photo of the piece")} disabled={busy} onClick={() => fileRef.current?.click()}>📷</button>
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) setImage(await shrink(f)); }} />
          <textarea
            value={text}
            rows={2}
            placeholder={t("e.g. A 300 GSM cotton hoodie for winter, in black and grey")}
            aria-label={t("Your message")}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(text); } }}
          />
          <button className="btn" disabled={busy || (!text.trim() && !image)}>{t("Send")}</button>
        </div>
      </form>
    </div>
  );
}
