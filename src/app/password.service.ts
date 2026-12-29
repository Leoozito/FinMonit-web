import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Subject, map, switchMap, throwError } from 'rxjs';
import { SessionService } from './session.service';

export type Action = 'recovery' | 'reset' | 'change';
type Payload = { email: string } | { token: string; newPassword: string }
  | { currentPassword: string; newPassword: string };

let pending: string | undefined;
const links = new Subject<void>();

// Run before the router can retain the fragment. A second link may reuse the document.
export function captureResetLinks(): void {
  const capture = () => {
    if (location.pathname !== '/redefinir-senha' || !location.hash) return;
    const match = /^#token=([A-Za-z0-9_-]{43})$/.exec(location.hash);
    history.replaceState(null, '', location.pathname);
    pending = match?.[1];
    links.next();
  };
  capture();
  window.addEventListener('popstate', capture, true);
  window.addEventListener('hashchange', capture, true);
  window.addEventListener('pagehide', () => { pending = undefined; });
}

@Injectable({ providedIn: 'root' })
export class PasswordService {
  private readonly http = inject(HttpClient);
  private readonly session = inject(SessionService);
  readonly links = links.asObservable();

  takeLink(): string | undefined {
    const token = pending;
    pending = undefined;
    return token;
  }

  send(action: Action, body: Payload) {
    if (new TextEncoder().encode(JSON.stringify(body)).length > 4096) {
      return throwError(() => ({ status: 413 }));
    }
    return this.session.csrf().pipe(
      switchMap(() => this.http.post('/api/v1/password/' + action, body,
        { observe: 'response', timeout: 15000 })),
      map(response => {
        if (response.status !== (action === 'recovery' ? 202 : 204) || response.body !== null) {
          throw new Error('Resposta inesperada');
        }
      })
    );
  }
}
