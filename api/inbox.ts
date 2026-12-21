import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { channels, type Channel, type InboxItem, type RecordInput } from "../shared/domain";
import { Agent } from "./agent";
import { Database } from "./database";
import { sampleMessages } from "./demo";

type Pending = { item: InboxItem; updated: number };
type Incoming = { channel: Channel; sender: string; text: string };
const lifetime = 24 * 60 * 60 * 1000;
export const maxAttachment = 10 * 1024 * 1024;

@Injectable()
export class Inbox {
  readonly #drafts = new Map<string, Pending>();
  readonly #busy = new Set<string>();

  constructor(@Inject(Database) private readonly db: Database, @Inject(Agent) private readonly agent: Agent) {}

  async initialize() {
    if (process.env.DEMO_MODE !== "true") return;
    const approved = new Set((await this.db.approved()).map((item) => item.id));
    const initial = await Promise.all(sampleMessages.map(async (sample, index) => {
      const id = `01a5e288-2b2b-48b6-8549-${String(index + 1).padStart(12, "0")}`;
      if (approved.has(id)) return null;
      const ageMinutes = [12, 29, 47, 64, 95, 114, 190, 250][index];
      return {
        ...await this.agent.process(sample.text, sample.channel, true, sample.title),
        id, revision: 1, source: sample.text, sender: sample.sender, channel: sample.channel,
        attachment: sample.attachment ?? null, receivedAt: new Date(Date.now() - ageMinutes * 60_000).toISOString(),
      };
    }));
    for (const item of initial) if (item) this.#set(item);
  }

  async list() {
    for (const [id, draft] of this.#drafts) {
      if (!this.#busy.has(id) && Date.now() - draft.updated > lifetime) this.#drafts.delete(id);
    }
    const approved = await this.db.approved();
    const approvedIds = new Set(approved.map((item) => item.id));
    return [...this.#drafts.values()].map((draft) => draft.item).filter((item) => !approvedIds.has(item.id))
      .concat(approved).sort((left, right) => right.receivedAt.localeCompare(left.receivedAt));
  }

  async ingest(input: Incoming, file?: Express.Multer.File): Promise<InboxItem> {
    const mediaChannel = input.channel === "Image" || input.channel === "Voice note";
    if (mediaChannel && !file) throw new BadRequestException("Attach a file to process a voice note or image.");
    if (!mediaChannel && file) throw new BadRequestException("Choose Image or Voice note before attaching a file.");
    if (!mediaChannel && !input.text) throw new BadRequestException("Enter the message you want to process.");
    const attachment = file ? checkedMedia(input.channel, file) : null;
    const mediaSource = attachment ? await this.agent.readMedia(attachment, input.text) : "";
    const source = [mediaSource, input.text].filter(Boolean).join("\n\n");
    const suggestion = await this.agent.process(source, input.channel);
    const item: InboxItem = {
      ...suggestion, id: randomUUID(), revision: 1, channel: input.channel, source,
      sender: input.sender || "Unknown sender", attachment: attachment?.name ?? null,
      receivedAt: new Date().toISOString(),
    };
    this.#set(item);
    return item;
  }

  async edit(id: string, revision: number, records: RecordInput[]) {
    return this.#locked(id, async () => {
      const draft = this.#get(id, revision);
      const verified = await this.agent.verify(records);
      const item: InboxItem = {
        ...draft.item, revision: revision + 1, records: verified,
        status: verified.length && !draft.item.questions.length && verified.every((record) => !record.questions.length) ? "review" : "followup",
      };
      this.#set(item);
      return item;
    });
  }

