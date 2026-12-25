export function stripControlChars(value: string): string {
  let result = "";
  let start = 0;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    const isDisallowed =
      (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) ||
      code === 0x7f;
    if (isDisallowed) {
      if (i > start) {
        result += value.slice(start, i);
      }
      start = i + 1;
    }
  }
  return start === 0 ? value : result + value.slice(start);
}

export function createAbortError(signal?: AbortSignal): Error {
  if (signal?.reason instanceof Error && signal.reason.name === "AbortError") {
    return signal.reason;
  }
  return new DOMException("Odczyt pliku PDF został przerwany.", "AbortError");
}

export function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw createAbortError(signal);
  }
}

export function raceWithAbort<T>(
  promise: Promise<T>,
  signal?: AbortSignal,
  onAbort?: () => void,
): Promise<T> {
  if (!signal) {
    return promise;
  }

  if (signal.aborted) {
    void promise.catch(() => undefined);
    onAbort?.();
    return Promise.reject(createAbortError(signal));
  }

  return new Promise<T>((resolve, reject) => {
    const handleAbort = (): void => {
      void promise.catch(() => undefined);
      onAbort?.();
      reject(createAbortError(signal));
    };

    signal.addEventListener("abort", handleAbort, { once: true });

    promise.then(
      (value) => {
        signal.removeEventListener("abort", handleAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", handleAbort);
        reject(error);
      },
    );
  });
}
