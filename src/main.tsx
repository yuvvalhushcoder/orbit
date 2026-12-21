import { createRoot } from "react-dom/client";
import { useState, useEffect, useRef } from "react";
import {
  day,
  fmt,
  load,
  nextDate,
  projects,
  shift,
  save,
  type Item,
  type Data,
  type Kind,
  type Task,
  type RecordState,
} from "./model";
import { Dashboard, Calendar, Lists, kinds, pages, type Page } from "./views";
import {
  Editor,
  Modal,
  Settings,
  exportBackup,
  type Composer,
  type Draft,
  type Inline,
} from "./forms";
import { I } from "./art";
import { projectLink } from "./links";
import logo from "../assets/icon.svg";
import "./style.css";

type Overlay =
  { draft: Draft } | { restore: Data } | "Search" | "New" | "Shortcuts";
// Routes look like #tasks or #tasks/<project>.
function locationPage() {
  const head = location.hash.slice(1).split("/")[0];
  return pages.find((p) => p.toLowerCase() === head) ?? "Home";
}
function locationProject() {
  const [head, ...rest] = location.hash.slice(1).split("/");
  if (head !== "tasks" || !rest.length) return "";
  try {
    return decodeURIComponent(rest.join("/"));
  } catch {
    return "";
  }
}
const shortcuts = [
  ["Q", "Add a task"],
  ["/ or Ctrl K", "Search"],
  ["Ctrl Z", "Undo the last completion, move or deletion"],
  ["G then H", "Go to Home"],
  ["G then T", "Go to Tasks"],
  ["G then G", "Go to Goals"],
  ["G then C", "Go to Calendar"],
  ["G then S", "Go to Settings"],
  ["Enter", "Save the task you are editing"],
  ["Escape", "Close an editor, menu or dialog"],
  ["?", "Show keyboard shortcuts"],
];
function App({ initial }: { initial: RecordState }) {
  const [state, setState] = useState(initial),
    [page, setPage] = useState(locationPage),
    [project, setProject] = useState(locationProject),
    [collapsed, collapse] = useState(false),
    [now, time] = useState(new Date()),
    [overlay, show] = useState<Overlay | null>(null),
    [error, fail] = useState(""),
    [notice, notify] = useState(""),
    [toastHover, setToastHover] = useState(false),
    [toastFocus, setToastFocus] = useState(false),
    [undo, setUndo] = useState<Data | null>(null),
    [query, search] = useState(""),
    [inline, setInline] = useState<Inline | null>(null);
  const lock = useRef(false),
    latest = useRef({ add: (_: Kind) => {}, revert: () => {} }),
    leader = useRef(0),
    pending = useRef<Inline | null>(null),
    [busy, setBusy] = useState(false);
  const today = day(now),
    { data } = state;
  function modal(o: Overlay | null) {
    if (lock.current) return;
    fail("");
    search("");
    show(o);
  }
  function close() {
    modal(null);
  }
  function go(p: Page) {
    location.hash = p.toLowerCase();
  }
  function add(kind: Kind, date = today) {
    if (kind !== "Task") return modal({ draft: { kind, date } });
    // Tasks are created inline in the current page's list, like Todoist.
    modal(null);
    if (page === "Home" || page === "Tasks")
      setInline(
        page === "Tasks"
          ? { slot: "list", date, category: project }
          : { slot: "today", date },
      );
    else {
      pending.current = { slot: "list", date };
      go("Tasks");
    }
  }
  function edit(item: Item) {
    modal({ draft: { kind: item.kind, item, date: item.date } });
  }
  useEffect(() => {
    function refresh() {
      const next = new Date();
      time((prev) =>
        Math.floor(prev.getTime() / 60000) ===
        Math.floor(next.getTime() / 60000)
          ? prev
          : next,
      );
    }
    document.addEventListener("visibilitychange", refresh);
    const timer = setInterval(refresh, 5000);
    function route() {
      setPage(locationPage());
      setProject(locationProject());
      window.scrollTo(0, 0);
      close();
      setInline(pending.current);
      pending.current = null;
    }
    function keys(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (!document.querySelector("dialog")) modal("Search");
      }
      // Q adds a task, as in Todoist, unless the user is typing somewhere.
      const target = e.target as HTMLElement;
      const typing = !!target.closest(
        "input, textarea, select, [contenteditable]",
      );
      if (
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === "z" &&
        !e.shiftKey &&
        !typing
      ) {
        e.preventDefault();
        latest.current.revert();
      }
      if (
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        typing ||
        document.querySelector("dialog")
      )
        return;
      const key = e.key.toLowerCase();
      // "G then a letter" jumps between pages, as in Todoist and Gmail.
      if (Date.now() - leader.current < 1500) {
        leader.current = 0;
        const to = {
          h: "Home",
          t: "Tasks",
          g: "Goals",
          c: "Calendar",
          s: "Settings",
        }[key];
        if (to) {
          e.preventDefault();
          location.hash = to.toLowerCase();
          return;
        }
      }
      if (key === "g") leader.current = Date.now();
      else if (key === "q") {
        e.preventDefault();
        latest.current.add("Task");
      } else if (e.key === "/") {
        e.preventDefault();
        modal("Search");
      } else if (e.key === "?") {
        e.preventDefault();
        modal("Shortcuts");
      }
    }
    window.addEventListener("hashchange", route);
    window.addEventListener("keydown", keys);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("hashchange", route);
      window.removeEventListener("keydown", keys);
    };
  }, []);
  useEffect(() => {
    document.title = page + " · Orbit";
    document
      .querySelector<HTMLElement>("article")
      ?.focus({ preventScroll: true });
  }, [page]);
  useEffect(() => {
    if (notice && !toastHover && !toastFocus) {
      const id = setTimeout(
        () => {
          notify("");
          setUndo(null);
        },
        undo ? 6000 : 2500,
      );
      return () => clearTimeout(id);
    }
  }, [notice, undo, toastHover, toastFocus]);
  useEffect(() => {
    if (!undo) {
      setToastHover(false);
      setToastFocus(false);
    }
  }, [undo]);
  // Pass undoable for quick actions (completing, deleting) so the toast offers
  // to put the previous data back.
  async function change(
    next: Data,
    message = "Preferences saved",
    undoable = false,
  ) {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    try {
      setState(await save(next, state.revision));
      fail("");
      show(null);
      notify(message);
      setUndo(undoable ? data : null);
      return true;
    } catch (e) {
      fail(
        e instanceof Error && e.message.startsWith("Orbit changed")
          ? e.message
          : "Could not save. Check local storage and try again.",
      );
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function submit(i: Item) {
    const exists = data.items.some((x) => x.id === i.id);
    return change(
      {
        ...data,
        items: exists
          ? data.items.map((x) => (x.id === i.id ? i : x))
          : [i, ...data.items],
      },
      i.kind + (exists ? " updated" : " created"),
    );
  }
  const categories = [
    ...new Set(data.items.map((i) => i.category).filter(Boolean)),
  ];
  function remove(item: Item) {
    return change(
      { ...data, items: data.items.filter((i) => i.id !== item.id) },
      item.kind + " deleted",
      true,
    );
  }
  const composer: Composer = {
    inline,
    open: (i) => {
      fail("");
      setInline(i);
    },
    save: submit,
    remove: async (t) => {
      if (await remove(t)) setInline(null);
    },
    categories,
    busy,
    error,
    today,
  };
  function revert() {
    if (undo) change(undo, "Undone");
  }
  latest.current = { add, revert };
  // Completing a recurring task schedules its next occurrence instead.
  function toggle(t: Task) {
    const next =
      !t.done && t.repeat
        ? { ...t, date: nextDate(t.date, t.repeat, today) }
        : { ...t, done: !t.done };
    change(
      { ...data, items: data.items.map((x) => (x.id === t.id ? next : x)) },
      next.done
        ? "Task completed"
        : t.done
          ? "Task reopened"
          : "Next due " +
            fmt(next.date, {
              weekday: "short",
              month: "short",
              day: "numeric",
            }),
      true,
    );
  }
  function move(t: Task, date: string) {
    change(
      {
        ...data,
        items: data.items.map((x) => (x.id === t.id ? { ...t, date } : x)),
      },
      date
        ? "Moved to " +
            (date === today
              ? "today"
              : date === shift(today, 1)
                ? "tomorrow"
                : fmt(date, {
                    weekday: "short",
                    month: "short",
                    day: "numeric",
                  }))
        : "Date removed",
      true,
    );
  }
  async function backup() {
    exportBackup(data);
    await change({ ...data, backedUp: today }, "Backup exported");
  }
  const projectList = projects(data.items);
  const due = data.items.filter(
    (i) => i.kind === "Task" && !i.done && !!i.date && i.date <= today,
  ).length;
  const props = {
    composer,
    data,
    today,
    now,
    go,
    add,
    edit,
    toggle,
    move,
    remove: composer.remove,
    backup,
    project,
  };
  const results =
    overlay !== "Search"
      ? []
      : data.items.filter((i) =>
          [i.title, i.notes, i.category]
            .join(" ")
            .toLowerCase()
            .includes(query.toLowerCase()),
        );
  return (
    <div
      className={"app " + (collapsed ? "collapsed" : "")}
      data-theme={data.theme}
    >
      <aside>
        <div className="brand">
          <img src={logo} alt="" />
          <span>Orbit</span>
        </div>
        <nav>
          {pages.map((p) => [
            p === "Settings" && projectList.length > 0 && (
              <div className="projects" key="projects">
                <small id="projects-heading">Projects</small>
                <ul aria-labelledby="projects-heading">
                  {projectList.map((x) => (
                    <li key={x.name}>
                      <a
                        href={projectLink(x.name)}
                        aria-label={x.name + " project"}
                        title={x.name}
                        aria-current={
                          page === "Tasks" && project === x.name
                            ? "page"
                            : undefined
                        }
                      >
                        <b aria-hidden="true">#</b>
                        <span>{x.name}</span>
                        {x.open > 0 && <i className="count">{x.open}</i>}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ),
            <a
              key={p}
              aria-label={p}
              title={p}
              href={"#" + p.toLowerCase()}
              aria-current={p === page ? "page" : undefined}
            >
              <I n={p} />
              <span>{p}</span>
              {p === "Tasks" && due > 0 && (
                <i className="count" title={due + " due today or overdue"}>
                  {due}
                </i>
              )}
            </a>,
          ])}
        </nav>
        <button
          className="profile"
          aria-label="Personalisation"
          onClick={() => go("Settings")}
        >
          <b>
            {data.name ? (
              Array.from(data.name)[0].toUpperCase()
            ) : (
              <I n="user" />
            )}
          </b>
          <span>{data.name || "My workspace"}</span>
        </button>
      </aside>
      <main aria-busy={busy}>
        <div className="top">
          <button
            className="collapse"
            aria-label="Toggle sidebar"
            aria-expanded={!collapsed}
            onClick={() => collapse(!collapsed)}
          >
            <I n="panel" />
          </button>
          <img src={logo} alt="Orbit" />
          <strong>{page === "Tasks" && project ? "# " + project : page}</strong>
          <button
            className="search"
            aria-label="Search Orbit"
            onClick={() => modal("Search")}
          >
            <I n="search" />
            <span>Search</span>
            <kbd>Ctrl K</kbd>
          </button>
          <button className="primary" onClick={() => modal("New")}>
            <I n="plus" size={17} />
            New
            <I n="down" size={14} />
          </button>
        </div>
        {error && !overlay && (
          <div className="error" role="alert">
            {error} <button onClick={() => location.reload()}>Reload</button>
          </div>
        )}
        <article tabIndex={-1} key={page}>
          {page === "Home" ? (
            <Dashboard {...props} />
          ) : page === "Calendar" ? (
            <Calendar {...props} />
          ) : page === "Settings" ? (
            <Settings
              busy={busy}
              today={today}
              backup={backup}
              data={data}
              change={change}
              restore={(restore) => modal({ restore })}
            />
          ) : (
            <Lists {...props} kind={page === "Tasks" ? "Task" : "Goal"} />
          )}
        </article>
      </main>
      <div
        role="status"
        className={"toast" + (notice ? " shown" : "")}
        onPointerEnter={() => setToastHover(true)}
        onPointerLeave={() => setToastHover(false)}
        onFocus={() => setToastFocus(true)}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setToastFocus(false);
        }}
      >
        {notice}
        {notice && undo && (
          <button onClick={revert}>
            Undo <kbd>Ctrl Z</kbd>
          </button>
        )}
      </div>
      {overlay && (
        <Modal
          key={typeof overlay === "string" ? overlay : Object.keys(overlay)[0]}
          error={error}
          close={close}
          title={
            typeof overlay === "string"
              ? overlay === "New"
                ? "Create new"
                : overlay === "Shortcuts"
                  ? "Keyboard shortcuts"
                  : "Search Orbit"
              : "draft" in overlay
                ? (overlay.draft.item ? "Edit " : "New ") +
                  overlay.draft.kind.toLowerCase()
                : "Replace local data?"
          }
        >
          {overlay === "Shortcuts" ? (
            <dl className="shortcuts">
              {shortcuts.map(([k, v]) => (
                <div key={k}>
                  <dt>
                    {k
                      .split(" ")
                      .map((part, i) =>
                        ["then", "or"].includes(part) ? (
                          <span key={i}> {part} </span>
                        ) : (
                          <kbd key={i}>{part}</kbd>
                        ),
                      )}
                  </dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          ) : overlay === "New" ? (
            (Object.keys(kinds) as Kind[]).map((k) => (
              <button key={k} className="row" onClick={() => add(k)}>
                <I n={kinds[k]} />
                {k}
              </button>
            ))
          ) : overlay === "Search" ? (
            <>
              <input
                type="search"
                aria-label="Search everything"
                placeholder="Find tasks, goals and events…"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
              {results.map((i) => (
                <button key={i.id} className="row" onClick={() => edit(i)}>
                  <I n={kinds[i.kind]} />
                  <span className="grow">{i.title}</span>
                  <small>
                    {i.kind} {i.date}
                  </small>
                </button>
              ))}
              {!results.length && <p>No results</p>}
            </>
          ) : "draft" in overlay ? (
            <Editor
              draft={overlay.draft}
              submit={submit}
              close={close}
              saveError={error}
              remove={remove}
              categories={categories}
            />
          ) : (
            <>
              <p>
                This replaces {data.items.length} records and your preferences
                with {overlay.restore.items.length} records and preferences from
                the backup. This cannot be undone.
              </p>
              <footer>
                <button onClick={close}>Cancel</button>
                <button
                  className="primary"
                  onClick={() => change(overlay.restore, "Backup restored")}
                >
                  Replace data
                </button>
              </footer>
            </>
          )}
        </Modal>
      )}
    </div>
  );
}
const root = createRoot(document.getElementById("root")!);
load()
  .then((initial) => root.render(<App initial={initial} />))
  .catch(() =>
    root.render(
      <main className="app fallback" role="alert">
        <h1>Orbit couldn’t open your data</h1>Check that local storage is
        allowed and that you’re using a compatible version.{" "}
        <button onClick={() => location.reload()}>Retry</button>
      </main>,
    ),
  );
