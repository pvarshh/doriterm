import { chatApp } from "../../appearance/chat-mode.ts";
import { createContext, lazy, Suspense, useContext, useState, type ReactNode } from "react";
import { MessageCircle, SquareTerminal } from "lucide-react";
import type { HcConnection } from "@doriface/client";
import type { Voice } from "../../voice/use-dictation.ts";
import { useTerminal } from "../../roster/use-terminal.ts";
import { agentKind } from "../agent-kind.ts";
import { machineOf, type Session } from "../model.ts";
import { faceFor, PersonaPicker, theme } from "./persona.tsx";
const Conversation = lazy(() => import("./phone-chat.tsx"));
export const DesktopVoice = createContext<Voice | null>(null);

interface Props {
  connection: HcConnection;
  terminal: Session;
  shown: boolean;
  title: string;
  children: ReactNode;
  dock: ReactNode;
}

export function DesktopChat({ connection, terminal, shown, title, children, dock }: Props) {
  const voice = useContext(DesktopVoice);
  const [raw, setRaw] = useState(false);
  const [face, setFace] = useState(() => faceFor(terminal.address));
  const current = useTerminal(connection, terminal.address, (t) => t, shown) ?? terminal;
  if (chatApp || !voice || current.state !== "live" || agentKind(current) !== "codex")
    return (
      <>
        {children}
        {dock}
      </>
    );
  return (
    <>
      <header className="chat-header desk-chat-top" style={theme(face)}>
        <PersonaPicker face={face} address={current.address} select={setFace} />
        <div className="min-w-0 flex-1">
          <h1 className="truncate">{title.replace(/ \| [^|]+$/, "")}</h1>
          <p className="truncate">
            {face.name} · Codex · {machineOf(current.address) ?? "Local"} · {current.cwd.split("/").at(-1)}
          </p>
        </div>
        <button
          type="button"
          className="chat-raw"
          onClick={() => {
            voice.dictation.close();
            setRaw(!raw);
          }}
        >
          {raw ? (
            <>
              <MessageCircle size={16} /> Chat
            </>
          ) : (
            <>
              <SquareTerminal size={16} /> Terminal
            </>
          )}
        </button>
      </header>
      {raw ? (
        <>
          {children}
          {dock}
        </>
      ) : shown ? (
        <div className="desk-chat">
          <Suspense fallback={<p>Opening conversation…</p>}>
            <Conversation
              connection={connection}
              terminal={current}
              title={title}
              voice={voice}
              face={face}
              inset={0}
              disabled={terminal.offline === true}
            />
          </Suspense>
        </div>
      ) : null}
    </>
  );
}
