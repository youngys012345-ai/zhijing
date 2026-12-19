"use client";

import { Archive, ArrowsClockwise, BookOpen, ChatCenteredText, CopySimple, GearSix, ListBullets, PlusSquare, Question, ShareNetwork, Trash } from "@phosphor-icons/react";

type NavIconProps = { className?: string; size?: number };
const iconProps = (size = 24) => ({ size, weight: "regular" as const, "aria-hidden": true });

export function KnowledgeLibraryIcon({ className, size }: NavIconProps) {
  return <BookOpen className={className} {...iconProps(size)} />;
}

export function KnowledgeGraphNavIcon({ className, size }: NavIconProps) {
  return <ShareNetwork className={className} {...iconProps(size)} />;
}

export function KnowledgeQaNavIcon({ className, size }: NavIconProps) {
  return <Question className={className} {...iconProps(size)} />;
}

export function ArchiveNavIcon({ className, size }: NavIconProps) {
  return <Archive className={className} {...iconProps(size)} />;
}

export function TrashNavIcon({ className, size }: NavIconProps) {
  return <Trash className={className} {...iconProps(size)} />;
}

export function SettingsNavIcon({ className, size }: NavIconProps) {
  return <GearSix className={className} {...iconProps(size)} />;
}

export function ListViewIcon({ className, size }: NavIconProps) {
  return <ListBullets className={className} {...iconProps(size)} />;
}

export function NewItemIcon({ className, size }: NavIconProps) {
  return <PlusSquare className={className} {...iconProps(size)} />;
}

export function ConversationHistoryIcon({ className, size }: NavIconProps) {
  return <ChatCenteredText className={className} {...iconProps(size)} />;
}

export function CopyActionIcon({ className, size }: NavIconProps) {
  return <CopySimple className={className} {...iconProps(size)} />;
}

export function RegenerateActionIcon({ className, size }: NavIconProps) {
  return <ArrowsClockwise className={className} {...iconProps(size)} />;
}
