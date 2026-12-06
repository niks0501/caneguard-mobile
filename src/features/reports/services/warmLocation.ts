import { AppState } from 'react-native';

import type { ForegroundLocationClient, ForegroundPositionReading } from './captureGpsLocation';
import { expoForegroundLocationClient } from './expoForegroundLocationClient';

type Listener = (reading: ForegroundPositionReading | null) => void;

class WarmLocationSession {
  private users = 0;
  private generation = 0;
  private subscription: { remove(): void } | null = null;
  private listeners = new Set<Listener>();
  private latest: ForegroundPositionReading | null = null;
  private appState = AppState.currentState;
  private appSubscription: ReturnType<typeof AppState.addEventListener> | null = null;

  acquire(): () => void {
    this.users += 1;
    if (this.users === 1) {
      this.appState = AppState.currentState;
      this.appSubscription = AppState.addEventListener('change', (state) => {
        const previous = this.appState;
        this.appState = state;
        if (state === 'active' && previous !== 'active') void this.start();
        else if (state !== 'active' && previous === 'active') this.stop();
      });
      if (this.appState === 'active') void this.start();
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

  private async start(): Promise<void> {
    const generation = ++this.generation;
    try {
      const permission = await expoForegroundLocationClient.requestForegroundPermission();
      if (permission.status !== 'granted' || generation !== this.generation || this.users === 0 || this.appState !== 'active') return;
      if (!(await expoForegroundLocationClient.hasServicesEnabled()) || generation !== this.generation) return;
      const subscription = await expoForegroundLocationClient.watchPosition?.((reading) => {
        if (generation !== this.generation) return;
        this.latest = reading;
        this.listeners.forEach((listener) => listener(reading));
      }, () => undefined);
      if (!subscription) return;
      if (generation !== this.generation || this.users === 0 || this.appState !== 'active') subscription.remove();
      else this.subscription = subscription;
    } catch {
      // A capture can still report the original permission or provider error.
    }
  }

  private stop(): void {
    this.generation += 1;
    this.subscription?.remove();
    this.subscription = null;
    this.latest = null;
    this.listeners.forEach((listener) => listener(null));
  }

  getFresh(): ForegroundPositionReading | null {
    const reading = this.latest;
    if (!reading || Date.now() - reading.timestamp < 0 || Date.now() - reading.timestamp > 5_000) return null;
    return reading;
  }

  get active(): boolean { return this.users > 0 && this.appState === 'active'; }
}

export const warmLocation = new WarmLocationSession();

export const warmForegroundLocationClient: ForegroundLocationClient = {
  ...expoForegroundLocationClient,
  async watchPosition(onFix, onError) {
    if (!warmLocation.active) return expoForegroundLocationClient.watchPosition!(onFix, onError);
    const unsubscribe = warmLocation.subscribe(() => {
      const reading = warmLocation.getFresh();
      if (reading) onFix(reading);
    });
    return { remove: unsubscribe };
  },
};
