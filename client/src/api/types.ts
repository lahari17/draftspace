// Response shapes returned by the DraftSpace API.
import type { JSONContent } from '@tiptap/core';

export interface User {
  id: string;
  email: string;
  name: string;
}

export type DocumentRole = 'owner' | 'editor' | 'viewer';
export type DocumentScope = 'owned' | 'shared';

export interface DocumentSummary {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  owner: User;
  myRole: DocumentRole;
  /** Number of people (besides the owner) with access. */
  shareCount: number;
}

export interface DocumentDetail extends Omit<DocumentSummary, 'shareCount'> {
  content: JSONContent;
  version: number;
}

export type ShareRole = 'viewer' | 'editor';

export interface Share {
  user: User;
  role: ShareRole;
  createdAt: string;
}

export interface DocumentUpdateResult {
  id: string;
  title: string;
  version: number;
  updatedAt: string;
  myRole: DocumentRole;
}
