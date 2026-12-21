"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowDownToLine, ArrowRight, AudioLines, FileImage, FileText, LoaderCircle, UploadCloud, X } from "lucide-react";
import { type Channel, type InboxItem } from "../shared/domain";

export function Dialog({ title, children, close, description }: { title: string; children: ReactNode; close: () => void; description?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return <dialog ref={dialog} className="dialog" onCancel={(event) => { event.preventDefault(); close(); }} aria-labelledby="dialog-title">
    <div className="dialog-heading"><div><h2 id="dialog-title">{title}</h2>{description && <p>{description}</p>}</div>
      <button type="button" className="icon-button" onClick={close} aria-label="Close"><X size={20} /></button>
    </div>
    {children}
  </dialog>;
}

type Mode = "text" | "audio" | "image";
const modes = [{ id: "text", label: "Text message", icon: FileText }, { id: "audio", label: "Voice note", icon: AudioLines }, { id: "image", label: "Image", icon: FileImage }] as const;
const textExamples = {
  booking: { sender: "Ayesha · Maple Properties", text: "Salam, 5 marla plot C-060 book kar dein. Client: Ali Akram 0301-4567890. Price 42 lakh, token 2 lakh cash. 3 saal ki installments. Maple Properties - Ayesha" },
  complaint: { sender: "Nadia Khan", text: "Salam, plot A-133. Maine 5 Dec ko installment jama karwa di thi phir bhi late fee lagi hai. Aur gali ki street light 1 hafte se band hai." },
  transfer: { sender: "Sara Qureshi", text: "Please schedule a file transfer appointment for plot B-208 on 29 Dec. Owner: Sara Qureshi. Phone: 0300-7654321." },
};
const samples = {
  audio: { path: "block-d-enquiry.mp3", type: "audio/mpeg", sender: "Sales desk relay" },
  image: { path: "deposit-slip.png", type: "image/png", sender: "Farah Malik" },
};
export const sampleAsset = (attachment: string) => `/samples/${encodeURIComponent(attachment)}`;

export function Intake({ close, submit, demo, provider }: {
  close: () => void; submit: (form: FormData, file?: File) => Promise<InboxItem>; demo: boolean; provider: boolean;
}) {
  const [mode, setMode] = useState<Mode>("text");
  const [channel, setChannel] = useState<Channel>("WhatsApp");
  const [sender, setSender] = useState("");
  const [text, setText] = useState("");
  const [file, setFile] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [loadingSample, setLoadingSample] = useState(false);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const chooseFile = (next?: File) => {
    if (next && next.size > 10 * 1024 * 1024) { setError("Choose a file smaller than 10 MB."); return; }
    setError("");
    setFile(next);
  };

  async function loadSample() {
    if (mode === "text") return;
    const sample = samples[mode];
    setLoadingSample(true);
    try {
      const response = await fetch(sampleAsset(sample.path));
      if (!response.ok) throw new Error("The sample could not be loaded.");
      chooseFile(new File([await response.blob()], sample.path, { type: sample.type }));
      setSender(sample.sender);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The sample could not be loaded.");
    } finally { setLoadingSample(false); }
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    if (mode === "text" ? !text.trim() : !file) return;
    const form = new FormData();
    form.set("channel", mode === "image" ? "Image" : mode === "audio" ? "Voice note" : channel);
    form.set("sender", sender.trim());
    form.set("text", text.trim());
    if (file) form.set("attachment", file);
    setBusy(true); setError("");
    try { await submit(form, file); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "The message could not be processed."); }
    finally { setBusy(false); }
  }

  return <Dialog title="New message" description="Paste a message or attach a file for department review." close={() => { if (!busy) close(); }}>
    <form className="intake-form" onSubmit={send}>
      <div className="mode-switch">
        {modes.map(({ id, label, icon: Icon }) => <button key={id} type="button" disabled={busy || loadingSample} aria-pressed={mode === id}
          onClick={() => { setMode(id); setFile(undefined); setText(""); setError(""); }}>
          <Icon size={17} />{label}
        </button>)}
      </div>
      <div className="intake-fields">
        <label>Sender <span>Optional</span><input maxLength={100} value={sender} onChange={(event) => setSender(event.target.value)} placeholder="Name or number" disabled={busy} /></label>
        {mode === "text" && <label>Source<select value={channel} onChange={(event) => setChannel(event.target.value as Channel)} disabled={busy}>
          <option>WhatsApp</option><option>Email</option><option>Bank SMS</option>
        </select></label>}
      </div>
      {mode !== "text" && <>
        <input key={mode} type="file" className="screen-reader" ref={fileInput} aria-label={mode === "image" ? "Image attachment" : "Voice attachment"}
          accept={mode === "image" ? ".jpg,.jpeg,.png,.webp" : ".mp3,.wav,.ogg,.opus,.m4a,.webm,.flac"} onChange={(event) => chooseFile(event.target.files?.[0])} disabled={busy} />
        <button type="button" className={`dropzone${dragging ? " dragging" : ""}`} onClick={() => fileInput.current?.click()}
          onDragOver={(event) => { event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)}
          onDrop={(event) => { event.preventDefault(); setDragging(false); if (!busy) chooseFile(event.dataTransfer.files[0]); }} disabled={busy}>
          <UploadCloud size={23} /><strong>{file ? file.name : "Choose a file or drag it here"}</strong>
          <span>{file ? `${Math.max(1, Math.round(file.size / 1024))} KB · Click to replace` : `${mode === "image" ? "JPG, PNG, WebP" : "MP3, WAV, OGG, M4A, FLAC, WebM"} · Up to 10 MB`}</span>
        </button>
        {demo && <button type="button" className="sample-link" disabled={busy || loadingSample} onClick={() => void loadSample()}>
          <ArrowDownToLine size={15} />{loadingSample ? "Loading sample…" : "Use a sample attachment"}
        </button>}
        {demo && !provider && <p className="form-note">Sample attachments include a prepared transcript. A provider key enables transcription and OCR for other files.</p>}
      </>}
      <label>{mode === "text" ? "Message" : "Caption"}{mode !== "text" && <span>Optional</span>}
        <textarea maxLength={8000} rows={mode === "text" ? 6 : 3} value={text} onChange={(event) => setText(event.target.value)} disabled={busy}
          placeholder={mode === "text" ? "Paste the original message here…" : "Add any context from the sender…"} />
      </label>
      {mode === "text" && demo && <div className="samples"><span>Try a sample</span>
        {Object.entries(textExamples).map(([key, sample]) => <button key={key} type="button" disabled={busy} onClick={() => {
          setSender(sample.sender); setText(sample.text); setChannel(key === "transfer" ? "Email" : "WhatsApp");
        }}>{key === "complaint" ? "Payment + complaint" : key === "booking" ? "Booking request" : "File transfer"}</button>)}
      </div>}
      {error && <div className="form-error" role="alert">{error}</div>}
      <div className="dialog-actions"><button type="button" className="button secondary" onClick={close} disabled={busy}>Cancel</button>
        <button className="button primary" disabled={busy || loadingSample || (mode === "text" ? !text.trim() : !file)}>
          {busy ? <><LoaderCircle className="spin" size={17} /> Processing…</> : <>Process message <ArrowRight size={16} /></>}
        </button>
      </div>
    </form>
  </Dialog>;
}
