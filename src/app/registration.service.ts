import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Observable, catchError, defer, map, of, switchMap } from 'rxjs';

export interface Registration {
  name: string;
  username: string;
  email: string;
  password: string;
}

export type RegistrationRequest =
  | { action: 'create'; body: Registration }
  | { action: 'confirm'; body: { flowToken: string; code: string } }
  | { action: 'resend'; body: { flowToken: string } };

export type Action = RegistrationRequest['action'];
type Result =
  | { kind: 'created' }
  | { kind: 'invalid'; fields: unknown[] }
  | { kind: 'confirmed' | 'resent' | 'rejected' | 'unavailable' | 'limited' | 'failure' };

interface Retry {
  fingerprint: string;
  key: string;
  expires: number;
}

const urls = {
  create: '/api/v1/registrations',
  confirm: '/api/v1/registrations/confirm',
  resend: '/api/v1/registrations/resend'
};

@Injectable({ providedIn: 'root' })
export class RegistrationService {
  private readonly http = inject(HttpClient);
  private readonly retries = new Map<Action, Retry>();
  private readonly limits = signal<Partial<Record<Action, number>>>({});
  private reference = '';

  // Only the next activation of the confirmation route can claim the reference.
  takeReference(): string {
    const token = this.reference;
    this.reference = '';
    return token;
  }

  clear(): void {
    this.reference = '';
    this.retries.clear();
    // Retry-After belongs to the route, even after restarting the form.
  }

  limited(action: Action): boolean {
    return (this.limits()[action] ?? 0) > Date.now();
  }

  private wait(action: Action, seconds: number): void {
    const deadline = Date.now() + seconds * 1000;
    this.limits.update(current => ({ ...current, [action]: deadline }));
    const release = () => {
      if (this.limits()[action] !== deadline) return;
      const remaining = deadline - Date.now();
      if (remaining > 0) {
        setTimeout(release, Math.min(remaining, 2_147_483_647));
      } else {
        this.limits.update(current => ({ ...current, [action]: undefined }));
      }
    };
    release();
  }

  send({ action, body }: RegistrationRequest): Observable<Result> {
    // Keep a fingerprint, never a second copy of the submitted secrets.
    return defer(() => crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(body)))).pipe(
      switchMap(bytes => {
        const fingerprint = Array.from(new Uint8Array(bytes)).join('.');
        const prior = this.retries.get(action);
        const now = Date.now();
        const replay = prior && prior.expires > now && prior.fingerprint === fingerprint;
        const request = replay ? prior : {
          fingerprint,
          key: crypto.randomUUID(),
          expires: now + (action === 'confirm' ? 10 : 30) * 60_000
        };
        if (!replay) this.retries.delete(action);

        return this.http.post<unknown>(urls[action], body, {
          headers: { 'Idempotency-Key': request.key },
          observe: 'response',
          timeout: 20_000,
          credentials: 'omit',
          redirect: 'error'
        }).pipe(
          map(({ status, body }): Result => {
            this.retries.delete(action);
            if (action === 'confirm' && status === 204) return { kind: 'confirmed' };
            if (action === 'resend' && status === 202 && body === null) return { kind: 'resent' };
            if (action === 'create' && status === 202 && body && typeof body === 'object' &&
                Object.keys(body).length === 1 && 'flowToken' in body &&
                typeof body.flowToken === 'string' && /^[A-Za-z0-9_-]{43}$/.test(body.flowToken)) {
              this.reference = body.flowToken;
              return { kind: 'created' };
            }
            return { kind: 'failure' };
          }),
          catchError((error: HttpErrorResponse) => of(this.failure(action, error, request)))
        );
      }),
      catchError(() => of<Result>({ kind: 'unavailable' }))
    );
  }

  private failure(action: Action, error: HttpErrorResponse, request: Retry): Result {
    if (error.status === 0 || error.status === 503) {
      this.retries.set(action, request);
      return { kind: 'unavailable' };
    }
    // Rate limiting precedes replay on the server and cannot settle an earlier attempt.
    if (error.status === 429) {
      const value = error.headers.get('Retry-After') ?? '';
      if (/^\d+$/.test(value) && Number.isSafeInteger(Number(value) * 1000)) {
        this.wait(action, Number(value));
        return { kind: 'limited' };
      }
      return { kind: 'failure' };
    }
    this.retries.delete(action);
    if (error.status === 400) {
      if (action === 'confirm') return { kind: 'rejected' };
      if (action === 'create' && Array.isArray(error.error?.invalidFields)) {
        return { kind: 'invalid', fields: error.error.invalidFields };
      }
    }
    return { kind: 'failure' };
  }
}
