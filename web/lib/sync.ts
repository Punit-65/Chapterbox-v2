// Where your data lives: your row in Supabase (signed in with Google), or this browser only (when the site has no
// Supabase settings yet). Saves are checked against the version you loaded, so two devices never overwrite each other:
// when the other one saved first, its changes are brought in (mergeInto) and the save is tried again.
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { SupabaseClient } from '@supabase/supabase-js';
import { mergeInto } from './backup';
import { emptyStore, ensure, type Store } from './model';

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

export interface Place {
  describe: string;
  load(): Promise<Store>;
  /** Saves the store (bringing in another device's changes first when needed). Returns true when it saved. */
  save(store: Store): Promise<boolean>;
  /** Did another device save since we last loaded or saved? */
  newer(): Promise<boolean>;
  /** Bring another device's changes into store (in place). */
  pull(store: Store): Promise<void>;
}

const LOCAL_KEY = 'chapterbox:data';

/** This browser only (localStorage). */
export class BrowserPlace implements Place {
  describe = 'this browser only (the site has no Supabase settings yet)';
  async load() {
    try {
      const raw = localStorage.getItem(LOCAL_KEY);
      return ensure(raw ? JSON.parse(raw) : emptyStore());
    } catch {
      return emptyStore();
    }
  }
  async save(store: Store) {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(store));
    return true;
  }
  async newer() {
    return false;
  }
  async pull() {}
}

/** Your own row in Supabase's "stores" table (supabase/web.sql). */
export class CloudPlace implements Place {
  describe = 'your account (Supabase), on every device you sign in on';
  private version = 0;
  private base: Store = emptyStore();
  private queue: Promise<unknown> = Promise.resolve();
  constructor(private sb: SupabaseClient, private uid: string) {}

  /** One at a time: a pull that fetched before a save went through would otherwise merge an older copy against the
   *  newer base, and briefly undo what was just saved. */
  private serial<T>(job: () => Promise<T>): Promise<T> {
    const next = this.queue.then(job, job);
    this.queue = next.catch(() => undefined);
    return next;
  }

  private async fetch(): Promise<{ data: Store; version: number }> {
    const { data, error } = await this.sb.from('stores').select('data, version').eq('user_id', this.uid).maybeSingle();
    if (error) throw new Error(friendly(error.message));
    return { data: ensure(data?.data && Object.keys(data.data).length ? data.data : emptyStore()), version: data?.version ?? 0 };
  }

  async load() {
    const { data, version } = await this.fetch();
    this.version = version;
    this.base = clone(data);
    keepCopy(this.uid, data);
    return data;
  }

  save(store: Store) {
    return this.serial(() => this.saveNow(store));
  }

  private async saveNow(store: Store) {
    for (let tries = 0; tries < 4; tries++) {
      const snapshot = clone(store);
      const { data, error } = await this.sb.rpc('save_store', { p_data: snapshot, p_version: this.version });
      if (error) throw new Error(friendly(error.message));
      if (data !== -1) {
        this.version = data as number;
        this.base = snapshot;
        keepCopy(this.uid, snapshot);
        return true;
      }
      await this.pullNow(store); // another device saved first: bring its changes in and try again
    }
    throw new Error('Another device keeps saving at the same moment. Try again in a minute.');
  }

  async newer() {
    const { data, error } = await this.sb.from('stores').select('version').eq('user_id', this.uid).maybeSingle();
    return !error && (data?.version ?? 0) > this.version;
  }

  pull(store: Store) {
    return this.serial(() => this.pullNow(store));
  }

  private async pullNow(store: Store) {
    const remote = await this.fetch();
    mergeInto(store as any, this.base as any, remote.data as any);
    ensure(store);
    this.base = remote.data;
    this.version = remote.version;
  }
}

/** The last copy loaded or saved, kept in this browser too: a safety net if the account ever can't be reached. */
function keepCopy(uid: string, s: Store) {
  try {
    localStorage.setItem(`chapterbox:copy:${uid}`, JSON.stringify({ at: Date.now(), data: s }));
  } catch {
    /* too big for this browser's storage: the account still has it */
  }
}
export function forgetCopy(uid: string) {
  try {
    localStorage.removeItem(`chapterbox:copy:${uid}`);
  } catch {
    /* nothing to forget */
  }
}
export function lastCopy(uid: string): { at: number; data: Store } | null {
  try {
    const raw = localStorage.getItem(`chapterbox:copy:${uid}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function friendly(msg: string): string {
  if (/relation .*stores.* does not exist|Could not find the table|save_store/.test(msg))
    return 'The Supabase project is missing the ChapterBox table: run supabase/web.sql in its SQL Editor (see web/README.md).';
  if (/JWT|token/i.test(msg)) return 'Your sign-in ran out. Sign in again.';
  return msg;
}
