// Hash routes: #/project/1, #/project/1/settings, #/settings, #/new, #/new/github.
import { useSyncExternalStore } from "react";

export type NewTab = "computer" | "github";
export type ProjectTab = "overview" | "settings";
export type Route = { page: "project"; id: number; tab: ProjectTab } | { page: "settings" } | { page: "new"; tab: NewTab } | { page: "home" };

export function parseRoute(hash: string): Route {
  const parts = hash.replace(/^#\/?/, "").split("/");
  if (parts[0] === "project" && Number(parts[1]) > 0) return { page: "project", id: Number(parts[1]), tab: parts[2] === "settings" ? "settings" : "overview" };
  if (parts[0] === "settings") return { page: "settings" };
  if (parts[0] === "new") return { page: "new", tab: parts[1] === "github" ? "github" : "computer" };
  return { page: "home" };
}

const subscribe = (change: () => void) => {
  window.addEventListener("hashchange", change);
  return () => window.removeEventListener("hashchange", change);
};

/** The current route; the component redraws when the address changes. */
export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => location.hash);
  return parseRoute(hash);
}

export const go = (hash: string): void => void (location.hash = hash);
