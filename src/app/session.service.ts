import { HttpClient, HttpErrorResponse, HttpResponse } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { map, switchMap, tap } from 'rxjs';

export interface Device {
  id: string;
  device: 'desktop' | 'mobile' | 'unknown';
  current: boolean;
  createdAt: string;
  lastActiveAt: string;
}

const base = '/api/v1/';
const options = { observe: 'response', timeout: 15000 } as const;
const timestamp = (s: unknown): s is string =>
  typeof s === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(s)
    && Number.isFinite(Date.parse(s));

function device(value: unknown): Device {
  const d = value as Device;
  if (!d || typeof d.id !== 'string' ||
      !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(d.id) ||
      !['mobile', 'desktop', 'unknown'].includes(d.device) ||
      typeof d.current !== 'boolean' || !timestamp(d.createdAt) || !timestamp(d.lastActiveAt) ||
      Date.parse(d.createdAt) > Date.parse(d.lastActiveAt)) {
    throw new Error('Sessão inválida');
  }
  return d;
}

function completed(response: HttpResponse<unknown>): void {
  if (response.status !== 204) throw new Error('Operação não confirmada');
}

@Injectable({ providedIn: 'root' })
export class SessionService {
  private readonly http = inject(HttpClient);
  private readonly channel = typeof BroadcastChannel === 'function'
    ? new BroadcastChannel('finmonit-access') : null;
  readonly limited = signal(false);
  readonly changes = this.channel;
  notice: 'expired' | 'logout' | 'unavailable' | undefined;

  current() {
    return this.http.get<unknown>(base + 'session', options).pipe(map(response => {
      const session = device(response.body);
      if (response.status !== 200 || !session.current) throw new Error('Sessão inválida');
      return session;
    }));
  }

  devices() {
    return this.http.get<unknown>(base + 'sessions', options).pipe(map(response => {
      if (response.status !== 200 || !Array.isArray(response.body)) throw new Error('Lista inválida');
      const all = response.body.map(device);
      const active = all.filter(item => item.current);
      if (active.length !== 1 || new Set(all.map(item => item.id)).size !== all.length) {
        throw new Error('Lista inconsistente');
      }
      return { current: active[0], others: all.filter(item => !item.current) };
    }));
  }

  private csrf() {
    return this.http.get(base + 'csrf', options).pipe(map(completed));
  }

  login(identifier: string, password: string) {
    return this.csrf().pipe(
      switchMap(() => this.http.post(base + 'login', { identifier, password }, options)),
      map(completed),
      tap({
        next: () => this.channel?.postMessage('changed'),
        error: (error: HttpErrorResponse) => {
          if (error.status !== 429) return;
          const seconds = Number(error.headers?.get('Retry-After'));
          this.limited.set(true);
          setTimeout(() => this.limited.set(false),
            1000 * (Number.isSafeInteger(seconds) && seconds > 0 ? Math.min(seconds, 2147483) : 900));
        }
      })
    );
  }

  // Refresh the cookie before each explicit action. Never replay a failed mutation.
  end(other?: Device) {
    return this.csrf().pipe(
      switchMap(() => other
        ? this.http.delete(base + 'sessions/' + other.id, options)
        : this.http.post(base + 'logout', {}, options)),
      map(completed),
      tap(() => { if (!other) this.channel?.postMessage('changed'); })
    );
  }
}
