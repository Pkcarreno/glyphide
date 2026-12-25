/**
 * Installs sentinel properties on host `globalThis` when absent so Node-side
 * security probes do not pass as false greens for missing browser APIs.
 * Returns a cleanup callback that restores every modified property descriptor.
 */
export function installHostGlobalSentinels(
  globalNames: readonly string[]
): () => void {
  const savedDescriptors = new Map<string, PropertyDescriptor | undefined>();

  for (const key of globalNames) {
    savedDescriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    if (!(key in globalThis)) {
      Object.defineProperty(globalThis, key, {
        configurable: true,
        enumerable: true,
        value: { sentinel: key },
        writable: true,
      });
    }
  }

  return () => {
    for (const [key, descriptor] of savedDescriptors) {
      if (descriptor) {
        Object.defineProperty(globalThis, key, descriptor);
      } else {
        Reflect.deleteProperty(globalThis, key);
      }
    }
    savedDescriptors.clear();
  };
}
