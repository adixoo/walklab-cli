// The app shell: sidebar and the page for the current route, which fades in when the route changes.
import { useEffect, useRef } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useStore } from "@/app/store";
import { Sidebar } from "@/components/Sidebar";
import { EASE } from "@/components/motion";
import { go, useRoute, type Route } from "@/hooks/useRoute";
import { NewProjectPage } from "@/pages/NewProjectPage";
import { ProjectPage } from "@/pages/ProjectPage";
import { SettingsPage } from "@/pages/SettingsPage";

function Page({ route }: { route: Route }) {
  const { app } = useStore();
  const home = route.page === "home";
  const first = app.projects[0];
  useEffect(() => {
    if (home && first) go(`#/project/${first.id}`);
  }, [home, first]);
  if (route.page === "project") return <ProjectPage id={route.id} tab={route.tab} />;
  if (route.page === "settings") return <SettingsPage />;
  if (route.page === "new") return <NewProjectPage tab={route.tab} />;
  return first ? null : <NewProjectPage tab="computer" />;
}

/** Same page, different tab or project: keeps the page; another page: a new entrance. */
const pageKey = (r: Route): string => (r.page === "project" ? `project-${r.id}` : r.page);

export function App() {
  const route = useRoute();
  const main = useRef<HTMLElement>(null);
  const key = pageKey(route);
  useEffect(() => main.current?.focus({ preventScroll: true }), [key]);
  return (
    <div className="grid min-h-screen grid-cols-[260px_minmax(0,1fr)] max-[810px]:grid-cols-1">
      <Sidebar />
      <main ref={main} tabIndex={-1} className="max-w-[1200px] min-w-0 px-10 pt-10 pb-20 outline-none max-[810px]:px-[15px] max-[810px]:pt-5 max-[810px]:pb-16">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={key} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.2, ease: EASE }}>
            <Page route={route} />
          </motion.div>
        </AnimatePresence>
      </main>
    </div>
  );
}
