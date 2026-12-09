// Adding a project: a folder on this computer, or a GitHub repo cloned into one.
import { useState, type FormEvent, type ReactNode } from "react";
import { motion } from "motion/react";
import { useStore } from "@/app/store";
import { Banner, Hint, PathChip } from "@/components/common";
import { CloneArt, FolderArt, FolderToVideoArt } from "@/components/illustrations";
import { Rise, SPRING } from "@/components/motion";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { go, type NewTab } from "@/hooks/useRoute";
import { api } from "@/lib/api";
import { joinPath, parentOf } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Runs a task behind a button: a busy label meanwhile, and the error kept on screen until the next try. */
function useTask() {
  const [running, setRunning] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const start = async (label: string, task: () => Promise<void>) => {
    setError(null);
    setRunning(label);
    try {
      await task();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(null);
    }
  };
  return { running, error, start };
}

type Task = ReturnType<typeof useTask>;

const ErrorLine = ({ error }: { error: string | null }) =>
  error ? (
    <Banner bad role="alert" className="[overflow-wrap:anywhere]">
      {error}
    </Banner>
  ) : null;

/** A folder path box with a button that opens the system's folder picker. */
function FolderField({ id, label, value, onChange, placeholder, task, primaryBrowse }: { id: string; label: string; value: string; onChange: (v: string) => void; placeholder: string; task: Task; primaryBrowse?: boolean }) {
  const browse = () =>
    void task.start("Waiting for you…", async () => {
      const { path } = await api<{ path: string | null }>("/api/pick-folder", "POST", { start: value.trim() || null });
      if (path) onChange(path);
    });
  return (
    <div className="grid gap-2">
      <Label htmlFor={id} className="text-[13px] text-muted-foreground">
        {label}
      </Label>
      <div className="flex items-center gap-2 max-[810px]:flex-wrap">
        <Input id={id} value={value} placeholder={placeholder} spellCheck={false} autoComplete="off" autoFocus onChange={(e) => onChange(e.target.value)} />
        <Button type="button" variant={primaryBrowse ? "default" : "secondary"} className="flex-none" disabled={!!task.running} onClick={browse}>
          {task.running === "Waiting for you…" ? task.running : "Choose folder…"}
        </Button>
      </div>
    </div>
  );
}

const Intro = ({ art, children }: { art: ReactNode; children: ReactNode }) => (
  <div className="flex items-center gap-5 rounded-lg bg-background px-5 py-[15px] max-[810px]:flex-wrap [&_svg]:max-h-14 [&_svg]:flex-none">
    {art}
    <p className="text-muted-foreground">{children}</p>
  </div>
);

function useOpenProject() {
  const { refreshApp } = useStore();
  return async (p: { id: number }) => {
    await refreshApp();
    go(`#/project/${p.id}`);
  };
}

function ComputerTab() {
  const task = useTask();
  const open = useOpenProject();
  const [folder, setFolder] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void task.start("Adding…", async () => open(await api<{ id: number }>("/api/projects", "POST", { path: folder })));
  };
  return (
    <form onSubmit={submit} className="grid gap-3">
      <Intro art={<FolderArt />}>Pick the folder that holds your app's code, or paste its path.</Intro>
      <FolderField id="app-folder" label="Your app's folder" value={folder} onChange={setFolder} placeholder="D:\projects\my-app" task={task} />
      <ErrorLine error={task.error} />
      <div className="mt-2">
        <Button type="submit" variant="default" disabled={!!task.running}>
          {task.running === "Adding…" ? task.running : "Add project"}
        </Button>
      </div>
      <Hint>
        Tip: running <code>npx walklab</code> in a folder adds it for you.
      </Hint>
    </form>
  );
}

function Stepper({ current }: { current: number }) {
  return (
    <ol aria-label="Steps" className="flex flex-wrap gap-5 text-[13px] font-medium text-muted-foreground">
      {["Repo URL", "Folder", "Clone"].map((label, i) => (
        <li key={label} aria-current={i === current ? "step" : undefined} className={cn("flex items-center gap-1.5", i === current && "text-foreground")}>
          <span className={cn("grid size-[18px] place-items-center rounded-full bg-secondary text-[11px]", i === current && "bg-foreground text-background", i < current && "bg-success-soft text-foreground")}>{i + 1}</span>
          {label}
        </li>
      ))}
    </ol>
  );
}

