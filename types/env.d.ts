// Minimal WebExtension & cross-bundle singleton declarations for checkJs across src/ (no @types/chrome needed).
declare const chrome: any;
declare const browser: any;

interface Window {
  __METAGENT_INJECTED__?: boolean;
  __METAGENT_QUICKFILL_INJECTED__?: boolean;
  navigation?: {
    addEventListener(type: string, listener: (e: any) => void): void;
    removeEventListener(type: string, listener: (e: any) => void): void;
  };
}

declare var __METAGENT_STATE__: any;
declare var __METAGENT_THEME__: any;
declare var __METAGENT_SHADOW__: any;
declare var __METAGENT_QF_STORE__: any;
declare var MetAgent: any;

interface Element {
  _metagentKey?: string;
  _metagentHtml?: string;
  _metagentBound?: boolean;
  _metagentFlashTimer?: ReturnType<typeof setTimeout> | null;
  _metagentFlashOrig?: { nodes: Node[]; className: string | null; style: string | null };
}