  async reply(id: string, revision: number, text: string) {
    return this.#locked(id, async () => {
      const draft = this.#get(id, revision);
      const source = `${draft.item.source}\n\nFollow-up reply:\n${text}`;
      if (source.length > 18_000) throw new BadRequestException("This draft reached the message limit. Paste the relevant details into a new message.");
      const analyzed = await this.agent.process(source, draft.item.channel);
      const plot = analyzed.records[0]?.fields.plot;
      const title = plot && plot !== draft.item.records[0]?.fields.plot ? analyzed.title : draft.item.title;
      const item: InboxItem = { ...draft.item, ...analyzed, title, source, revision: revision + 1, flagged: draft.item.flagged || analyzed.flagged };
      this.#set(item);
      return item;
    });
  }

  async approve(id: string, revision: number, email: string, acknowledged: boolean, resolution: string) {
    return this.#locked(id, async () => {
      const [approved] = await this.db.approved(id);
      if (approved) return approved;
      const { item } = this.#get(id, revision);
      if (item.flagged && !acknowledged) throw new BadRequestException("Acknowledge the isolated instructions before approving.");
      if (!item.records.length) throw new BadRequestException("Add a department record before approving.");
      if (item.questions.length && !resolution) throw new BadRequestException("Add the sender’s reply or a note explaining how the open questions were resolved.");
      const records = await this.agent.verify(item.records.map(({ department, fields, title }) => ({ department, fields, title })));
      if (records.some((record) => record.questions.length)) {
        throw new BadRequestException("Resolve the required fields and reference checks before approving.");
      }
      const saved = await this.db.approve({ ...item, records, ...(resolution ? { resolution } : {}) }, email);
      this.#drafts.delete(id);
      return saved;
    });
  }

  #set(item: InboxItem) {
    if (!this.#drafts.has(item.id) && this.#drafts.size >= 200) {
      throw new ConflictException("The review queue is full. Confirm pending messages to make space.");
    }
    this.#drafts.set(item.id, { item, updated: Date.now() });
  }

  #get(id: string, revision: number) {
    const draft = this.#drafts.get(id);
    if (!draft || Date.now() - draft.updated > lifetime) throw new NotFoundException("This draft has expired or was approved.");
    if (revision !== draft.item.revision) throw new ConflictException("Someone updated this draft. Refresh the inbox to get the latest version.");
    return draft;
  }

  async #locked<T>(id: string, task: () => Promise<T>): Promise<T> {
    if (this.#busy.has(id)) throw new ConflictException("This draft is already being updated. Please try again.");
    this.#busy.add(id);
    try { return await task(); }
    finally { this.#busy.delete(id); }
  }
}

function checkedMedia(channel: Channel, file: Express.Multer.File) {
  const { buffer } = file;
  if (!buffer.length || buffer.length > maxAttachment) throw new BadRequestException("Attachments must be between 1 byte and 10 MB.");
  const first = buffer.subarray(0, 12);
  const starts = (bytes: number[]) => first.subarray(0, bytes.length).equals(Buffer.from(bytes));
  const sign = (from: number, to: number) => first.toString("ascii", from, to);
  let mime = "";
  let extension = "";
  if (channel === channels.enum.Image) {
    if (starts([255, 216, 255])) [mime, extension] = ["image/jpeg", "jpg"];
    else if (starts([137, 80, 78, 71, 13, 10, 26, 10])) [mime, extension] = ["image/png", "png"];
    else if (sign(0, 4) === "RIFF" && sign(8, 12) === "WEBP") [mime, extension] = ["image/webp", "webp"];
  } else {
    if (sign(0, 4) === "OggS") [mime, extension] = ["audio/ogg", "ogg"];
    else if (sign(0, 3) === "ID3" || first[0] === 255 && (first[1] & 0xe0) === 0xe0) [mime, extension] = ["audio/mpeg", "mp3"];
    else if (sign(0, 4) === "RIFF" && sign(8, 12) === "WAVE") [mime, extension] = ["audio/wav", "wav"];
    else if (starts([26, 69, 223, 163])) [mime, extension] = ["audio/webm", "webm"];
    else if (sign(4, 8) === "ftyp") [mime, extension] = ["audio/mp4", "m4a"];
    else if (sign(0, 4) === "fLaC") [mime, extension] = ["audio/flac", "flac"];
  }
  if (!mime) throw new BadRequestException(channel === "Image" ? "Upload a JPG, PNG or WebP image." : "Upload an OGG, MP3, WAV, M4A, FLAC or WebM voice note.");
  const base = file.originalname.split(/[\\/]/).at(-1)?.replace(/[^\p{L}\p{N} ._-]/gu, "").slice(0, 90) || "attachment";
  return { name: `${base.replace(/\.[^.]+$/, "")}.${extension}`, mime, buffer };
}
