import { HttpClient, HttpResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { map } from 'rxjs';

export interface Profile {
  name: string;
  username: string;
  email: string;
}

const url = '/api/v1/profile';
const options = { observe: 'response', timeout: 15000 } as const;

export function validName(value: string): boolean {
  const length = [...value.trim()].length;
  return length > 0 && length <= 120 && !/[\p{Cc}\p{Cs}]/u.test(value);
}

function profile(response: HttpResponse<Profile>): Profile {
  const data = response.body;
  if (response.status !== 200 || !data || Object.keys(data).length !== 3 ||
      ![data.name, data.username, data.email].every(value => typeof value === 'string') ||
      !validName(data.name) || !/^[a-z][a-z0-9._-]{2,29}$/.test(data.username) ||
      data.email.length > 254 || !/^[!-?A-~]+@[!-?A-~]+$/.test(data.email)) {
    throw new Error('Perfil inválido');
  }
  return data;
}

@Injectable({ providedIn: 'root' })
export class ProfileService {
  private readonly http = inject(HttpClient);

  load() {
    return this.http.get<Profile>(url, options).pipe(map(profile));
  }

  save(name: string) {
    return this.http.patch<Profile>(url, { name }, options).pipe(map(profile));
  }
}
