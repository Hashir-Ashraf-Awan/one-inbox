"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowDown, ArrowRight, BadgeCheck, CheckCircle2, ChevronRight, ClipboardCheck, Inbox, ListFilter,
  LoaderCircle, LogOut, Menu, MessageSquareReply, Plus, RefreshCw, Search, X,
} from "lucide-react";
import { canonicalPlotNumber, departments, findPlotNumbers, samePlot, type Department, type InboxItem } from "../shared/domain";
import { Intake, sampleAsset } from "./intake";
import { Review } from "./review";
import { ChannelMark, DepartmentBadge, EmptyState, Logo, StatusBadge, TownLogo, departmentIcons, shortDepartment } from "./ui";

type Filter = "all" | InboxItem["status"] | Department;
type Session = { staff: { name: string; email: string } | null; demo: boolean; openDemo: boolean; provider: boolean };
const tabs = [
  { id: "all", label: "All messages", icon: Inbox },
  { id: "review", label: "Needs review", icon: ClipboardCheck },
  { id: "followup", label: "Follow-ups", icon: MessageSquareReply },
  { id: "approved", label: "Approved", icon: CheckCircle2 },
] as const;
const stats = [
  { id: "all", label: "Total messages", icon: Inbox },
  { id: "review", label: "Needs review", icon: ClipboardCheck },
  { id: "followup", label: "Needs follow-up", icon: MessageSquareReply },
  { id: "approved", label: "Approved", icon: BadgeCheck },
] as const;
const deptKeys = Object.keys(departments) as Department[];
const isDepartment = (filter: Filter): filter is Department => Object.hasOwn(departments, filter);

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`/api/${path}`, { cache: "no-store", ...options });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.message ?? "The inbox service is unavailable.");
  return payload as T;
}

const json = (method: string, data: unknown): RequestInit =>
  ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });

const previewTypes: Readonly<Record<string, string>> = {
  jpg: "image/jpeg", png: "image/png", webp: "image/webp",
  mp3: "audio/mpeg", ogg: "audio/ogg", wav: "audio/wav", webm: "audio/webm", m4a: "audio/mp4", flac: "audio/flac",
};

