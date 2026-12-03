#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    #[cfg(windows)]
    if let Some(code) = compartscreen_lib::audio_worker() {
        std::process::exit(code);
    }
    compartscreen_lib::run();
}
