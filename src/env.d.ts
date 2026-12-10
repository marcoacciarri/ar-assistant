interface ImportMetaEnv {
  /** Set by vite.config.ts: changes with every build, so a new version never reads an old version's saved data. */
  readonly BUILD_ID: string;
  /** Set by vite.config.ts: the version of the on-device speech engine being served from /ort. */
  readonly ORT_VERSION: string;
}
