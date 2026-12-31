"use client";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { seed } from "./data";
import {
  add,
  clashes,
  DAYS,
  defaultEnd,
  group,
  iso,
  overlapsTime,
  SEED_VERSION,
  sessionEnd,
  sessions,
  uniq,
  validateSlotSchedule,
  weekday,
} from "./schedule";
import type { Data, User } from "./types";

export {
  add,
  clashes,
  DAYS,
  defaultEnd,
  group,
  iso,
  overlapsTime,
  SEED_VERSION,
  sessionEnd,
  sessions,
  uniq,
  validateSlotSchedule,
  weekday,
};

type Ctx = {
  data: Data;
  allData: Data;
  user: User;
  today: string;
  setUser: (u: User) => void;
  update: (text: string, fn: (d: Data) => void) => void;
  replaceData: (next: Data) => void;
  reset: () => void;
};
const Store = createContext<Ctx | null>(null);
export const useStore = () => useContext(Store)!;

/** An HOD only gets their own department. Rooms and calendar items are campus-wide. */
function scope(d: Data, user: User): Data {
  if (user.role !== "HOD") return d;
  const slots = d.slots.filter((s) => s.school === user.school);
  const users = d.users.filter((u) => u.school === user.school);
  const ids = new Set(slots.map((s) => s.id));
  const names = new Set(users.map((u) => u.name));
  return {
    ...d,
    slots,
    users,
    records: Object.fromEntries(Object.entries(d.records).filter(([k]) => ids.has(k.split("|")[0]))),
    audit: d.audit.filter((a) => names.has(a.by)),
  };
}

const KEY = "academic-dashboard-v1";

function loadStoredData(): Data {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed?.version === SEED_VERSION && parsed.data && Array.isArray(parsed.data.slots)) {
      return parsed.data;
    }
  } catch {
    // Ignore malformed cache and fall back to fresh seed
  }
  return seed;
}

function syncBackend(payload: { data?: Data; reset?: boolean }) {
  void fetch("/api/timetable", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  }).catch(() => {
    // Keep local state functional if offline
  });
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<Data | null>(null);
  const [user, setUser] = useState<User>(seed.users[0]);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) setData(loadStoredData());
    });
    fetch("/api/timetable", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { data?: Data } | null) => {
        if (!cancelled && json?.data && Array.isArray(json.data.slots)) {
          setData(json.data);
        }
      })
      .catch(() => {
        // Fallback to localStorage/seed if API is unreachable
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (data) localStorage.setItem(KEY, JSON.stringify({ version: SEED_VERSION, data }));
  }, [data]);

  if (!data) return <p>Loading…</p>;

  const update: Ctx["update"] = (text, fn) =>
    setData((old) => {
      const next: Data = structuredClone(old!);
      fn(next);
      next.audit.unshift({ time: new Date().toLocaleString(), by: user.name, text });
      syncBackend({ data: next });
      return next;
    });

  const replaceData = (next: Data) => setData(next);

  const reset = () => {
    const fresh = structuredClone(seed);
    setData(fresh);
    syncBackend({ reset: true });
  };

  return (
    <Store.Provider
      value={{
        data: scope(data, user),
        allData: data,
        user,
        setUser,
        update,
        replaceData,
        today: iso(new Date()),
        reset,
      }}
    >
      {children}
    </Store.Provider>
  );
}
