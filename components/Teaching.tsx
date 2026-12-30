"use client";
import { useState } from "react";
import { TERM, PERIODS } from "@/lib/data";
import {
  add,
  clashes,
  DAYS,
  group,
  sessions,
  useStore,
  weekday,
} from "@/lib/store";
import type { Change, Data, Rec, Session } from "@/lib/types";
import { Table } from "./ui";
import "./TeacherCalendar.css";

const YEARS = ["1st Year", "2nd Year", "3rd Year", "4th Year"];
const DIVISIONS = [["A", "B", "C"], ["A", "B", "C", "D"], ["A", "B", "C", "D", "E"], ["A", "B", "C", "D"]];
const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII"];
// Reads year and division from names like "B.Tech AIDS Sem III Div A"
const yearOf = (program: string) =>
  Math.ceil((ROMAN.indexOf(program.match(/Sem ([IVX]+)/)?.[1] ?? "") + 1) / 2);
const divisionOf = (program: string) => program.match(/Div ([A-E])/)?.[1];

function apply(d: Data, s: Session, c: Change) {
  const r: Rec = (d.records[s.key] ??= { status: "Not marked" });
  if (c.action === "Cancel") r.status = "Cancelled";
  if (c.action === "Move") {
    r.date = c.date;
    r.start = c.start;
  }
  if (c.action === "Sub") r.sub = c.sub;
}

