// The dashboard's access key and its calls to the walklab server.

const LOCKED_EVENT = "walklab:locked";

/** Moves a token from the address (the CLI opens #token=...&project=N) into storage, and the project into the route. */
function takeToken(): string {
  const hash = new URLSearchParams(location.hash.slice(1));
  const given = hash.get("token");
  if (given) {
    localStorage.setItem("token", given);
    const project = hash.get("project");
    history.replaceState(null, "", `${location.pathname}${project ? `#/project/${project}` : "#/"}`); // keeps the token out of the address bar
  }
  return localStorage.getItem("token") ?? "";
}

// Kept for this address (the server keeps it across restarts), so a bookmark or a new tab keeps working.
export const token = takeToken();

export const hasToken = (): boolean => !!localStorage.getItem("token");

/** Runs when the server says the key is wrong or missing. */
export function onLocked(listener: () => void): () => void {
  window.addEventListener(LOCKED_EVENT, listener);
  return () => window.removeEventListener(LOCKED_EVENT, listener);
}

export async function api<T>(route: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(route, {
    method,
    headers: { "x-walklab-token": token, ...(body === undefined ? {} : { "content-type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json()) as T & { error?: string };
  if (res.status === 401) {
    localStorage.removeItem("token");
    window.dispatchEvent(new Event(LOCKED_EVENT));
  }
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data;
}

/** A project's recording (a file in its build folder), as a full address for the live preview's player. */
export const recordingUrl = (project: number, file: string): string => `${location.origin}/api/projects/${project}/recording/${file}?token=${encodeURIComponent(token)}`;

/** A project's video, for a video element (it cannot send headers, so the token goes in the address). */
export const videoUrl = (project: number, version?: number, stamp?: number): string =>
  `/api/projects/${project}/output${version ? `/${version}` : ""}?token=${encodeURIComponent(token)}${stamp ? `&v=${stamp}` : ""}`;
