/** Build-time feature flags for Worker/browser asset isolation. */
declare const __MINGYU_WORKER_ASSETS__: boolean | undefined;
declare const __MINGYU_BROWSER_ASSETS__: boolean | undefined;
declare const __MINGYU_LOCAL_ZIWEI_CARDS__: readonly string[] | undefined;
declare module '*.css';
declare module '*.css?url' {
  const src: string;
  export default src;
}
