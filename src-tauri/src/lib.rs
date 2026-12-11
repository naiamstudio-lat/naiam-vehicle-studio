//! Vehicle Generator, the desktop shell.
//!
//! The studio is the same web app that runs in a browser; this crate only gives it a window.
//! The window is frameless (`decorations: false`) and the page draws its own title bar: the
//! studio's menubar doubles as the drag region and carries the caption buttons
//! (src/app/windowbar.ts). macOS keeps its native traffic lights over an overlay title bar.
#[cfg(desktop)]
mod window_mode;

#[cfg(desktop)]
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  let builder = tauri::Builder::default();
  // First plugin: a second launch focuses the running studio instead of opening another.
  #[cfg(desktop)]
  let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
    if let Some(window) = app.get_webview_window(window_mode::MAIN) {
      let _ = window.unminimize();
      let _ = window.show();
      let _ = window.set_focus();
    }
  }));
  builder
    .invoke_handler(tauri::generate_handler![vehicle_generator_quit])
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(tauri_plugin_log::Builder::default().level(log::LevelFilter::Info).build())?;
      }
      // `main` is `"create": false` in the config so it is built in one place, sized to the
      // monitor it opens on.
      #[cfg(desktop)]
      window_mode::create_main(app.handle())?;
      #[cfg(mobile)]
      if let Some(config) = app.config().app.windows.first().cloned() {
        tauri::WebviewWindowBuilder::from_config(app.handle(), &config)?.build()?;
      }
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while running Vehicle Generator");
}

/// Quits for real, from the page's File menu.
#[tauri::command]
fn vehicle_generator_quit(app: tauri::AppHandle) {
  app.exit(0);
}
