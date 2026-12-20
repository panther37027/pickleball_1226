/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "1" in preview-page builds: start paused so an idle preview uses no power. */
  readonly VITE_START_PAUSED?: string;
  /** Shown in the HUD of preview-page builds, e.g. "phase-2 @ 047f07b". */
  readonly VITE_BUILD_LABEL?: string;
}
