"use client";

import {
  ArrowRightLeft, AudioLines, Banknote, CircleHelp, CircleCheck, FileImage, House,
  Mail, Megaphone, MessageCircle, Smartphone, WalletCards,
} from "lucide-react";
import Image from "next/image";
import { departments, type Channel, type Department, type InboxItem } from "../shared/domain";

export const departmentIcons = {
  sales: House, finance: WalletCards, recovery: Banknote, service: CircleHelp, marketing: Megaphone, transfer: ArrowRightLeft,
};
export const channelIcons = {
  WhatsApp: MessageCircle, "Voice note": AudioLines, Image: FileImage, "Bank SMS": Smartphone, Email: Mail,
};
export const channelStyles: Record<Channel, string> = {
  WhatsApp: "whatsapp", "Voice note": "voice", Image: "image", "Bank SMS": "sms", Email: "email",
};
export const shortDepartment: Record<Department, string> = {
  ...departments, service: "Customer Service", marketing: "Marketing & Leads", transfer: "File Transfer",
};

export const statusLabels = { review: "Needs review", followup: "Needs follow-up", approved: "Approved" };

export function DepartmentBadge({ department }: { department: Department }) {
  return <span className={`department-badge ${department}`}>{shortDepartment[department]}</span>;
}

export function StatusBadge({ status }: { status: InboxItem["status"] }) {
  return <span className={`status-badge ${status}`}><i />{statusLabels[status]}</span>;
}

export function TownLogo() {
  return <span className="town-logo">
    <Image src="/etihad-town-logo.png" alt="Etihad Town" width={500} height={250} unoptimized loading="eager" />
  </span>;
}

export function Logo({ compact = false }: { compact?: boolean }) {
  return <div className={`brand${compact ? " compact" : ""}`}>
    <TownLogo />
    <strong>One Inbox</strong>
  </div>;
}

export function ChannelMark({ channel }: { channel: Channel }) {
  const Icon = channelIcons[channel];
  return <span className={`channel-mark ${channelStyles[channel]}`} title={channel}><Icon size={16} strokeWidth={1.85} /></span>;
}

export function EmptyState({ icon: Icon = CircleCheck, title, children }: {
  icon?: typeof CircleCheck; title: string; children?: React.ReactNode;
}) {
  return <div className="empty"><div className="empty-icon"><Icon size={21} /></div><strong>{title}</strong>{children && <p>{children}</p>}</div>;
}
