/** 83000 -> "1:23". */
export const clock = (ms: number): string => `${Math.floor(ms / 60000)}:${String(Math.round(ms / 1000) % 60).padStart(2, "0")}`;

/** A wait to the nearest 5 s, or minutes: "~35 s", "~2 min". */
export const roughly = (ms: number): string => (ms < 60000 ? `${Math.max(5, Math.round(ms / 5000) * 5)} s` : `${Math.round(ms / 60000)} min`);

export const megabytes = (bytes: number): string => `${(bytes / 1e6).toFixed(1)} MB`;

export const dateTime = (ms: number): string => new Date(ms).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

export const parentOf = (folder: string): string => folder.replace(/[\\/][^\\/]+[\\/]?$/, "");
export const joinPath = (base: string, name: string): string => `${base}${base.includes("/") && !base.includes("\\") ? "/" : "\\"}${name}`;
