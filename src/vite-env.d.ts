/// <reference types="vite/client" />

/** The version in package.json (see vite.config.ts). */
declare const __APP_VERSION__: string;

interface ImportMetaEnv {
  /** "1" in preview-page builds: start paused so an idle preview uses no power. */
  /** Shown in the HUD of preview-page builds, e.g. "phase-2 @ 047f07b". */
  readonly VITE_BUILD_LABEL?: string;
}
