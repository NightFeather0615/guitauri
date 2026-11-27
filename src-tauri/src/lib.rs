//! Shell of the desktop and mobile app.
//!
//! Everything the app does lives in the web front end; this crate only opens
//! the window that shows it, and gives it the means to update the app and
//! to hand links to the browser of the system.

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            #[cfg(desktop)]
            app.handle()
                .plugin(tauri_plugin_updater::Builder::new().build())?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running the application");
}
