import { mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { connection } from "next/server";
import { seed } from "@/lib/data";
import { DAYS, SEED_VERSION, validateSlotSchedule, weekday } from "@/lib/schedule";
import type { Data, Slot } from "@/lib/types";

const PRIMARY_DB_PATH = path.join(process.cwd(), "data", "timetable-db.json");
const FALLBACK_DB_PATH = path.join(os.tmpdir(), "academic-calendar-timetable-db.json");

let writeQueue = Promise.resolve();

type StoredEnvelope = { version: string; data: Data };

async function readDbFile(filePath: string): Promise<Data | null> {
  try {
    const raw = await readFile(filePath, "utf8");
    const parsed = JSON.parse(raw) as StoredEnvelope;
    if (parsed?.version === SEED_VERSION && parsed.data && Array.isArray(parsed.data.slots)) {
      return parsed.data;
    }
  } catch {
    // Missing or unreadable file
  }
  return null;
}

async function readDb(): Promise<Data> {
  const primary = await readDbFile(PRIMARY_DB_PATH);
  if (primary) return primary;
  const fallback = await readDbFile(FALLBACK_DB_PATH);
  if (fallback) return fallback;
  const fresh = structuredClone(seed);
  await writeDb(fresh);
  return fresh;
}

async function writeDb(data: Data): Promise<void> {
  const payload = JSON.stringify({ version: SEED_VERSION, data });
  writeQueue = writeQueue.then(async () => {
    try {
      await mkdir(path.dirname(PRIMARY_DB_PATH), { recursive: true });
      await writeFile(PRIMARY_DB_PATH, payload, "utf8");
    } catch {
      await writeFile(FALLBACK_DB_PATH, payload, "utf8");
    }
  });
  await writeQueue;
}

export async function GET() {
  await connection();
  const data = await readDb();
  return Response.json({ data });
}

export async function POST(req: Request) {
  const body = (await req.json()) as { slot?: Omit<Slot, "id">; by?: string };
  const input = body?.slot;
  if (!input) {
    return Response.json({ error: "Missing lecture payload." }, { status: 400 });
  }

  const db = await readDb();
  const day = input.date ? weekday(input.date) : input.day;
  const candidate: Omit<Slot, "id"> = {
    school: input.school,
    program: input.program,
    subject: input.subject,
    type: input.type === "Lab" ? "Lab" : "Lecture",
    day,
    ...(input.date ? { date: input.date } : {}),
    start: input.start,
    end: input.end,
    room: input.room,
    teacher: input.teacher,
  };

  const err = validateSlotSchedule(db, candidate);
  if (err) {
    return Response.json({ error: err }, { status: 409 });
  }

  const newSlot: Slot = {
    id: `s-${crypto.randomUUID().slice(0, 8)}`,
    ...candidate,
  };
  db.slots.push(newSlot);
  const whenLabel = newSlot.date ? `${newSlot.date} (${DAYS[newSlot.day]})` : DAYS[newSlot.day];
  db.audit.unshift({
    time: new Date().toLocaleString(),
    by: body.by || "HOD",
    text: `Scheduled ${newSlot.subject} (${newSlot.program}), ${whenLabel} ${newSlot.start}–${newSlot.end}`,
  });
  await writeDb(db);

  return Response.json({ ok: true, slot: newSlot, data: db }, { status: 201 });
}

export async function PATCH(req: Request) {
  const body = (await req.json()) as { slot?: Slot; by?: string };
  const input = body?.slot;
  if (!input?.id) {
    return Response.json({ error: "Missing lecture id." }, { status: 400 });
  }

  const db = await readDb();
  const existingIdx = db.slots.findIndex((s) => s.id === input.id);
  if (existingIdx === -1) {
    return Response.json({ error: "Scheduled lecture not found." }, { status: 404 });
  }

  const day = input.date ? weekday(input.date) : input.day;
  const updated: Slot = {
    id: input.id,
    school: input.school,
    program: input.program,
    subject: input.subject,
    type: input.type === "Lab" ? "Lab" : "Lecture",
    day,
    ...(input.date ? { date: input.date } : {}),
    start: input.start,
    end: input.end,
    room: input.room,
    teacher: input.teacher,
  };

  const err = validateSlotSchedule(db, updated, updated.id);
  if (err) {
    return Response.json({ error: err }, { status: 409 });
  }

  db.slots[existingIdx] = updated;
  const whenLabel = updated.date ? `${updated.date} (${DAYS[updated.day]})` : DAYS[updated.day];
  db.audit.unshift({
    time: new Date().toLocaleString(),
    by: body.by || "HOD",
    text: `Updated ${updated.subject} (${updated.program}), ${whenLabel} ${updated.start}–${updated.end}`,
  });
  await writeDb(db);

  return Response.json({ ok: true, slot: updated, data: db });
}

export async function DELETE(req: Request) {
  const url = new URL(req.url);
  const id = url.searchParams.get("id");
  const by = url.searchParams.get("by") || "HOD";
  if (!id) {
    return Response.json({ error: "Missing lecture id." }, { status: 400 });
  }

  const db = await readDb();
  const existing = db.slots.find((s) => s.id === id);
  if (!existing) {
    return Response.json({ error: "Scheduled lecture not found." }, { status: 404 });
  }

  db.slots = db.slots.filter((s) => s.id !== id);
  Object.keys(db.records)
    .filter((k) => k.startsWith(id + "|"))
    .forEach((k) => delete db.records[k]);
  const whenLabel = existing.date ? `${existing.date} (${DAYS[existing.day]})` : DAYS[existing.day];
  db.audit.unshift({
    time: new Date().toLocaleString(),
    by,
    text: `Deleted ${existing.subject} (${existing.program}), ${whenLabel} ${existing.start}`,
  });
  await writeDb(db);

  return Response.json({ ok: true, data: db });
}

export async function PUT(req: Request) {
  const body = (await req.json()) as { data?: Data; reset?: boolean };
  const next = body?.reset ? structuredClone(seed) : body?.data;
  if (!next || !Array.isArray(next.slots)) {
    return Response.json({ error: "Invalid store payload." }, { status: 400 });
  }
  await writeDb(next);
  return Response.json({ ok: true, data: next });
}
