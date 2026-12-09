// Short messages at the bottom of the screen.
import { toast } from "sonner";
import { hasToken } from "./api";

export const notify = (message: string): void => void toast(message, { duration: 1600 });

/** Shows an error. Not when locked out: the page already says what to do. */
export function fail(err: unknown): void {
  if (hasToken()) toast.error(err instanceof Error ? err.message : String(err), { duration: 6000 });
}

export async function copy(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    notify("Copied");
  } catch {
    fail(new Error("Select the text and copy it with Ctrl+C"));
  }
}
