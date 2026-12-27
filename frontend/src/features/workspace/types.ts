export type WorkspaceJob = {
  id: string;
  mode: string;
  review: boolean;
  state: string;
  returned?: boolean;
  sides?: string[];
};

export type WorkspaceRequestFn = (path: string, data?: unknown) => Promise<any>;

export type InboxItem = {
  id: number;
  key: string;
  action: string;
  at: number;
  reason: string;
  step: number;
};

export type InboxResponse = {
  project: string;
  items: InboxItem[];
};
