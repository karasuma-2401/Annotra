import { type Box } from "./Viewer";

import { type WorkspaceJob } from "../workspace/types";

export type Draft = {
  boxes: Box[];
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
