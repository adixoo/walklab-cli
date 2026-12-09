// What the whole dashboard shares: the app state (projects, settings, registry), the open project, and polling.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { api, hasToken, onLocked } from "@/lib/api";
import { POLL_MS } from "@/lib/constants";
import type { AppState, ProjectState } from "@/lib/types";
import { useRoute } from "@/hooks/useRoute";

type Store = {
  app: AppState;
  setApp: (app: AppState) => void;
  refreshApp: () => Promise<void>;
  /** The project on screen, or null when it could not be loaded. */
  project: ProjectState | null;
  setProject: (project: ProjectState) => void;
  /** The project on screen could not be loaded (removed, or a wrong id). */
  projectMissing: boolean;
  /** The job whose output the log shows; null: the newest. */
  watchedJob: string | null;
  setWatchedJob: (id: string | null) => void;
  /** The version whose video and details are shown; null: the current one. */
  shownVersion: number | null;
  setShownVersion: (n: number | null) => void;
  serverStopped: boolean;
};

const StoreContext = createContext<Store | null>(null);

export function useStore(): Store {
  const store = useContext(StoreContext);
  if (!store) throw new Error("useStore outside StoreProvider");
  return store;
}

type Phase = { kind: "loading" } | { kind: "locked" } | { kind: "ready"; app: AppState } | { kind: "error"; message: string };

/** Loads the app state, keeps it and the open project fresh, and shows children once loaded. */
export function StoreProvider({ locked, loading, children }: { locked: ReactNode; loading: ReactNode; children: ReactNode }) {
  const [phase, setPhase] = useState<Phase>(hasToken() ? { kind: "loading" } : { kind: "locked" });
  const [project, setProject] = useState<ProjectState | null>(null);
  const [projectMissing, setProjectMissing] = useState(false);
  const [watchedJob, setWatchedJob] = useState<string | null>(null);
  const [shownVersion, setShownVersion] = useState<number | null>(null);
  const [serverStopped, setServerStopped] = useState(false);
  const route = useRoute();
  const projectId = route.page === "project" ? route.id : null;
  const projectIdRef = useRef(projectId);
  projectIdRef.current = projectId;

  const setApp = useCallback((app: AppState) => setPhase({ kind: "ready", app }), []);
  const refreshApp = useCallback(async () => setApp(await api<AppState>("/api/app")), [setApp]);
  const loadProject = useCallback(async (id: number) => {
    try {
      const state = await api<ProjectState>(`/api/projects/${id}`);
      if (projectIdRef.current !== id) return; // the person moved on meanwhile
      setProject(state);
      setProjectMissing(false);
    } catch {
      if (projectIdRef.current === id) setProjectMissing(true);
    }
  }, []);

  useEffect(() => onLocked(() => setPhase({ kind: "locked" })), []);

  useEffect(() => {
    if (phase.kind !== "loading") return;
    refreshApp().catch((err: Error) => setPhase({ kind: "error", message: err.message }));
  }, [phase.kind, refreshApp]);

  // A new project on screen: load it now, and follow the newest job again.
  useEffect(() => {
    setWatchedJob(null);
    setShownVersion(null);
    setProjectMissing(false);
    if (projectId === null) return setProject(null);
    void loadProject(projectId);
  }, [projectId, loadProject]);

  useEffect(() => {
    if (phase.kind !== "ready") return;
    const timer = setInterval(() => {
      if (!hasToken()) return;
      Promise.all([refreshApp(), projectIdRef.current === null ? null : loadProject(projectIdRef.current)])
        .then(() => setServerStopped(false))
        .catch(() => setServerStopped(true));
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [phase.kind, refreshApp, loadProject]);

  if (phase.kind === "locked") return locked;
  if (phase.kind === "loading") return loading;
  if (phase.kind === "error") return <p className="p-10 text-destructive">{phase.message}</p>;
  const shown = project && project.project.id === projectId ? project : null;
  return (
    <StoreContext.Provider value={{ app: phase.app, setApp, refreshApp, project: shown, setProject, projectMissing, watchedJob, setWatchedJob, shownVersion, setShownVersion, serverStopped }}>
      {children}
    </StoreContext.Provider>
  );
}