export function ClassCard({
  s,
  readOnly,
  clash,
  fancy,
}: {
  s: Session;
  readOnly?: boolean;
  clash?: boolean;
  fancy?: boolean; // card design used on Live today
}) {
  const { data, user, today, update } = useStore();
  const [form, setForm] = useState("");
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const label = `${s.subject}, ${s.program}, ${s.on} ${s.at}`;
  const set = (text: string, patch: Partial<Rec>) =>
    update(`${text}: ${label}`, (d) => {
      d.records[s.key] = {
        ...(d.records[s.key] ?? { status: "Not marked" }),
        ...patch,
      };
    });
  const open = (f: string) => {
    setForm(f);
    setA(f === "Move" ? s.on : "");
    setB(f === "Move" ? s.at : "");
  };
  const sameDay = sessions(data, s.on, s.on);
  const free = data.users
    .filter(
      (u) =>
        u.role === "Professor" &&
        u.name !== s.who &&
        !sameDay.some(
          (o) => o.who === u.name && o.at === s.at && o.status !== "Cancelled",
        ),
    )
    .map((u) => u.name);

  const submit = () => {
    if (form === "Done") {
      const present = Number(a),
        total = Number(b);
      if (a || b)
        if (
          !(
            Number.isInteger(present) &&
            Number.isInteger(total) &&
            total > 0 &&
            present >= 0 &&
            present <= total
          )
        )
          return alert("Check the present and total numbers");
      set("Completed", {
        status: "Completed",
        request: undefined,
        ...(b ? { present, total } : {}),
      });
    } else {
      const c: Change =
        form === "Move"
          ? { action: "Move", date: a, start: b }
          : form === "Sub"
            ? { action: "Sub", sub: a }
            : { action: "Cancel" };
      if (c.action === "Sub" && !c.sub) return alert("Choose a professor");
      if (c.action === "Move") {
        if (
          !a ||
          a < today ||
          a > TERM.to ||
          weekday(a) === 0 ||
          data.items.some((i) => i.kind === "Holiday" && i.date === a)
        )
          return alert("Choose a working day in the term");
        if (
          sessions(data, a, a).some((o) => clashes({ ...s, on: a, at: b }, o))
        )
          return alert("Room, faculty or class is busy then");
      }
      if (user.role === "Professor")
        set(`${c.action} requested`, { request: c });
      else update(`${c.action}: ${label}`, (d) => apply(d, s, c));
    }
    setForm("");
  };

  const actions = (
    <>
      {!readOnly && s.status !== "Completed" && s.status !== "Cancelled" && (
        <div style={fancy ? { display: "contents" } : undefined}>
          {s.status === "Not marked" && s.on === today && (
            <button className="go" onClick={() => set("Started", { status: "Started" })}>
              ▶ Start
            </button>
          )}
          {s.on <= today && (
            <button className="ok" onClick={() => open("Done")}>✓ Done</button>
          )}
          {s.status === "Not marked" &&
            ["Cancel", "Move", "Sub"].map((x) => (
              <button key={x} onClick={() => open(x)}>
                {x}
              </button>
            ))}
        </div>
      )}
      {!readOnly &&
        (s.status === "Completed" ||
          (s.status === "Cancelled" && user.role !== "Professor")) && (
          <button
            onClick={() =>
              set("Reopened", {
                status: "Not marked",
                present: undefined,
                total: undefined,
              })
            }
          >
            {fancy ? "Undo" : "Reopen"}
          </button>
        )}
    </>
  );
  const fields = (
    <>
      {form && (
        <div className="form">
          {form === "Done" && (
            <>
              <input
                type="number"
                placeholder="Present"
                value={a}
                onChange={(e) => setA(e.target.value)}
              />
              <input
                type="number"
                placeholder="Total"
                value={b}
                onChange={(e) => setB(e.target.value)}
              />
            </>
          )}
          {form === "Move" && (
            <>
              <input
                type="date"
                aria-label="New date"
                value={a}
                onChange={(e) => setA(e.target.value)}
              />
              <select
                aria-label="New time"
                value={b}
                onChange={(e) => setB(e.target.value)}
              >
                {PERIODS.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </>
          )}
          {form === "Sub" && (
            <select
              aria-label="Substitute"
              value={a}
              onChange={(e) => setA(e.target.value)}
            >
              <option value="">Free faculty</option>
              {free.map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          )}
          <button className="on" onClick={submit}>
            Confirm {form}
          </button>
          <button onClick={() => setForm("")}>Close</button>
        </div>
      )}
    </>
  );

  if (fancy) {
    const begins = new Date(`${s.on}T${s.at}`).getTime();
    const status = s.status !== "Not marked" ? s.status : Date.now() < begins ? "Upcoming" : "Not marked";
    return (
      <article className={`tc-card ${s.type === "Lab" ? "lab" : ""} ${clash ? "clash" : ""}`}>
        <div className="tc-head-row">
          <b className="tc-type">{s.type}</b>
          <time>{s.at}</time>
        </div>
        <h4>{s.subject}</h4>
        <p>{s.program}</p>
        <p>📍 Room {s.room}</p>
        <p>👤 {s.who}{s.sub && " (substitute)"}</p>
        <div className="tc-foot">
          <span className={`tc-status ${status.replace(" ", "")}`}>{status}</span>
          {s.total ? <p><b>{s.present}/{s.total}</b> present</p> : null}
          {s.request && <p>{s.request.action} awaiting HOD</p>}
          <div className="tc-acts">{actions}</div>
          {fields}
        </div>
      </article>
    );
  }

  return (
    <div
      className={`card ${s.type === "Lab" ? "lab" : ""} ${clash ? "clash" : ""} ${s.status.replace(" ", "")}`}
    >
      <b>{s.subject}</b> {s.type === "Lab" && <em>LAB</em>}
      <div className="red">{s.program}</div>
      <div>
        {s.who}
        {s.sub && " (substitute)"}
      </div>
      <small>
        {!readOnly && `${s.on} · ${s.at} · `}Room {s.room}
        <br />● {s.status}
        {s.total ? ` · ${s.present}/${s.total}` : ""}
        {s.request && ` · ${s.request.action} awaiting HOD`}
      </small>
      {actions}
      {fields}
    </div>
  );
}

export default function Teaching({ tab }: { tab: string }) {
  const { data, user, today, update } = useStore();
  const [day, setDay] = useState(today);
  const [year, setYear] = useState(1);
  const [division, setDivision] = useState("A");
  const mine = (l: Session[]) =>
    l.filter(
      (s) =>
        user.role === "Admin" ||
        (user.role === "HOD" ? s.school === user.school : s.who === user.name),
    );
  const term = mine(sessions(data, TERM.from, TERM.to));
  const cards = (l: Session[]) =>
    l.length ? (
      <div className="cols">
        {l.map((s) => (
          <ClassCard key={s.key} s={s} />
        ))}
      </div>
    ) : (
      <p>No classes here.</p>
    );

  if (tab === "Today") {
    const pending = term.filter(
      (s) => s.on < today && s.status === "Not marked",
    );
    return (
      <>
        <h3>Today, {today}</h3>
        {cards(term.filter((s) => s.on === today))}
        {pending.length > 0 && (
          <>
            <h3>Unmarked earlier ({pending.length})</h3>
            {cards(pending)}
          </>
        )}
      </>
    );
  }
  if (tab === "Calendar")
    return (
      <>
        <div className="bar">
          <button onClick={() => setDay(add(day, -1))}>‹</button>
          <input
            type="date"
            aria-label="Date"
            value={day}
            onChange={(e) => e.target.value && setDay(e.target.value)}
          />
          <button onClick={() => setDay(add(day, 1))}>›</button>
          <b>{DAYS[weekday(day)]}</b>
          {data.items
            .filter((i) => i.date === day)
            .map((i) => (
              <em key={i.id}>
                {i.kind}: {i.title}
              </em>
            ))}
        </div>
        {cards(term.filter((s) => s.on === day))}
      </>
    );
  if (tab === "Live today") {
    const l = term.filter((s) => {
      const div = divisionOf(s.program);
      // a class with no division is for the whole batch
      return s.on === today && yearOf(s.program) === year && (!div || div === division);
    });
    return (
      <div className="tc tc-live">
        <div className="tc-top">
          <div>
            <h2>Live today</h2>
            <p>{DAYS[weekday(today)]}, {today}</p>
          </div>
          <div className="tc-box">
            <select aria-label="Year" value={year} onChange={(e) => { setYear(Number(e.target.value)); setDivision("A"); }}>
              {YEARS.map((y, i) => <option key={y} value={i + 1}>{y}</option>)}
            </select>
            <select aria-label="Division" value={division} onChange={(e) => setDivision(e.target.value)}>
              {DIVISIONS[year - 1].map((d) => <option key={d} value={d}>Division {d}</option>)}
            </select>
          </div>
        </div>
        <div className="tc-box tc-row">
          {["Started", "Completed", "Not marked", "Cancelled"]
            .map((k) => `${l.filter((s) => s.status === k).length} ${k.toLowerCase()}`)
            .join(" · ")}
          <span className="tc-grow" />
          <span className="tc-key Lecture">Lecture</span>
          <span className="tc-key Lab">Lab</span>
          <span className="tc-key Event">Event</span>
          <span className="tc-key Exam">Exam</span>
          <button className="tc-export" onClick={() => window.print()}>🖨 Export PDF / Print</button>
        </div>
        <div className="tc-box tc-scroll">
          <div className="tc-grid" style={{ gridTemplateColumns: "100px minmax(260px, 1fr)", minWidth: 0 }}>
            <div className="tc-head">Period</div>
            <div className="tc-head tc-now">
              {DAYS[weekday(today)]} <small>Today</small>
              {data.items.filter((i) => i.date === today).map((i) => (
                <span key={i.id} className="tc-tag" style={i.kind === "Exam" ? { background: "#fff1f2", color: "#be123c" } : undefined}>
                  {i.kind}: {i.title}{i.info && ` · ${i.info}`}
                </span>
              ))}
              {!data.items.some((i) => i.date === today) && <small> · No events or exams today</small>}
            </div>
            {PERIODS.map((p, i) => [
              <div key={p} className="tc-period"><b>Period {i + 1}</b><small>{p}</small></div>,
              <div key={p + "cell"} className="tc-cell tc-now" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))", gap: 8, alignContent: "start" }}>
                {l.filter((s) => s.at.slice(0, 2) === p.slice(0, 2)).map((s) => <ClassCard key={s.key} s={s} fancy />)}
              </div>,
            ])}
          </div>
        </div>
      </div>
    );
  }
  if (tab === "Approvals") {
    const l = term.filter((s) => s.request);
    const decide = (s: Session, ok: boolean) =>
      update(
        `${ok ? "Approved" : "Rejected"} ${s.request!.action}: ${s.subject} ${s.on}`,
        (d) => {
          if (ok) apply(d, s, s.request!);
          d.records[s.key].request = undefined;
        },
      );
    const approve = (s: Session) => {
      const c = s.request!,
        next = {
          ...s,
          on: c.date ?? s.on,
          at: c.start ?? s.at,
          who: c.sub ?? s.who,
        };
      if (
        c.action !== "Cancel" &&
        sessions(data, next.on, next.on).some((o) => clashes(next, o))
      )
        return alert("This now clashes. Reject it instead.");
      decide(s, true);
    };
    return (
      <Table
        head={["Class", "Faculty", "Request", "Decision"]}
        rows={l.map((s) => [
          `${s.subject} · ${s.on} ${s.at}`,
          s.who,
          [s.request!.action, s.request!.date, s.request!.start, s.request!.sub]
            .filter(Boolean)
            .join(" "),
          <span key="d">
            <button onClick={() => approve(s)}>Approve</button>
            <button onClick={() => decide(s, false)}>Reject</button>
          </span>,
        ])}
      />
    );
  }
  if (tab === "Substitutes")
    return (
      <>
        <h3>Classes in the next 7 days</h3>
        {cards(term.filter((s) => s.on >= today && s.on <= add(today, 6)))}
      </>
    );
  return (
    <Table
      head={["Subject", "Class", "Completed / planned", "Syllabus"]}
      rows={Object.values(
        group(
          term.filter((s) => s.status !== "Cancelled"),
          (s) => s.subject + s.program,
        ),
      ).map((v) => {
        const done = v.filter((s) => s.status === "Completed").length;
        return [
          v[0].subject,
          v[0].program,
          `${done} / ${v.length}`,
          <span key="p">
            <progress value={done} max={v.length} />{" "}
            {Math.round((100 * done) / v.length)}%
          </span>,
        ];
      })}
    />
  );
}
