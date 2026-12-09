// walklab-capture record --title <marker> --out <file.mp4> [--cursor]
// Captures one window (Windows Graphics Capture) into an mp4 plus <out>.csv (ms since the first frame, centre pixel of the
// client area). JSON events on stdout; `stop` on stdin finishes the file. The mp4 carries the frames' own timestamps.
use std::ffi::c_void;
use std::fs::File;
use std::io::{BufWriter, Write};
use std::sync::mpsc;
use std::time::Duration;

use windows::Win32::System::Performance::{QueryPerformanceCounter, QueryPerformanceFrequency};

use windows::core::BOOL;
use windows::Win32::Foundation::{HWND, LPARAM, POINT, RECT};
use windows::Win32::Graphics::Dwm::{DWMWA_EXTENDED_FRAME_BOUNDS, DwmGetWindowAttribute};
use windows::Win32::Graphics::Gdi::ClientToScreen;
use windows::Win32::System::Com::{CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, CoCreateInstance, CoInitializeEx};
use windows::Win32::UI::Shell::{ITaskbarList, TaskbarList};
use windows::Win32::UI::HiDpi::{DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2, SetProcessDpiAwarenessContext};
use windows::Win32::UI::WindowsAndMessaging::{EnumChildWindows, GetClassNameW, GetClientRect, GetWindowRect, IsIconic, SW_RESTORE, ShowWindow};
use windows_capture::capture::{Context, GraphicsCaptureApiHandler};
use windows_capture::encoder::{AudioSettingsBuilder, ContainerSettingsBuilder, VideoEncoder, VideoSettingsBuilder, VideoSettingsSubType};
use windows_capture::frame::Frame;
use windows_capture::graphics_capture_api::InternalCaptureControl;
use windows_capture::settings::*;
use windows_capture::window::Window;

type Err = Box<dyn std::error::Error + Send + Sync>;

#[derive(Debug, PartialEq, Clone, Copy)]
struct Client {
    x: i32,
    y: i32,
    width: i32,
    height: i32,
}

/// The client area inside the captured frame. frame = the window's visible bounds (what WGC captures) in screen px,
/// origin = the client area's top-left in screen px, size = its width and height. Clamped to the frame.
fn client_in_frame(frame: RECT, origin: (i32, i32), size: (i32, i32)) -> Client {
    let (fw, fh) = (frame.right - frame.left, frame.bottom - frame.top);
    let x = (origin.0 - frame.left).clamp(0, fw);
    let y = (origin.1 - frame.top).clamp(0, fh);
    Client { x, y, width: size.0.min(fw - x), height: size.1.min(fh - y) }
}

/// Chrome paints a 1 px line over every edge of its render widget: the window frame on the left, right and bottom, and the
/// title bar's separator on top. The page shows inside them.
/// shortcut: the page's outermost 1 px is dropped (the video is scaled up from the smaller crop, not padded); upgrade: none needed unless an app draws edge-to-edge content that matters.
fn inside_frame_line(c: Client) -> Client {
    Client { x: c.x + 1, y: c.y + 1, width: (c.width - 2).max(0), height: (c.height - 2).max(0) }
}

unsafe extern "system" fn find_page(h: HWND, out: LPARAM) -> BOOL {
    let mut name = [0u16; 64];
    let n = unsafe { GetClassNameW(h, &mut name) } as usize;
    if String::from_utf16_lossy(&name[..n]) != "Chrome_RenderWidgetHostHWND" {
        return BOOL(1);
    }
    let _ = unsafe { GetWindowRect(h, &mut *(out.0 as *mut RECT)) };
    BOOL(0) // stop
}

