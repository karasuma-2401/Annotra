import { type Box } from "./Viewer";

import { type WorkspaceJob } from "../workspace/types";

import { type ProjectSchema } from "../projects/types";

export type Draft = {
  boxes: Box[];
  labels?: string[];
  attrs?: Record<string, string | boolean>;
  status: string;
  notes: string;
  reason: string;
  view: string;
  scanned: boolean;
  revealed: boolean;
  seconds: number;
  pause: number;
};

export type Job = WorkspaceJob;

export type Task = {
  id: string;
  step: string;
  ontology: string;
  schema?: ProjectSchema;
  is_legacy?: boolean;
  run: string;
  proposals: Box[];
  rev: number;
  final: boolean;
  sizes: Record<string, number[]>;
  classes: string[];
  data: Draft;
  baseline_boxes?: Box[] | null;
  instruction?: string | null;
  notice?: string;
};

export type SaveIssue =
  | { kind: "network"; detail: string; submit: boolean }
  | {
      kind: "conflict";
      detail: string;
      submit: boolean;
      reloadError?: string;
    }
  | { kind: "error"; status: number; detail: string; submit: boolean };