/** Repo URL, then the folder to clone into, then clone. */
function GithubTab() {
  const { app } = useStore();
  const task = useTask();
  const open = useOpenProject();
  const [repo, setRepo] = useState("");
  const [checked, setChecked] = useState<{ repo: string; name: string } | null>(null);
  const [into, setInto] = useState(() => localStorage.getItem("cloneInto") ?? (app.projects[0] ? parentOf(app.projects[0].path) : ""));

  if (!checked) {
    const submit = (e: FormEvent) => {
      e.preventDefault();
      void task.start("Checking…", async () => {
        const { name } = await api<{ name: string }>("/api/repo-check", "POST", { repo });
        setChecked({ repo: repo.trim(), name });
      });
    };
    return (
      <form onSubmit={submit} className="grid gap-3">
        <Stepper current={0} />
        <Intro art={<CloneArt />}>Paste the link to your app's repo. walklab copies it to this computer and adds it.</Intro>
        <div className="grid gap-2">
          <Label htmlFor="repo-url" className="text-[13px] text-muted-foreground">
            Repo URL
          </Label>
          <Input id="repo-url" value={repo} placeholder="https://github.com/owner/name" spellCheck={false} autoComplete="off" required autoFocus onChange={(e) => setRepo(e.target.value)} />
        </div>
        <ErrorLine error={task.error} />
        <div className="mt-2">
          <Button type="submit" variant="default" disabled={!!task.running}>
            {task.running ?? "Next"}
          </Button>
        </div>
        <Hint>
          Private repo? Install GitHub CLI and run <code>gh auth login</code> first.
        </Hint>
      </form>
    );
  }

  const base = into.trim().replace(/[\\/]+$/, "");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void task.start("Cloning… this can take a minute", async () => {
      const p = await api<{ id: number }>("/api/projects/clone", "POST", { repo: checked.repo, into });
      localStorage.setItem("cloneInto", into.trim());
      await open(p);
    });
  };
  return (
    <form onSubmit={submit} className="grid gap-3">
      <Stepper current={1} />
      <p className="flex min-w-0 items-center gap-3">
        <PathChip path={checked.repo} className="min-w-0" />
        <button type="button" className="cursor-pointer text-signal" onClick={() => setChecked(null)}>
          Change
        </button>
      </p>
      <FolderField id="clone-into" label="Clone into" value={into} onChange={setInto} placeholder="D:\projects" task={task} primaryBrowse={!base} />
      <Hint className="[overflow-wrap:anywhere]">
        <span aria-live="polite">{base ? `Creates ${joinPath(base, checked.name)}` : "Choose the folder to clone into. The repo gets its own folder inside it."}</span>
      </Hint>
      <ErrorLine error={task.error} />
      <div className="mt-2">
        <Button type="submit" variant="default" disabled={!base || !!task.running}>
          {task.running?.startsWith("Cloning") ? task.running : "Clone and add"}
        </Button>
      </div>
    </form>
  );
}

function TabLink({ href, active, children }: { href: string; active: boolean; children: ReactNode }) {
  return (
    <a href={href} aria-current={active ? "page" : undefined} className={cn("relative py-2.5 text-sm font-medium no-underline transition-colors", active ? "text-foreground" : "text-muted-foreground hover:text-foreground")}>
      {children}
      {active ? <motion.span layoutId="new-tab" transition={SPRING} className="absolute inset-x-0 -bottom-px h-0.5 bg-foreground" /> : null}
    </a>
  );
}

export function NewProjectPage({ tab }: { tab: NewTab }) {
  const { app } = useStore();
  const back = app.projects[0];
  return (
    <div className="mx-auto grid max-w-[720px] gap-5">
      <Card aria-labelledby="add-title">
        <CardContent className="grid gap-2 p-[30px] max-[810px]:p-5">
          <header className="flex items-center justify-between gap-[15px]">
            <h1 id="add-title">Add a project</h1>
            {back ? (
              <Button asChild size="icon" aria-label="Close" title="Close">
                <a href={`#/project/${back.id}`}>×</a>
              </Button>
            ) : null}
          </header>
          <p className="text-muted-foreground">A project is one app. Its recordings and videos stay in the app's folder, in .walklab/.</p>
          <nav aria-label="Where your code is" className="my-5 flex gap-5 border-b border-hairline">
            <TabLink href="#/new" active={tab === "computer"}>
              Code on this computer
            </TabLink>
            <TabLink href="#/new/github" active={tab === "github"}>
              Code on GitHub
            </TabLink>
          </nav>
          <motion.div key={tab} initial={{ opacity: 0, x: tab === "github" ? 12 : -12 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.22 }}>
            {tab === "computer" ? <ComputerTab /> : <GithubTab />}
          </motion.div>
        </CardContent>
      </Card>
      <Rise delay={0.08}>
        <section aria-label="What happens next" className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-[30px] rounded-xl bg-card px-[30px] py-5 text-muted-foreground max-[810px]:grid-cols-1 [&_svg]:text-foreground">
          <FolderToVideoArt />
          <ol className="grid list-decimal gap-2 pl-[1.2em]">
            <li>
              <strong className="font-medium text-foreground">Add your app</strong> from this computer or GitHub.
            </li>
            <li>
              <strong className="font-medium text-foreground">Ask your AI agent</strong> to make the video. It writes the script and runs each step.
            </li>
            <li>
              <strong className="font-medium text-foreground">Watch it here.</strong> Pick the look in Video settings, any time.
            </li>
          </ol>
        </section>
      </Rise>
    </div>
  );
}
