import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../environments/environment';

const BACKEND_URL = environment.apiUri;

export interface RestoreResult {
  /** Documents written per collection. */
  restored: Record<string, number>;
}

@Injectable({ providedIn: 'root' })
export class BackupService {
  constructor(private http: HttpClient) {}

  /**
   * Downloads the archive and saves it from the browser.
   *
   * Fetched as a blob rather than pointed at by a plain link: the endpoint
   * needs the bearer token the auth interceptor attaches, and a bare
   * navigation would not carry it.
   */
  async download(): Promise<void> {
    const blob = await firstValueFrom(
      this.http.get(`${BACKEND_URL}backup`, { responseType: 'blob' })
    );
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `ot-enerpulse-${stamp}.bkp`;
    link.click();
    URL.revokeObjectURL(url);
  }

  restore(file: File): Promise<RestoreResult> {
    const form = new FormData();
    form.append('backup', file);
    return firstValueFrom(this.http.post<RestoreResult>(`${BACKEND_URL}backup/restore`, form));
  }
}
