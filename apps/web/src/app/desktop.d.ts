import type {
  CaptureDevice,
  MockReceipt,
  StudioLink,
} from "@stream3/contracts";
declare global {
  interface Window {
    stream3?: {
      onStudioLink?: (listener: (link: StudioLink) => void) => () => void;
      mockLab?: {
        open: () => Promise<void>;
        recent: () => Promise<readonly MockReceipt[]>;
      };
      setTitleTheme?: (theme: "light" | "dark") => Promise<void>;
      openMenu?: (x: number, y: number) => Promise<void>;
      connection: () => Promise<{ url: string; token: string }>;
      shortcutStatus?: () => Promise<string[]>;
      chooseRecordingFolder?: () => Promise<string | null>;
      openCaptureSettings?: (kind: CaptureDevice) => Promise<void>;
      openExternal: (url: string) => Promise<void>;
      readStepClipboard?: () => Promise<string>;
      chooseAppFolder?: () => Promise<string | null>;
      chooseObsFile?: () => Promise<string | null>;
      copyText?: (text: string) => Promise<void>;
    };
  }
}