/// The page area of a Chrome/Edge window is its render widget child; the top-level client area also holds the title bar and tabs.
/// Other windows have no such child, so their client area is used.
fn client_of(hwnd: HWND) -> Result<Client, Err> {
    let (mut frame, mut page, mut p, mut rc) = (RECT::default(), RECT::default(), POINT::default(), RECT::default());
    unsafe {
        DwmGetWindowAttribute(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, &mut frame as *mut _ as *mut c_void, size_of::<RECT>() as u32)?;
        let _ = EnumChildWindows(Some(hwnd), Some(find_page), LPARAM(&mut page as *mut RECT as isize));
        if page.right > page.left {
            return Ok(inside_frame_line(client_in_frame(frame, (page.left, page.top), (page.right - page.left, page.bottom - page.top))));
        }
        GetClientRect(hwnd, &mut rc)?;
        ClientToScreen(hwnd, &mut p).ok()?;
    }
    Ok(client_in_frame(frame, (p.x, p.y), (rc.right - rc.left, rc.bottom - rc.top)))
}

struct Flags {
    out: String,
    hwnd: usize,
}

const STEP: i64 = 10_000_000 / 60; // one output frame, in 100 ns
const LAG: i64 = 600_000; // 60 ms: how late a frame may be delivered after its timestamp

/// Timestamps at which to repeat the previous frame so no gap longer than one step is left before next.
fn repeats(last: i64, next: i64) -> Vec<i64> {
    let mut t = last + STEP;
    let mut out = vec![];
    while next - t >= STEP / 2 {
        out.push(t);
        t += STEP;
    }
    out
}

fn qpc_100ns() -> Result<i64, Err> {
    let (mut q, mut f) = (0i64, 0i64);
    unsafe {
        QueryPerformanceCounter(&mut q)?;
        QueryPerformanceFrequency(&mut f)?;
    }
    Ok((q as i128 * 10_000_000 / f as i128) as i64) // same clock as the frames' own timestamps
}

struct Rec {
    f: Flags,
    enc: Option<VideoEncoder>,
    csv: BufWriter<File>,
    first_ts: i64,
    last_ts: i64,
    size: (u32, u32),
    prev: Vec<u8>, // last frame, rows bottom-to-top as the encoder's buffer path wants
    centre: (u32, u32),
    rgb: String,
    n: u64,
    done: bool,
}

impl Rec {
    /// Sends the current buffer at ts and logs the same timestamp. The crate's own frame path shows a frame early across a gap,
    /// so every output step gets a frame of its own: no gaps for the encoder to fill.
    fn send(&mut self, ts: i64) -> Result<(), Err> {
        self.enc.as_mut().unwrap().send_frame_buffer(&self.prev, ts)?;
        writeln!(self.csv, "{:.3},{}", (ts - self.first_ts) as f64 / 10_000.0, self.rgb)?;
        self.last_ts = ts;
        self.n += 1;
        Ok(())
    }

    /// Called every few ms from the main loop: while the screen is still no frames arrive, so repeat the last one at the frame rate.
    /// Stays LAG behind the clock so a real frame still in flight is never overtaken.
    fn tick(&mut self) -> Result<(), Err> {
        if self.enc.is_none() || self.done {
            return Ok(());
        }
        for t in repeats(self.last_ts, qpc_100ns()? - LAG) {
            self.send(t)?;
        }
        Ok(())
    }

    fn finish(&mut self) -> Result<(), Err> {
        if self.done {
            return Ok(());
        }
        if self.enc.is_some() {
            // A still ending is kept: repeat the last frame up to the stop time.
            for t in repeats(self.last_ts, qpc_100ns()?) {
                self.send(t)?;
            }
        }
        self.done = true;
        if let Some(e) = self.enc.take() {
            e.finish()?;
        }
        self.csv.flush()?;
        println!("{{\"event\":\"done\",\"frames\":{}}}", self.n);
        Ok(())
    }
}

impl GraphicsCaptureApiHandler for Rec {
    type Flags = Flags;
    type Error = Err;

