"use client";

import { useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, BadgeCheck, Check, ChevronDown, ClipboardCopy, Database, FileImage, LockKeyhole, MessageSquareReply, Pencil, Plus, ShieldAlert, Trash2 } from "lucide-react";
import {
  departments, emptyFields, fieldSpecs, formatMoney, layouts, recordTitles,
  type Department, type Field, type InboxItem, type RecordInput, type ReviewRecord,
} from "../shared/domain";
import { Dialog } from "./intake";
import { ChannelMark, DepartmentBadge, StatusBadge, departmentIcons } from "./ui";

const fieldLabel = (field: Field, department: Department) => {
  if (field === "amount" && department === "sales") return "Token amount (PKR)";
  if (field === "amount" && department === "recovery") return "Promised amount (PKR)";
  if (field === "date" && department === "recovery") return "Promised payment date";
  if (field === "date" && department === "finance") return "Payment date";
  if (field === "details" && department === "service") return "Complaint details";
  return fieldSpecs[field].label;
};
const fieldOrder = (department: Department): readonly Field[] => department === "sales"
  ? ["plot", "size", "customer", "phone", "price", "amount", "method", "term", "dealer", "details"] : layouts[department];

function Evidence({ record }: { record: ReviewRecord }) {
  const { plot, owner, dealer, dues } = record.facts;
  if (!plot && !owner && !dealer && !dues) return null;
  return <details className="evidence">
    <summary><Database size={14} /> Register lookups <ChevronDown size={14} className="evidence-chevron" /></summary>
    <dl>
      {plot && <><dt>Plot register</dt><dd>{plot.plot} · Block {plot.block} · {plot.size} · {plot.status}</dd></>}
      {owner && <><dt>Registered owner</dt><dd>{owner.name}</dd></>}
      {dealer && <><dt>Registered dealer</dt><dd>{dealer.name} · {dealer.company}</dd></>}
      {dues && <><dt>Open dues</dt><dd>{dues.installments} installment{dues.installments === 1 ? "" : "s"} · PKR {formatMoney(dues.amount)}</dd></>}
    </dl>
  </details>;
}

function RecordCard({ record }: { record: ReviewRecord }) {
  const Icon = departmentIcons[record.department];
  const fields = fieldOrder(record.department).filter((key) => record.fields[key] !== null);
  return <div className="record-card">
    <div className="record-heading">
      <span className={`record-icon ${record.department}`}><Icon size={16} /></span>
      <div><h4>{record.title}</h4></div>
      <DepartmentBadge department={record.department} />
    </div>
    {fields.length > 0 && <dl className="field-grid">
      {fields.map((key) => <div key={key} className={key === "details" ? "wide" : ""}>
        <dt>{fieldLabel(key, record.department)}</dt>
        <dd>{typeof record.fields[key] === "number" ? formatMoney(record.fields[key]) : record.fields[key]}</dd>
      </div>)}
      {record.department === "marketing" && record.fields.plot && <div className="wide">
        <dt>Register availability</dt><dd>{record.facts.plot?.status ?? "Plot not found in the register"}</dd>
      </div>}
    </dl>}
    <Evidence record={record} />
  </div>;
}

