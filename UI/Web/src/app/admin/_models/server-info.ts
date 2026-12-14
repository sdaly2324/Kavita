export interface ServerInfoSlim {
  kavitaVersion: string;
  /** Which build is running: `upstream version-sean.N+commit` on Sean's fork */
  buildVersion: string;
  installId: string;
  isDocker: boolean;
  isWindows: boolean;
  firstInstallVersion?: string;
  firstInstallDate?: string;
}
