import { AppState } from 'react-native';

import type { ForegroundLocationClient, ForegroundPositionReading } from './captureGpsLocation';
import { expoForegroundLocationClient, getForegroundPermission, getLocationServicesEnabled } from './expoForegroundLocationClient';

type Listener = (reading: ForegroundPositionReading | null) => void;

class WarmLocationSession {
  private users = 0;
  private generation = 0;
  private subscription: { remove(): void } | null = null;
  private listeners = new Set<Listener>();
  private latest: ForegroundPositionReading | null = null;
  private appState = AppState.currentState;
  private appSubscription: ReturnType<typeof AppState.addEventListener> | null = null;
  private starting: Promise<void> | null = null;
  private fallbacks = new Set<() => void>();

  acquire(): () => void {
    this.users += 1;
    if (this.users === 1) {
      this.appState = AppState.currentState;
      this.appSubscription = AppState.addEventListener('change', (state) => {
        const previous = this.appState;
        this.appState = state;
        if (state === 'active' && previous !== 'active') this.begin(false);
        else if (state !== 'active' && previous === 'active') this.stop();
      });
      if (this.appState === 'active') this.begin(true);
    }
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.users -= 1;
      if (this.users === 0) {
        this.stop();
        this.appSubscription?.remove();
        this.appSubscription = null;
      }
    };
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.latest);
    return () => { this.listeners.delete(listener); };
  }

  private begin(prompt: boolean): void {
    const generation = ++this.generation;
    const task = this.start(generation, prompt);
    this.starting = task;
    void task.finally(() => { if (this.starting === task) this.starting = null; });
  }

  private async start(generation: number, prompt: boolean): Promise<void> {
    try {
      const permission = prompt ? expoForegroundLocationClient.requestForegroundPermission() : getForegroundPermission();
      if ((await permission).status !== 'granted' || generation !== this.generation || this.users === 0 || this.appState !== 'active') return;
      const services = prompt ? await expoForegroundLocationClient.hasServicesEnabled() : await getLocationServicesEnabled();
      if (!services || generation !== this.generation) return;
      const subscription = await expoForegroundLocationClient.watchPosition?.((reading) => {
        if (generation !== this.generation) return;
        this.latest = reading;
        this.listeners.forEach((listener) => listener(reading));
      }, () => undefined);
      if (!subscription) return;
      if (generation !== this.generation || this.users === 0 || this.appState !== 'active') subscription.remove();
      else this.subscription = subscription;
    } catch {
      // The capture falls back to a direct watch if this session cannot start.
    }
  }

  async settled(): Promise<void> {
    if (this.starting) await this.starting;
  }

  async ready(): Promise<boolean> {
    if (this.starting) await this.starting;
    return this.active;
  }

  private stop(): void {
    this.generation += 1;
    this.subscription?.remove();
    this.subscription = null;
    this.fallbacks.forEach((remove) => remove());
    this.fallbacks.clear();
    this.latest = null;
    this.listeners.forEach((listener) => listener(null));
  }

  getFresh(): ForegroundPositionReading | null {
    const reading = this.latest;
    if (!reading || Date.now() - reading.timestamp < 0 || Date.now() - reading.timestamp > 5_000) return null;
    return reading;
  }

  async fallback(onFix: (reading: ForegroundPositionReading) => void, onError: () => void) {
    const generation = this.generation;
    const subscription = await expoForegroundLocationClient.watchPosition!(
      (reading) => { if (this.held && generation === this.generation) onFix(reading); },
      onError,
    );
    if (!this.held || generation !== this.generation) {
      subscription.remove();
      return { remove: () => undefined };
    }
    let removed = false;
    const remove = () => {
      if (removed) return;
      removed = true;
      this.fallbacks.delete(remove);
      subscription.remove();
    };
    this.fallbacks.add(remove);
    return { remove };
  }

  get owned(): boolean { return this.users > 0; }
  get held(): boolean { return this.owned && this.appState === 'active'; }
  get active(): boolean { return this.held && this.subscription !== null; }
}

export const warmLocation = new WarmLocationSession();

export const warmForegroundLocationClient: ForegroundLocationClient = {
  ...expoForegroundLocationClient,
  async requestForegroundPermission() {
    await warmLocation.settled();
    return expoForegroundLocationClient.requestForegroundPermission();
  },
  async hasServicesEnabled() {
    return expoForegroundLocationClient.hasServicesEnabled();
  },
  async watchPosition(onFix, onError) {
    const wasOwned = warmLocation.owned;
    if (!(await warmLocation.ready())) {
      if (wasOwned && !warmLocation.held) return { remove: () => undefined };
      return wasOwned ? warmLocation.fallback(onFix, onError) : expoForegroundLocationClient.watchPosition!(onFix, onError);
    }
    const unsubscribe = warmLocation.subscribe(() => {
      const reading = warmLocation.getFresh();
      if (reading) onFix(reading);
    });
    return { remove: unsubscribe };
  },
};

// For automatic captures: the session's own start already prompted once, so
// while a screen holds it these only check, avoiding a second dialog (a second
// Android permission denial is permanent). Without a session they prompt as before.
export const warmAutomaticLocationClient: ForegroundLocationClient = {
  ...warmForegroundLocationClient,
  async requestForegroundPermission() {
    if (!warmLocation.owned) return expoForegroundLocationClient.requestForegroundPermission();
    await warmLocation.settled();
    return getForegroundPermission();
  },
  async hasServicesEnabled() {
    return warmLocation.owned ? getLocationServicesEnabled() : expoForegroundLocationClient.hasServicesEnabled();
  },
};