function Editor({ item, onSave, onClose }: { item: InboxItem; onSave: (records: RecordInput[]) => Promise<void>; onClose: () => void }) {
  const [records, setRecords] = useState<RecordInput[]>(() => item.records.map(({ department, title, fields }) => ({ department, title, fields: { ...fields } })));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  function update(index: number, record: RecordInput) {
    setRecords((previous) => previous.map((current, position) => position === index ? record : current));
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setError("");
    try { await onSave(records); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "Changes could not be checked."); }
    finally { setBusy(false); }
  }
  return <Dialog title="Edit department records" description="Changes are checked against the register before review." close={() => { if (!busy) onClose(); }}>
    <form className="edit-form" onSubmit={save}>
      {records.map((record, index) => <section className="edit-record" key={index}>
        <div className="edit-record-heading"><strong>Record {index + 1}</strong>
          <button type="button" className="icon-button danger" aria-label={`Remove record ${index + 1}`} disabled={busy}
            onClick={() => setRecords((previous) => previous.filter((_, position) => index !== position))}><Trash2 size={16} /></button>
        </div>
        <div className="edit-fields">
          <label>Department<select value={record.department} disabled={busy} onChange={(event) => {
            const department = event.target.value as Department;
            update(index, { ...record, department, title: recordTitles[department] });
          }}>{Object.entries(departments).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
          <label>Record title<input required maxLength={100} minLength={3} value={record.title} disabled={busy}
            onChange={(event) => update(index, { ...record, title: event.target.value })} /></label>
          {fieldOrder(record.department).map((key) => {
            const { type, max } = fieldSpecs[key];
            const onChange = (value: string) => update(index, {
              ...record, fields: { ...record.fields, [key]: !value.trim() ? null : type === "number" ? Number(value) : value },
            });
            return <label className={type === "textarea" ? "wide" : ""} key={key}>{fieldLabel(key, record.department)}
              {type === "textarea"
                ? <textarea maxLength={max} value={record.fields[key] ?? ""} disabled={busy} onChange={(event) => onChange(event.target.value)} />
                : <input type={type} maxLength={max || undefined} min={type === "number" ? 1 : undefined} step={type === "number" ? 1 : undefined}
                  value={record.fields[key] ?? ""} disabled={busy} onChange={(event) => onChange(event.target.value)} />}
            </label>;
          })}
        </div>
      </section>)}
      {records.length < 6 && <button className="button secondary" type="button" disabled={busy} onClick={() => setRecords((previous) =>
        [...previous, { department: "service", title: recordTitles.service, fields: emptyFields() }])}><Plus size={16} /> Add record</button>}
      {error && <div className="form-error" role="alert">{error}</div>}
      <div className="dialog-actions"><button type="button" className="button secondary" onClick={onClose} disabled={busy}>Cancel</button>
        <button className="button primary" disabled={busy}>{busy ? "Checking…" : "Check changes"} <ArrowRight size={16} /></button></div>
    </form>
  </Dialog>;
}

