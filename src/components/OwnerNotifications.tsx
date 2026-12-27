// Save as src/components/OwnerNotifications.tsx and add <OwnerNotifications /> to the owner dashboard
"use client";
import { useEffect, useState } from "react";

type Item = { id: string; title: string; message: string; readAt: string | null; createdAt: string };

export default function OwnerNotifications() {
  const [items, setItems] = useState<Item[]>([]);
  const [open, setOpen] = useState(false);

  async function load() {
    const res = await fetch("/api/owner/notifications", { cache: "no-store" });
    if (res.ok) setItems(await res.json());
  }

  useEffect(() => {
    load();
    const timer = setInterval(load, 30000);
    return () => clearInterval(timer);
  }, []);

  const unread = items.filter((i) => !i.readAt).length;

  async function markRead() {
    await fetch("/api/owner/notifications", { method: "PATCH" });
    await load();
  }

  return (
    <div>
      <button onClick={() => setOpen(!open)}>🔔 Notifications ({unread})</button>
      {open && (
        <div>
          <button onClick={markRead}>Mark all as read</button>
          {items.length === 0 && <p>No notifications yet.</p>}
          {items.map((i) => (
            <p key={i.id} style={{ fontWeight: i.readAt ? 400 : 700 }}>
              {i.title}: {i.message} <small>{new Date(i.createdAt).toLocaleString()}</small>
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
