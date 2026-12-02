"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { I } from "@/components/icons";

export type DiscordUser = { id: string; username: string; globalName: string | null; avatar: string | null };

/** Your Discord profile picture (animated if you have Nitro), or Discord's default avatar. */
export function avatarUrl(u: DiscordUser, size = 64) {
  if (u.avatar) return `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.${u.avatar.startsWith("a_") ? "gif" : "png"}?size=${size}`;
  const idx = Number((BigInt(u.id) >> 22n) % 6n);
  return `https://cdn.discordapp.com/embed/avatars/${idx}.png`;
}

const LEVEL: Record<string, string> = { owner: "Server owner", admin: "Admin", moderator: "Moderator", viewer: "Viewer" };

/** Bottom-left profile: picture, name and @username, with a menu for your servers, account security and signing out. */
export function UserMenu({ user, level, compact }: { user: DiscordUser; level?: string; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  const name = user.globalName ?? user.username;
  return (
    <div className={`user-menu ${compact ? "compact" : ""}`} ref={ref}>
      <button type="button" className="user-btn" onClick={() => setOpen(!open)} aria-expanded={open} aria-label="Your account">
        <img className="avatar" src={avatarUrl(user)} alt="" />
        {!compact && <span className="grow" style={{ minWidth: 0, textAlign: "left" }}>
          <span className="ellipsis" style={{ display: "block", fontWeight: 600, fontSize: 13 }}>{name}</span>
          <span className="ellipsis small faint" style={{ display: "block" }}>{level ? LEVEL[level] ?? level : `@${user.username}`}</span>
        </span>}
        {!compact && <I.arrowDown style={{ transform: open ? "rotate(180deg)" : undefined, transition: "transform .15s" }} />}
      </button>
      {open && <div className="dropdown user-dropdown" role="menu">
        <div className="row" style={{ gap: 10, padding: "8px 10px 10px", borderBottom: "1px solid var(--line)" }}>
          <img className="avatar" src={avatarUrl(user, 128)} alt="" style={{ width: 40, height: 40 }} />
          <div style={{ minWidth: 0 }}><div className="ellipsis" style={{ fontWeight: 600 }}>{name}</div><div className="small faint ellipsis">@{user.username}</div></div>
        </div>
        <Link className="opt" href="/dashboard" role="menuitem"><I.overview /> Your servers</Link>
        <Link className="opt" href="/account" role="menuitem"><I.lock /> Account &amp; security</Link>
        <form action="/api/auth/logout" method="post"><button className="opt" role="menuitem" style={{ width: "100%", color: "#ff6b85" }}><I.logout /> Sign out</button></form>
      </div>}
    </div>
  );
}
