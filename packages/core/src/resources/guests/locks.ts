/** The part of the Web Locks API a guest's renewal takes. */
interface Locks {
  request<T>(name: string, callback: () => Promise<T>): Promise<T>;
}

export function locksOf(global: typeof globalThis): Locks | undefined {
  const locks = (global as { navigator?: { locks?: Partial<Locks> } }).navigator
    ?.locks;
  return typeof locks?.request === 'function' ? (locks as Locks) : undefined;
}
