export async function withCleanup<T>(operation: () => Promise<T>, cleanup: () => void): Promise<T> {
  try {
    return await operation();
  } finally {
    cleanup();
  }
}

export function withSyncCleanup<T>(operation: () => T, cleanup: () => void): T {
  try {
    return operation();
  } finally {
    cleanup();
  }
}

export function withSyncFailureHandler<T>(operation: () => T, handleFailure: (error: unknown) => T): T {
  try {
    return operation();
  } catch (error: unknown) {
    return handleFailure(error);
  }
}

export async function withFailureHandler<T>(
  operation: () => Promise<T>,
  handleFailure: (error: unknown) => T | Promise<T>,
): Promise<T> {
  try {
    return await operation();
  } catch (error: unknown) {
    return handleFailure(error);
  }
}
