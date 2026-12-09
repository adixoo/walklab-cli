// A job's log in a few plain lines for the dashboard: what happened, what went wrong, and how far along it is.
// Runs of similar lines (each recorded scene, each voice clip, each cut) become one line; terminal detail is left out.
import { clock } from "../engine/plan.js";
import { progressOf, type Job } from "./jobs.js";

export type Tone = "ok" | "bad" | "warn" | "info" | "busy";
export type Highlight = { readonly tone: Tone; readonly text: string };

type Tally = { scenes: { at: number; of: number } | null; clips: number; reused: number; cutMs: number };
const said = (tone: Tone, text: string): Highlight => ({ tone, text });

/** Turns one log line into a highlight, adds it to a tally, or drops it (null). */
function read(line: string, tally: Tally): Highlight | "tallied" | null {
  let m: RegExpExecArray | null;
  if ((m = /^✓ (\d+)\/(\d+) \S+/.exec(line))) return (tally.scenes = { at: Number(m[1]), of: Number(m[2]) }), "tallied";
  if ((m = /^([✓=]) (intro|outro|step\d+)\s+[\d.]+s\b/.exec(line))) return (m[1] === "=" ? tally.reused++ : tally.clips++), "tallied";
  if ((m = /^✂ cut ([\d.]+) s/.exec(line))) return (tally.cutMs += Number(m[1]) * 1000), "tallied";
  if ((m = /^✓ Production build ready in (\d+) s/.exec(line))) return said("ok", `Your app was built in ${m[1]} s`);
  if ((m = /^Recorded ([\d.]+) s/.exec(line))) return said("ok", `Recorded ${clock(Number(m[1]) * 1000)} of your app`);
  if ((m = /^Replaying steps 1-(\d+) off camera/.exec(line))) return said("info", `Keeping scenes 1–${m[1]}, recording from scene ${Number(m[1]) + 1}`);
  if ((m = /^Rendering at (\w+) quality/.exec(line))) return said("info", `Making the video in ${m[1]} quality`);
  if ((m = /^Video: .*\((\d+:\d+)\)\s*$/.exec(line))) return said("ok", `Video ready, ${m[1]} long`);
  if ((m = /^(?:Predicted length:|Length: about) (\d+:\d+)/.exec(line))) return said("info", `The video will be about ${m[1]} long`);
  if ((m = /^Saved as version (v\d+)/.exec(line))) return said("ok", `Saved as ${m[1]}`);
  if ((m = /^▶ (.+?)(?: \(changed: .+\))?$/.exec(line))) return said("info", `${m[1]}…`);
  if ((m = /^[–-] (.+)$/.exec(line)) && /skipped/.test(line)) return said("info", m[1]);
  if (/^(The app (looks different|matches)|No earlier recording|Over the limit)/.test(line)) return said("info", line);
  if ((m = /^✗ (.+)$/.exec(line))) return said("bad", m[1]);
  if ((m = /^⚠ (.+)$/.exec(line))) return said("warn", m[1]);
  if ((m = /^✓ (.+)$/.exec(line))) return said("ok", m[1].replace(/\s*\(Ctrl\+C to stop\)/, ""));
  if (/^(Error|TypeError|RangeError)\b|\berror:/i.test(line) && !/^\s*at /.test(line)) return said("bad", line.replace(/^Error:\s*/, ""));
  return null;
}

export function highlights(job: Pick<Job, "step" | "state" | "log">): Highlight[] {
  const tally: Tally = { scenes: null, clips: 0, reused: 0, cutMs: 0 };
  const out: Highlight[] = [];
  const seen = new Set<string>();
  for (const raw of job.log) {
    const h = read(raw.trim(), tally);
    if (!h || h === "tallied" || seen.has(h.text)) continue; // the same error can be printed twice (message and stack)
    seen.add(h.text);
    out.push(h);
  }
  // Tallies go before the closing lines (the result and what was saved), in the order the work happens.
  const counts: Highlight[] = [];
  if (tally.clips || tally.reused) counts.push(said("ok", `${tally.clips + tally.reused} voice clip${tally.clips + tally.reused === 1 ? "" : "s"} ready${tally.reused ? ` (${tally.reused} reused)` : ""}`));
  if (tally.scenes) {
    const { at, of } = tally.scenes;
    counts.push(at === of || job.state !== "running" ? said("ok", `Recorded ${at} of ${of} scenes`) : said("busy", `Recording scene ${at + 1} of ${of}`));
  }
  if (tally.cutMs >= 1000) counts.push(said("info", `Cut ${Math.round(tally.cutMs / 1000)} s of loading screens`));
  const closing = out.findIndex((h) => /^(Video ready|Saved as|Recorded \d+:)/.test(h.text));
  out.splice(closing === -1 ? out.length : closing, 0, ...counts);

  const progress = job.state === "running" ? progressOf(job.log) : null;
  if (progress) {
    const left = progress.stages.find((s) => s.remaining)?.remaining;
    out.push(said("busy", `${progress.percent}% done${left ? `, about ${left} left` : ""}`));
  }
  if (job.state === "failed" && !out.some((h) => h.tone === "bad")) out.push(said("bad", "Something went wrong. The full output says what."));
  if (job.state === "done" && !out.length) out.push(said("ok", "Done"));
  return out;
}