function age(date: string) {
  const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(date)) / 60_000));
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} hr`;
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "Asia/Karachi" }).format(new Date(date));
}

function QueueRow({ item, selected, select }: { item: InboxItem; selected: boolean; select: () => void }) {
  const routes = [...new Set(item.records.map((record) => record.department))];
  return <li>
    <button type="button" className={`queue-row${selected ? " selected" : ""}`} aria-pressed={selected} onClick={select}>
      <ChannelMark channel={item.channel} />
      <div className="queue-description">
        <div className="queue-title">{item.title}</div>
        <div className="queue-sender">{item.sender} <span>·</span> {item.channel}</div>
        {routes.length > 0 && <div className="queue-routes">{routes.map((department) => <DepartmentBadge key={department} department={department} />)}</div>}
      </div>
      <div className="queue-end"><time dateTime={item.receivedAt}>{age(item.receivedAt)}</time><StatusBadge status={item.status} /></div>
      <ChevronRight size={16} className="queue-arrow" />
    </button>
  </li>;
}

function Login({ session, connect, startError }: { session: Session | null; connect: (data: unknown) => Promise<void>; startError: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function login(data: unknown) {
    setBusy(true); setError("");
    try { await connect(data); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "Sign-in failed."); }
    finally { setBusy(false); }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void login({ email: form.get("email"), password: form.get("password") });
  }
  return <main className="login-page">
    <header className="login-brand"><TownLogo /></header>
    <div className="login-card">
      <h1>Sign in to One Inbox</h1>
      <p>Access the department review workspace.</p>
      <form onSubmit={submit}>
        <label>Email<input type="email" name="email" autoComplete="username" required /></label>
        <label>Password<input type="password" name="password" autoComplete="current-password" required /></label>
        {(error || startError) && <div className="form-error" role="alert">{error || startError}</div>}
        <button className="button primary" disabled={busy}>Sign in <ArrowRight size={16} /></button>
        {session?.openDemo && <button type="button" className="button secondary" disabled={busy} onClick={() => void login({ demo: true })}>Open demo workspace</button>}
      </form>
    </div>
  </main>;
}

export function Workspace() {
  const [session, setSession] = useState<Session | null>(null);
  const [starting, setStarting] = useState(true);
  const [error, setError] = useState("");
  const [items, setItems] = useState<InboxItem[]>([]);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState("");
  const [modal, setModal] = useState(false);
  const [menu, setMenu] = useState(false);
  const [mobileReview, setMobileReview] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState("");
  const [reverse, setReverse] = useState(false);
  const assets = useRef(new Map<string, string>());
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  async function connect(data: unknown) {
    const next = await request<Session>("session", json("POST", data));
    const records = await request<InboxItem[]>("inbox");
    setSession(next); setItems(records); setError("");
  }

  useEffect(() => {
    let active = true;
    async function initialize() {
      try {
        let account = await request<Session>("session");
        if (!active) return;
        if (!account.staff && account.openDemo && !sessionStorage.getItem("inbox-signed-out")) {
          account = await request<Session>("session", json("POST", { demo: true }));
        }
        const records = account.staff ? await request<InboxItem[]>("inbox") : [];
        if (active) { setSession(account); setItems(records); }
      } catch (failure) {
        if (active) setError(failure instanceof Error ? failure.message : "The inbox is unavailable.");
      } finally { if (active) setStarting(false); }
    }
    void initialize();
    const currentAssets = assets.current;
    return () => {
      active = false;
      for (const url of currentAssets.values()) URL.revokeObjectURL(url);
      clearTimeout(timer.current);
    };
  }, []);

  async function refresh() {
    setRefreshing(true); setError("");
    try { setItems(await request<InboxItem[]>("inbox")); }
    catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not refresh the queue.");
      const account = await request<Session>("session").catch(() => null);
      if (account && !account.staff) setSession(account);
    } finally { setRefreshing(false); }
  }

  function notify(message: string) {
    setNotice(message);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setNotice(""), 3500);
  }

  function changeFilter(next: Filter) {
    setFilter(next); setSelected(""); setMobileReview(false); setMenu(false);
  }

  function replace(item: InboxItem) {
    setItems((previous) => previous.some((entry) => entry.id === item.id)
      ? previous.map((entry) => entry.id === item.id ? item : entry) : [item, ...previous]);
  }

  const counts = {
    all: items.length,
    review: items.filter((item) => item.status === "review").length,
    followup: items.filter((item) => item.status === "followup").length,
    approved: items.filter((item) => item.status === "approved").length,
  };
  const scope = items.filter((item) => filter === "all" || (isDepartment(filter)
    ? item.records.some((record) => record.department === filter) : item.status === filter));
  const search = query.trim().toLowerCase();
  const searchPlot = canonicalPlotNumber(search);
  const filtered = scope.filter((item) => {
    if (!search) return true;
    if (searchPlot && (findPlotNumbers(item.source).some((plot) => samePlot(plot, searchPlot))
      || item.records.some(({ fields }) => typeof fields.plot === "string" && samePlot(fields.plot, searchPlot)))) return true;
    return [item.title, item.sender, item.source, item.channel, ...item.records.map((record) => departments[record.department])]
      .some((entry) => entry.toLowerCase().includes(search));
  });
  if (reverse) filtered.reverse();
  const current = filtered.find((item) => item.id === selected) ?? filtered[0];
  const asset = current?.attachment && (assets.current.get(current.id)
    ?? (current.id.startsWith("01a5e288-") ? sampleAsset(current.attachment) : undefined));

  if (starting) return <main className="loading-page"><Logo compact /><LoaderCircle className="spin" size={22} /><span className="screen-reader">Loading inbox</span></main>;
  if (!session?.staff) return <Login session={session} connect={connect} startError={error} />;

  const filterLabel = isDepartment(filter) ? departments[filter] : tabs.find((tab) => tab.id === filter)?.label ?? "All messages";

  return <div className="shell">
    {menu && <button className="nav-overlay" aria-label="Close navigation" onClick={() => setMenu(false)} />}
    <aside className={`sidebar${menu ? " open" : ""}`} aria-label="Workspace navigation">
      <Logo />
      <nav className="nav-main">
        <div className="nav-group">
          <p>WORKSPACE</p>
          {tabs.map(({ id, label, icon: Icon }) => <button className={filter === id ? "active" : ""} key={id}
            aria-current={filter === id ? "page" : undefined} onClick={() => changeFilter(id)}><Icon size={17} /><span>{label}</span><small>{counts[id]}</small></button>)}
        </div>
        <div className="nav-group">
          <p>DEPARTMENTS</p>
          {deptKeys.map((id) => {
            const Icon = departmentIcons[id];
            return <button key={id} className={filter === id ? "active" : ""} title={departments[id]} aria-current={filter === id ? "page" : undefined}
              onClick={() => changeFilter(id)}><Icon size={17} /><span>{shortDepartment[id]}</span></button>;
          })}
        </div>
      </nav>
      <div className="sidebar-footer">
        <div className="profile-avatar">{session.demo ? "DR" : "SR"}</div>
        <div className="profile"><strong>{session.staff.name}</strong><span>Staff workspace</span></div>
        <button className="icon-button" type="button" title="Sign out" aria-label="Sign out" onClick={async () => {
          try {
            await request("session", { method: "DELETE" });
            sessionStorage.setItem("inbox-signed-out", "1");
            setSession({ ...session, staff: null }); setItems([]);
          } catch { notify("Could not sign out. Please try again."); }
        }}><LogOut size={16} /></button>
      </div>
    </aside>

    <main className="main">
      <header className="topbar">
        <div className="breadcrumb">
          <button className="icon-button menu-button" aria-label="Open navigation" onClick={() => setMenu(true)}><Menu size={20} /></button>
          <span className="topbar-brand"><TownLogo /></span>
          <div className="breadcrumb-path"><span>Workspace</span><ChevronRight size={14} /><strong>{isDepartment(filter) ? shortDepartment[filter] : "Inbox"}</strong></div>
        </div>
        {session.demo && <span className="demo-label"><i /> Demo workspace</span>}
      </header>
      <div className="main-content">
        <div className="page-heading">
          <div><h1>{isDepartment(filter) ? filterLabel : "Intake inbox"}</h1><p>Review incoming messages and approve records for the right department.</p></div>
          <button className="button primary new-button" onClick={() => setModal(true)}><Plus size={18} /> New message</button>
        </div>
        <div className="stats" aria-label="Inbox overview">
          {stats.map(({ id, label, icon: Icon }) => <button type="button" key={id} className="stat-card" onClick={() => changeFilter(id)}>
            <span className={`stat-icon ${id}`}><Icon size={18} strokeWidth={1.8} /></span>
            <span className="stat-content"><span>{label}</span><strong>{counts[id]}</strong></span>
          </button>)}
        </div>
        {error && <div className="form-error top-error" role="alert">{error}</div>}
        <div className={`panels${mobileReview && current ? " mobile-review" : ""}`}>
          <section className="panel queue-panel" aria-label="Message queue">
            <div className="panel-title">
              <div className="panel-label"><h2>{filter === "all" ? "Message queue" : filterLabel}</h2><span className="count-pill">{filtered.length}</span></div>
              <button className="icon-button refresh" onClick={() => void refresh()} aria-label="Refresh inbox" title="Refresh inbox"><RefreshCw size={16} className={refreshing ? "spin" : ""} /></button>
            </div>
            <div className="queue-toolbar">
              <label className="search"><Search size={16} /><input type="search" placeholder="Search messages…" aria-label="Search messages" value={query} onChange={(event) => setQuery(event.target.value)} />
                {query && <button className="icon-button" aria-label="Clear search" type="button" onClick={() => setQuery("")}><X size={14} /></button>}
              </label>
              <button className="button secondary sort" type="button" onClick={() => setReverse((previous) => !previous)} title="Toggle message order">
                <ListFilter size={15} /> {reverse ? "Oldest" : "Newest"} <ArrowDown className={reverse ? "flipped" : ""} size={12} />
              </button>
            </div>
            {filtered.length ? <ul className="queue-list">{filtered.map((item) => <QueueRow key={item.id} item={item}
              selected={current?.id === item.id} select={() => { setSelected(item.id); setMobileReview(true); }} />)}</ul>
              : <EmptyState icon={query ? Search : Inbox} title={query ? "No matching messages" : "No messages here"}>
                {query ? "Try a different name, plot number, or keyword." : "Messages will appear here when they match this view."}
              </EmptyState>}
          </section>
          {current ? <Review key={current.id} item={current} asset={asset || undefined} back={() => setMobileReview(false)} notify={notify}
            edit={async (records) => {
              const item = await request<InboxItem>(`inbox/${current.id}`, json("PATCH", { revision: current.revision, records }));
              replace(item); setSelected(item.id); if (filter !== "all") setFilter("all");
              notify("Draft changes checked.");
            }}
            reply={async (text) => {
              const item = await request<InboxItem>(`inbox/${current.id}/reply`, json("POST", { revision: current.revision, text }));
              replace(item); setSelected(item.id); if (filter !== "all") setFilter("all");
              notify("Reply checked against the draft.");
            }}
            approve={async (acknowledged, resolution) => {
              const item = await request<InboxItem>(`inbox/${current.id}/approve`, json("POST", { revision: current.revision, acknowledged, resolution }));
              replace(item); setSelected(item.id); if (filter !== "all" && !isDepartment(filter)) setFilter("all");
              notify(`${item.records.length} department record${item.records.length === 1 ? "" : "s"} approved.`);
            }} />
            : <section className="panel review-panel blank-review" aria-label="Message review"><EmptyState icon={ClipboardCheck} title="Select a message">The original message and its draft records will appear here.</EmptyState></section>}
        </div>
      </div>
    </main>

    {notice && <div className="toast" role="status"><CheckCircle2 size={17} />{notice}<button className="icon-button" aria-label="Dismiss notification" onClick={() => setNotice("")}><X size={15} /></button></div>}
    {modal && <Intake demo={session.demo} provider={session.provider} close={() => setModal(false)} submit={async (form, file) => {
      const item = await request<InboxItem>("inbox", { method: "POST", body: form });
      if (file && item.attachment) {
        const type = previewTypes[item.attachment.split(".").at(-1) ?? ""];
        if (type) assets.current.set(item.id, URL.createObjectURL(new Blob([file], { type })));
      }
      replace(item); setFilter("all"); setQuery(""); setSelected(item.id); setMobileReview(true); setModal(false);
      notify(item.status === "followup" ? "Draft ready for follow-up." : "Draft ready for review.");
      return item;
    }} />}
  </div>;
}
