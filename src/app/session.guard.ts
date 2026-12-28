import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { catchError, map, of } from 'rxjs';
import { SessionService } from './session.service';

export const sessionGuard: CanActivateFn = () => {
  const api = inject(SessionService);
  const router = inject(Router);
  return api.current().pipe(
    map(() => true),
    catchError(error => {
      api.notice = error.status === 401 ? 'expired' : 'unavailable';
      return of(router.parseUrl('/entrar'));
    })
  );
};
