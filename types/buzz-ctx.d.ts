/**
 * Ambient TypeScript declarations for the Buzz desktop plugin host context (`ctx`).
 * Mirrors the public contract checked by `canary/contract.json`.
 */

type BuzzDispose = () => void;

interface BuzzHostRequestOptions {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
}

interface BuzzHostRequestResponse {
  status: number;
  headers?: Record<string, string>;
  body: string;
}

interface BuzzHostSpawnOptions {
  args?: string[];
  cwd?: string;
  env?: Record<string, string>;
  onStdout?: (chunk: string) => void;
  onStderr?: (chunk: string) => void;
}

interface BuzzHostProcess {
  write?: (chunk: string) => void;
  end: () => void;
  kill: (signal?: string) => void;
  exited: Promise<{ code?: number | null; signal?: string | null }>;
}

interface BuzzHostService {
  request: (options: BuzzHostRequestOptions) => Promise<BuzzHostRequestResponse>;
  spawn: (command: string, options?: BuzzHostSpawnOptions) => BuzzHostProcess;
  serveMcp?: (options: Record<string, unknown>) => Promise<{
    url: string;
    headers?: Array<{ name: string; value: string }>;
    close: () => Promise<void> | void;
  }>;
  resolveDirectory?: (dir: string) => Promise<string>;
  readFile?: (filePath: string, options?: { cwd?: string }) => Promise<string>;
}

interface BuzzUiService {
  Accordion?: any;
  Avatar?: any;
  AvatarStack?: any;
  Badge?: any;
  Button?: any;
  Checkbox?: any;
  CountBadge?: any;
  Dialog?: any;
  EmptyState?: any;
  Field?: any;
  IconButton?: any;
  Input?: any;
  KeyboardShortcut?: any;
  LoadingRegion?: any;
  Menu?: any;
  NavigationItem?: any;
  Popover?: any;
  PanelHeader?: any;
  PreferenceRow?: any;
  RadioGroup?: any;
  SearchField?: any;
  Select?: any;
  SettingsGroup?: any;
  Switch?: any;
  SwitchPreferenceRow?: any;
  Tabs?: any;
  ValueChip?: any;
  toast?: (options: string | Record<string, unknown>) => void;
  [control: string]: any;
}

interface BuzzAgentsService {
  addInstructions: (instructions: string | (() => string)) => BuzzDispose;
  addTool: (spec: Record<string, any>) => BuzzDispose;
  snapshot: () => {
    running?: Array<{ key?: string; relay?: string; owner?: string; pubkey?: string; [k: string]: any }>;
    agents?: Array<{ owner?: string; name?: string; pubkey?: string; picture?: string; place?: string; unfinished?: boolean; deleting?: boolean; [k: string]: any }>;
    [k: string]: any;
  };
  types?: () => Array<Record<string, any>>;
  create?: (spec: { type: string; name: string; config?: Record<string, any> }) => Promise<{ pubkey: string; [k: string]: any }>;
  finish?: (pubkey: string) => Promise<{ pubkey: string; [k: string]: any }>;
  subscribe: (listener: () => void) => BuzzDispose;
  wake?: (pubkey: string) => Promise<void> | void;
  register?: (definition: Record<string, any>) => BuzzDispose;
  harness?: Record<string, any>;
}

interface BuzzNavigationService {
  open: (target: Record<string, any>, options?: { replace?: boolean; focus?: boolean; sidebar?: boolean }) => Promise<{ status?: string; [k: string]: any }> | { status?: string; [k: string]: any };
  subscribe: (listener: () => void) => BuzzDispose;
  snapshot?: () => { entry?: { id?: string; target?: Record<string, any> }; [k: string]: any };
}

interface BuzzRelayService {
  snapshot: () => {
    status?: string;
    viewer?: string;
    origin?: string;
    scope?: Record<string, any>;
    generation?: number;
    session?: Record<string, any>;
    [k: string]: any;
  };
  subscribe: (listener: () => void) => BuzzDispose;
}

interface BuzzContext {
  react?: any;
  ui?: BuzzUiService;
  host?: BuzzHostService;
  agents?: BuzzAgentsService;
  browser?: { available?: boolean; View?: any };
  pages?: {
    snapshot?: () => Array<Record<string, any>>;
    subscribe?: (listener: () => void) => BuzzDispose;
    register: (spec: Record<string, any>) => BuzzDispose;
  };
  panels?: {
    register: (spec: Record<string, any>) => BuzzDispose;
    requestOpen?: (id?: string, opts?: Record<string, any>) => void;
  };
  conversation?: {
    registerLink?: (spec: Record<string, any>) => BuzzDispose;
    registerLinkPreview?: (spec: Record<string, any>) => BuzzDispose;
    registerMessageAction?: (spec: Record<string, any>) => BuzzDispose;
    registerInline?: (spec: Record<string, any>) => BuzzDispose;
    registerAccessory?: (spec: Record<string, any>) => BuzzDispose;
    registerTool?: (spec: Record<string, any>) => BuzzDispose;
    ui?: Record<string, any>;
  };
  conversationFocus?: {
    snapshot: () => { channelId?: string; threadId?: string; scope?: { viewer?: string; communityOrigin?: string }; [k: string]: any };
    subscribe: (listener: () => void) => BuzzDispose;
  };
  settingsCards?: { register: (spec: Record<string, any>) => BuzzDispose };
  sidebarSections?: { registerCard: (spec: Record<string, any>) => BuzzDispose };
  shortcuts?: { register: (spec: Record<string, any>) => BuzzDispose };
  notifications?: { register: (spec: Record<string, any>) => { submit: (n: Record<string, any>) => void } & Record<string, any> };
  pluginInstaller?: Record<string, any>;
  pluginOwner?: { id?: string; revision?: string };
  communityReader?: {
    retained?: any;
    snapshot: () => { viewer?: string; memberships?: Array<{ id?: string; [k: string]: any }>; [k: string]: any };
    subscribe: (listener: () => void) => BuzzDispose;
  };
  navigation?: BuzzNavigationService;
  relay?: BuzzRelayService;
  reflect?: { get?: (service: string) => any };
  effect?: (fn: () => void | BuzzDispose) => BuzzDispose;
  on?: (event: string, listener: (...args: any[]) => void) => BuzzDispose;
  provide?: (name: string, value?: any) => void;
  plugin?: (spec: Record<string, any>) => { dispose?: BuzzDispose };
  [extra: string]: any;
}
