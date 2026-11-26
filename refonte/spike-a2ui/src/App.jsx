import { A2uiSurface } from "@a2ui/react";
import { MessageProcessor } from "@a2ui/web_core";
import { useEffect, useRef, useState } from "react";
import { studioCatalog } from "./catalog.jsx";

const post = (url, body) => fetch(url, { method: "POST", body: JSON.stringify(body) });

export default function App() {
  // Le fil mêle les messages de la personne (texte) et les surfaces A2UI de l'agent, dans l'ordre d'arrivée.
  const [thread, setThread] = useState([]);
  const [brief, setBrief] = useState(null);
  const [errors, setErrors] = useState([]);
  const [text, setText] = useState("Je veux un résumé animé de ma formation de 4 h, pour les participants.");
  const threadRef = useRef(null);

  const [processor] = useState(
    () =>
      new MessageProcessor([studioCatalog], undefined, {
        version: "v1.0",
        // Tout ce qui repart vers l'agent (actions, erreurs) passe par ici.
        outboundListener: (msg) => post("/agent/outbound", msg),
        unifiedOutbound: true,
        reportErrorsOnly: true,
        errorHandler: (e) => setErrors((list) => [...list, JSON.stringify(e)]),
      }),
  );

  useEffect(() => {
    const created = processor.onSurfaceCreated((s) => {
      if (s.id === "brief") setBrief(s);
      else setThread((t) => [...t, { kind: "agent", surface: s }]);
    });
    const es = new EventSource("/agent/stream");
    es.onmessage = (e) => processor.processMessages([JSON.parse(e.data)]);
    return () => {
      created.unsubscribe();
      es.close();
    };
  }, [processor]);

  useEffect(() => {
    threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight, behavior: "smooth" });
  }, [thread]);

  const send = () => {
    if (!text.trim()) return;
    setThread((t) => [...t, { kind: "user", text }]);
    post("/agent/message", { text });
    setText("");
  };

  return (
    <div className="stage">
      <div className="window">
        <header className="titlebar">
          <div className="dots"><i /><i /><i /></div>
          <div className="brand"><span className="logo" />Studio</div>
          <span className="crumb">/ <b>Spike A2UI</b> · catalogue « studio », agent simulé</span>
        </header>
        <div className="body no-nav">
          <main className="main" style={{ overflow: "hidden" }}>
            <div className="split">
              <section className="chat">
                <div className="thread" ref={threadRef}>
                  {thread.map((m, i) =>
                    m.kind === "user" ? (
                      <div key={i} className="msg-user">{m.text}</div>
                    ) : (
                      <div key={m.surface.id} className="msg-ai">
                        <span className="avatar" />
                        <A2uiSurface surface={m.surface} />
                      </div>
                    ),
                  )}
                  {errors.map((e, i) => <pre key={`e${i}`} className="err">{e}</pre>)}
                </div>
                <div className="chat-foot">
                  <div className="composer">
                    <textarea className="field" value={text} onChange={(e) => setText(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && (e.preventDefault(), send())}
                      placeholder="Décris ta vidéo…" />
                    <div className="bar"><div className="spacer" /><button className="send" onClick={send}>↑</button></div>
                  </div>
                </div>
              </section>
              <section className="preview">
                <div className="preview-head"><h3>Aperçu</h3><span className="tag">surface « brief », mise à jour par chemin</span></div>
                <div className="canvas">{brief ? <A2uiSurface surface={brief} /> : <p className="faint">Écris ta demande à gauche.</p>}</div>
              </section>
            </div>
          </main>
        </div>
      </div>
    </div>
  );
}