    fn new(ctx: Context<Flags>) -> Result<Self, Err> {
        let mut csv = BufWriter::new(File::create(format!("{}.csv", ctx.flags.out))?);
        writeln!(csv, "ms,rgb")?;
        Ok(Self { f: ctx.flags, enc: None, csv, first_ts: 0, last_ts: 0, size: (0, 0), prev: vec![], centre: (0, 0), rgb: String::new(), n: 0, done: false })
    }

    fn on_frame_arrived(&mut self, frame: &mut Frame, _c: InternalCaptureControl) -> Result<(), Err> {
        if self.done {
            return Ok(());
        }
        let (w, h) = (frame.width(), frame.height());
        let ts = frame.timestamp()?.Duration;
        if self.enc.is_none() {
            // shortcut: encoder size fixed at first frame; a resized window gets padded/cropped by the crate. Upgrade: restart on resize.
            let c = client_of(HWND(self.f.hwnd as *mut c_void))?;
            self.first_ts = ts; // before the encoder exists, so a failure above never leaves a gap to fill from 0
            self.enc = Some(VideoEncoder::new(
                VideoSettingsBuilder::new(w, h).sub_type(VideoSettingsSubType::H264).bitrate(40_000_000).frame_rate(60),
                AudioSettingsBuilder::default().disabled(true),
                ContainerSettingsBuilder::default(),
                &self.f.out,
            )?);
            // Not the centre: walklab's drawn pointer rests there when the sync flash runs and hides it.
            self.centre = ((c.x + 8) as u32, (c.y + 8) as u32);
            println!("{}", serde_json::json!({"event":"started","width":w,"height":h,"client":{"x":c.x,"y":c.y,"width":c.width,"height":c.height}}));
            std::io::stdout().flush()?;
        }
        if (w, h) != self.size && self.size != (0, 0) {
            return Err("the window was resized while recording".into()); // shortcut: fixed size; upgrade: restart the encoder
        }
        self.size = (w, h);
        let mut raw = Vec::new();
        let buf = frame.buffer()?;
        let top_down = buf.as_nopadding_buffer(&mut raw);
        let (cx, cy) = (self.centre.0.min(w - 1) as usize, self.centre.1.min(h - 1) as usize);
        let p = &top_down[(cy * w as usize + cx) * 4..][..4]; // Bgra8
        let rgb = format!("{:02x}{:02x}{:02x}", p[2], p[1], p[0]);
        // The previous frame fills the steps up to this one, then this one goes in at its own time.
        if self.n > 0 {
            for t in repeats(self.last_ts, ts) {
                self.send(t)?;
            }
        }
        let ts = ts.max(self.last_ts + 1); // a repeat may already be past it
        // Flipped in place with whole-row copies: a byte-by-byte flip of a ~8 MB frame is slower than 60 fps allows,
        // and a frame handled late gets overtaken by the repeats of the one before it (shown late).
        let row = w as usize * 4;
        self.prev.resize(top_down.len(), 0);
        for (dst, src) in self.prev.chunks_exact_mut(row).zip(top_down.chunks_exact(row).rev()) {
            dst.copy_from_slice(src);
        }
        self.rgb = rgb;
        self.send(ts)?;
        Ok(())
    }
}

fn hide_taskbar_button(h: HWND) -> Result<(), Err> {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED); // already initialised is fine
        let list: ITaskbarList = CoCreateInstance(&TaskbarList, None, CLSCTX_INPROC_SERVER)?;
        list.HrInit()?;
        list.DeleteTab(h)?;
    }
    Ok(())
}

fn arg(a: &[String], k: &str) -> Option<String> {
    a.iter().position(|x| x == k).and_then(|i| a.get(i + 1).cloned())
}