export function Review({ item, asset, edit, reply, approve, back, notify }: {
  item: InboxItem; asset?: string; edit: (records: RecordInput[]) => Promise<void>;
  reply: (text: string) => Promise<void>; approve: (acknowledged: boolean, resolution: string) => Promise<void>;
  back: () => void; notify: (text: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [replying, setReplying] = useState(false);
  const [replyText, setReplyText] = useState("");
  const [resolution, setResolution] = useState("");
  const [acknowledged, setAcknowledged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const questions = [...new Set([...item.questions, ...item.records.flatMap((record) => record.questions)])];
  const isApproved = item.status === "approved";
  const blocked = !item.records.length || item.records.some((record) => record.questions.length)
    || item.questions.length > 0 && !resolution.trim() || item.flagged && !acknowledged;
  const sourceLabel = item.channel === "Voice note" ? "Voice transcript" : item.channel === "Image" ? "Extracted image text" : "Original message";

  async function run(action: () => Promise<void>) {
    setBusy(true); setError("");
    try { await action(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "The operation could not be completed."); }
    finally { setBusy(false); }
  }

  async function copyQuestions() {
    try { await navigator.clipboard.writeText(questions.join("\n")); notify("Follow-up questions copied."); }
    catch { setError("Clipboard unavailable. Select the questions to copy them."); }
  }

  return <section className="panel review-panel" aria-label="Message review">
    <div className="panel-title review-panel-title">
      <div className="panel-label"><button type="button" className="icon-button mobile-back" onClick={back} aria-label="Back to queue"><ArrowLeft size={18} /></button><h2>Message review</h2></div>
      <StatusBadge status={item.status} />
    </div>
    <div className="review-content">
      <div className="message-meta">
        <ChannelMark channel={item.channel} />
        <div><strong>{item.sender}</strong><span>{item.channel} <b>·</b> {new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Karachi" }).format(new Date(item.receivedAt))} PKT</span></div>
      </div>
      <div className="source-card">
        <h3>{sourceLabel}</h3>
        {asset && item.channel === "Voice note" && <audio controls preload="metadata" src={asset} />}
        {asset && item.channel === "Image" && <a href={asset} target="_blank" rel="noreferrer" className="attachment-link"><FileImage size={16} /> View source image</a>}
        {item.attachment && !asset && <p className="attachment-name">{item.attachment}</p>}
        <p className="source-text">{item.source}</p>
      </div>
      {item.flagged && <div className="alert warning">
        <ShieldAlert size={18} /><div><strong>Untrusted instructions detected</strong><p>The flagged text was excluded from extraction. Check the original message.</p>
          {!isApproved && <label className="checkbox"><input type="checkbox" checked={acknowledged} onChange={(event) => setAcknowledged(event.target.checked)} /> I reviewed the flagged message</label>}
        </div>
      </div>}
      {!isApproved && questions.length > 0 && <div className="followup-card">
        <div className="followup-heading"><MessageSquareReply size={18} /><h3>Follow-up questions</h3></div>
        <ul>{questions.map((question) => <li key={question}>{question}</li>)}</ul>
        <div className="followup-actions">
          <button className="text-button" onClick={() => void copyQuestions()}><ClipboardCopy size={14} /> Copy</button>
          <button className="text-button" onClick={() => setReplying((previous) => !previous)}><MessageSquareReply size={14} /> {replying ? "Hide reply" : "Add reply"}</button>
        </div>
        {replying && <form className="reply-form" onSubmit={(event) => {
          event.preventDefault();
          void run(async () => { await reply(replyText.trim()); setReplyText(""); setReplying(false); });
        }}>
          <label>Sender’s reply<textarea maxLength={4000} value={replyText} onChange={(event) => setReplyText(event.target.value)} placeholder="Paste the reply here…" /></label>
          <button className="button secondary" disabled={busy || replyText.trim().length < 2}>Recheck message <ArrowRight size={14} /></button>
        </form>}
        {item.questions.length > 0 && !item.records.some((record) => record.questions.length) && <label className="resolution">Clarification note
          <textarea maxLength={1000} value={resolution} onChange={(event) => setResolution(event.target.value)} placeholder="Record how you resolved the open questions" />
        </label>}
      </div>}
      <div className="records-label"><h3>{isApproved ? "Approved records" : "Extracted records"}</h3><span>{item.records.length}</span></div>
      <div className="record-list">
        {item.records.map((record, index) => <RecordCard key={`${record.department}-${index}`} record={record} />)}
        {!item.records.length && <div className="no-records">No record is ready to route. Add a reply or create a record manually.</div>}
      </div>
      {item.resolution && <p className="resolution-note"><strong>Clarification</strong> {item.resolution}</p>}
      {error && <div className="form-error" role="alert">{error}</div>}
    </div>
    <div className="review-footer">
      {isApproved ? <div className="approval-stamp"><BadgeCheck size={19} /> Confirmed by {item.approvedBy}</div> : <>
        <button className="button secondary" onClick={() => setEditing(true)} disabled={busy}><Pencil size={15} /> {item.records.length ? "Edit records" : "Create record"}</button>
        <button className="button primary" disabled={blocked || busy} onClick={() => void run(() => approve(acknowledged, resolution.trim()))}>
          <Check size={16} /> {busy ? "Working…" : "Confirm & approve"}
        </button>
        <p><LockKeyhole size={12} /> Records are saved to departments after approval.</p>
      </>}
    </div>
    {editing && <Editor item={item} onClose={() => setEditing(false)} onSave={async (records) => { await edit(records); setEditing(false); }} />}
  </section>;
}
