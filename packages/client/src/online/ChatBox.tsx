import { useState } from "react";
import type { ChatLine } from "../net/client";

interface Props {
  chat: ChatLine[];
  onChat: (text: string) => void;
  title?: string;
}

/** A small chat box: last lines plus one input. */
export function ChatBox({ chat, onChat, title = "Table chat" }: Props) {
  const [text, setText] = useState("");
  return (
    <section className="online-chat">
      <h3>{title}</h3>
      <div className="online-chat-lines">
        {chat.slice(-25).map((line, i) => (
          <div className={line.system ? "online-chat-line system" : "online-chat-line"} key={`${line.at}-${i}`}>
            {line.system ? <em>{line.text}</em> : <><b>{line.name}</b> {line.text}</>}
          </div>
        ))}
        {chat.length === 0 && <p className="online-hint">No messages yet.</p>}
      </div>
      <form
        className="online-chat-form"
        onSubmit={(e) => {
          e.preventDefault();
          const clean = text.trim();
          if (!clean) return;
          onChat(clean);
          setText("");
        }}
      >
        <input
          className="online-input"
          placeholder="Say something"
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label="Chat message"
        />
        <button className="online-btn" type="submit">
          Send
        </button>
      </form>
    </section>
  );
}