fn run() -> Result<(), Err> {
    // Without this the window and client rects come back scaled down by the display scale (they must be physical px, like the frames).
    unsafe { SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2)? };
    let a: Vec<String> = std::env::args().collect();
    if a.get(1).map(String::as_str) != Some("record") {
        return Err("usage: walklab-capture record --title <marker> --out <file.mp4> [--cursor]".into());
    }
    let title = arg(&a, "--title").ok_or("missing --title")?;
    let out = arg(&a, "--out").ok_or("missing --out")?;
    let window = Window::from_contains_name(&title)?;
    let hwnd = window.as_raw_hwnd() as usize;
    // walklab keeps the window off-screen; without its taskbar button too, the user has nothing to click that would minimize it.
    if let Err(e) = hide_taskbar_button(HWND(hwnd as *mut c_void)) {
        println!("{}", serde_json::json!({"event":"warning","message":format!("could not hide the window's taskbar button: {e}")}));
    }

    let settings = Settings::new(
        window,
        if a.iter().any(|x| x == "--cursor") { CursorCaptureSettings::WithCursor } else { CursorCaptureSettings::WithoutCursor },
        DrawBorderSettings::WithoutBorder,
        SecondaryWindowSettings::Default,
        MinimumUpdateIntervalSettings::Custom(Duration::from_millis(16)),
        DirtyRegionSettings::Default,
        ColorFormat::Bgra8,
        Flags { out, hwnd },
    );
    let control = Rec::start_free_threaded(settings)?;

    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || {
        for l in std::io::stdin().lines() {
            if l.map(|l| l.trim() == "stop").unwrap_or(true) {
                break;
            }
        }
        let _ = tx.send(());
    });
    let mut warned = false;
    let mut polls = 0u32;
    while rx.recv_timeout(Duration::from_millis(5)).is_err() && !control.is_finished() {
        control.callback().lock().tick()?;
        polls += 1;
        if polls % 20 != 0 {
            continue;
        }
        // A minimized window delivers no frames; bring it back.
        let h = HWND(hwnd as *mut c_void);
        if unsafe { IsIconic(h) }.as_bool() {
            let _ = unsafe { ShowWindow(h, SW_RESTORE) };
            if !warned {
                warned = true;
                println!("{{\"event\":\"warning\",\"message\":\"the window was minimized and was restored\"}}");
                std::io::stdout().flush()?;
            }
        }
    }

    // Stop first: if the capture thread died on an error (e.g. a resize), stop() returns it and no "done" is printed.
    let rec = control.callback();
    control.stop()?;
    rec.lock().finish()?;
    Ok(())
}

fn main() {
    if let Err(e) = run() {
        println!("{}", serde_json::json!({"event":"error","message":e.to_string()}));
        std::process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rect(l: i32, t: i32, r: i32, b: i32) -> RECT {
        RECT { left: l, top: t, right: r, bottom: b }
    }

    #[test]
    fn client_sits_below_the_title_bar() {
        // 1604x1002 frame at (100,50); client starts 1px in and 70px down, 1602x931.
        let c = client_in_frame(rect(100, 50, 1704, 1052), (101, 120), (1602, 931));
        assert_eq!(c, Client { x: 1, y: 70, width: 1602, height: 931 });
    }

    #[test]
    fn gaps_are_filled_with_repeats_of_the_previous_frame() {
        assert!(repeats(0, STEP).is_empty());
        assert!(repeats(0, STEP + STEP / 3).is_empty());
        assert_eq!(repeats(0, 3 * STEP), vec![STEP, 2 * STEP]);
        assert_eq!(repeats(100, 100 + 20 * STEP).len(), 19);
    }

    #[test]
    fn page_area_leaves_out_chromes_frame_line() {
        let c = inside_frame_line(Client { x: 1, y: 31, width: 1680, height: 884 });
        assert_eq!(c, Client { x: 2, y: 32, width: 1678, height: 882 });
    }

    #[test]
    fn client_is_clamped_to_the_frame() {
        let c = client_in_frame(rect(0, 0, 800, 600), (-8, 40), (900, 700));
        assert_eq!(c, Client { x: 0, y: 40, width: 800, height: 560 });
    }
}
